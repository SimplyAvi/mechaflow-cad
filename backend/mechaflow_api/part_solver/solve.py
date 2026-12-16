"""One solve from request to result, in a directory of its own."""

from __future__ import annotations

import math
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from threading import Event

from ..catalog import DEFAULT_MATERIALS
from . import deck, layers, mesh as meshing, readout, results, support
from .models import Convergence, HeldEdge, MaterialUsed, MeshUsed, PrintLayers, SolveRequest, SolveResult, Summary, Surface
from .process import Cancelled, SolveError, run, tail
from .tools import solver_status

CCX_TIMEOUT_S = 600
# One thread. With several, Ubuntu's CalculiX 2.21 returns wrong displacements and
# stresses in a few runs out of a hundred, with no error. Each of these overrides
# the others, so all are set, over whatever the service's environment says.
CCX_THREADS = dict.fromkeys(
    ("OMP_NUM_THREADS", "NUMBER_OF_CPUS", "CCX_NPROC_EQUATION_SOLVER", "CCX_NPROC_RESULTS", "CCX_NPROC_STIFFNESS"), "1"
)
DECK_NAME = "study"
# The mesh is checked against two coarser ones, with elements this much larger.
CHECK_SIZES = (1.6, 1.25)


def material_for(material_id: str, printing: PrintLayers | None = None) -> MaterialUsed:
    """The catalog's values, which are what the result is computed with."""
    material = next((item for item in DEFAULT_MATERIALS if item.id == material_id), None)
    if material is None:
        raise SolveError(f"No material properties are recorded for {material_id!r}.")
    values = material.properties
    if not values.elastic_modulus_gpa or values.poisson_ratio is None or not values.density_kg_m3:
        raise SolveError(f"{material.name} lacks the stiffness, Poisson ratio or density an analysis needs.")
    return MaterialUsed(
        id=material.id,
        name=material.name,
        elastic_modulus_mpa=values.elastic_modulus_gpa * 1000,
        poisson_ratio=values.poisson_ratio,
        density_kg_m3=values.density_kg_m3,
        yield_strength_mpa=values.yield_strength_mpa,
        confidence=material.confidence.value,
        notes=list(material.notes),
        layers=layers.layered(material.id, material.name, values, printing) if printing else None,
    )


def require_tools():
    status = solver_status()
    missing = [tool for tool in status.tools if not tool.available]
    if missing:
        names = " and ".join(tool.name for tool in missing)
        raise SolveError(f"{names} {'is' if len(missing) == 1 else 'are'} not installed.", "\n".join(tool.install for tool in missing))
    return {tool.name: tool for tool in status.tools}


@dataclass
class _Solved:
    mesh: meshing.Mesh
    faces: dict[str, list[tuple[int, ...]]]
    nodal: dict[int, list[float]]
    gravity: list[float]
    displacement: dict[int, list[float]]
    stress: dict[int, list[float]]
    readout: readout.Readout


