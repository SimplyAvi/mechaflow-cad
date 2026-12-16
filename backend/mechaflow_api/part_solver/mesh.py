"""Meshing a part's BREP with Gmsh and finding the study's named faces in the mesh."""

from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path
from threading import Event

from .models import Density, Geometry, GeometryFace
from .process import SolveError, run, tail

Point = tuple[float, float, float]

GMSH_TIMEOUT_S = 180
MAX_ELEMENTS = 400_000
_TRIANGLE_6, _TETRAHEDRON_10 = 9, 11
_SIZE_FACTOR: dict[str, float] = {"coarse": 1.7, "medium": 1.0, "fine": 0.65}
# The most elements the default sizing aims for, so a thin plate does not explode.
_TARGET_ELEMENTS: dict[str, int] = {"coarse": 20_000, "medium": 60_000, "fine": 180_000}


@dataclass
class Mesh:
    nodes: dict[int, Point]
    # CalculiX C3D10 node order.
    tetrahedra: list[tuple[int, ...]]
    # Six-node triangles of each face of the CAD solid, by Gmsh's surface number.
    surfaces: dict[int, list[tuple[int, ...]]]
    element_size_mm: float


def element_size(geometry: Geometry, density: Density) -> float:
    """Small against the part and its wall thickness, within an element budget."""
    low, high = geometry.bounds
    diagonal = math.dist(low, high)
    # Twice volume over area is the thickness of a plate, and about the size of a chunky part.
    thickness = 2 * geometry.volume_mm3 / geometry.area_mm2
    wanted = min(diagonal / 25, thickness / 2) * _SIZE_FACTOR[density]
    budget = (8.5 * geometry.volume_mm3 / _TARGET_ELEMENTS[density]) ** (1 / 3)
    return max(wanted, budget)


def generate(gmsh: str, geometry: Geometry, density: Density, workdir: Path, cancel: Event, straight_edges: bool = False, size: float = 1.0) -> Mesh:
    """Second-order tetrahedra. ``straight_edges`` keeps mid-side nodes off curved faces,
    for geometry whose curved elements come out inverted. ``size`` scales the density's
    elements, curves included."""
    scale, size = size, size * element_size(geometry, density)
    (workdir / "part.brep").write_text(geometry.brep, encoding="utf-8")
    mesh_file, log = workdir / "mesh.msh", workdir / "gmsh.log"
    mesh_file.unlink(missing_ok=True)
    command = [
        gmsh, "part.brep", "-3", "-order", "2", "-format", "msh22", "-save_all",
        "-clmin", f"{size / 6:.6g}", "-clmax", f"{size:.6g}",
        "-setnumber", "Mesh.MeshSizeFromCurvature", f"{16 / scale:.6g}",
        "-setnumber", "Mesh.SecondOrderLinear", "1" if straight_edges else "0",
        "-setnumber", "Mesh.HighOrderOptimize", "0" if straight_edges else "2",
        "-o", mesh_file.name,
    ]
    code = run(command, workdir, log, cancel, GMSH_TIMEOUT_S)
    if code != 0 or not mesh_file.is_file():
        raise SolveError("Gmsh could not mesh this part.", tail(log))
    mesh = read_msh(mesh_file, size)
    if not mesh.tetrahedra:
        raise SolveError("Gmsh produced no solid elements. The part may be too thin or have faces it cannot mesh.", tail(log))
    if len(mesh.tetrahedra) > MAX_ELEMENTS:
        raise SolveError(f"The mesh has {len(mesh.tetrahedra):,} elements, more than {MAX_ELEMENTS:,}. Choose a coarser mesh.")
    return mesh


