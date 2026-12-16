"""Which of CalculiX's stresses can be trusted as a figure, and whether it has settled.

Holding a face perfectly still makes the stress at the edges of that face rise
without limit as the mesh is refined. So the reported figures are read a set
distance from those edges, a distance that follows from the part and not from the
mesh, and what is nearer is reported apart. The values are CalculiX's nodal
stresses, taken linearly between two nodes where the distance falls between them.
"""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Iterator
from dataclasses import dataclass

from . import layers, results
from .mesh import Mesh, Point, face_normals
from .models import Convergence, Geometry, MaterialUsed, MeshLevel

# Read this many wall thicknesses from a held edge. Nearer than about half a
# thickness the figure still wanders with the mesh.
READ_AT_THICKNESSES = 0.75
# How far apart the figure may be between meshes and still count as settled.
CONVERGENCE_LIMIT = 0.05
# Meshes closer in size than this say nothing about each other.
_DISTINCT_ELEMENTS = 1.15
# The six edges of a ten-node tetrahedron: two corners and the node between them.
_EDGES = ((0, 1, 4), (1, 2, 5), (2, 0, 6), (0, 3, 7), (1, 3, 8), (2, 3, 9))

Segment = tuple[Point, Point]


def read_distance(geometry: Geometry) -> float:
    """Twice volume over area is the thickness of a plate, and about the size of a chunky part."""
    return READ_AT_THICKNESSES * 2 * geometry.volume_mm3 / geometry.area_mm2


def held_edges(mesh: Mesh, faces: list[list[tuple[int, ...]]]) -> list[Segment]:
    """Where the held surface ends: the sides only one held triangle has. A side
    between two held faces is inside the held surface, not at its edge."""
    sides: dict[frozenset[int], list[int]] = defaultdict(list)
    for triangle in (triangle for face in faces for triangle in face):
        a, b, c, ab, bc, ca = triangle
        for start, middle, end in ((a, ab, b), (b, bc, c), (c, ca, a)):
            sides[frozenset((start, end))].append(middle)
    segments = []
    for ends, middles in sides.items():
        if len(middles) == 1:
            start, end = (mesh.nodes[node] for node in ends)
            middle = mesh.nodes[middles[0]]
            segments += [(start, middle), (middle, end)]
    return segments


def _to_segment(point: Point, segment: Segment) -> float:
    start, end = segment
    along = [end[i] - start[i] for i in range(3)]
    offset = [point[i] - start[i] for i in range(3)]
    square = sum(value * value for value in along)
    t = max(0.0, min(1.0, sum(a * b for a, b in zip(offset, along)) / square)) if square else 0.0
    return math.dist(point, [start[i] + t * along[i] for i in range(3)])


