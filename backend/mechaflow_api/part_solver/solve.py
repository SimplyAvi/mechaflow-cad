"""One solve from request to result, in a directory of its own."""

from __future__ import annotations

import math
import time
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from threading import Event

from ..catalog import DEFAULT_MATERIALS
from . import deck, layers, mesh as meshing, results
from .models import MaterialUsed, MeshUsed, PrintLayers, SolveRequest, SolveResult, Summary, Surface
from .process import SolveError, run, tail
from .tools import solver_status

CCX_TIMEOUT_S = 600
# One thread. With several, Ubuntu's CalculiX 2.21 returns wrong displacements and
# stresses in a few runs out of a hundred, with no error. Each of these overrides
# the others, so all are set, over whatever the service's environment says.
CCX_THREADS = dict.fromkeys(
    ("OMP_NUM_THREADS", "NUMBER_OF_CPUS", "CCX_NPROC_EQUATION_SOLVER", "CCX_NPROC_RESULTS", "CCX_NPROC_STIFFNESS"), "1"
)
DECK_NAME = "study"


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


def solve(request: SolveRequest, workdir: Path, cancel: Event, stage: Callable[[str], None]) -> SolveResult:
    started = time.monotonic()
    tools = require_tools()
    material = material_for(request.material_id, request.printing)
    held_keys = {fixture.face_key for fixture in request.fixtures}
    wanted = held_keys | {load.face_key for load in request.loads if load.face_key}

    mesh, faces, completed = None, None, False
    # Curved mid-side nodes follow the surface best, but on tight curvature an element can
    # turn inside out. Straight edges always solve, so that is the second try.
    for straight in (False, True):
        stage("meshing")
        mesh = meshing.generate(tools["Gmsh"].path, request.geometry, request.mesh_density, workdir, cancel, straight_edges=straight)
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

    stage("reading")
    fields = results.read_frd(workdir / f"{DECK_NAME}.frd", {"DISP": 3, "STRESS": 6})
    displacement, stress = fields["DISP"], fields["STRESS"]
    vm = {node: results.von_mises(stress[node]) for node in mesh.nodes if node in stress}
    moved = {node: math.hypot(*displacement[node]) for node in mesh.nodes if node in displacement}
    if len(vm) != len(mesh.nodes) or len(moved) != len(mesh.nodes):
        raise SolveError("CalculiX returned results for only part of the mesh.", tail(workdir / "ccx.log"))
    if not all(math.isfinite(value) for value in (*vm.values(), *moved.values())):
        raise SolveError("CalculiX returned values that are not numbers.", tail(workdir / "ccx.log"))

    worst_stress = max(vm, key=vm.get)
    worst_move = max(moved, key=moved.get)
    peak = vm[worst_stress]
    held = meshing.face_normals(mesh, [faces[key] for key in held_keys]) if material.layers else {}
    checked = {node: layers.safety(stress[node], vm[node], material, held.get(node, ())) for node in mesh.nodes}
    factors = None if None in checked.values() else {node: factor for node, (factor, _) in checked.items()}
    weakest = min(factors, key=factors.get) if factors else None
    safety = factors[weakest] if factors and factors[weakest] < layers.SAFETY_CAP else None

    low, high = request.geometry.bounds
    warnings = []
    if safety is not None and safety < 1:
        warnings.append(
            "The stress is above the assumed strength of the printed material, so expect the real part to crack or give way there."
            if material.layers else "Peak stress is above yield. This linear analysis does not model yielding, so the real part deforms more."
        )
    if material.layers:
        infill = material.layers.infill_percent
        if infill is not None and infill < 100:
            warnings.append(f"Solved as solid material. At {infill:g}% infill the real part is weaker and less stiff, so it moves and is stressed more than shown.")
        if safety is not None and checked[weakest][1] and weakest in held:
            warnings.append(
                "The lowest safety factor is on a held face. Holding it perfectly still raises the stress there, "
                "and a finer mesh raises it further, so a real mounting usually does better than this figure."
            )
        warnings.append(f"The stiffness and strength across layers are assumed typical values for {material.layers.process} printing, not test data.")
    if moved[worst_move] > 0.05 * math.dist(low, high):
        warnings.append("The deflection is large for this part. A linear analysis is unreliable at this size of movement.")
    warnings.append("Stress at sharp inside corners and at the edges of held faces can keep rising as the mesh is refined. Solve again with a finer mesh to check.")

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
            max_von_mises_mpa=peak,
            max_von_mises_at=list(mesh.nodes[worst_stress]),
            max_displacement_mm=moved[worst_move],
            max_displacement_at=list(mesh.nodes[worst_move]),
            min_safety_factor=safety,
            safety_across_layers=safety is not None and checked[weakest][1],
        ),
        applied_force_n=deck.applied_force(mesh, nodal, gravity, material.density_kg_m3),
        reaction_force_n=results.read_total_reaction(workdir / f"{DECK_NAME}.dat"),
        warnings=warnings,
        surface=_surface(mesh, displacement, vm, factors),
        solved_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        duration_s=round(time.monotonic() - started, 2),
    )


def _surface(mesh: meshing.Mesh, displacement: dict[int, list[float]], vm: dict[int, float], factors: dict[int, float] | None) -> Surface:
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
    )
