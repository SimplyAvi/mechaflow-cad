"""The CalculiX input for one linear static step, in mm, N, MPa and tonnes."""

from __future__ import annotations

import math

from .layers import elastic_lines, layer_axes
from .mesh import Mesh, subtriangles, triangle_area
from .models import Load, MaterialUsed

Vector = list[float]


def _cross(a: Vector, b: Vector) -> Vector:
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def _solve3(matrix: list[Vector], right: Vector) -> Vector:
    def determinant(m: list[Vector]) -> float:
        return sum(m[0][i] * (m[1][(i + 1) % 3] * m[2][(i + 2) % 3] - m[1][(i + 2) % 3] * m[2][(i + 1) % 3]) for i in range(3))

    whole = determinant(matrix)
    return [determinant([[right[r] if c == column else matrix[r][c] for c in range(3)] for r in range(3)]) / whole for column in range(3)]


def face_weights(mesh: Mesh, triangles: list[tuple[int, ...]]) -> dict[int, float]:
    """The area each node of a face stands for under an even traction. On a six-node
    triangle that is a third at each mid-side node and none at the corners."""
    weights: dict[int, float] = {}
    for triangle in triangles:
        area = sum(triangle_area(*(mesh.nodes[n] for n in corners)) for corners in subtriangles(triangle))
        for node in triangle[3:]:
            weights[node] = weights.get(node, 0.0) + area / 3
    return weights


def force_on_face(mesh: Mesh, triangles: list[tuple[int, ...]], force: Vector) -> dict[int, Vector]:
    weights = face_weights(mesh, triangles)
    total = sum(weights.values())
    return {node: [component * weight / total for component in force] for node, weight in weights.items()}


def moment_on_face(mesh: Mesh, triangles: list[tuple[int, ...]], moment_nmm: Vector) -> dict[int, Vector]:
    """A pure couple: nodal forces that add to no force and exactly to the moment,
    growing with the distance from the face's centre as a rigid twist would."""
    weights = face_weights(mesh, triangles)
    total = sum(weights.values())
    centre = [sum(mesh.nodes[n][i] * w for n, w in weights.items()) / total for i in range(3)]
    arms = {node: [mesh.nodes[node][i] - centre[i] for i in range(3)] for node in weights}
    inertia = [[0.0] * 3 for _ in range(3)]
    for node, weight in weights.items():
        r = arms[node]
        square = sum(value * value for value in r)
        for i in range(3):
            for j in range(3):
                inertia[i][j] += weight * ((square if i == j else 0.0) - r[i] * r[j])
    twist = _solve3(inertia, moment_nmm)
    return {node: [value * weights[node] for value in _cross(twist, arms[node])] for node in weights}


def mesh_volume(mesh: Mesh) -> float:
    total = 0.0
    for element in mesh.tetrahedra:
        a, b, c, d = (mesh.nodes[n] for n in element[:4])
        u, v, w = ([p[i] - a[i] for i in range(3)] for p in (b, c, d))
        total += abs(sum(u[i] * _cross(v, w)[i] for i in range(3))) / 6
    return total


def apply_loads(mesh: Mesh, faces: dict[str, list[tuple[int, ...]]], loads: list[Load]) -> tuple[dict[int, Vector], Vector]:
    """Nodal forces in newtons, summed over the loads, and gravity in mm/s².
    CalculiX replaces rather than adds repeated loads on a node, so they are added here."""
    nodal: dict[int, Vector] = {}
    gravity = [0.0, 0.0, 0.0]
    for load in loads:
        if load.kind == "gravity":
            gravity = [total + value * 1000 for total, value in zip(gravity, load.vector)]
            continue
        triangles = faces[load.face_key]
        shares = (force_on_face(mesh, triangles, load.vector) if load.kind == "force"
                  else moment_on_face(mesh, triangles, [value * 1000 for value in load.vector]))
        for node, force in shares.items():
            nodal[node] = [total + value for total, value in zip(nodal.get(node, [0.0, 0.0, 0.0]), force)]
    return nodal, gravity


def applied_force(mesh: Mesh, nodal: dict[int, Vector], gravity: Vector, density_kg_m3: float) -> Vector:
    mass_tonnes = mesh_volume(mesh) * density_kg_m3 * 1e-12
    return [sum(force[i] for force in nodal.values()) + mass_tonnes * gravity[i] for i in range(3)]


def _id_lines(numbers: list[int]) -> list[str]:
    return [",".join(str(n) for n in numbers[i:i + 12]) for i in range(0, len(numbers), 12)]


def write(mesh: Mesh, material: MaterialUsed, held: list[list[tuple[int, ...]]], nodal: dict[int, Vector], gravity: Vector) -> str:
    """Only numbers reach the deck: no name a person typed can change what CalculiX does."""
    lines = ["*HEADING", "MechaFlow CAD part study: linear static", "*NODE, NSET=NALL"]
    lines += [f"{number},{x:.10g},{y:.10g},{z:.10g}" for number, (x, y, z) in sorted(mesh.nodes.items())]
    lines.append("*ELEMENT, TYPE=C3D10, ELSET=EALL")
    for number, element in enumerate(mesh.tetrahedra, start=1):
        lines.append(f"{number},{','.join(str(n) for n in element[:9])},")
        lines.append(str(element[9]))
    fixed = sorted({node for triangles in held for triangle in triangles for node in triangle})
    lines += ["*NSET, NSET=NFIX", *_id_lines(fixed)]
    section = "*SOLID SECTION, ELSET=EALL, MATERIAL=PART"
    if material.layers:
        first, second = layer_axes(material.layers.build_direction)
        lines += ["*ORIENTATION, NAME=LAYERS, SYSTEM=RECTANGULAR", ",".join(f"{value:.10g}" for value in [*first, *second])]
        elastic = elastic_lines(material)
        section += ", ORIENTATION=LAYERS"
    else:
        elastic = ["*ELASTIC", f"{material.elastic_modulus_mpa:.10g},{material.poisson_ratio:.10g}"]
    lines += [
        "*MATERIAL, NAME=PART", *elastic,
        "*DENSITY", f"{material.density_kg_m3 * 1e-12:.10g}",
        section,
        "*BOUNDARY", "NFIX,1,3",
        "*STEP", "*STATIC",
    ]
    cload = [f"{node},{axis + 1},{value:.10g}" for node, force in sorted(nodal.items()) for axis, value in enumerate(force) if value != 0]
    if cload:
        lines += ["*CLOAD", *cload]
    magnitude = math.hypot(*gravity)
    if magnitude:
        direction = ",".join(f"{value / magnitude:.10g}" for value in gravity)
        lines += ["*DLOAD", f"EALL,GRAV,{magnitude:.10g},{direction}"]
    lines += [
        "*NODE PRINT, NSET=NFIX, TOTALS=ONLY", "RF",
        "*NODE FILE", "U",
        "*EL FILE", "S",
        "*END STEP", "",
    ]
    return "\n".join(lines)