def _cell(point: Point, size: float) -> tuple[int, ...]:
    return tuple(int(value // size) for value in point)


def distances(mesh: Mesh, segments: list[Segment], distance: float, margin: float) -> dict[int, float]:
    """Each node's side of ``distance`` from the nearest segment, and its exact
    distance where that is within ``margin`` of it. Elsewhere the number is only on
    the right side, which keeps a large mesh from being measured node by node."""
    groups: dict[tuple[int, ...], list[int]] = defaultdict(list)
    size = distance / 2
    for node, point in mesh.nodes.items():
        groups[_cell(point, size)].append(node)

    # Nodes of a group are within ``radius`` of its middle, so the segment nearest to
    # any of them is within ``reach`` of that middle, wherever it matters.
    radius = size * math.sqrt(3) / 2
    reach = distance + margin + 3 * radius
    nearby: dict[tuple[int, ...], list[Segment]] = defaultdict(list)
    for segment in segments:
        low = _cell(tuple(min(a, b) - reach for a, b in zip(*segment)), reach)
        high = _cell(tuple(max(a, b) + reach for a, b in zip(*segment)), reach)
        for x in range(low[0], high[0] + 1):
            for y in range(low[1], high[1] + 1):
                for z in range(low[2], high[2] + 1):
                    nearby[(x, y, z)].append(segment)

    found = {}
    for key, nodes in groups.items():
        middle = tuple((index + 0.5) * size for index in key)
        apart = [(_to_segment(middle, segment), segment) for segment in nearby.get(_cell(middle, reach), ())]
        closest = min((value for value, _ in apart), default=math.inf)
        if closest - radius > distance + margin:
            found.update(dict.fromkeys(nodes, distance + margin))
        elif closest + radius < distance - margin:
            found.update(dict.fromkeys(nodes, 0.0))
        else:
            candidates = [segment for value, segment in apart if value <= closest + 2 * radius]
            for node in nodes:
                found[node] = min(distance + margin, min(_to_segment(mesh.nodes[node], segment) for segment in candidates))
    return found


def _longest_half_edge(mesh: Mesh) -> float:
    """The farthest apart two neighbouring nodes along an element edge are."""
    return max(
        (math.dist(mesh.nodes[element[end]], mesh.nodes[element[middle]])
         for element in mesh.tetrahedra for first, second, middle in _EDGES for end in (first, second)),
        default=0.0,
    )


@dataclass
class Figures:
    """The largest stress and lowest safety factor over part of the mesh."""

    max_von_mises: float
    max_von_mises_at: Point
    safety: float | None
    safety_at: Point | None
    safety_across_layers: bool


@dataclass
class Readout:
    # None where no edge of a held face exists, or nothing lies far enough from one.
    distance_mm: float | None
    # What is reported: away from held edges, or everywhere where there is nowhere away.
    away: Figures
    held_edge: Figures | None
    near: frozenset[int]


Sample = tuple[Point, list[float], tuple]


def _figures(samples: Iterator[Sample], material: MaterialUsed) -> Figures | None:
    peak, peak_at = -1.0, None
    safety, safety_at, across = None, None, False
    for point, stress, held in samples:
        von_mises = results.von_mises(stress)
        if von_mises > peak:
            peak, peak_at = von_mises, point
        checked = layers.safety(stress, von_mises, material, held)
        if checked and (safety is None or checked[0] < safety):
            (safety, across), safety_at = checked, point
    if peak_at is None:
        return None
    if safety is not None and safety >= layers.SAFETY_CAP:
        safety, safety_at, across = None, None, False
    return Figures(peak, peak_at, safety, safety_at, across)


def read(mesh: Mesh, stress: dict[int, list[float]], material: MaterialUsed, held: list[list[tuple[int, ...]]], distance: float) -> Readout:
    normals = face_normals(mesh, held) if material.layers else {}
    segments = held_edges(mesh, held)

    def at_node(node: int) -> Sample:
        return mesh.nodes[node], stress[node], tuple(normals.get(node, ()))

    everywhere = (at_node(node) for node in mesh.nodes)
    if not segments:
        return Readout(None, _figures(everywhere, material), None, frozenset())

    # Only a node this close to the read distance can end a stretch that crosses it.
    apart = distances(mesh, segments, distance, _longest_half_edge(mesh))
    near = frozenset(node for node, value in apart.items() if value < distance)

    def away() -> Iterator[Sample]:
        yield from (at_node(node) for node in mesh.nodes if node not in near)
        seen: set[tuple[int, int]] = set()
        for element in mesh.tetrahedra:
            for first, second, middle in _EDGES:
                for a, b in ((element[first], element[middle]), (element[middle], element[second])):
                    if (a in near) == (b in near):
                        continue
                    pair = (a, b) if a < b else (b, a)
                    if pair in seen:
                        continue
                    seen.add(pair)
                    share = (distance - apart[a]) / (apart[b] - apart[a])
                    yield (
                        tuple(x + share * (y - x) for x, y in zip(mesh.nodes[a], mesh.nodes[b])),
                        [x + share * (y - x) for x, y in zip(stress[a], stress[b])],
                        # Held only where the whole stretch lies on a held face.
                        tuple(normals[a]) if a in normals and b in normals else (),
                    )

    edge = _figures((at_node(node) for node in near), material)
    found = _figures(away(), material)
    if found is None:
        return Readout(None, _figures((at_node(node) for node in mesh.nodes), material), edge, near)
    return Readout(distance, found, edge, near)


def level(mesh: Mesh, figures: Readout) -> MeshLevel:
    return MeshLevel(
        element_size_mm=round(mesh.element_size_mm, 4),
        elements=len(mesh.tetrahedra),
        max_von_mises_mpa=figures.away.max_von_mises,
        min_safety_factor=figures.away.safety,
        held_edge_max_von_mises_mpa=figures.held_edge.max_von_mises if figures.held_edge else None,
        held_edge_min_safety_factor=figures.held_edge.safety if figures.held_edge else None,
    )


def convergence(levels: list[MeshLevel], failure: str | None = None) -> Convergence:
    """``levels`` run from the coarsest to the one reported. The figure compared is
    the safety factor, or the stress for a material with no strength."""
    levels = sorted(levels, key=lambda item: item.elements)
    finest = levels[-1]
    values = [item.min_safety_factor if finest.min_safety_factor is not None else item.max_von_mises_mpa for item in levels]
    note = failure
    if note is None and any(more.elements < _DISTINCT_ELEMENTS * fewer.elements for fewer, more in zip(levels, levels[1:])):
        note = "The meshes came out nearly the same size, so comparing them shows nothing."
    if note is None and (len(levels) < 3 or any(value is None for value in values) or not values[-1]):
        note = "There were not enough figures to compare."
    if note is not None:
        return Convergence(limit=CONVERGENCE_LIMIT, levels=levels, change=None, converged=None, note=note)
    change = max(abs(value - values[-1]) for value in values[:-1]) / values[-1]
    return Convergence(limit=CONVERGENCE_LIMIT, levels=levels, change=change, converged=change <= CONVERGENCE_LIMIT, note=None)