def _solve_mesh(
    request: SolveRequest, material: MaterialUsed, tools: dict, workdir: Path, cancel: Event,
    stage: Callable[[str], None], size: float = 1.0,
) -> _Solved:
    """Mesh the part with elements ``size`` times the chosen density's, and solve it."""
    held_keys = {fixture.face_key for fixture in request.fixtures}
    wanted = held_keys | {load.face_key for load in request.loads if load.face_key}

    mesh, faces, completed = None, None, False
    # Curved mid-side nodes follow the surface best, but on tight curvature an element can
    # turn inside out. Straight edges always solve, so that is the second try.
    for straight in (False, True):
        stage("meshing")
        mesh = meshing.generate(tools["Gmsh"].path, request.geometry, request.mesh_density, workdir, cancel, straight_edges=straight, size=size)
        faces = meshing.match_faces(mesh, request.geometry, wanted)
        nodal, gravity = deck.apply_loads(mesh, faces, request.loads)
        (workdir / f"{DECK_NAME}.inp").write_text(
            deck.write(mesh, material, [faces[key] for key in sorted(held_keys)], nodal, gravity), encoding="utf-8"
        )
        stage("solving")
        log = workdir / "ccx.log"
        code = run([tools["CalculiX"].path, DECK_NAME], workdir, log, cancel, CCX_TIMEOUT_S, env=CCX_THREADS)
        output = tail(log)
        completed = code == 0 and "*ERROR" not in output and (workdir / f"{DECK_NAME}.frd").is_file()
        if completed or "jacobian" not in output.lower():
            break
    if not completed:
        raise SolveError("CalculiX could not solve this model.", tail(workdir / "ccx.log"))

    fields = results.read_frd(workdir / f"{DECK_NAME}.frd", {"DISP": 3, "STRESS": 6})
    displacement, stress = fields["DISP"], fields["STRESS"]
    if any(node not in stress or node not in displacement for node in mesh.nodes):
        raise SolveError("CalculiX returned results for only part of the mesh.", tail(workdir / "ccx.log"))
    if not all(math.isfinite(value) for node in mesh.nodes for value in (*stress[node], *displacement[node])):
        raise SolveError("CalculiX returned values that are not numbers.", tail(workdir / "ccx.log"))
    held = [faces[key] for key in sorted(held_keys)]
    figures = readout.read(mesh, stress, material, held, readout.read_distance(request.geometry))
    return _Solved(mesh, faces, nodal, gravity, displacement, stress, figures)


def _check_convergence(
    request: SolveRequest, material: MaterialUsed, tools: dict, workdir: Path, cancel: Event,
    stage: Callable[[str], None], finest: _Solved,
) -> Convergence:
    """Solve on coarser meshes too and compare. A coarse mesh that cannot be solved
    leaves the result unchecked; it does not take the result away."""
    stage("checking")
    levels = [readout.level(finest.mesh, finest.readout)]
    for index, size in enumerate(CHECK_SIZES):
        directory = workdir / f"check-{index + 1}"
        directory.mkdir()
        try:
            coarser = _solve_mesh(request, material, tools, directory, cancel, lambda _: None, size)
        except Cancelled:
            raise
        except SolveError as error:
            return readout.convergence(levels, f"A coarser mesh could not be solved, so this was not checked. {error.message}")
        levels.append(readout.level(coarser.mesh, coarser.readout))
    return readout.convergence(levels)