def read_msh(path: Path, size: float = 0.0) -> Mesh:
    """Gmsh's ASCII 2.2 format."""
    nodes: dict[int, Point] = {}
    tetrahedra: list[tuple[int, ...]] = []
    surfaces: dict[int, list[tuple[int, ...]]] = {}
    with path.open(encoding="utf-8") as lines:
        for line in lines:
            if line.startswith("$Nodes"):
                for _ in range(int(next(lines))):
                    number, x, y, z = next(lines).split()
                    nodes[int(number)] = (float(x), float(y), float(z))
            elif line.startswith("$Elements"):
                for _ in range(int(next(lines))):
                    values = [int(value) for value in next(lines).split()]
                    kind, tag_count = values[1], values[2]
                    element = values[3 + tag_count:]
                    if kind == _TETRAHEDRON_10:
                        # Gmsh lists the last two mid-side nodes the other way round from CalculiX.
                        element[8], element[9] = element[9], element[8]
                        tetrahedra.append(tuple(element))
                    elif kind == _TRIANGLE_6:
                        surfaces.setdefault(values[3 + 1], []).append(tuple(element))
    used = {node for element in tetrahedra for node in element}
    return Mesh(
        nodes={number: point for number, point in nodes.items() if number in used},
        tetrahedra=tetrahedra,
        surfaces={tag: kept for tag, triangles in surfaces.items() if (kept := [t for t in triangles if used.issuperset(t)])},
        element_size_mm=size,
    )


def subtriangles(triangle: tuple[int, ...]) -> tuple[tuple[int, int, int], ...]:
    """A six-node triangle as four flat ones, keeping its orientation."""
    a, b, c, ab, bc, ca = triangle
    return (a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)


def triangle_area(a: Point, b: Point, c: Point) -> float:
    u = [b[i] - a[i] for i in range(3)]
    v = [c[i] - a[i] for i in range(3)]
    return math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2


def measure(mesh: Mesh, triangles: list[tuple[int, ...]]) -> tuple[float, Point]:
    """Area and centroid of a meshed face."""
    area, centre = 0.0, [0.0, 0.0, 0.0]
    for triangle in triangles:
        for corners in subtriangles(triangle):
            a, b, c = (mesh.nodes[number] for number in corners)
            piece = triangle_area(a, b, c)
            area += piece
            for i in range(3):
                centre[i] += piece * (a[i] + b[i] + c[i]) / 3
    return area, tuple(value / area for value in centre) if area else (0.0, 0.0, 0.0)


def face_normals(mesh: Mesh, faces: list[list[tuple[int, ...]]]) -> dict[int, list[list[float]]]:
    """For every node of these faces, the unit normals of the triangles it is on."""
    normals: dict[int, list[list[float]]] = {}
    for triangle in (triangle for face in faces for triangle in face):
        a, b, c = (mesh.nodes[number] for number in triangle[:3])
        u = [b[i] - a[i] for i in range(3)]
        v = [c[i] - a[i] for i in range(3)]
        cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
        length = math.hypot(*cross)
        if length:
            unit = [value / length for value in cross]
            for node in triangle:
                normals.setdefault(node, []).append(unit)
    return normals


def match_faces(mesh: Mesh, geometry: Geometry, keys: set[str]) -> dict[str, list[tuple[int, ...]]]:
    """The triangles of each named face. Gmsh numbers faces its own way, so each is
    recognised by where it is and how large it is."""
    low, high = geometry.bounds
    reach = max(0.02 * math.dist(low, high), mesh.element_size_mm)
    measured = {tag: measure(mesh, triangles) for tag, triangles in mesh.surfaces.items()}
    wanted: list[GeometryFace] = [face for face in geometry.faces if face.key in keys]
    found: dict[str, list[tuple[int, ...]]] = {}
    taken: set[int] = set()
    for face in wanted:
        scores = []
        for tag, (area, centre) in measured.items():
            offset, difference = math.dist(centre, face.center), abs(area - face.area_mm2) / face.area_mm2
            if offset <= reach and difference <= 0.12:
                scores.append((offset / reach + difference, tag))
        if not scores or min(scores)[1] in taken:
            raise SolveError(f"The face {face.key} could not be told apart in the mesh. Try a finer mesh.")
        tag = min(scores)[1]
        taken.add(tag)
        found[face.key] = mesh.surfaces[tag]
    return found
