"""The part solver: exported geometry, mesh, solve and results.

The geometry in ``tests/fixtures/solver`` is what the workspace's kernel exports
(``src/solver/geometry.test.ts`` holds the two together). Tests that mesh and
solve need ``gmsh`` and ``ccx`` on PATH; they are skipped without them unless
``MECHAFLOW_REQUIRE_SOLVERS=1``, which CI sets so a missing solver fails the run.
"""

from __future__ import annotations

import json
import math
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
from pathlib import Path
from random import Random
from threading import Event, Timer

import pytest
from fastapi.testclient import TestClient

from mechaflow_api.catalog import DEFAULT_MATERIALS
from mechaflow_api.main import create_app
from mechaflow_api.part_solver import deck, layers, mesh as meshing, readout, results, solve as solving, tools
from mechaflow_api.part_solver.jobs import QueueFull, SolveJobs
from mechaflow_api.part_solver.models import Geometry, MeshLevel, PrintLayers, SolveRequest
from mechaflow_api.part_solver.process import Cancelled, SolveError, run
from mechaflow_api.part_solver.solve import material_for
from mechaflow_api.settings import Settings

FIXTURES = Path(__file__).parent / "fixtures" / "solver"
ALUMINUM = "mat-aluminum-6061-t6"
# The cantilever fixture: length along X, width along Y, thickness along Z.
LENGTH, WIDTH, THICKNESS = 100.0, 20.0, 10.0
MODULUS, POISSON, DENSITY, YIELD = 68_900.0, 0.33, 2700.0, 276.0
INERTIA = WIDTH * THICKNESS**3 / 12
ROOT_END, FREE_END = "extrude/side:e3", "extrude/side:e1"

have_solvers = bool(shutil.which("gmsh") and (shutil.which("ccx") or shutil.which("calculix")))
needs_solvers = pytest.mark.skipif(
    not have_solvers and os.getenv("MECHAFLOW_REQUIRE_SOLVERS") != "1", reason="gmsh and ccx are not installed"
)


def geometry(name: str) -> dict:
    return json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))


def fixture(key: str) -> dict:
    return {"name": f"Fixed at {key}", "face_key": key, "face_label": key, "provenance": "user-stated"}


def load(kind: str, vector: list[float], key: str | None = None) -> dict:
    return {"name": kind, "kind": kind, "vector": vector, "face_key": key, "face_label": key, "provenance": "user-stated"}


def request(loads: list[dict], name: str = "cantilever", held: tuple[str, ...] = (ROOT_END,), **changes) -> dict:
    return {
        "subject": name,
        "geometry": geometry(name),
        "fixtures": [fixture(key) for key in held],
        "loads": loads,
        "material_id": ALUMINUM,
        "mesh_density": "medium",
        **changes,
    }


def client(tmp_path: Path) -> TestClient:
    return TestClient(create_app(Settings(artifact_dir=tmp_path)))


def finish(api: TestClient, body: dict) -> dict:
    started = api.post("/api/solver/runs", json=body)
    assert started.status_code == 202, started.text
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        current = api.get(f"/api/solver/runs/{started.json()['id']}").json()
        if current["state"] not in ("queued", "running"):
            return current
        time.sleep(0.1)
    raise AssertionError("the solve did not finish")


def solved(api: TestClient, body: dict) -> dict:
    current = finish(api, body)
    assert current["state"] == "succeeded", current["error"]
    return current["result"]


def surface_points(result: dict):
    surface = result["surface"]
    for i, stress in enumerate(surface["von_mises"]):
        yield surface["positions"][3 * i : 3 * i + 3], surface["displacements"][3 * i : 3 * i + 3], stress


def mean_stress(result: dict, x: float, z: float) -> float:
    """Over the middle of the width, where a beam's theory holds."""
    found = [s for (px, py, pz), _, s in surface_points(result) if abs(px - x) < 3 and abs(pz - z) < 0.01 and 6 < py < 14]
    assert found, "no mesh nodes where the stress was to be read"
    return sum(found) / len(found)


# Against hand calculations