def solve(request: SolveRequest, workdir: Path, cancel: Event, stage: Callable[[str], None]) -> SolveResult:
    started = time.monotonic()
    tools = require_tools()
    material = material_for(request.material_id, request.printing)
    finest = _solve_mesh(request, material, tools, workdir, cancel, stage)
    convergence = _check_convergence(request, material, tools, workdir, cancel, stage, finest)

    stage("reading")
    mesh, displacement, figures = finest.mesh, finest.displacement, finest.readout
    nodal, gravity = finest.nodal, finest.gravity
    held = meshing.face_normals(mesh, [finest.faces[fixture.face_key] for fixture in request.fixtures]) if material.layers else {}
    vm = {node: results.von_mises(finest.stress[node]) for node in mesh.nodes}
    moved = {node: math.hypot(*displacement[node]) for node in mesh.nodes}
    checked = {node: layers.safety(finest.stress[node], vm[node], material, held.get(node, ())) for node in mesh.nodes}
    factors = None if None in checked.values() else {node: factor for node, (factor, _) in checked.items()}

    worst_move = max(moved, key=moved.get)
    away, edge, distance = figures.away, figures.held_edge, figures.distance_mm
    safety = away.safety

    low, high = request.geometry.bounds
    warnings = []
    if safety is not None and safety < 1:
        warnings.append(
            "The stress is above the assumed strength of the printed material, so expect the real part to crack or give way there."
            if material.layers else "The stress is above yield. This linear analysis does not model yielding, so the real part deforms more."
        )
    if distance is not None:
        warnings.append(
            "Nearer the edges of held faces than the figures are read, holding a face perfectly still makes the computed stress "
            "rise without limit as the mesh is refined, so the figures above leave it out. A real bolt, clamp or glued "
            "joint there needs its own check."
        )
    elif edge is not None:
        warnings.append(
            "This part is too small beside its held faces to read the stress away from their edges, so these figures "
            "include the peak there, which rises as the mesh is refined."
        )
    if convergence.converged is False:
        warnings.append(
            f"The figure has not settled: it differs by {convergence.change:.0%} between meshes. Do not rely on it. Solve with a finer mesh; "
            "if it keeps moving, the part has a sharp inside corner or point where the stress has no finite value."
        )
    elif convergence.converged is None:
        warnings.append(f"Mesh convergence was not checked. {convergence.note}")
    if material.layers:
        infill = material.layers.infill_percent
        if infill is not None and infill < 100:
            warnings.append(f"Solved as solid material. At {infill:g}% infill the real part is weaker and less stiff, so it moves and is stressed more than shown.")
        warnings.append(f"The stiffness and strength across layers are assumed typical values for {material.layers.process} printing, not test data.")
    if moved[worst_move] > 0.05 * math.dist(low, high):
        warnings.append("The deflection is large for this part. A linear analysis is unreliable at this size of movement.")

    return SolveResult(
        analysis="Linear static",
        subject=request.subject,
        solver="CalculiX",
        solver_version=tools["CalculiX"].version or "unknown",
        mesher="Gmsh",
        mesher_version=tools["Gmsh"].version or "unknown",
        material=material,
        mesh=MeshUsed(
            density=request.mesh_density,
            element_size_mm=round(mesh.element_size_mm, 4),
            element_type="10-node tetrahedron (C3D10)",
            nodes=len(mesh.nodes),
            elements=len(mesh.tetrahedra),
        ),
        fixtures=request.fixtures,
        loads=request.loads,
        summary=Summary(
            max_von_mises_mpa=away.max_von_mises,
            max_von_mises_at=list(away.max_von_mises_at),
            max_displacement_mm=moved[worst_move],
            max_displacement_at=list(mesh.nodes[worst_move]),
            min_safety_factor=safety,
            safety_across_layers=safety is not None and away.safety_across_layers,
            min_safety_factor_at=list(away.safety_at) if safety is not None else None,
            read_distance_mm=distance,
            held_edge=None if edge is None or distance is None else HeldEdge(
                max_von_mises_mpa=edge.max_von_mises,
                max_von_mises_at=list(edge.max_von_mises_at),
                min_safety_factor=edge.safety,
                safety_across_layers=edge.safety_across_layers,
            ),
            held_face=None if distance is None else support.estimate(
                mesh, [finest.faces[key] for key in sorted({fixture.face_key for fixture in request.fixtures})],
                nodal, gravity, material.density_kg_m3, distance,
            ),
        ),
        convergence=convergence,
        applied_force_n=deck.applied_force(mesh, nodal, gravity, material.density_kg_m3),
        reaction_force_n=results.read_total_reaction(workdir / f"{DECK_NAME}.dat"),
        warnings=warnings,
        surface=_surface(mesh, displacement, vm, factors, figures.near if distance is not None else frozenset()),
        solved_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        duration_s=round(time.monotonic() - started, 2),
    )


def _surface(mesh: meshing.Mesh, displacement: dict[int, list[float]], vm: dict[int, float], factors: dict[int, float] | None, near: frozenset[int]) -> Surface:
    index: dict[int, int] = {}
    triangles: list[int] = []
    for face in mesh.surfaces.values():
        for triangle in face:
            for corners in meshing.subtriangles(triangle):
                triangles.extend(index.setdefault(node, len(index)) for node in corners)
    ordered = list(index)
    return Surface(
        positions=[round(value, 5) for node in ordered for value in mesh.nodes[node]],
        triangles=triangles,
        displacements=[float(f"{value:.5g}") for node in ordered for value in displacement[node]],
        von_mises=[float(f"{vm[node]:.5g}") for node in ordered],
        safety_factor=None if factors is None else [float(f"{factors[node]:.5g}") for node in ordered],
        near_held_edge=[int(node in near) for node in ordered],
    )
