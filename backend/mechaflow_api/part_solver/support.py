"""How much lower the read figures may be than at the held face itself.

The stress is read a set distance from held edges (``readout``). Where the
bending moment climbs toward the support, the face carries more than is read
there. The share is estimated from statics alone: the moment the applied loads
make about the held faces, and how much of it has gone one read distance away
from them. That is the read distance over the load arm for a force at the end of
a bar, and twice that for the bar's own weight. No CalculiX figure goes into it,
and none is changed by it.

It takes the held faces as one rigid support and the section as unchanging over
the read distance. A hole, step or corner there, and how a real joint shares the
load, are outside it.
"""

from __future__ import annotations

import math

from .deck import Vector, cross, mesh_volume
from .mesh import Mesh, measure, triangle_area
from .models import SupportEstimate

# Above this share the result is marked. It is twice what the meshes may differ
# by, so that a long, slender part is not marked.
WARN_ABOVE = 0.10
# From this share on, the load acts so near the held face that a number for it
# would mean little.
NO_FIGURE_FROM = 0.5
# Held faces reaching farther than this across the part, measured away from
# them, are more than one support.
_ONE_SUPPORT = 0.5
# Held faces whose normals agree this well are taken as flat.
_FLAT = 0.9


def _dot(a: Vector, b: Vector) -> float:
    return sum(x * y for x, y in zip(a, b))


def _volume_centre(mesh: Mesh) -> Vector:
    total, centre = 0.0, [0.0, 0.0, 0.0]
    for element in mesh.tetrahedra:
        corners = [mesh.nodes[n] for n in element[:4]]
        u, v, w = ([p[i] - corners[0][i] for i in range(3)] for p in corners[1:])
        volume = abs(_dot(u, cross(v, w))) / 6
        total += volume
        for i in range(3):
            centre[i] += volume * sum(p[i] for p in corners) / 4
    return [value / total for value in centre]


def _normal(mesh: Mesh, triangles: list[tuple[int, ...]]) -> list[float]:
    """The triangles' unit normals summed by area: as long as their area where
    they are flat, and short where they turn back on each other."""
    normal = [0.0, 0.0, 0.0]
    for triangle in triangles:
        a, b, c = (mesh.nodes[n] for n in triangle[:3])
        side = cross([b[i] - a[i] for i in range(3)], [c[i] - a[i] for i in range(3)])
        length = math.hypot(*side)
        if length:
            share = triangle_area(a, b, c) / length
            normal = [total + value * share for total, value in zip(normal, side)]
    return normal


def _away_from(mesh: Mesh, held: list[tuple[int, ...]], area: float, centre: Vector, body: Vector) -> Vector | str:
    """The direction from the held faces into the part. Where there is none,
    why: "centered" in the part, or "spread" across it."""
    towards = [b - c for b, c in zip(body, centre)]
    normal = _normal(mesh, held)
    if math.hypot(*normal) > _FLAT * area:
        # A flat face: straight off it, to the side the part is on.
        direction = normal if _dot(normal, towards) >= 0 else [-value for value in normal]
    else:
        direction = towards
    length = math.hypot(*direction)
    if length <= 1e-3 * math.sqrt(area):
        return "centered"
    direction = [value / length for value in direction]
    reach = [_dot(point, direction) for point in mesh.nodes.values()]
    on_held = [_dot(mesh.nodes[n], direction) for triangle in held for n in triangle]
    if max(on_held) - min(on_held) > _ONE_SUPPORT * (max(reach) - min(reach)):
        return "spread"
    return direction


def _opposite(mesh: Mesh, held_faces: list[list[tuple[int, ...]]], body: Vector) -> bool:
    """Whether two of the held faces are flat, parallel and on either side of the
    part: its two ends, say."""
    flat = []
    for face in held_faces:
        area, centre = measure(mesh, face)
        normal = _normal(mesh, face)
        length = math.hypot(*normal)
        if length > _FLAT * area:
            flat.append(([value / length for value in normal], centre))
    for i, (normal, centre) in enumerate(flat):
        reach = [_dot(point, normal) for point in mesh.nodes.values()]
        for other, far in flat[i + 1:]:
            here, there = _dot(centre, normal), _dot(far, normal)
            if (
                abs(_dot(normal, other)) > _FLAT
                and (here - _dot(body, normal)) * (there - _dot(body, normal)) < 0
                and abs(here - there) > _ONE_SUPPORT * (max(reach) - min(reach))
            ):
                return True
    return False


def _why_no_direction(mesh: Mesh, held_faces: list[list[tuple[int, ...]]], body: Vector, reason: str) -> str:
    if len(held_faces) == 1:
        if reason == "centered":
            return (
                "The held face is centered in the part, like the wall of a hole in the middle, "
                "so there is no one direction from it into the part to estimate along."
            )
        return "The held face reaches too far across the part to count as a support at one end or side of it."
    if _opposite(mesh, held_faces, body):
        return "The held faces are on different sides of the part, so how much of the load each carries does not follow from statics."
    if reason == "centered":
        return (
            "Taken together, the held faces are centered in the part, "
            "so there is no one direction from them into the part to estimate along."
        )
    return "The held faces do not sit together as one support, so how much of the load each carries does not follow from statics."


def estimate(
    mesh: Mesh, held_faces: list[list[tuple[int, ...]]], nodal: dict[int, Vector], gravity: Vector,
    density_kg_m3: float, distance: float,
) -> SupportEstimate:
    held = [triangle for face in held_faces for triangle in face]
    area, centre = measure(mesh, held)
    body = _volume_centre(mesh)
    away = _away_from(mesh, held, area, list(centre), body)
    if isinstance(away, str):
        return SupportEstimate(
            warn_above=WARN_ABOVE, possibly_optimistic=None, share=None, load_arm_mm=None,
            note=_why_no_direction(mesh, held_faces, body, away),
        )

    # The force and the moment about the held faces, in N and N·mm.
    loads = [(mesh.nodes[node], force) for node, force in nodal.items()]
    if any(gravity):
        mass_tonnes = mesh_volume(mesh) * density_kg_m3 * 1e-12
        loads.append((body, [mass_tonnes * value for value in gravity]))
    force, moment = [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]
    for point, push in loads:
        turn = cross([p - c for p, c in zip(point, centre)], push)
        force = [total + value for total, value in zip(force, push)]
        moment = [total + value for total, value in zip(moment, turn)]

    # Only bending changes along the way out; twist stays what it is.
    twist = _dot(moment, away)
    bending = [m - twist * a for m, a in zip(moment, away)]
    square = _dot(bending, bending)
    # One read distance out, the bending moment has changed by distance × (away × force).
    share = distance * _dot(bending, cross(away, force)) / square if square else 0.0
    # Rounding in a load that bends nothing must not become a figure.
    if share < 1e-3:
        return SupportEstimate(warn_above=WARN_ABOVE, possibly_optimistic=False, share=0.0, load_arm_mm=None, note=None)
    return SupportEstimate(
        warn_above=WARN_ABOVE,
        possibly_optimistic=share > WARN_ABOVE,
        share=share if share < NO_FIGURE_FROM else None,
        load_arm_mm=distance / share,
        note=None,
    )