@needs_solvers
def test_cantilever_end_load_matches_beam_theory(tmp_path: Path) -> None:
    force = 100.0
    result = solved(client(tmp_path), request([load("force", [0, 0, -force], FREE_END)]))

    # Tip deflection: bending PL^3/3EI plus Timoshenko shear PL/kGA.
    shear = MODULUS / (2 * (1 + POISSON))
    expected = force * LENGTH**3 / (3 * MODULUS * INERTIA) + force * LENGTH / (5 / 6 * shear * WIDTH * THICKNESS)
    assert result["summary"]["max_displacement_mm"] == pytest.approx(expected, rel=0.02)
    # Bending stress at mid-span, away from the clamp: Mc/I = 15 MPa.
    bending = force * LENGTH / 2 * (THICKNESS / 2) / INERTIA
    assert mean_stress(result, LENGTH / 2, THICKNESS) == pytest.approx(bending, rel=0.03)
    assert mean_stress(result, LENGTH / 2, 0) == pytest.approx(bending, rel=0.03)

    # The peak is read the stated distance from the clamp, where beam theory gives
    # the nominal 30 MPa less the shorter arm, and it sets the safety factor.
    summary = result["summary"]
    peak, distance = summary["max_von_mises_mpa"], summary["read_distance_mm"]
    root = force * LENGTH * (THICKNESS / 2) / INERTIA
    assert peak == pytest.approx(root * (LENGTH - distance) / LENGTH, rel=0.04)
    assert summary["max_von_mises_at"][0] == pytest.approx(distance, abs=0.2)
    assert summary["min_safety_factor"] == pytest.approx(YIELD / peak)
    # What the clamp's own edge computed is kept, apart and no lower.
    assert summary["held_edge"]["max_von_mises_at"][0] < distance
    assert peak < summary["held_edge"]["max_von_mises_mpa"] < 60

    # What holds the part pushes back with what was applied.
    assert result["applied_force_n"] == pytest.approx([0, 0, -force], abs=1e-6)
    assert result["reaction_force_n"] == pytest.approx([0, 0, force], abs=0.05)

    # Every result says what computed it, from what.
    assert result["kind"] == "solver_result"
    assert result["solver"] == "CalculiX" and result["mesher"] == "Gmsh"
    assert result["solver_version"] != "unknown" and result["mesher_version"] != "unknown"
    assert result["material"]["elastic_modulus_mpa"] == MODULUS
    assert result["mesh"]["elements"] > 500 and result["mesh"]["element_type"].endswith("(C3D10)")
    assert result["loads"][0]["vector"] == [0, 0, -force]


@needs_solvers
def test_end_moment_bends_the_bar_evenly(tmp_path: Path) -> None:
    api = client(tmp_path)
    moment_nm = 5.0
    result = solved(api, request([load("moment", [0, moment_nm, 0], FREE_END)]))
    stress = moment_nm * 1000 * (THICKNESS / 2) / INERTIA
    for x in (30, 50, 70):
        assert mean_stress(result, x, THICKNESS) == pytest.approx(stress, rel=0.03)
    assert result["summary"]["max_displacement_mm"] == pytest.approx(
        moment_nm * 1000 * LENGTH**2 / (2 * MODULUS * INERTIA), rel=0.03
    )
    assert result["applied_force_n"] == pytest.approx([0, 0, 0], abs=1e-9)
    # The deck of this run can be read back.
    deck_file = next(item for item in result["files"] if item["name"] == "study.inp")
    assert "*ELEMENT, TYPE=C3D10" in api.get(deck_file["url"]).text


@needs_solvers
def test_gravity_sags_by_its_own_weight(tmp_path: Path) -> None:
    g = 9.80665
    result = solved(client(tmp_path), request([load("gravity", [0, 0, -g])]))
    weight = LENGTH * WIDTH * THICKNESS * 1e-9 * DENSITY * g
    per_mm = weight / LENGTH
    assert result["summary"]["max_displacement_mm"] == pytest.approx(per_mm * LENGTH**4 / (8 * MODULUS * INERTIA), rel=0.03)
    assert result["reaction_force_n"] == pytest.approx([0, 0, weight], rel=0.01, abs=1e-3)


PETG = "mat-petg-generic"
# PETG printed by FDM: E 2.1 GPa and 40 MPa within a layer, 85% and 60% of those across.
IN_LAYER_MPA, ACROSS_MPA, IN_LAYER_MODULUS, ACROSS_MODULUS = 40.0, 24.0, 2100.0, 1785.0


def printed(build_direction: list[float], **changes) -> dict:
    return {"material_id": PETG, "printing": {"process": "fdm", "build_direction": build_direction, **changes}}


def mid_safety(result: dict) -> float:
    factors = result["surface"]["safety_factor"]
    values = [factors[i] for i, ((x, _, _), _, _) in enumerate(surface_points(result)) if abs(x - LENGTH / 2) < 6]
    return sum(values) / len(values)


@needs_solvers
@pytest.mark.parametrize(
    "build_direction, strength, modulus",
    [([0, 0, 1], IN_LAYER_MPA, IN_LAYER_MODULUS), ([1, 0, 0], ACROSS_MPA, ACROSS_MODULUS)],
    ids=["along the layers", "across the layers"],
)
def test_a_printed_bar_is_weaker_and_softer_pulled_across_its_layers(tmp_path: Path, build_direction, strength, modulus) -> None:
    force = 1000.0
    result = solved(client(tmp_path), request([load("force", [force, 0, 0], FREE_END)], **printed(build_direction)))
    stress = force / (WIDTH * THICKNESS)
    assert mid_safety(result) == pytest.approx(strength / stress, rel=0.02)
    assert result["summary"]["max_displacement_mm"] == pytest.approx(stress * LENGTH / modulus, rel=0.03)
    assert result["material"]["layers"]["across_strength_mpa"] == pytest.approx(ACROSS_MPA)


