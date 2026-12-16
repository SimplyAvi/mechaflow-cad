"""3D-printed material: the same in every direction within a layer, weaker from
layer to layer. The ratios are the assumed ones the workspace shows, from
data/print-processes.seed.json, so a request cannot bring its own."""

from __future__ import annotations

import json
import math
from pathlib import Path

from ..models import MaterialProperties
from .models import LayeredMaterial, MaterialUsed, PrintLayers
from .process import SolveError

PROCESSES_PATH = Path(__file__).resolve().parents[3] / "data" / "print-processes.seed.json"
# Stands for "not loaded at all", where strength over stress has no finite value.
SAFETY_CAP = 1e6

Vector = list[float]


def _dot(a: Vector, b: Vector) -> float:
    return sum(x * y for x, y in zip(a, b))


def _unit(vector: Vector) -> Vector:
    length = math.hypot(*vector)
    return [value / length for value in vector]


def layered(material_id: str, name: str, values: MaterialProperties, printing: PrintLayers) -> LayeredMaterial:
    process = json.loads(PROCESSES_PATH.read_text(encoding="utf-8"))["processes"][printing.process]
    assumed = process["materials"].get(material_id)
    if assumed is None:
        raise SolveError(f"{name} is not a material {process['shortName']} printing uses here.")
    # The lower of yield and breaking strength, so printing never makes a material look stronger.
    strengths = [value for value in (values.yield_strength_mpa, values.ultimate_strength_mpa) if value]
    within = min(strengths) if strengths else None
    return LayeredMaterial(
        process=process["shortName"],
        build_direction=_unit(printing.build_direction),
        infill_percent=printing.infill_percent,
        across_modulus_mpa=values.elastic_modulus_gpa * 1000 * assumed["acrossStiffness"],
        in_layer_strength_mpa=within,
        across_strength_mpa=within * assumed["acrossStrength"] if within else None,
    )


def layer_axes(build_direction: Vector) -> tuple[Vector, Vector]:
    """Two perpendicular directions lying in a layer. With them as CalculiX's local
    x and y, local z is the build direction."""
    seed = [1.0, 0.0, 0.0] if abs(build_direction[0]) < 0.9 else [0.0, 1.0, 0.0]
    along = _dot(seed, build_direction)
    first = _unit([value - along * axis for value, axis in zip(seed, build_direction)])
    a, b = build_direction, first
    return first, [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def elastic_lines(material: MaterialUsed) -> list[str]:
    """``*ELASTIC`` engineering constants, with direction 3 across the layers. Shear
    between layers is taken as soft as the weaker direction."""
    inside, across, poisson = material.elastic_modulus_mpa, material.layers.across_modulus_mpa, material.poisson_ratio
    shear_in, shear_across = inside / (2 * (1 + poisson)), across / (2 * (1 + poisson))
    constants = [inside, inside, across, poisson, poisson, poisson, shear_in, shear_across]
    return ["*ELASTIC, TYPE=ENGINEERING CONSTANTS", ",".join(f"{value:.10g}" for value in constants), f"{shear_across:.10g},0"]


def _transmitted(stress: list[float], normal: Vector) -> list[float]:
    """The part of a stress state that acts on the face with this normal."""
    xx, yy, zz, xy, yz, zx = stress
    t = [_dot([xx, xy, zx], normal), _dot([xy, yy, yz], normal), _dot([zx, yz, zz], normal)]
    along = _dot(t, normal)
    return [t[i] * normal[j] + normal[i] * t[j] - along * normal[i] * normal[j] for i, j in ((0, 0), (1, 1), (2, 2), (0, 1), (1, 2), (2, 0))]


def _across(stress: list[float], build_direction: Vector) -> float:
    """What pulls two layers apart or slides them over each other, as one figure to
    set against the strength across layers. Pressing them together does not count."""
    xx, yy, zz, xy, yz, zx = stress
    n = build_direction
    traction = [_dot([xx, xy, zx], n), _dot([xy, yy, yz], n), _dot([zx, yz, zz], n)]
    pull = _dot(traction, n)
    slide = math.hypot(*(t - pull * axis for t, axis in zip(traction, n)))
    return math.sqrt(max(pull, 0.0) ** 2 + 3 * slide * slide)


def safety(stress: list[float], von_mises: float, material: MaterialUsed, held: tuple[Vector, ...] | list[Vector] = ()) -> tuple[float, bool] | None:
    """Strength over demand at one point, and whether the layers decide it. ``stress``
    is SXX, SYY, SZZ, SXY, SYZ, SZX in the part's own axes. None without a strength.

    A printed material is checked twice: its von Mises stress against the strength
    within a layer, and the pull and shear between layers against the strength
    across them.

    ``held`` gives the normals of the held faces at a point. There only the stress the
    face itself transmits counts towards the second check: holding a face perfectly
    still stops it narrowing, which invents a pull along the face that no real
    mounting has."""
    layers = material.layers
    within = material.yield_strength_mpa if layers is None else layers.in_layer_strength_mpa
    if within is None:
        return None
    factor = min(SAFETY_CAP, within / von_mises) if von_mises > 0 else SAFETY_CAP
    if layers is None:
        return factor, False
    states = [_transmitted(stress, normal) for normal in held] or [stress]
    demand = max(_across(state, layers.build_direction) for state in states)
    if demand > 0 and layers.across_strength_mpa / demand < factor:
        return layers.across_strength_mpa / demand, True
    return factor, False