@needs_solvers
def test_the_build_direction_decides_how_a_printed_cantilever_bends_and_fails(tmp_path: Path) -> None:
    push = [load("force", [0, 0, -50], FREE_END)]
    flat = solved(client(tmp_path), request(push, **printed([0, 0, 1], infill_percent=20)))
    upright = solved(client(tmp_path), request(push, **printed([1, 0, 0])))
    # Printed standing on end, bending stretches the material across its layers.
    assert upright["summary"]["max_displacement_mm"] == pytest.approx(
        flat["summary"]["max_displacement_mm"] * IN_LAYER_MODULUS / ACROSS_MODULUS, rel=0.02
    )
    assert upright["summary"]["safety_across_layers"] and not flat["summary"]["safety_across_layers"]
    assert upright["summary"]["min_safety_factor"] < 0.8 * flat["summary"]["min_safety_factor"]
    # Printed flat, the layers carry nothing here: the clamped face must not invent a weakness.
    assert flat["summary"]["min_safety_factor"] == pytest.approx(IN_LAYER_MPA / flat["summary"]["max_von_mises_mpa"], rel=0.01)
    # Mid-span, away from the hold: beam theory gives 7.5 MPa, tension on top across
    # the layers and compression underneath, which does not pull them apart.
    for z, strength in ((THICKNESS, ACROSS_MPA), (0, IN_LAYER_MPA)):
        factors = upright["surface"]["safety_factor"]
        found = [
            factors[i]
            for i, ((px, py, pz), _, _) in enumerate(surface_points(upright))
            if abs(px - LENGTH / 2) < 3 and abs(pz - z) < 0.01 and 6 < py < 14
        ]
        assert sum(found) / len(found) == pytest.approx(strength / 7.5, rel=0.03)
    assert any("edges of held faces" in warning for warning in upright["warnings"])
    assert any("20% infill" in warning for warning in flat["warnings"])
    assert not any("infill" in warning for warning in upright["warnings"])


def test_across_the_layers_only_pulling_and_sliding_count() -> None:
    material = solving.material_for(PETG, PrintLayers(process="fdm", build_direction=[0, 0, 2]))
    assert material.layers.build_direction == [0, 0, 1]
    pulled, pressed, slid = [0, 0, 10, 0, 0, 0], [0, 0, -10, 0, 0, 0], [0, 0, 0, 0, 10, 0]
    assert layers.safety(pulled, 10, material) == (pytest.approx(ACROSS_MPA / 10), True)
    assert layers.safety(pressed, 10, material) == (pytest.approx(IN_LAYER_MPA / 10), False)
    shear_mises = 10 * math.sqrt(3)
    assert layers.safety(slid, shear_mises, material) == (pytest.approx(ACROSS_MPA / shear_mises), True)
    # On a held face, a pull along the face is the hold's doing; a pull through it is real.
    assert layers.safety(pulled, 10, material, held=[[1, 0, 0]]) == (pytest.approx(IN_LAYER_MPA / 10), False)
    assert layers.safety(pulled, 10, material, held=[[0, 0, -1]]) == (pytest.approx(ACROSS_MPA / 10), True)


def test_printing_never_makes_a_material_stronger_and_refuses_what_it_cannot_print() -> None:
    pla = solving.material_for("mat-pla-generic", PrintLayers(process="fdm", build_direction=[0, 0, 1]))
    # PLA yields at 45 MPa and breaks at 60: the lower one is the strength within a layer.
    assert pla.layers.in_layer_strength_mpa == 45
    nylon = solving.material_for("mat-pa12-sls", PrintLayers(process="sls", build_direction=[0, 0, 1]))
    assert nylon.yield_strength_mpa is None and nylon.layers.in_layer_strength_mpa == 48
    with pytest.raises(SolveError, match="not a material FDM printing uses"):
        solving.material_for(ALUMINUM, PrintLayers(process="fdm", build_direction=[0, 0, 1]))


@needs_solvers
def test_bracket_held_by_its_screw_holes(tmp_path: Path) -> None:
    holes = ("extrude/side:h0", "extrude/side:h1")
    result = solved(client(tmp_path), request([load("force", [0, 0, -50], "extrude/side:e1")], "holed-bracket", holes))
    assert result["reaction_force_n"] == pytest.approx([0, 0, 50], abs=0.05)
    # Only the hole walls are held: nodes there stay put, and the far end moves most.
    at_holes = [d for (x, y, _), d, _ in surface_points(result) if abs(math.hypot(x - 15, y - 20) - 4) < 0.01]
    assert at_holes and all(math.hypot(*d) < 1e-9 for d in at_holes)
    assert result["summary"]["max_displacement_at"][0] == pytest.approx(80, abs=1)
    # Between the hand bounds of a cantilever from each hole: 80-30=50 and 80-15=65 mm arms.
    stiffness = 3 * MODULUS * (40 * 6**3 / 12)
    assert 50 * 50**3 / stiffness * 0.8 < result["summary"]["max_displacement_mm"] < 50 * 65**3 / stiffness * 1.5


# A figure at a held edge, and whether it has settled

# How far the reported safety factor may be from the hand calculation.
HAND_TOLERANCE = 0.10
DENSITIES = ("coarse", "medium", "fine")


def across_densities(api: TestClient, body: dict) -> list[dict]:
    return [solved(api, {**body, "mesh_density": density}) for density in DENSITIES]


@needs_solvers
def test_an_upright_printed_bar_reports_a_safety_factor_that_does_not_depend_on_the_mesh(tmp_path: Path) -> None:
    results_ = across_densities(client(tmp_path), request([load("force", [0, 0, -50], FREE_END)], **printed([1, 0, 0])))
    # Bending at the root is Mc/I = 15 MPa, pulling the layers apart: 24 / 15 = 1.6.
    by_hand = ACROSS_MPA / (50 * LENGTH * (THICKNESS / 2) / INERTIA)
    reported = [result["summary"]["min_safety_factor"] for result in results_]
    assert reported == pytest.approx([by_hand] * 3, rel=HAND_TOLERANCE)
    assert max(reported) / min(reported) < 1.05
    for result in results_:
        summary, check = result["summary"], result["convergence"]
        assert summary["safety_across_layers"]
        assert check["converged"] is True and check["change"] < check["limit"]
        # Two coarser meshes and then the one the result is from.
        elements = [level["elements"] for level in check["levels"]]
        assert len(elements) == 3 and elements == sorted(elements) and elements[-1] == result["mesh"]["elements"]
        assert check["levels"][-1]["min_safety_factor"] == summary["min_safety_factor"]
    # The figure at the held edge is the one that keeps falling with a finer mesh.
    edges = [result["summary"]["held_edge"]["min_safety_factor"] for result in results_]
    assert edges[2] < 0.9 * edges[0] and edges[2] < 0.75 * reported[2]
    # The colored surface says which of its vertices are that near.
    surface = results_[1]["surface"]
    distance = results_[1]["summary"]["read_distance_mm"]
    for i, near in enumerate(surface["near_held_edge"]):
        x, _, z = surface["positions"][3 * i : 3 * i + 3]
        if near:
            assert x < distance
        elif z in (0, THICKNESS):
            assert x >= distance - 1e-4


@needs_solvers
def test_the_bracket_reports_a_safety_factor_near_its_net_section(tmp_path: Path) -> None:
    holes = ("extrude/side:h0", "extrude/side:h1")
    coarse, medium, fine = across_densities(
        client(tmp_path), request([load("force", [0, 0, -50], "extrude/side:e1")], "holed-bracket", holes)
    )
    # Bending through the hole nearest the load, 50 mm from it, with the hole taken out.
    by_hand = YIELD / (50 * 50 / ((40 - 8) * 6**2 / 6))
    reported = [result["summary"]["min_safety_factor"] for result in (coarse, medium, fine)]
    assert reported == pytest.approx([by_hand] * 3, rel=HAND_TOLERANCE)
    assert max(reported) / min(reported) < 1.06
    assert coarse["convergence"]["converged"] and fine["convergence"]["converged"]
    # Two screw holes are one support, and the load is well away from it.
    assert medium["summary"]["held_face"]["possibly_optimistic"] is False
    assert 40 < medium["summary"]["held_face"]["load_arm_mm"] < 65
    assert fine["summary"]["held_edge"]["min_safety_factor"] < 0.6 * fine["summary"]["min_safety_factor"]


# How much more the held face may carry than is read


@needs_solvers
def test_a_long_upright_bar_is_not_marked_as_optimistic(tmp_path: Path) -> None:
    summary = solved(client(tmp_path), request([load("force", [0, 0, -50], FREE_END)], **printed([1, 0, 0])))["summary"]
    face, distance = summary["held_face"], summary["read_distance_mm"]
    # An end force on a bar: the moment has fallen by the read distance over the length.
    assert face["share"] == pytest.approx(distance / LENGTH, rel=1e-3)
    assert face["load_arm_mm"] == pytest.approx(LENGTH, rel=1e-3)
    assert face["possibly_optimistic"] is False and face["share"] < face["warn_above"]


@needs_solvers
def test_a_short_thick_block_is_marked_as_possibly_optimistic(tmp_path: Path) -> None:
    result = solved(client(tmp_path), request([load("force", [0, 0, -500], FREE_END)], "short-block"))
    summary, face = result["summary"], result["summary"]["held_face"]
    # 30 mm from the held end to the load, read 0.75 × 2 × 12000 / 3200 mm out.
    assert summary["read_distance_mm"] == pytest.approx(5.625)
    assert face["possibly_optimistic"] is True
    assert face["share"] == pytest.approx(5.625 / 30, rel=1e-3)
    assert face["load_arm_mm"] == pytest.approx(30, rel=1e-3)
    # The estimate is said beside the figures and changes none of them.
    assert summary["min_safety_factor"] == result["convergence"]["levels"][-1]["min_safety_factor"]


@needs_solvers
@pytest.mark.parametrize(
    "loads, share_of_distance",
    [
        # Self-weight: the moment falls with the square of what is left, so twice as fast.
        ([load("gravity", [0, 0, -9.80665])], 2 / LENGTH),
        # A pull along the bar and a couple at its end bend it the same all the way.
        ([load("force", [1000, 0, 0], FREE_END)], 0),
        ([load("moment", [0, 5, 0], FREE_END)], 0),
    ],
    ids=["self-weight", "pull", "couple"],
)
def test_the_estimate_follows_how_the_moment_changes_toward_the_support(tmp_path: Path, loads, share_of_distance) -> None:
    summary = solved(client(tmp_path), request(loads))["summary"]
    assert summary["held_face"]["share"] == pytest.approx(share_of_distance * summary["read_distance_mm"], rel=1e-3, abs=1e-9)
    assert summary["held_face"]["possibly_optimistic"] is False


@needs_solvers
def test_a_load_beside_the_held_face_is_marked_without_a_figure(tmp_path: Path) -> None:
    # A side of the block held, and a force along the face next to it: the arm is about the read distance.
    result = solved(client(tmp_path), request([load("force", [500, 0, 0], "extrude/start")], "short-block", ("extrude/end",)))
    face, distance = result["summary"]["held_face"], result["summary"]["read_distance_mm"]
    assert face["load_arm_mm"] == pytest.approx(20, rel=1e-3)
    assert face["possibly_optimistic"] is True and face["share"] == pytest.approx(distance / 20, rel=1e-3)
    close = solved(client(tmp_path), request([load("force", [500, 0, 0], "extrude/start")], "holed-bracket", ("extrude/end",)))
    face = close["summary"]["held_face"]
    assert face["possibly_optimistic"] is True and face["share"] is None
    assert face["load_arm_mm"] < 2 * close["summary"]["read_distance_mm"]


def held_face(tmp_path: Path, name: str, held: tuple[str, ...], on: str) -> dict:
    return solved(client(tmp_path), request([load("force", [0, -100, -100], on)], name, held))["summary"]["held_face"]


@needs_solvers
@pytest.mark.parametrize(
    "name, key, on",
    [("cantilever", ROOT_END, "extrude/end"), ("holed-bracket", "extrude/side:h0", "extrude/side:e1")],
    ids=["planar-face", "hole-wall-to-one-side"],
)
def test_one_held_face_with_the_part_to_one_side_is_estimated(tmp_path: Path, name, key, on) -> None:
    face = held_face(tmp_path, name, (key,), on)
    assert face["note"] is None and face["share"] > 0 and face["possibly_optimistic"] is False


@needs_solvers
@pytest.mark.parametrize(
    "name, held, on, said",
    [
        ("center-holed", ("extrude/side:h0",), "extrude/side:e1", "The held face is centered in the part"),
        ("cantilever", (ROOT_END, FREE_END), "extrude/end", "on different sides"),
        ("cantilever", ("extrude/start", "extrude/end"), FREE_END, "on different sides"),
        ("center-holed", ("extrude/side:e1", "extrude/side:e3"), "extrude/end", "on different sides"),
        ("cantilever", (ROOT_END, "extrude/start"), FREE_END, "do not sit together as one support"),
    ],
    ids=["centered-hole-wall", "both-ends", "top-and-bottom", "opposite-sides-of-a-plate", "end-and-underside"],
)
def test_why_there_is_no_estimate_is_said_truthfully(tmp_path: Path, name, held, on, said) -> None:
    face = held_face(tmp_path, name, held, on)
    assert face["possibly_optimistic"] is None and face["share"] is None and face["load_arm_mm"] is None
    assert said in face["note"]
    assert ("different sides" in face["note"]) == (said == "on different sides")
    assert face["note"].startswith("The held face ") == (len(held) == 1)


@needs_solvers
def test_a_sharp_inside_corner_is_reported_as_not_converged(tmp_path: Path) -> None:
    result = solved(
        client(tmp_path), request([load("force", [0, -200, 0], "extrude/side:e1")], "angle", ("extrude/side:e4",))
    )
    check = result["convergence"]
    assert check["converged"] is False and check["change"] > check["limit"]
    # The lowest figure is at the inside corner, far from the held end.
    assert result["summary"]["min_safety_factor_at"][:2] == pytest.approx([10, 10], abs=1.5)
    assert any("has not settled" in warning for warning in result["warnings"])


@needs_solvers
def test_a_coarse_mesh_that_fails_leaves_the_result_and_says_it_was_not_checked(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    real = meshing.generate

    def only_the_chosen(*args, size: float = 1.0, **kwargs):
        if size != 1.0:
            raise SolveError("Gmsh could not mesh this part.")
        return real(*args, size=size, **kwargs)

    monkeypatch.setattr(meshing, "generate", only_the_chosen)
    result = solved(client(tmp_path), request([load("force", [0, 0, -50], FREE_END)]))
    check = result["convergence"]
    assert check["converged"] is None and check["change"] is None and len(check["levels"]) == 1
    assert "Gmsh could not mesh" in check["note"]
    assert any("convergence was not checked" in warning for warning in result["warnings"])


def test_convergence_needs_distinct_meshes_and_compares_them_with_the_finest() -> None:
    def level(elements: int, safety: float | None, stress: float = 10) -> MeshLevel:
        return MeshLevel(element_size_mm=1, elements=elements, max_von_mises_mpa=stress, min_safety_factor=safety,
                         held_edge_max_von_mises_mpa=None, held_edge_min_safety_factor=None)

    settled = readout.convergence([level(4000, 2.0), level(1000, 2.06), level(2000, 1.98)])
    assert settled.converged is True and settled.change == pytest.approx(0.03)
    assert [item.elements for item in settled.levels] == [1000, 2000, 4000]
    assert readout.convergence([level(1000, 2.4), level(2000, 2.2), level(4000, 2.0)]).converged is False
    # A material with no strength is judged on the stress.
    stressed = readout.convergence([level(1000, None, 8), level(2000, None, 9), level(4000, None, 10)])
    assert stressed.converged is False and stressed.change == pytest.approx(0.2)
    same = readout.convergence([level(1000, 2.0), level(1010, 2.0), level(1020, 2.0)])
    assert same.converged is None and "nearly the same size" in same.note


def test_the_held_edge_is_the_rim_of_the_held_surface_and_the_distance_follows_the_part() -> None:
    # A 6 x 4 rectangle as two six-node triangles: the diagonal between them is inside it.
    points = [(0, 0, 0), (6, 0, 0), (6, 4, 0), (0, 4, 0), (3, 0, 0), (6, 2, 0), (3, 2, 0), (3, 4, 0), (0, 2, 0), (3, 1, 2)]
    nodes = {i + 1: tuple(map(float, point)) for i, point in enumerate(points)}
    face = [(1, 2, 3, 5, 6, 7), (1, 3, 4, 7, 8, 9)]
    mesh = meshing.Mesh(nodes=nodes, tetrahedra=[], surfaces={1: face}, element_size_mm=4)
    segments = readout.held_edges(mesh, [face])
    assert len(segments) == 8
    apart = readout.distances(mesh, segments, distance=2, margin=3)
    assert [apart[node] for node in (1, 5, 7, 10)] == pytest.approx([0, 0, 2, math.sqrt(5)])
    bar = Geometry.model_validate(geometry("cantilever"))
    assert readout.read_distance(bar) == pytest.approx(1.5 * 20000 / 6400)


def test_distances_from_held_edges_agree_with_measuring_every_node() -> None:
    random = Random(7)
    point = lambda: (random.uniform(0, 40), random.uniform(0, 30), random.uniform(0, 12))
    nodes = {i: point() for i in range(2000)}
    mesh = meshing.Mesh(nodes=nodes, tetrahedra=[], surfaces={}, element_size_mm=2)
    # The rim of a 40 x 30 face, in short pieces, and one edge off on its own.
    rim = [(x, 0, 0) for x in range(0, 40, 2)] + [(40, y, 0) for y in range(0, 30, 2)]
    rim += [(x, 30, 0) for x in range(40, 0, -2)] + [(0, y, 0) for y in range(30, 0, -2)]
    segments = [*zip(rim, rim[1:] + rim[:1]), ((20, 15, 12), (22, 15, 12))]
    for distance, margin in ((3, 1.5), (8, 0.5), (0.7, 2)):
        found = readout.distances(mesh, segments, distance, margin)
        for node, at in nodes.items():
            exact = min(readout._to_segment(at, segment) for segment in segments)
            assert (found[node] < distance) == (exact < distance)
            if abs(exact - distance) <= margin:
                assert found[node] == pytest.approx(exact)


@needs_solvers
def test_calculix_runs_on_one_thread_whatever_the_environment_says(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # Several threads make some CalculiX builds return wrong stresses now and then.
    monkeypatch.setenv("OMP_NUM_THREADS", "8")
    monkeypatch.setenv("CCX_NPROC_RESULTS", "8")
    given: dict[str, str] = {}
    real = solving.run

    def watched(command, workdir, log, cancel, timeout_s, env=None):
        given.update({**os.environ, **(env or {})})
        return real(command, workdir, log, cancel, timeout_s, env)

    monkeypatch.setattr(solving, "run", watched)
    solved(client(tmp_path), request([load("force", [0, 0, -100], FREE_END)]))
    assert {given[name] for name in ("OMP_NUM_THREADS", "NUMBER_OF_CPUS", "CCX_NPROC_EQUATION_SOLVER", "CCX_NPROC_RESULTS", "CCX_NPROC_STIFFNESS")} == {"1"}


@needs_solvers
def test_finer_mesh_has_more_elements(tmp_path: Path) -> None:
    api = client(tmp_path)
    counts = [
        solved(api, request([load("force", [0, 0, -10], FREE_END)], mesh_density=density))["mesh"]["elements"]
        for density in ("coarse", "fine")
    ]
    assert counts[1] > 2 * counts[0]


@needs_solvers
def test_a_face_that_is_not_in_the_geometry_fails_the_run(tmp_path: Path) -> None:
    body = request([load("force", [0, 0, -10], FREE_END)])
    moved = next(face for face in body["geometry"]["faces"] if face["key"] == FREE_END)
    moved["center"] = [500, 500, 500]
    current = finish(client(tmp_path), body)
    assert current["state"] == "failed"
    assert "could not be told apart" in current["error"]["message"]


@needs_solvers
def test_unreadable_geometry_fails_with_the_log(tmp_path: Path) -> None:
    body = request([load("force", [0, 0, -10], FREE_END)])
    body["geometry"]["brep"] = "not a shape"
    current = finish(client(tmp_path), body)
    assert current["state"] == "failed" and current["result"] is None
    assert "Gmsh" in current["error"]["message"] and current["error"]["detail"]


def slow_first_launch(folder: Path, command: str) -> str:
    """Puts ``command`` in ``folder`` as an Intel build is on Apple Silicon: its first launch takes far longer than
    the version read waits, while Rosetta translates it, and every launch after it answers at once."""
    real = shutil.which(command)
    assert real, f"{command} is not on PATH"
    program = folder / command
    program.write_text(
        "#!/bin/sh\n"
        f"mkdir {shlex.quote(str(folder / (command + '.launched')))} 2>/dev/null && exec sleep 600\n"
        f'exec {shlex.quote(real)} "$@"\n'
    )
    program.chmod(0o755)
    return real


@needs_solvers
def test_a_solve_after_a_slow_first_launch_names_the_real_versions(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A version read cut off by a slow first launch is not kept, so a later solve names the real versions, never unknown."""
    folder = tmp_path / "bin"
    folder.mkdir()
    calculix = next(command for command in ("ccx", "calculix") if shutil.which(command))
    real = {"Gmsh": slow_first_launch(folder, "gmsh"), "CalculiX": slow_first_launch(folder, calculix)}
    monkeypatch.setenv("PATH", f"{folder}{os.pathsep}{os.environ['PATH']}")
    # Long enough for a launch that answers at once on a busy runner, short enough to keep the test quick.
    monkeypatch.setattr(tools, "VERSION_TIMEOUT_S", 3)
    api = client(tmp_path)

    first = api.get("/api/solver/status").json()
    assert [(tool["name"], tool["available"], tool["version"]) for tool in first["tools"]] == [
        ("Gmsh", True, None), ("CalculiX", True, None)
    ]

    result = solved(api, request([load("force", [0, 0, -10], FREE_END)]))
    named = {"Gmsh": result["mesher_version"], "CalculiX": result["solver_version"]}
    for name, version in named.items():
        said = subprocess.run([real[name], tools.VERSION_ARGUMENT[name]], capture_output=True, text=True, timeout=60, check=False)
        assert version in re.findall(r"\d+(?:\.\d+)+", said.stdout + said.stderr), (name, version)
    assert {tool["name"]: tool["version"] for tool in api.get("/api/solver/status").json()["tools"]} == named


# Without solvers


def test_missing_solvers_are_named_with_install_guidance(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("mechaflow_api.runners.shutil.which", lambda _: None)
    api = client(tmp_path)
    status = api.get("/api/solver/status").json()
    assert status["available"] is False
    assert [(tool["name"], tool["available"]) for tool in status["tools"]] == [("Gmsh", False), ("CalculiX", False)]
    assert all("install" in tool["install"] for tool in status["tools"])

    refused = api.post("/api/solver/runs", json=request([load("force", [0, 0, -10], FREE_END)]))
    assert refused.status_code == 503
    assert "Gmsh and CalculiX are not installed" in refused.json()["detail"]


@pytest.mark.parametrize(
    ("change", "message"),
    [
        (lambda body: body["loads"].__setitem__(0, load("force", [0, 0, -1], ROOT_END)), "held face"),
        (lambda body: body["loads"].__setitem__(0, load("force", [0, 0, 0], FREE_END)), "is zero"),
        (lambda body: body["loads"].__setitem__(0, load("gravity", [0, 0, -9.8], FREE_END)), "gravity acts"),
        (lambda body: body["loads"].__setitem__(0, load("force", [0, 0, -1], "extrude/gone")), "does not have"),
        (lambda body: body.__setitem__("fixtures", []), "at least 1"),
    ],
)
def test_requests_that_could_not_mean_anything_are_refused(tmp_path: Path, change, message: str) -> None:
    body = request([load("force", [0, 0, -10], FREE_END)])
    change(body)
    refused = client(tmp_path).post("/api/solver/runs", json=body)
    assert refused.status_code == 422 and message in refused.text


def test_every_catalog_material_can_be_analyzed() -> None:
    for material in DEFAULT_MATERIALS:
        assert material_for(material.id).elastic_modulus_mpa > 0
    with pytest.raises(SolveError):
        material_for("mat-unobtainium")


def test_face_loads_keep_their_resultant_and_moment() -> None:
    # A 6 x 4 rectangle in the XY plane, as two six-node triangles.
    corners = [(0, 0, 0), (6, 0, 0), (6, 4, 0), (0, 4, 0)]
    middles = [(3, 0, 0), (6, 2, 0), (3, 2, 0), (3, 4, 0), (0, 2, 0)]
    nodes = {i + 1: tuple(map(float, point)) for i, point in enumerate(corners + middles)}
    face = [(1, 2, 3, 5, 6, 7), (1, 3, 4, 7, 8, 9)]
    mesh = meshing.Mesh(nodes=nodes, tetrahedra=[], surfaces={1: face}, element_size_mm=4)

    spread = deck.force_on_face(mesh, face, [3, -6, 12])
    assert [sum(force[i] for force in spread.values()) for i in range(3)] == pytest.approx([3, -6, 12])
    for moment in ([100, 0, 0], [0, -50, 0], [0, 0, 7]):
        couple = deck.moment_on_face(mesh, face, moment)
        assert [sum(force[i] for force in couple.values()) for i in range(3)] == pytest.approx([0, 0, 0], abs=1e-9)
        total = [0.0, 0.0, 0.0]
        for node, force in couple.items():
            x, y, z = nodes[node]
            total[0] += y * force[2] - z * force[1]
            total[1] += z * force[0] - x * force[2]
            total[2] += x * force[1] - y * force[0]
        assert total == pytest.approx(moment, abs=1e-9)


def test_frd_values_that_run_together_are_read(tmp_path: Path) -> None:
    path = tmp_path / "study.frd"
    path.write_text(
        " -4  DISP        4    1\n -5  D1          1    2    1    0\n"
        " -1         1-1.00000E+00 2.00000E+00-3.00000E+00\n -3\n"
        " -4  ERROR       1    1\n -1         1 9.00000E+00\n -3\n",
        encoding="utf-8",
    )
    assert results.read_frd(path, {"DISP": 3}) == {"DISP": {1: [-1.0, 2.0, -3.0]}}
    with pytest.raises(SolveError, match="STRESS"):
        results.read_frd(path, {"STRESS": 6})
    assert results.von_mises([30, 0, 0, 0, 0, 0]) == pytest.approx(30)
    assert results.von_mises([0, 0, 0, 10, 0, 0]) == pytest.approx(10 * math.sqrt(3))


def test_a_running_solver_is_killed_on_cancel_and_on_timeout(tmp_path: Path) -> None:
    sleep = [sys.executable, "-c", "import time; time.sleep(30)"]
    cancel = Event()
    Timer(0.2, cancel.set).start()
    started = time.monotonic()
    with pytest.raises(Cancelled):
        run(sleep, tmp_path, tmp_path / "log", cancel, 60)
    assert time.monotonic() - started < 5
    with pytest.raises(SolveError, match="was stopped"):
        run(sleep, tmp_path, tmp_path / "log", Event(), 0.2)


def test_cancelling_a_job_ends_it_and_frees_the_queue(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def slow(_request, _workdir, cancel: Event, stage):
        stage("solving")
        cancel.wait(30)
        raise Cancelled

    monkeypatch.setattr("mechaflow_api.part_solver.jobs.solve", slow)
    jobs = SolveJobs(tmp_path, "/runs")
    first = SolveRequest.model_validate(request([load("force", [0, 0, -10], FREE_END)]))
    try:
        running = [jobs.start(first) for _ in range(4)]
        with pytest.raises(QueueFull):
            jobs.start(first)
        deadline = time.monotonic() + 5
        while jobs.get(running[0].id).state != "running" and time.monotonic() < deadline:
            time.sleep(0.01)
        assert jobs.get(running[0].id).stage == "solving"
        for item in running:
            assert jobs.cancel(item.id).state == "cancelled"
        assert jobs.start(first).state == "queued"
        assert jobs.get("solve-unknown") is None and jobs.file(running[0].id, "../secrets") is None
    finally:
        jobs.close()


def stand_in_solvers(folder: Path, monkeypatch: pytest.MonkeyPatch, body: str) -> dict[str, Path]:
    """Puts shell scripts named gmsh and ccx first on PATH. Each writes a line to its own file when launched,
    then runs ``body``. Answers the file of launches by tool name."""
    if sys.platform == "win32":
        pytest.skip("The stand-ins are shell scripts.")
    folder.mkdir()
    launches = {"Gmsh": folder / "gmsh.launches", "CalculiX": folder / "ccx.launches"}
    for command, log in zip(("gmsh", "ccx"), launches.values()):
        program = folder / command
        program.write_text(f"#!/bin/sh\necho launched >> {shlex.quote(str(log))}\n{body}\n")
        program.chmod(0o755)
    monkeypatch.setenv("PATH", f"{folder}{os.pathsep}{os.environ['PATH']}")
    return launches


def launched(log: Path) -> int:
    return len(log.read_text().splitlines())


def test_solvers_that_never_answer_are_asked_three_times_and_no_more(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Dec 30 review of the version read: a program that hangs on its version flag must not hold every status
    read and solve for the whole timeout."""
    # Not exec: a wrapper script whose child hangs, as a packaged launcher's would.
    launches = stand_in_solvers(tmp_path / "bin", monkeypatch, "sleep 600")
    # Long enough for each stand-in to record its launch on a busy runner before it is stopped.
    monkeypatch.setattr(tools, "VERSION_TIMEOUT_S", 2)
    api = client(tmp_path)

    for _ in range(5):
        status = api.get("/api/solver/status").json()
        assert [(tool["name"], tool["available"], tool["version"]) for tool in status["tools"]] == [
            ("Gmsh", True, None), ("CalculiX", True, None)
        ]
    assert {name: tool.version for name, tool in solving.require_tools().items()} == {"Gmsh": None, "CalculiX": None}
    assert {name: launched(log) for name, log in launches.items()} == {"Gmsh": 3, "CalculiX": 3}


def test_solvers_that_answer_on_the_second_try_are_named_and_not_asked_again(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Dec 30 review of the version read: the try after a slow first launch is kept."""
    answer = 'mkdir "$0.held" 2>/dev/null && exec sleep 600\necho "stand-in version 7.8.9"'
    launches = stand_in_solvers(tmp_path / "bin", monkeypatch, answer)
    # Long enough for a stand-in that answers at once on a busy runner, short enough to keep the test quick.
    monkeypatch.setattr(tools, "VERSION_TIMEOUT_S", 3)
    api = client(tmp_path)

    def versions() -> dict[str, str | None]:
        return {tool["name"]: tool["version"] for tool in api.get("/api/solver/status").json()["tools"]}

    assert versions() == {"Gmsh": None, "CalculiX": None}
    assert versions() == {"Gmsh": "7.8.9", "CalculiX": "7.8.9"}
    assert versions() == {"Gmsh": "7.8.9", "CalculiX": "7.8.9"}
    assert {name: launched(log) for name, log in launches.items()} == {"Gmsh": 2, "CalculiX": 2}


def test_the_version_is_read_from_the_tool_itself() -> None:
    assert tools.VERSION_ARGUMENT == {"Gmsh": "--version", "CalculiX": "-v"}
    if have_solvers:
        for tool in tools.solver_status().tools:
            assert tool.version and tool.version[0].isdigit()
