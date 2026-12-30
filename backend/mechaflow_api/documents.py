"""Unified Part and Assembly document schema, shared with the frontend workspace.

These models are the single source of the document shape. ``schema/document.schema.json``
is generated from them (``scripts/generate_document_schema.py``) and the frontend
validates against that file, so change the models and regenerate; never edit the
JSON schema by hand. Versioning and extension points: ``docs/document-schema.md``.

Lengths are millimetres and angles radians, whatever ``units`` a document displays.
Profile geometry (self-intersection, zero area) is checked by the frontend modeling
kernel; these models check shape and referential integrity.
"""

from __future__ import annotations

import json
import math
from copy import deepcopy
from typing import Annotated, Any, Literal, get_args

from pydantic import BaseModel, ConfigDict, Field, model_validator
from pydantic.alias_generators import to_camel

DOCUMENT_FORMAT = "mechaflow-cad.document"
DOCUMENT_SCHEMA_VERSION = "2.55"
# The library holding the user's own reusable custom parts, unlike the standard ones.
USER_LIBRARY_ID = "mechaflow-user"
# Oldest first: an upgrade step applies to every version before the one that made it unnecessary.
_READABLE_VERSIONS = ("1.0", "2.0", "2.1", "2.2", "2.4", "2.5", "2.6", "2.7", "2.8", "2.9", "2.10", "2.11", "2.12", "2.13", "2.14", "2.15", "2.16", "2.17", "2.18", "2.19", "2.20", "2.21", "2.22", "2.23", "2.24", "2.25", "2.26", "2.27", "2.28", "2.29", "2.30", "2.31", "2.32", "2.33", "2.34", "2.35", "2.36", "2.37", "2.38", "2.39", "2.40", "2.41", "2.42", "2.43", "2.44", "2.45", "2.46", "2.47", "2.48", "2.49", "2.50", "2.51", "2.52", "2.53", "2.54")
# The sketch plane's origin: a fixed point every sketch has and none stores.
_ORIGIN = "origin"
# How far a stored dimension may sit from the geometry: the sketch solver's own precision.
_SOLVED_MM = 1e-6
_SOLVED_DEG = 1e-4
_MAX_LENGTH_MM = 100000
_MAX_METADATA_DEPTH = 40

Text = Annotated[str, Field(min_length=1, max_length=4096, pattern=r"\S")]
Coordinate = Annotated[float, Field(ge=-_MAX_LENGTH_MM, le=_MAX_LENGTH_MM)]
Length = Annotated[float, Field(gt=0, le=_MAX_LENGTH_MM)]
Positive = Annotated[float, Field(gt=0, le=_MAX_LENGTH_MM)]
Vec2 = Annotated[list[Coordinate], Field(min_length=2, max_length=2)]
Vec3 = Annotated[list[Coordinate], Field(min_length=3, max_length=3)]
Size3 = Annotated[list[Length], Field(min_length=3, max_length=3)]
Revision = Annotated[int, Field(ge=1, le=2**53 - 1)]
Records = Field(max_length=1000)
Metadata = dict[str, Any]
Units = Literal["mm", "cm", "m", "in"]
Plane = Literal["XY", "XZ", "YZ"]


class DocumentModel(BaseModel):
    """Strict, so this and the generated JSON schema accept the same documents."""

    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False, alias_generator=to_camel)


def _unique(items: list[Any], what: str) -> set[str]:
    ids: set[str] = set()
    for item in items:
        if item.id in ids:
            raise ValueError(f"duplicate {what} identity: {item.id}")
        ids.add(item.id)
    return ids


# Sketches and features


class DatumPlane(DocumentModel):
    id: Text
    name: Text
    plane: Plane


class SketchPoint(DocumentModel):
    id: Text
    uv: Vec2


class SketchLine(DocumentModel):
    """A construction line (a centerline) guides the sketch or is a revolve's axis; it is never part
    of the profile (2.29)."""

    id: Text
    kind: Literal["line"]
    start: Text
    end: Text
    construction: Literal[True] = Field(default=None)


def _off_line(start: list[float], end: list[float], point: list[float]) -> float:
    """How far ``point`` stands off the line through ``start`` and ``end``, run on for ever."""

    dx, dy = end[0] - start[0], end[1] - start[1]
    length = math.hypot(dx, dy)
    return abs(dx * (point[1] - start[1]) - dy * (point[0] - start[0])) / length if length else math.inf


class SketchArc(DocumentModel):
    id: Text
    kind: Literal["arc"]
    start: Text
    end: Text
    center: Text
    clockwise: bool


class SketchCircle(DocumentModel):
    id: Text
    kind: Literal["circle"]
    center: Text
    radius: Length
    # Optional: a construction circle guides other geometry and is never part of the profile.
    construction: bool = Field(default=None)


SketchEntity = Annotated[SketchLine | SketchArc | SketchCircle, Field(discriminator="kind")]


class DistanceDimension(DocumentModel):
    id: Text
    kind: Literal["distance"]
    start: Text
    end: Text
    value_mm: Length
    # With an axis, only across (u) or up (v) the sketch: end stands value_mm further along it than start (2.40).
    axis: Literal["u", "v"] = Field(default=None)


class PointLineDimension(DocumentModel):
    """From a point to the nearest point of a line, run on past its ends if need be (2.44)."""

    id: Text
    kind: Literal["point-line"]
    point: Text
    line: Text
    value_mm: Length


class LineLineDimension(DocumentModel):
    """Between two parallel lines; ``b`` is held parallel to ``a`` (2.44)."""

    id: Text
    kind: Literal["line-line"]
    a: Text
    b: Text
    value_mm: Length


class DiameterDimension(DocumentModel):
    id: Text
    kind: Literal["diameter"]
    entity_id: Text
    value_mm: Length


class AngleDimension(DocumentModel):
    """From line ``a`` to line ``b``, each read start to end unless flipped. ``sign`` is the turn direction."""

    id: Text
    kind: Literal["angle"]
    a: Text
    b: Text
    flip_a: bool
    flip_b: bool
    sign: Literal[1, -1]
    value_deg: Annotated[float, Field(gt=0, lt=180)]


SketchDimension = Annotated[
    DistanceDimension | PointLineDimension | LineLineDimension | DiameterDimension | AngleDimension,
    Field(discriminator="kind"),
]


class SketchConstraint(DocumentModel):
    """A geometric relation between points and entities, in the order the kind reads them."""

    id: Text
    kind: Literal["coincident", "horizontal", "vertical", "parallel", "perpendicular", "equal", "tangent"]
    refs: Annotated[list[Text], Field(min_length=1, max_length=2)]


class FaceReference(DocumentModel):
    """A face named relative to the feature that makes it."""

    feature_id: Text
    face: Text


class SketchFeature(DocumentModel):
    id: Text
    kind: Literal["sketch"]
    name: Text
    # The datum plane drawn on, or null for a sketch on a flat face of the solid (2.29).
    plane_id: Text | None
    face: FaceReference = Field(default=None)
    points: list[SketchPoint] = Records
    entities: list[SketchEntity] = Records
    dimensions: list[SketchDimension] = Records
    constraints: list[SketchConstraint] = Records
    metadata: Metadata

    @model_validator(mode="after")
    def check_topology(self) -> SketchFeature:
        if (self.plane_id is None) == (self.face is None):
            raise ValueError("a sketch is on one datum plane or on one face")
        ids = _unique(self.points, "sketch point")
        entity_ids = _unique(self.entities, "sketch entity")
        if _ORIGIN in ids | entity_ids or ids & entity_ids:
            raise ValueError("sketch identities must be distinct")
        if _unique(self.dimensions, "sketch dimension") & _unique(self.constraints, "sketch constraint"):
            raise ValueError("sketch identities must be distinct")
        for entity in self.entities:
            if isinstance(entity, SketchCircle):
                if entity.center not in ids:
                    raise ValueError("invalid circle")
                continue
            if entity.start not in ids or entity.end not in ids or entity.start == entity.end:
                raise ValueError("invalid sketch endpoint topology")
            if isinstance(entity, SketchArc) and entity.center not in ids:
                raise ValueError("invalid circular arc")
        for dimension in self.dimensions:
            self._check_dimension(dimension)
        for constraint in self.constraints:
            if not self._accepts(constraint.kind, constraint.refs):
                raise ValueError("unsupported or dangling sketch constraint")
        return self

    def _coordinates(self) -> dict[str, list[float]]:
        return {_ORIGIN: [0.0, 0.0]} | {point.id: point.uv for point in self.points}

    def _kind_of(self, ref: str) -> str | None:
        if ref == _ORIGIN or any(point.id == ref for point in self.points):
            return "point"
        return next((entity.kind for entity in self.entities if entity.id == ref), None)

    def _radius(self, entity: SketchArc | SketchCircle) -> float:
        if isinstance(entity, SketchCircle):
            return entity.radius
        points = self._coordinates()
        return math.dist(points[entity.start], points[entity.center])

    def _check_dimension(self, dimension: SketchDimension) -> None:
        """A dimension names what exists and agrees with the geometry it drives."""

        points = self._coordinates()
        entities = {entity.id: entity for entity in self.entities}
        dangling = ValueError("unsupported or dangling sketch dimension")
        if isinstance(dimension, DistanceDimension):
            if dimension.start not in points or dimension.end not in points or dimension.start == dimension.end:
                raise dangling
            start, end = points[dimension.start], points[dimension.end]
            index = {"u": 0, "v": 1}.get(dimension.axis)
            measured = math.dist(start, end) if index is None else end[index] - start[index]
            wanted = dimension.value_mm
            allowed = _SOLVED_MM * max(1.0, wanted)
        elif isinstance(dimension, PointLineDimension):
            line = entities.get(dimension.line)
            if dimension.point not in points or not isinstance(line, SketchLine):
                raise dangling
            measured = _off_line(points[line.start], points[line.end], points[dimension.point])
            wanted = dimension.value_mm
            allowed = _SOLVED_MM * max(1.0, wanted)
        elif isinstance(dimension, LineLineDimension):
            first, second = entities.get(dimension.a), entities.get(dimension.b)
            if not isinstance(first, SketchLine) or not isinstance(second, SketchLine) or dimension.a == dimension.b:
                raise dangling
            ax, ay = (end - start for start, end in zip(points[first.start], points[first.end], strict=True))
            bx, by = (end - start for start, end in zip(points[second.start], points[second.end], strict=True))
            length = math.hypot(ax, ay) * math.hypot(bx, by)
            if not length or abs(ax * by - ay * bx) > _SOLVED_MM * length:
                raise ValueError("dimension disagrees with canonical sketch points")
            measured = _off_line(points[first.start], points[first.end], points[second.start])
            wanted = dimension.value_mm
            allowed = _SOLVED_MM * max(1.0, wanted)
        elif isinstance(dimension, DiameterDimension):
            entity = entities.get(dimension.entity_id)
            if not isinstance(entity, SketchArc | SketchCircle):
                raise dangling
            measured, wanted = 2 * self._radius(entity), dimension.value_mm
            allowed = _SOLVED_MM * max(1.0, wanted)
        else:
            first, second = entities.get(dimension.a), entities.get(dimension.b)
            if not isinstance(first, SketchLine) or not isinstance(second, SketchLine) or dimension.a == dimension.b:
                raise dangling
            ax, ay = (end - start for start, end in zip(points[first.start], points[first.end], strict=True))
            bx, by = (end - start for start, end in zip(points[second.start], points[second.end], strict=True))
            flip = 1 if dimension.flip_a == dimension.flip_b else -1
            measured = math.degrees(math.atan2(flip * (ax * by - ay * bx), flip * (ax * bx + ay * by)))
            wanted, allowed = dimension.sign * dimension.value_deg, _SOLVED_DEG
        if abs(measured - wanted) > allowed:
            raise ValueError("dimension disagrees with canonical sketch points")

    def _accepts(self, constraint: str, refs: list[str]) -> bool:
        kinds = [self._kind_of(ref) for ref in refs]
        if None in kinds or len(set(refs)) != len(refs):
            return False
        if constraint in ("horizontal", "vertical"):
            return kinds == ["line"] or kinds == ["point", "point"]
        if len(refs) != 2:
            return False
        a, b = kinds
        round_kinds = ("arc", "circle")
        if constraint == "coincident":
            if a != "point":
                return False
            if b == "point":
                return True
            curve = next(entity for entity in self.entities if entity.id == refs[1])
            return isinstance(curve, SketchCircle) or refs[0] not in (curve.start, curve.end)
        if constraint in ("parallel", "perpendicular"):
            return a == b == "line"
        if constraint == "equal":
            return a == b == "line" or (a in round_kinds and b in round_kinds)
        return b in round_kinds and (a == "line" or a in round_kinds)

    def check_closed_loop(self) -> None:
        """An extrusion needs one outer loop, which circles inside it may cut holes through.

        The outer loop is the edges joined end to end, or the largest circle when there
        are only circles. Edges join by sharing a point or through coincidence
        constraints, in any order and direction. Mirrors ``profileOf`` in
        ``src/precision/sketchGeometry.ts``, which also checks that holes sit inside.
        """

        circles = [entity for entity in self.entities if isinstance(entity, SketchCircle) and not entity.construction]
        if any(circle.radius < 0.01 for circle in circles):
            raise ValueError("degenerate profile edge")
        edges = [
            entity
            for entity in self.entities
            if not isinstance(entity, SketchCircle) and not (isinstance(entity, SketchLine) and entity.construction)
        ]
        if circles and not edges:
            return
        points = self._coordinates()
        parent: dict[str, str] = {}

        def join(point: str) -> str:
            while point in parent:
                point = parent[point]
            return point

        for constraint in self.constraints:
            if constraint.kind != "coincident" or any(self._kind_of(ref) != "point" for ref in constraint.refs):
                continue
            first, second = (join(ref) for ref in constraint.refs)
            if first != second:
                parent[second] = first
        rest = [(join(entity.start), join(entity.end), entity) for entity in edges]
        if len(rest) < 2:
            raise ValueError("open profile: join the edges into one closed loop")
        ordered = [rest.pop(0)]
        while rest:
            tail = ordered[-1][1]
            index = next((i for i, edge in enumerate(rest) if tail in edge[:2]), None)
            if index is None:
                raise ValueError("open profile: join the edges into one closed loop")
            start, end, entity = rest.pop(index)
            ordered.append((start, end, entity) if start == tail else (end, start, entity))
        if ordered[-1][1] != ordered[0][0]:
            raise ValueError("open profile: join the edges into one closed loop")
        if len({start for start, _, _ in ordered}) != len(ordered):
            raise ValueError("profile revisits an endpoint")
        for start, end, entity in ordered:
            if math.dist(points[start], points[end]) < 0.01:
                raise ValueError("degenerate profile edge")
            if isinstance(entity, SketchArc):
                radius = math.dist(points[start], points[entity.center])
                other = math.dist(points[end], points[entity.center])
                if radius < 0.01 or abs(radius - other) >= _SOLVED_MM:
                    raise ValueError("arc endpoints must have the same nonzero radius")


class ExtrudeFeature(DocumentModel):
    id: Text
    kind: Literal["extrude"]
    name: Text
    sketch_id: Text
    depth_mm: Length
    metadata: Metadata


class RevolveFeature(DocumentModel):
    """A sketch turned about one of its own lines (2.29)."""

    id: Text
    kind: Literal["revolve"]
    name: Text
    sketch_id: Text
    axis_id: Text
    angle_deg: Annotated[float, Field(gt=0, le=360)]
    metadata: Metadata


class LoftFeature(DocumentModel):
    """A smooth blend through closed sketches on separate planes, in the order listed (2.36)."""

    id: Text
    kind: Literal["loft"]
    name: Text
    sketch_ids: Annotated[list[Text], Field(min_length=2, max_length=50)]
    metadata: Metadata


class BoxPrimitive(DocumentModel):
    kind: Literal["box"]
    size: Size3


class ExtrusionPrimitive(DocumentModel):
    kind: Literal["extrusion"]
    plane: Plane
    size: Size3


class CylinderPrimitive(DocumentModel):
    kind: Literal["cylinder"]
    radius: Length
    length: Length


class StackSection(DocumentModel):
    """One prism of a stack. ``size_mm`` is a circle's diameter, a hexagon's width across flats or a
    square's side. ``bore_mm`` is the diameter of a hole through its centre. A round section with
    ``from_size_mm`` is a cone: that diameter at its lower end, widening to ``size_mm`` (2.34)."""

    shape: Literal["circle", "hexagon", "square"]
    size_mm: Length
    bore_mm: Length | None
    length_mm: Length
    from_size_mm: Length = Field(default=None)

    @model_validator(mode="after")
    def check_bore(self) -> StackSection:
        if self.from_size_mm is not None and (
            self.shape != "circle" or self.bore_mm is not None or self.from_size_mm >= self.size_mm
        ):
            raise ValueError("a cone is a solid round section that widens from its lower end")
        if self.bore_mm is not None and self.bore_mm >= self.size_mm:
            raise ValueError("a bore must be smaller than its section")
        return self


class StackPrimitive(DocumentModel):
    """Prisms stacked on one axis, from ``base_mm`` along +Z: screws, nuts, washers and motors."""

    kind: Literal["stack"]
    base_mm: Coordinate
    sections: Annotated[list[StackSection], Field(min_length=1, max_length=16)]


Primitive = Annotated[
    BoxPrimitive | ExtrusionPrimitive | CylinderPrimitive | StackPrimitive, Field(discriminator="kind")
]


class ImportedPrimitiveFeature(DocumentModel):
    id: Text
    kind: Literal["imported-primitive"]
    name: Text
    primitive: Primitive
    metadata: Metadata


class EdgeReference(DocumentModel):
    """The edge between two faces. ``index`` tells apart edges the same two faces share."""

    faces: Annotated[list[FaceReference], Field(min_length=2, max_length=2)]
    index: Annotated[int, Field(ge=0, le=1000)]


# A plane of the user's own, to sketch on or mirror about.


class PlanePlaneBase(DocumentModel):
    """A datum plane of the part, or an earlier plane feature."""

    kind: Literal["plane"]
    plane_id: Text


class FacePlaneBase(DocumentModel):
    kind: Literal["face"]
    face: FaceReference


PlaneBase = Annotated[PlanePlaneBase | FacePlaneBase, Field(discriminator="kind")]


class CornerPoint(DocumentModel):
    """A corner of the solid, named by the faces that meet there."""

    kind: Literal["corner"]
    faces: Annotated[list[FaceReference], Field(min_length=3, max_length=64)]
    index: Annotated[int, Field(ge=0, le=1000)]


class SketchPlanePoint(DocumentModel):
    kind: Literal["sketch-point"]
    sketch_id: Text
    point_id: Text


PlanePoint = Annotated[CornerPoint | SketchPlanePoint, Field(discriminator="kind")]


class OffsetPlane(DocumentModel):
    kind: Literal["offset"]
    from_: PlaneBase = Field(alias="from")
    offset_mm: Coordinate


class PointsPlane(DocumentModel):
    kind: Literal["points"]
    points: Annotated[list[PlanePoint], Field(min_length=3, max_length=3)]


PlaneDefinition = Annotated[OffsetPlane | PointsPlane, Field(discriminator="kind")]


class PlaneFeature(DocumentModel):
    id: Text
    kind: Literal["plane"]
    name: Text
    definition: PlaneDefinition
    metadata: Metadata


# Features that change the extruded solid. A null depth means through all.


class CutFeature(DocumentModel):
    id: Text
    kind: Literal["cut"]
    name: Text
    sketch_id: Text
    depth_mm: Length | None
    # Optional: a blind cut runs against its plane's normal.
    reversed: bool = Field(default=None)
    metadata: Metadata


ScrewType = Literal["socket-head", "button-head", "countersunk", "hex", "pan-head", "set", "self-tapping"]
ScrewGrade = Literal[
    "4.6", "4.8", "5.8", "8.8", "10.9", "12.9", "A2-70", "A4-80", "A574", "18-8", "45H", "tapping",
    "J429-2", "J429-5", "J429-8", "F912",
]


class ScrewReference(DocumentModel):
    """An industry-standard screw: what it is and its size (2.30). Its dimensions and strength come
    from the standard's table in the frontend, never from the document."""

    component: Literal["screw"]
    type: ScrewType
    thread: Text
    length_mm: Length
    grade: ScrewGrade


PinType = Literal["dowel-hardened", "dowel", "clevis"]
PinGrade = Literal["hardened", "St", "A1"]


class PinReference(DocumentModel):
    """An industry-standard dowel or clevis pin: what it is and its size (2.39). Its dimensions and
    strength come from the standard's table in the frontend, never from the document."""

    component: Literal["pin"]
    type: PinType
    diameter_mm: Length
    length_mm: Length
    grade: PinGrade


class ShearCheck(DocumentModel):
    """The load across a screw that the designer states for a hole."""

    shear_n: Annotated[float, Field(ge=0, le=1e9)]
    planes: Annotated[int, Field(ge=1, le=8)] | None
    through: Literal["threads", "shank"]


class HoleStandard(DocumentModel):
    """The screw a hole is made for. A null length is whatever reaches through what the screw holds."""

    component: Literal["screw"]
    type: ScrewType
    thread: Text
    length_mm: Length | None
    grade: ScrewGrade
    fit: Literal["close", "normal", "loose", "tapped", "pilot"]
    # The seat the head is sunk into, sized from the screw (2.34).
    seat: Literal["counterbore", "countersink"] = Field(default=None)
    check: ShearCheck = Field(default=None)

    @model_validator(mode="after")
    def check_seat(self) -> HoleStandard:
        if self.seat is not None and self.fit in ("tapped", "pilot"):
            raise ValueError("a head seats in a clearance hole, not in one the screw threads into")
        if self.seat is not None and self.type != {"counterbore": "socket-head", "countersink": "countersunk"}[self.seat]:
            raise ValueError("a counterbore is for a socket head and a countersink for a countersunk screw")
        return self


class PinShearCheck(DocumentModel):
    """The load across a pin that the designer states for a hole (2.39)."""

    shear_n: Annotated[float, Field(ge=0, le=1e9)]
    planes: Annotated[int, Field(ge=1, le=8)] | None
    # Optional: a shear strength of the designer's own, in place of the table's.
    strength_mpa: Annotated[float, Field(gt=0, le=1e5)] = Field(default=None)


class PinHoleStandard(DocumentModel):
    """The pin a hole is made for (2.39). A null length is whatever suits what the pin joins."""

    component: Literal["pin"]
    type: PinType
    diameter_mm: Length
    length_mm: Length | None
    grade: PinGrade
    fit: Literal["press", "slip", "clearance"]
    check: PinShearCheck = Field(default=None)


class InsertReference(DocumentModel):
    """A heat-set threaded insert by the thread it gives and its length (2.43). Its sizes and hole come from the
    maker's table in the frontend."""

    component: Literal["insert"]
    thread: Text
    length_mm: Length


class RivetReference(DocumentModel):
    """An ISO 15977 open end blind rivet with a protruding head, AlA/St (2.43)."""

    component: Literal["rivet"]
    diameter_mm: Length
    length_mm: Length
    strength_class: Literal["L", "H"]


SpringSeries = Literal["light", "medium", "heavy", "extra-heavy"]
SpiderGrade = Literal["92Y", "98R"]


class SpringReference(DocumentModel):
    """An ISO 10243 die spring by its load series, the hole it sits in and its free length (2.43)."""

    component: Literal["spring"]
    series: SpringSeries
    hole_mm: Length
    length_mm: Length


class CouplingReference(DocumentModel):
    """A jaw coupling (2.43): two hubs of one outside diameter, their two bores and the spider between them."""

    component: Literal["coupling"]
    size_mm: Length
    bore_mm: Length
    mating_bore_mm: Length
    spider: SpiderGrade


class InsertCheck(DocumentModel):
    """The load that would pull an insert out, stated on its hole, and optionally the yield strength of the part."""

    axial_n: float = Field(ge=0, le=1e9)
    strength_mpa: Annotated[float, Field(gt=0, le=1e5)] = Field(default=None)


class RivetCheck(DocumentModel):
    """The load across a rivet that the designer states for a hole."""

    shear_n: float = Field(ge=0, le=1e9)


class SpringCheck(DocumentModel):
    """The force on a spring that the designer states for a hole."""

    axial_n: float = Field(ge=0, le=1e9)


class InsertHoleStandard(DocumentModel):
    """The threaded insert a hole is made for (2.43)."""

    component: Literal["insert"]
    thread: Text
    length_mm: Length
    check: InsertCheck = Field(default=None)


class RivetHoleStandard(DocumentModel):
    """The blind rivet a hole is made for (2.43). A null length is whatever grips what the rivet joins."""

    component: Literal["rivet"]
    diameter_mm: Length
    length_mm: Length | None
    strength_class: Literal["L", "H"]
    check: RivetCheck = Field(default=None)


class SpringHoleStandard(DocumentModel):
    """The die spring a pocket is made for (2.43)."""

    component: Literal["spring"]
    series: SpringSeries
    hole_mm: Length
    length_mm: Length
    check: SpringCheck = Field(default=None)


class FastenerFeature(DocumentModel):
    """The solid of a standard part modelled as its own part (2.30; pins 2.39; fittings 2.43)."""

    id: Text
    kind: Literal["fastener"]
    name: Text
    standard: ScrewReference | PinReference | InsertReference | RivetReference | SpringReference | CouplingReference
    metadata: Metadata


class HoleFeature(DocumentModel):
    """A round hole on a flat face, centred at U, V in that face's frame."""

    id: Text
    kind: Literal["hole"]
    name: Text
    face: FaceReference
    at: Vec2
    diameter_mm: Length
    depth_mm: Length | None
    standard: HoleStandard | PinHoleStandard | InsertHoleStandard | RivetHoleStandard | SpringHoleStandard = Field(default=None)
    metadata: Metadata


class FilletFeature(DocumentModel):
    id: Text
    kind: Literal["fillet"]
    name: Text
    edges: Annotated[list[EdgeReference], Field(min_length=1, max_length=1000)]
    radius_mm: Length
    metadata: Metadata


class ChamferFeature(DocumentModel):
    id: Text
    kind: Literal["chamfer"]
    name: Text
    edges: Annotated[list[EdgeReference], Field(min_length=1, max_length=1000)]
    distance_mm: Length
    metadata: Metadata


WorldAxis = Literal["x", "y", "z"]
CopyCount = Annotated[int, Field(ge=2, le=200)]


class PatternRun(DocumentModel):
    """One direction of a linear pattern. ``count`` includes the original."""

    along: WorldAxis | EdgeReference
    spacing_mm: Coordinate
    count: CopyCount


class LinearLayout(PatternRun):
    kind: Literal["linear"]
    second: PatternRun = Field(default=None)


class CircularLayout(DocumentModel):
    kind: Literal["circular"]
    around: WorldAxis | FaceReference
    count: CopyCount
    angle_deg: Annotated[float, Field(gt=0, le=360)]


class MirrorLayout(DocumentModel):
    kind: Literal["mirror"]
    about: PlaneBase


PatternLayout = Annotated[LinearLayout | CircularLayout | MirrorLayout, Field(discriminator="kind")]


class PatternFeature(DocumentModel):
    """Copies of earlier cuts, holes and patterns."""

    id: Text
    kind: Literal["pattern"]
    name: Text
    sources: Annotated[list[Text], Field(min_length=1, max_length=100)]
    layout: PatternLayout
    metadata: Metadata


class ThreadFeature(DocumentModel):
    """A cosmetic thread on a hole or a shaft. ``designation`` names the standard size."""

    id: Text
    kind: Literal["thread"]
    name: Text
    face: FaceReference
    designation: Text
    diameter_mm: Length
    pitch_mm: Length
    length_mm: Length | None
    # Optional: a shorter thread is measured from the face's other end.
    from_far_end: bool = Field(default=None)
    metadata: Metadata


class KeyReference(DocumentModel):
    """A standard parallel key. Its section and keyseat depths are read from the standard's table by the
    diameter of the shaft or bore it is cut in."""

    component: Literal["key"]
    standard: Literal["din6885", "asme-b17.1"]
    form: Literal["A", "B"]
    length_mm: Length
    grade: Literal["C45+C", "E295GC+C", "S235JRC+C"]


class KeyCheck(DocumentModel):
    """The torque stated across a key, with any strength known better than the default."""

    torque_nm: float = Field(ge=0, le=1e9)
    key_strength_mpa: Positive = Field(default=None)
    strength_mpa: Positive = Field(default=None)
    mating_strength_mpa: Positive = Field(default=None)


class KeywayFeature(DocumentModel):
    """A keyseat for a standard key in a round shaft or along a round bore (2.35)."""

    id: Text
    kind: Literal["keyway"]
    name: Text
    face: FaceReference
    # Cut in a bore: a hub's keyseat, whose key comes with the shaft's keyway.
    bore: Literal[True] = Field(default=None)
    at_mm: float = Field(ge=0, le=_MAX_LENGTH_MM)
    from_far_end: bool = Field(default=None)
    angle_deg: float = Field(ge=-360, le=360)
    standard: KeyReference
    check: KeyCheck = Field(default=None)
    metadata: Metadata


class RingReference(DocumentModel):
    """A standard retaining ring, sized by the diameter its groove is cut in: DIN 471 round a shaft, DIN 472
    (2.43) in a bore."""

    component: Literal["retaining-ring"]
    standard: Literal["din471", "din472"]


class RingCheck(DocumentModel):
    """The axial load stated against a retaining ring."""

    axial_n: float = Field(ge=0, le=1e9)
    abutment: Literal["sharp", "chamfered"]
    strength_mpa: Positive = Field(default=None)


class RingGrooveFeature(DocumentModel):
    """A groove for a standard retaining ring round a shaft (2.35). ``at_mm`` is the edge margin."""

    id: Text
    kind: Literal["ring-groove"]
    name: Text
    face: FaceReference
    at_mm: float = Field(ge=0, le=_MAX_LENGTH_MM)
    from_far_end: bool = Field(default=None)
    standard: RingReference
    check: RingCheck = Field(default=None)
    metadata: Metadata


class As568Seal(DocumentModel):
    series: Literal["as568"]
    dash: Text


class MetricSeal(DocumentModel):
    series: Literal["metric"]
    cross_section_mm: Length
    inside_diameter_mm: Length


class CordSeal(DocumentModel):
    """A gasket made of O-ring cord, cut to the length of its groove."""

    series: Literal["cord"]
    cross_section_mm: Length


# The O-ring or cord a groove is made for (2.38). Its size and groove come from the frontend's tables.
SealReference = Annotated[As568Seal | MetricSeal | CordSeal, Field(discriminator="series")]


class CircleSealPath(DocumentModel):
    shape: Literal["circle"]
    diameter_mm: Length = Field(default=None)


class RectangleSealPath(DocumentModel):
    shape: Literal["rectangle"]
    length_mm: Length
    width_mm: Length
    corner_radius_mm: Length


class FaceGroove(DocumentModel):
    on: Literal["face"]
    at: Vec2
    path: Annotated[CircleSealPath | RectangleSealPath, Field(discriminator="shape")]
    pressure: Literal["internal", "external"]


class RoundGroove(DocumentModel):
    on: Literal["round"]
    offset_mm: Annotated[float, Field(ge=0, le=100000)]
    from_far_end: bool = Field(default=None)


class SqueezeLimits(DocumentModel):
    min_percent: Annotated[float, Field(ge=0, le=100)] = Field(default=None)
    max_percent: Annotated[float, Field(ge=0, le=100)] = Field(default=None)

    @model_validator(mode="after")
    def check_order(self) -> SqueezeLimits:
        if self.min_percent is not None and self.max_percent is not None and self.min_percent >= self.max_percent:
            raise ValueError("the least squeeze is under the most")
        return self


class SealGrooveFeature(DocumentModel):
    """An O-ring or gasket groove (2.38). A field left out follows the seal's published groove."""

    id: Text
    kind: Literal["seal-groove"]
    name: Text
    face: FaceReference
    seal: SealReference
    placement: Annotated[FaceGroove | RoundGroove, Field(discriminator="on")]
    depth_mm: Length = Field(default=None)
    width_mm: Length = Field(default=None)
    gap_mm: Annotated[float, Field(ge=0, le=100000)] = Field(default=None)
    squeeze: SqueezeLimits = Field(default=None)
    metadata: Metadata

    @model_validator(mode="after")
    def check_placement(self) -> SealGrooveFeature:
        if self.seal.series == "cord" and self.placement.on == "round":
            raise ValueError("a cord gasket sits on a flat face")
        if (self.placement.on == "face" and self.placement.path.shape == "rectangle"
                and self.seal.series != "cord"):
            raise ValueError("a rectangular groove takes cord")
        return self


class BearingReference(DocumentModel):
    """A standard deep groove ball bearing by the basic designation its shield and seal variants share."""

    component: Literal["bearing"]
    designation: Text


class BearingSeatCheck(DocumentModel):
    """The loads stated on a bearing seat."""

    radial_n: float = Field(ge=0, le=1e9)
    axial_n: float = Field(ge=0, le=1e9)
    strength_mpa: Positive = Field(default=None)


class BearingSeatFeature(DocumentModel):
    """The seat a standard bearing sits in (2.42). ``rotating`` is the side that turns under the load, which
    decides the fits. A ``bore`` with a shoulder is at ``at`` on a flat face, and the bore behind the
    shoulder goes through, or to ``depth_mm``. A ``shaft`` journal runs ``at_mm`` past the bearing."""

    # The schema says which fields go with which seat, as the validator below does.
    model_config = ConfigDict(json_schema_extra={
        "if": {"properties": {"seat": {"const": "bore"}}},
        "then": {"required": ["at"], "properties": {"atMm": False, "fromFarEnd": False}},
        "else": {"required": ["atMm"], "properties": {"at": False, "depthMm": False}},
    })

    id: Text
    kind: Literal["bearing-seat"]
    name: Text
    face: FaceReference
    seat: Literal["bore", "shaft"]
    rotating: Literal["shaft", "housing"]
    standard: BearingReference
    at: Vec2 = Field(default=None)
    depth_mm: Length = Field(default=None)
    at_mm: float = Field(default=None, ge=0, le=_MAX_LENGTH_MM)
    from_far_end: bool = Field(default=None)
    check: BearingSeatCheck = Field(default=None)
    metadata: Metadata

    @model_validator(mode="after")
    def check_placement(self) -> BearingSeatFeature:
        given = self.model_fields_set
        if self.seat == "bore":
            if "at" not in given or given & {"at_mm", "from_far_end"}:
                raise ValueError("a bore seat is placed by at, with an optional depth")
        elif "at_mm" not in given or given & {"at", "depth_mm"}:
            raise ValueError("a shaft seat is placed by at_mm from an end")
        return self


class CouplingSeatReference(DocumentModel):
    component: Literal["coupling"]
    size_mm: Length
    bore_mm: Length


class CouplingSeatFeature(DocumentModel):
    """The end of a round shaft turned to take one hub of a jaw coupling (2.43)."""

    id: Text
    kind: Literal["coupling-seat"]
    name: Text
    face: FaceReference
    standard: CouplingSeatReference
    from_far_end: bool = Field(default=None)
    metadata: Metadata


ModifierFeature = (
    CutFeature | HoleFeature | FilletFeature | ChamferFeature | PatternFeature | ThreadFeature | KeywayFeature | RingGrooveFeature
    | SealGrooveFeature
    | BearingSeatFeature
    | CouplingSeatFeature
)


PartFeature = Annotated[
    SketchFeature | ExtrudeFeature | RevolveFeature | LoftFeature | ImportedPrimitiveFeature | FastenerFeature | PlaneFeature
    | ModifierFeature,
    Field(discriminator="kind")
]


class Body(DocumentModel):
    """Identity of the derived solid. Meshes and faces are rebuilt from features, never stored."""

    id: Text
    feature_id: Text
    color: Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]


# Ports, material and provenance


class Frame(DocumentModel):
    origin_mm: Vec3
    z_axis: Vec3
    x_axis: Vec3

    @model_validator(mode="after")
    def check_axes(self) -> Frame:
        dot = sum(a * b for a, b in zip(self.z_axis, self.x_axis, strict=True))
        if abs(math.hypot(*self.z_axis) - 1) > 1e-6 or abs(math.hypot(*self.x_axis) - 1) > 1e-6 or abs(dot) > 1e-6:
            raise ValueError("frame axes must be perpendicular unit vectors")
        return self


class Port(DocumentModel):
    """A connection point on a part. ``frame`` is null while its position is not modeled."""

    id: Text
    name: Text
    kind: Literal["mechanical", "electrical"]
    frame: Frame | None
    face: FaceReference | None
    pins: list[Text] = Records
    # The connector fitted here, for the harness bill of materials, such as "JST XH 3-pin".
    connector: Text = Field(default=None)
    metadata: Metadata


class MaterialReference(DocumentModel):
    material_id: Text
    name: Text


class CustomSource(DocumentModel):
    kind: Literal["custom"]


class LibrarySource(DocumentModel):
    """A part taken from a library, pinned to one version of the item."""

    kind: Literal["library"]
    library_id: Text
    item_id: Text
    version: Text


PartSource = Annotated[CustomSource | LibrarySource, Field(discriminator="kind")]


class ManagedReference(DocumentModel):
    project_id: Annotated[str, Field(pattern=r"^[a-zA-Z0-9-]{1,80}$")]
    asset_id: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
    sha256: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]

    @model_validator(mode="after")
    def check_identity(self) -> ManagedReference:
        if self.asset_id != self.sha256:
            raise ValueError("managed asset identity must equal its content hash")
        return self


# Manufacturing: how a custom part is to be 3D printed. Printability findings and
# time and cost estimates are worked out from this and the geometry, never stored.

LayerHeight = Annotated[float, Field(gt=0, le=1)]


ProcessId = Literal["fdm", "sla", "sls", "cnc-milling", "sheet-metal", "sand-casting", "injection-molding"]


class LimitSource(DocumentModel):
    """The published page a limit was read from."""

    title: Text
    url: Annotated[str, Field(max_length=2048, pattern=r"^https?://\S+$")]


class Limit(DocumentModel):
    # Null means the user entered the value.
    source: LimitSource | None
    note: Text = Field(default=None)


class NumberLimit(Limit):
    value: Positive


class RangeLimit(Limit):
    value: Annotated[list[Positive], Field(min_length=2, max_length=2)]

    @model_validator(mode="after")
    def check_order(self) -> RangeLimit:
        if self.value[0] > self.value[1]:
            raise ValueError("a range runs from its lowest value to its highest")
        return self


class BoxLimit(Limit):
    value: Size3


class OverhangLimit(Limit):
    # Degrees from vertical. Null means the process needs no support.
    value: Annotated[float, Field(ge=0, le=90)] | None


class MachineLimits(DocumentModel):
    """What one machine or shop can make. A limit it does not state is not checked."""

    build_volume_mm: BoxLimit = Field(default=None)
    nozzle_mm: NumberLimit = Field(default=None)
    xy_resolution_mm: NumberLimit = Field(default=None)
    layer_height_mm: RangeLimit = Field(default=None)
    min_wall_mm: NumberLimit = Field(default=None)
    max_overhang_deg: OverhangLimit = Field(default=None)
    min_hole_mm: NumberLimit = Field(default=None)
    min_wall_metal_mm: NumberLimit = Field(default=None)
    min_wall_plastic_mm: NumberLimit = Field(default=None)
    max_hole_depth_ratio: NumberLimit = Field(default=None)
    corner_radius_depth_ratio: NumberLimit = Field(default=None)
    thickness_mm: RangeLimit = Field(default=None)
    min_hole_thickness_ratio: NumberLimit = Field(default=None)
    min_flange_thickness_ratio: NumberLimit = Field(default=None)
    bend_radius_mm: NumberLimit = Field(default=None)


class MachineProfile(DocumentModel):
    id: Text
    name: Text
    process: Literal["fdm", "sla", "sls", "cnc-milling", "sheet-metal"]
    limits: MachineLimits
    materials: Annotated[list[Text], Field(max_length=100)]


class ProcessModel(DocumentModel):
    # The part's own direction the process works along: up from the print bed, toward the
    # cutting tool, out of the sheet, or the way the mold pulls.
    build_direction: Vec3

    @model_validator(mode="after")
    def check_direction(self) -> ProcessModel:
        if abs(math.hypot(*self.build_direction) - 1) > 1e-6:
            raise ValueError("a build direction is a unit vector")
        return self


class MachineProcess(ProcessModel):
    # A copy of the profile chosen, so the part is checked against the same limits everywhere.
    # Absent means the process's own generic profile.
    machine: MachineProfile = Field(default=None)

    @model_validator(mode="after")
    def check_machine(self) -> MachineProcess:
        if self.machine is not None and self.machine.process != self.process:
            raise ValueError("the machine profile is for another process")
        return self


class FdmPrint(MachineProcess):
    process: Literal["fdm"]
    layer_height_mm: LayerHeight
    infill_percent: Annotated[float, Field(ge=0, le=100)]


class SlaPrint(MachineProcess):
    process: Literal["sla"]
    layer_height_mm: LayerHeight


class SlsPrint(MachineProcess):
    process: Literal["sls"]
    layer_height_mm: LayerHeight


class MachinedProcess(MachineProcess):
    process: Literal["cnc-milling", "sheet-metal"]


class MoldProcess(ProcessModel):
    process: Literal["sand-casting", "injection-molding"]
    # The metal or plastic poured or injected, by its id in the process rule table.
    feedstock: Text


ManufacturingSetup = Annotated[
    FdmPrint | SlaPrint | SlsPrint | MachinedProcess | MoldProcess, Field(discriminator="process")
]


# Fabrication: what is done to a custom part besides forming it. The process label is worked
# out from these, the material and the process setup, and is never stored.


class HeatTreatmentStep(DocumentModel):
    id: Literal["heat-treatment"]
    choice: Literal["none", "quench-temper", "case-harden", "post-cure", "anneal"]


class FinishStep(DocumentModel):
    id: Literal["finish"]
    choice: Literal["as-made", "anodize-2", "anodize-3", "black-oxide", "zinc-plate", "powder-coat", "bead-blast"]


class MarkingStep(DocumentModel):
    id: Literal["marking"]
    choice: Literal["none", "laser", "engrave", "molded-in"]


# One per aspect, identified by it, so each can be proposed and decided on its own.
FabricationStep = Annotated[HeatTreatmentStep | FinishStep | MarkingStep, Field(discriminator="id")]

FabricationAspect = Literal["process", "heat-treatment", "finish", "marking"]


# Design brief


class Requirement(DocumentModel):
    """One thing the design has to meet, and where its value came from."""

    id: Text
    label: Text
    value: float | Text
    unit: Text | None
    provenance: Literal["user-stated", "inferred", "defaulted"]


class Assumption(DocumentModel):
    """A value an analysis rests on that the user set, in place of the built-in one."""

    id: Text
    label: Text
    value: Annotated[float, Field(allow_inf_nan=False)]
    unit: Text | None
    # Why the user holds this value. May be left empty.
    reason: Annotated[str, Field(max_length=4096)]


class DesignBrief(DocumentModel):
    """What the user said they are building, and the requirements recorded from it."""

    # Empty when nothing was said: a starter taken as it is, or requirements added by hand (2.28).
    statement: Annotated[str, Field(max_length=4096, pattern=r"^$|\S")]
    # The domain template that asked the questions. Null when none applies.
    template_id: Text | None
    requirements: list[Requirement] = Records

    @model_validator(mode="after")
    def check_requirements(self) -> DesignBrief:
        _unique(self.requirements, "requirement")
        return self


# Reference links


class CitedReference(DocumentModel):
    """What a link points at, copied from the index entry.

    The copy keeps a design readable where the index lacks the entry, and pins the edition.
    """

    entry_id: Text
    kind: Literal["standard", "regulation", "datasheet", "library-part", "advisory-rule"]
    issuing_body: Text
    identifier: Text
    edition: Text | None
    title: Text
    # Rendered as a link, so only web addresses are accepted.
    url: Annotated[str, Field(max_length=2048, pattern=r"^https?://[^\s]+$")] | None


class ReferenceLink(DocumentModel):
    """One requirement cross-referenced against one reference, with the recorded judgement."""

    id: Text
    requirement_id: Text
    reference: CitedReference
    state: Literal["not-checked", "meets", "does-not-meet", "not-applicable"]
    # Why the state holds. Empty only while the link is not checked.
    reason: Annotated[str, Field(max_length=4096)]

    @model_validator(mode="after")
    def check_reason(self) -> ReferenceLink:
        if self.state != "not-checked" and not self.reason.strip():
            raise ValueError("a recorded compliance state needs a reason")
        return self


# Proposals: automated changes waiting for the user's decision


class ProposalParameter(DocumentModel):
    """One input of the recipe, and where its value came from."""

    name: Text
    label: Text
    value: float | Text
    # Since 2.54 a force in newtons or a torque in newton-metres, as a length is in millimetres.
    unit: Literal["mm", "N", "N·m"] | None
    basis: Literal["stated", "defaulted", "edited"]


class ProposalSource(DocumentModel):
    """What produced a proposal. Proposals sharing ``group_id`` came from one request."""

    recipe_id: Text
    recipe_version: Revision
    group_id: Text
    prompt: Text | None
    parameters: list[ProposalParameter] = Records


class ProposalModel(DocumentModel):
    id: Text
    title: Text
    status: Literal["pending", "accepted", "rejected"]
    source: ProposalSource
    rationale: list[Text] = Records
    requires: list[Text] = Records


class Change(DocumentModel):
    """One record added (no ``before``), removed (no ``after``) or replaced."""

    @model_validator(mode="after")
    def check_sides(self) -> Change:
        before, after = self.before, self.after  # type: ignore[attr-defined]
        if before is None and after is None:
            raise ValueError("a proposed change needs a before or an after")
        if before is not None and after is not None and getattr(before, "id", None) != getattr(after, "id", None):
            raise ValueError("a proposed change cannot rename a record identity")
        return self


class FeatureChange(Change):
    collection: Literal["features"]
    before: PartFeature | None
    after: PartFeature | None


class PortChange(Change):
    collection: Literal["ports"]
    before: Port | None
    after: Port | None


class BodyChange(Change):
    collection: Literal["body"]
    before: Body | None
    after: Body | None


# Studies: what one part is to be analyzed under. A study is a definition only.
# Nothing in it is a result, and whether it is complete is worked out, never stored.

# Where a load or fixture came from. "estimated" is computed from the modeled geometry.
StudyProvenance = Literal["user-stated", "inferred", "defaulted", "estimated"]


class FaceTarget(DocumentModel):
    kind: Literal["face"]
    face: FaceReference


class MateTarget(DocumentModel):
    """The connector frame this component has on one of its mates."""

    kind: Literal["mate"]
    mate_id: Text


# A target that no longer exists is kept, so the study can say which binding broke.
StudyTarget = Annotated[FaceTarget | MateTarget, Field(discriminator="kind")]


class StudyRecord(DocumentModel):
    id: Text
    name: Text
    provenance: StudyProvenance
    reason: Text


class StudyFixture(StudyRecord):
    target: StudyTarget


class GravityLoad(StudyRecord):
    """Acts on the whole part through its mass, so it has no target."""

    kind: Literal["gravity"]
    acceleration_m_s2: Vec3


class ForceLoad(StudyRecord):
    """A total force over the target. A null value has not been decided."""

    kind: Literal["force"]
    target: StudyTarget
    force_n: Vec3 | None


class MomentLoad(StudyRecord):
    """A total moment about the target. A null value has not been decided."""

    kind: Literal["moment"]
    target: StudyTarget
    moment_nm: Vec3 | None


StudyLoad = Annotated[GravityLoad | ForceLoad | MomentLoad, Field(discriminator="kind")]


class Study(DocumentModel):
    """One analysis of one part. Vectors are in the coordinates of the document that holds
    the study: the part's own, or the assembly's at its saved pose."""

    id: Text
    name: Text
    # The component analyzed, in an assembly. Null in a part document.
    instance_id: Text | None
    fixtures: list[StudyFixture] = Records
    loads: list[StudyLoad] = Records
    metadata: Metadata
    # A successful solver result retained with the study. The frontend owns its
    # detailed result shape; this envelope stays open for solver additions.
    solved_result: Metadata | None = None

    @model_validator(mode="after")
    def check_identities(self) -> Study:
        _unique(self.fixtures, "study fixture")
        _unique(self.loads, "study load")
        return self


def _targets(studies: list[Study]) -> list[FaceTarget | MateTarget]:
    records = [record for study in studies for record in [*study.fixtures, *study.loads]]
    return [record.target for record in records if not isinstance(record, GravityLoad)]


def _check_studies(studies: list[Study], subjects: set[str | None], what: str) -> None:
    """Each part or component has at most one study."""

    _unique(studies, "study")
    seen: set[str | None] = set()
    for study in studies:
        if study.instance_id not in subjects:
            raise ValueError(f"a study must analyze {what}")
        if study.instance_id in seen:
            raise ValueError("a part has one study")
        seen.add(study.instance_id)


class StudyLoadChange(Change):
    collection: Literal["studyLoads"]
    study_id: Text
    before: StudyLoad | None
    after: StudyLoad | None


class StudyFixtureChange(Change):
    collection: Literal["studyFixtures"]
    study_id: Text
    before: StudyFixture | None
    after: StudyFixture | None


def _check_proposals(proposals: list[Any]) -> None:
    _unique(proposals, "proposal")
    earlier: set[str] = set()
    for proposal in proposals:
        if set(proposal.requires) - earlier:
            raise ValueError("a proposal may only require an earlier proposal")
        earlier.add(proposal.id)


# Decision records: what was chosen at a design choice, what else was considered and why not.


class DecisionMetric(DocumentModel):
    """One figure an option was compared by. Only a solver run makes a ``result``; everything
    else, catalog values included, is an ``estimate``."""

    key: Text
    label: Text
    value: float | Text | None
    unit: Text | None
    basis: Literal["result", "estimate"]
    # How the figure was obtained, in words.
    method: Text
    # The run a result came from. Null for an estimate.
    source: Text | None

    @model_validator(mode="after")
    def check_source(self) -> DecisionMetric:
        if (self.basis == "result") != (self.source is not None):
            raise ValueError("a result names the run it came from and an estimate has none")
        return self


class DecisionOption(DocumentModel):
    id: Text
    label: Text
    # What choosing it sets: a material and process, or a value of the swept dimension.
    material: MaterialReference | None
    process: Text | None
    value_mm: Length | None
    metrics: list[DecisionMetric] = Records
    # Why it was not chosen. Null on the chosen option.
    rejected_reason: Text | None


class DecisionParameter(DocumentModel):
    """The feature dimension a sweep varies."""

    feature_id: Text
    field: Literal["depthMm", "diameterMm", "radiusMm", "distanceMm"]
    label: Text


class DecisionRequirement(DocumentModel):
    """A requirement the decision serves, copied from the design brief that records it."""

    document_id: Text
    requirement_id: Text
    label: Text
    value: Text


class DecisionEvent(DocumentModel):
    """One time the decision was recorded or changed."""

    at: Text
    chosen: Text
    reason: Text
    author: Literal["user", "automation"]


class DecisionBasis(DocumentModel):
    """What a fabrication recommendation rests on. A rule of thumb says so."""

    kind: Literal["process-rule", "material-data", "standard", "published", "rule-of-thumb", "your-choice"]
    text: Text
    source: LimitSource | None

    @model_validator(mode="after")
    def check_source(self) -> DecisionBasis:
        if self.kind in ("standard", "published") and self.source is None:
            raise ValueError("a standard or a published basis names its source")
        if self.kind in ("rule-of-thumb", "your-choice") and self.source is not None:
            raise ValueError("a rule of thumb or your own choice cites no source")
        return self


class DecisionEvidence(DocumentModel):
    """Something a decision rests on besides the user's word, which is its ``reason``. An
    ``analysis`` names the entry of the Checks panel that judges it (a study's is
    ``study:<id>``): its state is read from that entry, never stored. A hand calculation
    shows its working step by step; a rule of thumb says so."""

    id: Text
    kind: Literal["analysis", "hand-calculation", "rule-of-thumb"]
    # The Checks entry an analysis is read from. Null for the other kinds.
    check: Text | None
    # What it is: the check as it was titled when linked, what was calculated, or the rule.
    title: Text
    # The working of a hand calculation, one step each. Empty for the other kinds.
    steps: Annotated[list[Text], Field(max_length=20)]

    @model_validator(mode="after")
    def check_kind(self) -> DecisionEvidence:
        if (self.kind == "analysis") != (self.check is not None):
            raise ValueError("an analysis names its check, and nothing else does")
        if (self.kind == "hand-calculation") != bool(self.steps):
            raise ValueError("a hand calculation shows its steps, and nothing else does")
        return self


class Decision(DocumentModel):
    id: Text
    kind: Literal["material-process", "parameter", "fabrication", "other"]
    question: Text
    # The component decided about, in an assembly. Null for the document itself.
    instance_id: Text | None
    # Names the subject, so a record still reads after its component is removed.
    subject: Text
    parameter: DecisionParameter | None
    options: Annotated[list[DecisionOption], Field(min_length=2, max_length=64)]
    chosen_id: Text
    reason: Text
    requirements: list[DecisionRequirement] = Records
    references: list[CitedReference] = Records
    author: Literal["user", "automation"]
    history: Annotated[list[DecisionEvent], Field(min_length=1, max_length=1000)]
    # Fingerprints the geometry and study the figures were worked out from, to tell when they
    # are out of date.
    inputs: Text | None
    # Only a fabrication decision has these: which part of fabrication it decides, and what
    # the choice rests on.
    aspect: FabricationAspect = Field(default=None)
    basis: list[DecisionBasis] = Field(default=None, min_length=1, max_length=20)
    # Optional in the same way: what the choice rests on besides the user's word.
    evidence: list[DecisionEvidence] = Field(default=None, min_length=1, max_length=40)
    metadata: Metadata

    @model_validator(mode="after")
    def check_options(self) -> Decision:
        ids = _unique(self.options, "decision option")
        _unique(self.evidence or [], "decision evidence")
        if self.chosen_id not in ids:
            raise ValueError("the chosen option must be one of those considered")
        if any((option.id == self.chosen_id) != (option.rejected_reason is None) for option in self.options):
            raise ValueError("every option but the chosen one needs a reason for rejecting it")
        if (self.parameter is None) == (self.kind == "parameter"):
            raise ValueError("a parameter decision, and only that, names the parameter")
        fabrication = self.kind == "fabrication"
        if (self.aspect is not None) != fabrication or (self.basis is not None) != fabrication:
            raise ValueError("a fabrication decision, and only that, names its aspect and its basis")
        return self


class ManufacturingChange(Change):
    collection: Literal["manufacturing"]
    before: ManufacturingSetup | None
    after: ManufacturingSetup | None


class FabricationChange(Change):
    collection: Literal["fabrication"]
    before: FabricationStep | None
    after: FabricationStep | None


class DecisionChange(Change):
    collection: Literal["decisions"]
    before: Decision | None
    after: Decision | None


PartDelta = Annotated[
    FeatureChange | PortChange | BodyChange | StudyLoadChange | StudyFixtureChange
    | ManufacturingChange | FabricationChange | DecisionChange,
    Field(discriminator="collection"),
]


class PartProposal(ProposalModel):
    changes: Annotated[list[PartDelta], Field(min_length=1, max_length=1000)]


# Drawings


ShortNote = Annotated[str, Field(max_length=256)]


class DrawingExtraDimension(DocumentModel):
    """A dimension the user added between two positions along one axis of the part."""

    axis: Literal["x", "y", "z"]
    start: Text
    end: Text


class DrawingTolerance(DocumentModel):
    """A tolerance or fit written after one dimension, such as "H7" or "±0.05"."""

    dimension: Text
    text: Annotated[str, Field(min_length=1, max_length=64, pattern=r"\S")]


class DrawingSetup(DocumentModel):
    """What the user decided about a part's 2D drawing. Views and dimensions are generated from
    the solid and never stored."""

    projection: Literal["first-angle", "third-angle"]
    sheet: Literal["auto", "A4", "A3"]
    # An ISO 2768-1 tolerance class. The standard is referenced by name, not reproduced.
    general_tolerance: Literal["f", "m", "c", "v"] | None
    surface_finish: ShortNote
    finish: ShortNote
    heat_treatment: ShortNote
    notes: Annotated[str, Field(max_length=2000)]
    # Generated dimensions left off the sheet, by id.
    hidden: list[Text] = Field(max_length=1000)
    added: list[DrawingExtraDimension] = Records
    tolerances: list[DrawingTolerance] = Records

    @model_validator(mode="after")
    def check_entries(self) -> DrawingSetup:
        if len(set(self.hidden)) != len(self.hidden):
            raise ValueError("a dimension is left off once")
        if len({item.dimension for item in self.tolerances}) != len(self.tolerances):
            raise ValueError("a dimension has one tolerance")
        return self


# Parts and assemblies


class OnePiece(DocumentModel):
    """The user requires the part to be made in one piece, whatever it is made on."""

    reason: str = Field(max_length=500)


def _sketches_used_by(feature: Any) -> list[str]:
    """The sketches a feature is built from: none, one, or a loft's profiles."""

    if isinstance(feature, ExtrudeFeature | RevolveFeature | CutFeature):
        return [feature.sketch_id]
    return list(feature.sketch_ids) if isinstance(feature, LoftFeature) else []


def _feature_faces(feature: Any) -> list[FaceReference]:
    """The faces a feature is placed on or built from."""

    def of(base: Any) -> list[FaceReference]:
        return [base.face] if isinstance(base, FacePlaneBase) else []

    if isinstance(feature, HoleFeature | ThreadFeature | KeywayFeature | RingGrooveFeature | SealGrooveFeature | BearingSeatFeature | CouplingSeatFeature):
        return [feature.face]
    if isinstance(feature, FilletFeature | ChamferFeature):
        return [face for edge in feature.edges for face in edge.faces]
    if isinstance(feature, PlaneFeature):
        definition = feature.definition
        if isinstance(definition, OffsetPlane):
            return of(definition.from_)
        return [face for point in definition.points if isinstance(point, CornerPoint) for face in point.faces]
    if isinstance(feature, PatternFeature):
        layout = feature.layout
        if isinstance(layout, MirrorLayout):
            return of(layout.about)
        if isinstance(layout, CircularLayout):
            return [] if isinstance(layout.around, str) else [layout.around]
        runs = [layout, *([layout.second] if layout.second is not None else [])]
        return [face for run in runs if not isinstance(run.along, str) for face in run.along.faces]
    return []


def _check_plane_feature(feature: PlaneFeature, plane_ids: set[str], sketches: dict[str, SketchFeature]) -> None:
    definition = feature.definition
    if isinstance(definition, OffsetPlane):
        if isinstance(definition.from_, PlanePlaneBase) and definition.from_.plane_id not in plane_ids:
            raise ValueError("a plane is offset from a datum plane or an earlier plane")
        return
    for point in definition.points:
        if not isinstance(point, SketchPlanePoint):
            continue
        sketch = sketches.get(point.sketch_id)
        if sketch is None or all(item.id != point.point_id for item in sketch.points):
            raise ValueError("a plane goes through a point of an earlier sketch")


# A measured limb (2.37): a reference to design around, never a part. Health information, so the
# frontend leaves it out of a shared or exported file unless the user includes it.

Measure = Annotated[float, Field(ge=0, le=_MAX_LENGTH_MM)]


class PhotoReading(DocumentModel):
    """What photos made of one line (2.41). The photos themselves are never kept."""

    distance_mm: Measure
    circumference_mm: Measure
    width_mm: Measure
    used: Annotated[list[Literal["around", "width"]], Field(max_length=2)]


class BodyReading(DocumentModel):
    """One cross-section. A value not typed yet is null."""

    id: Text
    distance_mm: Measure | None
    circumference_mm: Measure | None
    width_mm: Measure | None
    method: Literal["calipers", "books", "ruler", "estimate"] | None
    # Optional (2.41).
    photo: PhotoReading = Field(default=None)


class BodyPoint(DocumentModel):
    id: Text
    kind: Literal["bony", "sore", "scar", "other"]
    name: Annotated[str, Field(max_length=4096)]
    distance_mm: Measure | None
    around: Literal[
        "top", "top-thumb", "thumb", "under-thumb", "underneath", "under-little", "little", "top-little"
    ]


class HandMeasure(DocumentModel):
    """A hand's two sizes by ruler, each null until typed: from the wrist crease to the tip of the middle finger,
    and across the knuckles of the four fingers (2.51)."""

    length_mm: Measure | None
    breadth_mm: Measure | None


class MeasuredReference(DocumentModel):
    id: Text
    kind: Literal["forearm"]
    arm: Literal["left", "right"] | None
    readings: Annotated[list[BodyReading], Field(max_length=50)]
    points: Annotated[list[BodyPoint], Field(max_length=200)]
    posture: Annotated[str, Field(max_length=4096)]
    taken_on: Annotated[str, Field(pattern=r"^([0-9]{4}-[0-9]{2}-[0-9]{2})?$")]
    notes: Annotated[str, Field(max_length=10000)]
    # Optional (2.51): the hand past the wrist crease, for a hand assist.
    hand: HandMeasure = Field(default=None)
    # Optional (2.53): the forearm's own length, from the wrist crease to the elbow.
    forearm_length_mm: Length = Field(default=None)

    @model_validator(mode="after")
    def check_identities(self) -> MeasuredReference:
        _unique(self.readings, "body reading")
        _unique(self.points, "body point")
        return self


class PartDocument(DocumentModel):
    kind: Literal["part"]
    id: Text
    definition_id: Text
    revision: Revision
    version_id: Text
    name: Text
    units: Units
    metadata: Metadata
    # Optional: absent rather than null, so the default is never validated or written.
    managed_dependencies: list[ManagedReference] = Field(default=None, max_length=1000)
    origin: Vec3
    datum_planes: Annotated[list[DatumPlane], Field(min_length=3, max_length=3)]
    features: list[PartFeature] = Records
    body: Body | None
    ports: list[Port] = Records
    material: MaterialReference | None
    source: PartSource
    proposals: list[PartProposal] = Records
    # Optional, like the dependencies above: only a studied part has one.
    studies: list[Study] = Field(default=None, max_length=1000)
    # Optional in the same way: absent while no process has been chosen.
    manufacturing: ManufacturingSetup = Field(default=None)
    # Heat treatment, finish and marking, each absent until decided.
    fabrication: list[FabricationStep] = Field(default=None, max_length=3)
    decisions: list[Decision] = Field(default=None, max_length=1000)
    # Optional in the same way: absent until the user changes something about the drawing.
    drawing: DrawingSetup = Field(default=None)
    # Optional in the same way: absent unless the user requires one piece.
    one_piece: OnePiece = Field(default=None)
    # Optional in the same way: the mass, in kilograms, of the real part on a scale.
    measured_mass_kg: Annotated[float, Field(gt=0, le=1e6)] = Field(default=None)
    # Optional (2.37): a measured limb to design around.
    measured_reference: MeasuredReference = Field(default=None)

    @model_validator(mode="after")
    def check_references(self) -> PartDocument:
        if any(self.origin):
            raise ValueError("part origin is local zero")
        plane_ids = _unique(self.datum_planes, "datum plane")
        if len({plane.plane for plane in self.datum_planes}) != 3:
            raise ValueError("the three default datum planes are required")
        feature_ids = _unique(self.features, "feature")
        sketches: dict[str, SketchFeature] = {}
        used_sketches: set[str] = set()
        made: set[str] = set()  # features that make faces, in history order
        sources: set[str] = set()  # cuts, holes and patterns, which can be copied
        solid: ExtrudeFeature | RevolveFeature | LoftFeature | ImportedPrimitiveFeature | FastenerFeature | None = None
        planes = set(plane_ids)  # datum planes, then each plane feature as it is made
        for feature in self.features:
            if isinstance(feature, SketchFeature):
                if feature.face is None and feature.plane_id not in planes:
                    raise ValueError("sketch has a missing datum plane")
                if feature.face is not None and feature.face.feature_id not in made:
                    raise ValueError("a sketch is on a face that no earlier feature makes")
                sketches[feature.id] = feature
                continue
            if any(face.feature_id not in made for face in _feature_faces(feature)):
                raise ValueError("a feature refers to a face that no earlier feature makes")
            if isinstance(feature, PlaneFeature):
                _check_plane_feature(feature, planes, sketches)
                planes.add(feature.id)
                continue
            for sketch_id in _sketches_used_by(feature):
                source = sketches.get(sketch_id)
                if source is None:
                    raise ValueError("a feature must depend on an earlier sketch")
                if sketch_id in used_sketches:
                    raise ValueError("a sketch drives one feature")
                used_sketches.add(sketch_id)
                source.check_closed_loop()
                if isinstance(feature, RevolveFeature) and not any(
                    entity.id == feature.axis_id and isinstance(entity, SketchLine) for entity in source.entities
                ):
                    raise ValueError("a revolve turns about a line of its own sketch")
            if isinstance(feature, ImportedPrimitiveFeature | FastenerFeature):
                if solid is not None:
                    raise ValueError("an imported primitive is a part's only solid")
                solid = feature
            elif isinstance(feature, ExtrudeFeature | RevolveFeature | LoftFeature):
                # The first one makes the solid, and each later one adds to it.
                if isinstance(solid, ImportedPrimitiveFeature | FastenerFeature):
                    raise ValueError("an imported primitive or a standard part cannot be added to")
                solid = solid or feature
            else:
                if not isinstance(solid, ExtrudeFeature | RevolveFeature | LoftFeature):
                    raise ValueError("cut, hole, fillet and chamfer need an earlier extrusion, revolve or loft")
                if isinstance(feature, PatternFeature):
                    if len(set(feature.sources)) != len(feature.sources) or not set(feature.sources) <= sources:
                        raise ValueError("a pattern copies earlier cuts, holes and patterns")
                    about = feature.layout.about if isinstance(feature.layout, MirrorLayout) else None
                    if isinstance(about, PlanePlaneBase) and about.plane_id not in planes:
                        raise ValueError("a mirror is about a datum plane, an earlier plane or a face")
                if isinstance(feature, CutFeature | HoleFeature | PatternFeature):
                    sources.add(feature.id)
            if not isinstance(feature, ThreadFeature):
                made.add(feature.id)
        if self.body is None:
            if solid is not None:
                raise ValueError("solid feature is missing its body identity")
        elif solid is None or self.body.feature_id != solid.id:
            raise ValueError("invalid solid body or feature dependency")
        _check_proposals(self.proposals)
        for proposal in self.proposals:
            for change in proposal.changes:
                proposed = change.after if isinstance(change, FeatureChange) else None
                if isinstance(proposed, SketchFeature) and proposed.face is None and proposed.plane_id not in planes:
                    raise ValueError("sketch has a missing datum plane")
        if (self.manufacturing is not None and self.source.kind == "library"
                and self.source.library_id != USER_LIBRARY_ID):
            raise ValueError("a standard part is bought, not made")
        if (self.drawing is not None and self.source.kind == "library"
                and self.source.library_id != USER_LIBRARY_ID):
            raise ValueError("a standard part is not drawn for manufacture")
        if (self.one_piece is not None and self.source.kind == "library"
                and self.source.library_id != USER_LIBRARY_ID):
            raise ValueError("a standard part is bought, not made")
        if (self.measured_mass_kg is not None and self.source.kind == "library"
                and self.source.library_id != USER_LIBRARY_ID):
            raise ValueError("a standard part weighs what its library publishes")
        if self.fabrication and self.source.kind == "library" and self.source.library_id != USER_LIBRARY_ID:
            raise ValueError("a standard part is bought, not made")
        _unique(self.fabrication or [], "fabrication step")
        _unique(self.ports, "port")
        _check_studies(self.studies or [], {None}, "this part")
        _unique(self.decisions or [], "decision")
        if any(decision.instance_id is not None for decision in self.decisions or []):
            raise ValueError("a part decision has no component")
        if any(target.kind == "mate" for target in _targets(self.studies or [])):
            raise ValueError("a part study has no mates to bind to")
        if any(port.face is not None and port.face.feature_id not in feature_ids for port in self.ports):
            raise ValueError("port face refers to a missing feature")
        return self


class PartReference(DocumentModel):
    document_id: Text
    definition_id: Text
    revision: Revision
    version_id: Text
    managed: ManagedReference = Field(default=None)


Demand = Annotated[float, Field(ge=0, le=1e9)]


class InstanceDemand(DocumentModel):
    """What the design asks of a placed library part, as its author states it. The margin against the
    part's rating is worked out when shown and never stored. A quantity left out is not checked."""

    axial_n: Demand = Field(default=None)
    shear_n: Demand = Field(default=None)
    radial_n: Demand = Field(default=None)
    torque_nm: Demand = Field(default=None)
    speed_rpm: Demand = Field(default=None)
    temperature_c: Annotated[float, Field(ge=-273.15, le=1e5)] = Field(default=None)
    safety_factor: Annotated[float, Field(ge=1, le=100)]


# The places in the wiring plan a placed part or a plan node can be tagged for (2.26).
WiringRole = Literal[
    "controller", "yaw-driver", "elbow-driver", "supply", "converter", "fuse", "stop", "relay",
    "yaw-end-stop", "elbow-end-stop", "yaw-motor", "elbow-motor", "servo",
    # The two motion sensors of a wrist control (2.46).
    "hand-sensor", "forearm-sensor",
]


class ShearPlane(DocumentModel):
    """How a placed screw or pin is loaded across. A null count is the parts it holds."""

    count: Annotated[int, Field(ge=1, le=8)] | None
    through: Literal["threads", "shank"]
    # Optional (2.39): a pin's shear strength of the designer's own, in place of the table's.
    strength_mpa: Annotated[float, Field(gt=0, le=1e5)] = Field(default=None)


class AssemblyInstance(DocumentModel):
    """One placement of a pinned part version. Transform is position plus XYZ Euler rotation."""

    id: Text
    name: Text
    reference: PartReference
    position_mm: Vec3
    rotation_rad: Vec3
    grounded: bool
    demand: InstanceDemand = Field(default=None)
    metadata: Metadata
    # Optional (2.26): what this component is in the wiring.
    wiring_role: WiringRole = Field(default=None)
    # Optional (2.30): a screw's shear planes where the joint does not show them.
    shear_plane: ShearPlane = Field(default=None)


class MateEnd(DocumentModel):
    """One side of a mate: a connector on an instance.

    ``frame`` is in the instance's part coordinates. When it is null the named port's
    frame applies, and with neither the mate keeps the placement it was saved with.
    """

    instance_id: Text
    port_id: Text | None
    frame: Frame | None


Range = Annotated[list[float], Field(min_length=2, max_length=2)]


class MateLimits(DocumentModel):
    translation_mm: Range | None
    rotation_rad: Range | None

    @model_validator(mode="after")
    def check_order(self) -> MateLimits:
        if any(limit is not None and limit[0] > limit[1] for limit in (self.translation_mm, self.rotation_rad)):
            raise ValueError("mate limits must be [minimum, maximum]")
        return self


Speed = Annotated[float, Field(gt=0)]


class MateDrive(DocumentModel):
    """What a driven joint has to do, recorded for sizing a motor later. Null means not stated."""

    rotation_rad_per_s: Speed | None
    translation_mm_per_s: Speed | None
    rotation_rad: Range | None
    translation_mm: Range | None

    @model_validator(mode="after")
    def check_order(self) -> MateDrive:
        if any(span is not None and span[0] > span[1] for span in (self.rotation_rad, self.translation_mm)):
            raise ValueError("a drive range must be [minimum, maximum]")
        return self


class MateCoupling(DocumentModel):
    """A slider that rides a rack turned by a pinion: its travel is the pinion's turn times its radius.

    ``mate_id`` names the revolute mate of the pinion. ``opposite`` slides the other way, so
    the two jaws of a parallel gripper open and close together on one pinion.
    """

    mate_id: Text
    pinion_radius_mm: Annotated[float, Field(gt=0, le=1000, allow_inf_nan=False)]
    opposite: bool = Field(default=None)


class Mate(DocumentModel):
    """A joint between two instances. The workspace solves open chains of these.

    Its freedom is the second end's frame seen from the first: rotation about and
    translation along Z, or for ``planar`` translation in X and Y. ``translationMm``
    limits each translation and ``rotationRad`` the rotation.

    ``motion`` says how that freedom is used: ``static`` holds the joint where it is,
    ``driven`` is moved by an actuator and ``free`` moves passively. Null is not
    declared and reads as free. A fastened mate is static whatever it says.
    """

    id: Text
    name: Text
    kind: Literal["fastened", "revolute", "slider", "cylindrical", "planar", "unspecified"]
    ends: Annotated[list[MateEnd], Field(min_length=2, max_length=2)]
    motion: Literal["static", "driven", "free"] | None
    limits: MateLimits | None
    # Optional, so earlier mates stay as they were.
    drive: MateDrive = Field(default=None)
    # Optional: a slider that follows the turn of another mate through a pinion (2.24).
    coupling: MateCoupling = Field(default=None)
    metadata: Metadata

    @model_validator(mode="after")
    def check_drive(self) -> Mate:
        if self.drive is not None and self.motion != "driven":
            raise ValueError("only a driven mate carries a drive")
        if self.coupling is not None:
            if self.kind != "slider":
                raise ValueError("only a slider follows a pinion")
            if self.coupling.mate_id == self.id:
                raise ValueError("a mate cannot follow itself")
        return self


# System tree: what a design breaks down into, independent of how it is mated


class NodeOrigin(DocumentModel):
    """The template entry, and the requirements, that produced a node."""

    template_id: Text
    template_version: Revision
    node_key: Text
    requirement_ids: list[Text] = Records


class SystemNode(DocumentModel):
    """A subassembly, or a part pinned in ``parts``. A part may still have no solid."""

    id: Text
    parent_id: Text | None
    kind: Literal["subassembly", "part"]
    name: Text
    role: Text
    fidelity: Literal["placeholder", "approximate", "detailed"]
    fidelity_source: Literal["template", "user"]
    part: PartReference | None
    origin: NodeOrigin | None
    metadata: Metadata
    # Optional (2.26): what the part that stands for this node is in the wiring.
    wiring_role: WiringRole = Field(default=None)

    @model_validator(mode="after")
    def check_kind(self) -> SystemNode:
        if (self.part is None) != (self.kind == "subassembly"):
            raise ValueError("a part node refers to a part and a subassembly does not")
        return self


class ReferenceRelationship(DocumentModel):
    id: Text
    kind: Literal["reference"]
    instance_ids: Annotated[list[Text], Field(min_length=1)]
    metadata: Metadata


class PartChange(Change):
    collection: Literal["parts"]
    before: PartDocument | None
    after: PartDocument | None


class InstanceChange(Change):
    collection: Literal["instances"]
    before: AssemblyInstance | None
    after: AssemblyInstance | None


class MateChange(Change):
    collection: Literal["mates"]
    before: Mate | None
    after: Mate | None


class NodeChange(Change):
    collection: Literal["nodes"]
    before: SystemNode | None
    after: SystemNode | None


AssemblyDelta = Annotated[
    PartChange | InstanceChange | MateChange | NodeChange | StudyLoadChange | StudyFixtureChange,
    Field(discriminator="collection"),
]


# Wiring: nets say what is connected, cable routes say where the wire runs


class PortEnd(DocumentModel):
    """An electrical port on one instance."""

    instance_id: Text
    port_id: Text


class NetPin(PortEnd):
    pin: Text


class UnusedPin(NetPin):
    """A pin the design leaves unconnected on purpose, and why (2.25)."""

    reason: Annotated[str, Field(min_length=1, max_length=500)]

    @model_validator(mode="after")
    def check_reason(self) -> UnusedPin:
        if not self.reason.strip():
            raise ValueError("an unused pin says why")
        return self


class Net(DocumentModel):
    """Pins that are electrically one. With more than two, each is wired from the first."""

    id: Text
    name: Text
    signal: Literal["power", "ground", "signal", "data"]
    gauge_awg: Annotated[int, Field(ge=0, le=40)]
    pins: Annotated[list[NetPin], Field(min_length=2, max_length=1000)]
    # Optional, absent rather than null: the current the user says each wire of the net carries, in
    # amperes. Nothing is assumed: a wire with none has not been checked for heat.
    current_a: Annotated[float, Field(ge=0, le=1000, allow_inf_nan=False)] = Field(default=None)
    # Optional: the temperature rating of the wire's insulation, in degrees Celsius, where it is not
    # the lowest the ampacity table lists.
    insulation_c: Annotated[int, Field(ge=60, le=450)] = Field(default=None)
    metadata: Metadata


class RouteWaypoint(DocumentModel):
    """A point the wire passes, in one instance's part coordinates, so it moves with it."""

    instance_id: Text
    at_mm: Vec3


class CableRoute(DocumentModel):
    """What the user decided about the wires between two connectors. A null field is automatic."""

    id: Text
    ends: Annotated[list[PortEnd], Field(min_length=2, max_length=2)]
    via: Annotated[list[RouteWaypoint], Field(max_length=100)] | None
    # The length every wire of the run is cut to.
    length_mm: Length | None
    # From the cable's datasheet. Null uses an estimate from the wire gauges.
    min_bend_radius_mm: Length | None
    metadata: Metadata


class AssemblyProposal(ProposalModel):
    changes: Annotated[list[AssemblyDelta], Field(min_length=1, max_length=1000)]


class GraspPoint(DocumentModel):
    """Where a gripper holds a part, in one instance's part coordinates, so it moves with it."""

    instance_id: Text
    at_mm: Vec3
    # How the point was found: the middle between the jaws, or typed.
    basis: Literal["between-jaws", "entered"]


class WristControl(DocumentModel):
    """Two motion sensors, on the back of the hand and on the forearm, whose angle between them opens and closes the gripper.

    A wrist raised to ``open_above_rad`` for ``open_hold_s`` opens it, one lowered to ``close_below_rad`` closes it,
    and between the two it stays as it is. The angle is positive with the back of the hand toward the forearm.
    """

    hand_sensor_id: Text
    forearm_sensor_id: Text
    open_above_rad: Annotated[float, Field(ge=-1.6, le=1.6)]
    close_below_rad: Annotated[float, Field(ge=-1.6, le=1.6)]
    open_hold_s: Annotated[float, Field(ge=0, le=5)]


# From the head down.
BodyRegion = Literal[
    "head-neck", "shoulder", "upper-arm", "elbow", "forearm", "wrist", "hand", "trunk", "hip", "thigh", "knee", "lower-leg", "foot",
]
_BODY_REGIONS: tuple[str, ...] = get_args(BodyRegion)
# The regions that are an arm and those that are a leg: each group takes its own side.
_ARM_REGIONS = ("shoulder", "upper-arm", "elbow", "forearm", "wrist", "hand")
_LEG_REGIONS = ("hip", "thigh", "knee", "lower-leg", "foot")
BodySide = Literal["left", "right", "both"]


class PersonBrief(DocumentModel):
    """The person a design is for, picked on the body outline: the regions of the body, the side of the arms, the side of the legs and the standing height.

    ``regions`` names each region once, from the head down. The standard body proportions are scaled to ``height_mm``.
    ``arms`` is ``left``, ``right`` or ``both`` when any region is an arm region, and null otherwise. ``legs`` is the same
    for the leg regions. The head and neck and the chest and back have no side (2.55; before it one ``side`` served both).
    """

    regions: Annotated[list[BodyRegion], Field(min_length=1, max_length=len(_BODY_REGIONS), json_schema_extra={"uniqueItems": True})]
    arms: BodySide | None
    legs: BodySide | None
    height_mm: Annotated[float, Field(ge=500, le=2500)]

    @model_validator(mode="after")
    def _regions_in_order_and_sides_match(self) -> "PersonBrief":
        order = [_BODY_REGIONS.index(region) for region in self.regions]
        if any(later <= earlier for earlier, later in zip(order, order[1:])):
            raise ValueError("the regions of the body are each named once, from the head down")
        if (self.arms is None) != (not any(region in _ARM_REGIONS for region in self.regions)):
            raise ValueError("a design for a person has a side for the arms when any of its regions is an arm region, and only then")
        if (self.legs is None) != (not any(region in _LEG_REGIONS for region in self.regions)):
            raise ValueError("a design for a person has a side for the legs when any of its regions is a leg region, and only then")
        return self


class LayoutJoint(DocumentModel):
    """What meets at a layout point moves about, or along, this unit axis."""

    kind: Literal["turns", "slides"]
    axis: Vec3


class LayoutPoint(DocumentModel):
    """A point of the layout, in assembly coordinates."""

    id: Text
    name: Text
    at_mm: Vec3
    # Held by the ground or the machine's frame.
    fixed: bool = Field(default=None)
    joint: LayoutJoint = Field(default=None)


class HollowSection(DocumentModel):
    """A round tube along a link: its outside diameter and its wall, so its bore is the diameter less twice the wall (2.47).

    A wall of half the diameter leaves no bore, a solid rod.
    """

    outer_mm: Length
    wall_mm: Length

    @model_validator(mode="after")
    def check_wall(self) -> HollowSection:
        if self.wall_mm > self.outer_mm / 2:
            raise ValueError("a tube wall is at most half its outside diameter")
        return self


class LayoutLink(DocumentModel):
    kind: Literal["link"]
    from_: Text = Field(alias="from")
    to: Text
    width_mm: Length
    thickness_mm: Length
    # Optional (2.47): the link is a round tube, weighed and checked as hollow.
    hollow: HollowSection = Field(default=None)


class LayoutBox(DocumentModel):
    """An envelope standing centred on a point."""

    kind: Literal["box"]
    at_id: Text
    size_mm: Annotated[list[Length], Field(min_length=3, max_length=3)]


class StandIn(DocumentModel):
    """A named part of the plan, drawn before it is designed."""

    id: Text
    name: Text
    shape: Annotated[LayoutLink | LayoutBox, Field(discriminator="kind")]
    # What the user says it weighs.
    mass_kg: Annotated[float, Field(ge=0, le=100000, allow_inf_nan=False)] = Field(default=None)
    # A link's mass for each metre of its length, from the material it is made of (2.49).
    kg_per_metre: Annotated[float, Field(ge=0, le=10000, allow_inf_nan=False)] = Field(default=None)
    # The stated mass is a guess to keep room for something not chosen yet, not a part chosen (2.49).
    allowance: bool = Field(default=None)
    # The part designed for it, once one has been started.
    part_id: Text = Field(default=None)
    # The group of the system tree it stands for, which its part is planned under.
    node_id: Text = Field(default=None)
    # Optional (2.47): what a link is made of. Without one it is taken as printed PLA.
    material_id: Text = Field(default=None)


class CableRope(DocumentModel):
    """The cable chosen for a tendon, with the figures copied from the library item (2.32)."""

    item_id: Text = Field(default=None)
    item_version: Text = Field(default=None)
    construction: Literal["steel-7x7", "steel-7x19", "hmpe", "other"] = Field(default=None)
    diameter_mm: Annotated[float, Field(gt=0, le=100, allow_inf_nan=False)] = Field(default=None)
    breaking_n: Annotated[float, Field(gt=0, le=10000000, allow_inf_nan=False)] = Field(default=None)


class CableFitting(DocumentModel):
    """What a cable runs over, or is held by, at one of its points (2.32)."""

    point_id: Text
    kind: Literal["bearing", "bushed", "guide"] = Field(default=None)
    diameter_mm: Annotated[float, Field(gt=0, le=10000, allow_inf_nan=False)] = Field(default=None)
    other_side: bool = Field(default=None)
    efficiency: Annotated[float, Field(ge=0.5, le=1, allow_inf_nan=False)] = Field(default=None)
    friction: Annotated[float, Field(ge=0, le=2, allow_inf_nan=False)] = Field(default=None)
    holds_n: Annotated[float, Field(gt=0, le=10000000, allow_inf_nan=False)] = Field(default=None)


class CableDrive(DocumentModel):
    """A cable wound on a drum at its first point by the motor of a turning joint, so its tension follows what that joint holds (2.48)."""

    point_id: Text
    drum_diameter_mm: Annotated[float, Field(gt=0, le=10000, allow_inf_nan=False)]


class LayoutCable(DocumentModel):
    """A tensioned cable from its first point, over the pulleys between, to its last."""

    id: Text
    name: Text
    via: Annotated[list[Text], Field(min_length=2, max_length=100)]
    tension_n: Annotated[float, Field(ge=0, le=1000000, allow_inf_nan=False)]
    drive: CableDrive = Field(default=None)
    rope: CableRope = Field(default=None)
    termination_share: Annotated[float, Field(gt=0, le=1, allow_inf_nan=False)] = Field(default=None)
    safety_factor: Annotated[float, Field(ge=1, le=100, allow_inf_nan=False)] = Field(default=None)
    fittings: list[CableFitting] = Field(default=None, max_length=100)
    # The cable's mass for each metre of its length (2.49).
    kg_per_metre: Annotated[float, Field(ge=0, le=10000, allow_inf_nan=False)] = Field(default=None)


class Layout(DocumentModel):
    """A machine drawn as joint points, stand-ins and tension cables (2.31)."""

    points: Annotated[list[LayoutPoint], Field(max_length=2000)]
    stand_ins: Annotated[list[StandIn], Field(max_length=2000)]
    cables: Annotated[list[LayoutCable], Field(max_length=500)]
    # What the whole machine may weigh, where the design states no weight limit (2.49).
    mass_target_kg: Annotated[float, Field(gt=0, le=1000000, allow_inf_nan=False)] = Field(default=None)

    @model_validator(mode="after")
    def check_references(self) -> Layout:
        point_ids = _unique(self.points, "layout point")
        _unique(self.stand_ins, "stand-in")
        _unique(self.cables, "cable")
        for stand_in in self.stand_ins:
            shape = stand_in.shape
            if isinstance(shape, LayoutLink):
                if shape.from_ == shape.to or not {shape.from_, shape.to} <= point_ids:
                    raise ValueError("a link joins two different points of the layout")
            elif shape.at_id not in point_ids:
                raise ValueError("an envelope stands on a point of the layout")
            if stand_in.kg_per_metre is not None and not isinstance(shape, LayoutLink):
                raise ValueError("a mass for each metre belongs to a link")
        for point in self.points:
            if point.joint is not None and abs(math.hypot(*point.joint.axis) - 1) > 1e-6:
                raise ValueError("a joint axis is a unit vector")
        turning = {point.id for point in self.points if point.joint is not None and point.joint.kind == "turns"}
        wound: set[str] = set()
        for cable in self.cables:
            if cable.drive is not None:
                if cable.drive.point_id not in turning:
                    raise ValueError("a cable is wound by a turning joint of the layout")
                if cable.drive.point_id in wound:
                    raise ValueError("a joint winds one cable")
                wound.add(cable.drive.point_id)
            if not set(cable.via) <= point_ids or any(a == b for a, b in zip(cable.via, cable.via[1:])):
                raise ValueError("a cable runs between different points of the layout")
            fitted = [fitting.point_id for fitting in cable.fittings or []]
            if len(set(fitted)) != len(fitted) or not set(fitted) <= set(cable.via):
                raise ValueError("a cable fitting is at one point the cable runs through")
        return self


class AssemblyDocument(DocumentModel):
    kind: Literal["assembly"]
    id: Text
    revision: Revision
    version_id: Text
    name: Text
    units: Units
    metadata: Metadata
    managed_dependencies: list[ManagedReference] = Field(default=None, max_length=1000)
    # Optional, like the dependencies above: only a design started from the intent entry has one.
    brief: DesignBrief = Field(default=None)
    reference_links: list[ReferenceLink] = Field(default=None, max_length=1000)
    # Optional: only a design whose analysis inputs the user changed has any.
    assumptions: list[Assumption] = Field(default=None, max_length=100)
    parts: list[PartDocument] = Records
    instances: list[AssemblyInstance] = Records
    mates: list[Mate] = Records
    nets: list[Net] = Records
    routes: list[CableRoute] = Records
    # Parents come before their children, so the tree cannot loop.
    nodes: list[SystemNode] = Records
    relationships: list[ReferenceRelationship] = Records
    proposals: list[AssemblyProposal] = Records
    studies: list[Study] = Field(default=None, max_length=1000)
    decisions: list[Decision] = Field(default=None, max_length=1000)
    # Optional (2.24): where the gripper holds what it picks up.
    grasp_point: GraspPoint = Field(default=None)
    # Optional (2.46): the wrist that opens and closes the gripper.
    wrist_control: WristControl = Field(default=None)
    # Optional (2.50): the person and the part of their body the design is for.
    person: PersonBrief = Field(default=None)
    # Optional (2.52): the load a person holds in the hand when the motors of an arm are checked for lifting, kg. Without one it is 25 lb.
    lift_load_kg: Annotated[float, Field(gt=0, le=1000, allow_inf_nan=False)] = Field(default=None)
    # Optional (2.31): the machine drawn as joint points, stand-ins and tension cables.
    layout: Layout = Field(default=None)
    # Optional (2.25): pins left unconnected on purpose, each with its reason.
    unused_pins: list[UnusedPin] = Field(default=None, max_length=5000)
    # Optional (2.37): a measured limb to design around.
    measured_reference: MeasuredReference = Field(default=None)
    # Optional (2.55): the second arm's measured limb, for a design for both arms; ``arm`` of each reference says which arm it is.
    other_reference: MeasuredReference = Field(default=None)

    @model_validator(mode="after")
    def check_references(self) -> AssemblyDocument:
        versions: dict[tuple[str, str], PartDocument] = {}
        definitions: dict[str, str] = {}
        for part in self.parts:
            if definitions.setdefault(part.id, part.definition_id) != part.definition_id:
                raise ValueError("a document identity cannot change its part definition identity")
            if (part.id, part.version_id) in versions:
                raise ValueError("duplicate pinned part version")
            versions[part.id, part.version_id] = part
        instance_ids = _unique(self.instances, "instance")
        placed: dict[str, PartDocument] = {}
        for instance in self.instances:
            reference = instance.reference
            part = versions.get((reference.document_id, reference.version_id))
            if part is None or part.definition_id != reference.definition_id or part.revision != reference.revision:
                raise ValueError(f"missing or mismatched part reference: {reference.document_id}")
            if part.body is None:
                raise ValueError("assembly instance references an empty part")
            placed[instance.id] = part
        _check_studies(self.studies or [], set(placed), "a component of this assembly")
        _unique(self.decisions or [], "decision")
        _unique(self.assumptions or [], "assumption")
        _unique(self.mates, "mate")
        for mate in self.mates:
            if mate.ends[0].instance_id == mate.ends[1].instance_id:
                raise ValueError("a mate joins two different instances")
            for end in mate.ends:
                part = placed.get(end.instance_id)
                if part is None:
                    raise ValueError("mate refers to a missing instance")
                if end.port_id is not None and all(port.id != end.port_id for port in part.ports):
                    raise ValueError("mate refers to a missing port")
        by_id = {mate.id: mate for mate in self.mates}
        for mate in self.mates:
            if mate.coupling is None:
                continue
            leader = by_id.get(mate.coupling.mate_id)
            if leader is None or leader.kind != "revolute":
                raise ValueError("a slider follows the turn of a revolute mate in this assembly")
            if leader.coupling is not None:
                raise ValueError("the mate a slider follows is not itself a follower")
        if self.grasp_point is not None and self.grasp_point.instance_id not in placed:
            raise ValueError("the grasp point is on a component of this assembly")
        wrist = self.wrist_control
        if wrist is not None:
            if {wrist.hand_sensor_id, wrist.forearm_sensor_id} - set(placed) or wrist.hand_sensor_id == wrist.forearm_sensor_id:
                raise ValueError("a wrist control reads two different components of this assembly")
            if not wrist.open_above_rad > wrist.close_below_rad:
                raise ValueError("the wrist angle that opens the hand is above the one that closes it")
        self._check_wiring(placed)
        self._check_nodes(versions)
        _check_proposals(self.proposals)
        _unique(self.relationships, "relationship")
        links = self.reference_links or []
        _unique(links, "reference link")
        requirement_ids = {item.id for item in self.brief.requirements} if self.brief else set()
        if any(link.requirement_id not in requirement_ids for link in links):
            raise ValueError("reference link names a missing requirement")
        if len({(link.requirement_id, link.reference.entry_id) for link in links}) != len(links):
            raise ValueError("a requirement is linked to the same reference twice")
        if any(set(item.instance_ids) - instance_ids for item in self.relationships):
            raise ValueError("unsupported or dangling assembly relationship")
        return self

    def _check_wiring(self, placed: dict[str, PartDocument]) -> None:
        def electrical_port(end: PortEnd, what: str) -> Port:
            part = placed.get(end.instance_id)
            if part is None:
                raise ValueError(f"{what} refers to a missing instance")
            port = next((item for item in part.ports if item.id == end.port_id), None)
            if port is None or port.kind != "electrical":
                raise ValueError(f"{what} needs an electrical port on the instance")
            return port

        _unique(self.nets, "net")
        wired: set[tuple[str, str, str]] = set()
        for net in self.nets:
            connectors: set[tuple[str, str]] = set()
            for end in net.pins:
                if end.pin not in electrical_port(end, "net").pins:
                    raise ValueError("net refers to a missing pin")
                if (end.instance_id, end.port_id, end.pin) in wired:
                    raise ValueError("a pin belongs to one net")
                if (end.instance_id, end.port_id) in connectors:
                    raise ValueError("a net takes one pin from each connector")
                wired.add((end.instance_id, end.port_id, end.pin))
                connectors.add((end.instance_id, end.port_id))
        unused: set[tuple[str, str, str]] = set()
        for left in self.unused_pins or []:
            if left.pin not in electrical_port(left, "unused pin").pins:
                raise ValueError("unused pin refers to a missing pin")
            key = (left.instance_id, left.port_id, left.pin)
            if key in wired:
                raise ValueError("a pin on a net is not unused")
            if key in unused:
                raise ValueError("a pin is marked unused once")
            unused.add(key)
        _unique(self.routes, "cable route")
        runs: set[frozenset[tuple[str, str]]] = set()
        for route in self.routes:
            for end in route.ends:
                electrical_port(end, "cable route")
            ends = frozenset((end.instance_id, end.port_id) for end in route.ends)
            if len(ends) != 2:
                raise ValueError("a cable route joins two different connectors")
            if ends in runs:
                raise ValueError("two cable routes join the same connectors")
            runs.add(ends)
            if any(point.instance_id not in placed for point in route.via or []):
                raise ValueError("cable route passes a missing instance")

    def _check_nodes(self, versions: dict[tuple[str, str], PartDocument]) -> None:
        _unique(self.nodes, "system node")
        subassemblies: set[str] = set()
        for node in self.nodes:
            if node.parent_id is not None and node.parent_id not in subassemblies:
                raise ValueError("a system node sits under an earlier subassembly")
            if node.kind == "subassembly":
                subassemblies.add(node.id)
                continue
            reference = node.part
            part = versions.get((reference.document_id, reference.version_id))
            if part is None or part.definition_id != reference.definition_id or part.revision != reference.revision:
                raise ValueError(f"missing or mismatched part reference: {reference.document_id}")


CadDocument = Annotated[PartDocument | AssemblyDocument, Field(discriminator="kind")]


def _check_json(value: Any, depth: int = 0) -> None:
    if depth > _MAX_METADATA_DEPTH:
        raise ValueError("document metadata exceeds nesting limit")
    if value is None or isinstance(value, (str, bool, int)):
        return
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("non-finite metadata")
        return
    if isinstance(value, dict):
        children = value.values()
    elif isinstance(value, list):
        children = value
    else:
        raise ValueError("metadata must be JSON data")
    for child in children:
        _check_json(child, depth + 1)


class DocumentFile(DocumentModel):
    """The saved envelope: a ``.mfpart.json`` or ``.mfassembly.json`` file."""

    format: Literal["mechaflow-cad.document"]
    schema_version: Literal["2.55"] = Field(alias="schema_version")
    document: CadDocument
    metadata: Metadata
    extensions: Metadata

    @model_validator(mode="before")
    @classmethod
    def check_json_values(cls, data: Any) -> Any:
        _check_json(data)
        return data


# Compatibility reader


def _upgrade_part(part: Any, version: str) -> None:
    if not isinstance(part, dict):
        return
    part.setdefault("proposals", [])
    if version == "1.0":
        part.setdefault("ports", [])
        part.setdefault("material", None)
        part.setdefault("source", {"kind": "custom"})
    if version not in ("1.0", "2.0"):
        return
    features = part.get("features")
    for feature in features if isinstance(features, list) else []:
        if not isinstance(feature, dict) or feature.get("kind") != "sketch":
            continue
        constraints = feature.get("constraints")
        if isinstance(constraints, list):
            # Before 2.1 a constraint only noted a shared endpoint; the shared identity already says so.
            feature["constraints"] = [
                item for item in constraints
                if not (isinstance(item, dict) and item.get("kind") == "coincident" and "pointId" in item)
            ]


def _rename_cap_faces(value: Any) -> None:
    """Faces had no defined names before 2.6, and extrusion caps were written as `start-cap`
    and `end-cap`. The geometry kernel calls them `start` and `end`."""

    if isinstance(value, list):
        for item in value:
            _rename_cap_faces(item)
    elif isinstance(value, dict):
        if isinstance(value.get("featureId"), str) and value.get("face") in ("start-cap", "end-cap"):
            value["face"] = value["face"].removesuffix("-cap")
        for key, item in value.items():
            if key not in ("metadata", "extensions"):
                _rename_cap_faces(item)


def _upgrade_mate(mate: Any) -> None:
    """Mate ends before 2.8 have no connector frame."""

    for end in (mate.get("ends") or []) if isinstance(mate, dict) else []:
        if isinstance(end, dict):
            end.setdefault("frame", None)


# Before 2.26 the wiring plan found parts by these plan node keys, whatever template had made
# the node. A record of how files were read then: it does not follow later templates.
_ROLE_AT_NODE = {
    "electrical/controller": "controller",
    "electrical/yaw-driver": "yaw-driver",
    "electrical/elbow-driver": "elbow-driver",
    "electrical/power": "supply",
    "electrical/converter": "converter",
    "electrical/fuse": "fuse",
    "electrical/stop": "stop",
    "electrical/relay": "relay",
    "electrical/yaw-end-stop": "yaw-end-stop",
    "electrical/elbow-end-stop": "elbow-end-stop",
    "base/yaw-motor": "yaw-motor",
    "shoulder/motor": "yaw-motor",
    "elbow/motor": "elbow-motor",
    "gripper/drive/actuator": "servo",
}


def _tag_node(node: Any) -> None:
    origin = node.get("origin") if isinstance(node, dict) else None
    key = origin.get("nodeKey") if isinstance(origin, dict) else None
    if isinstance(key, str) and key in _ROLE_AT_NODE:
        node.setdefault("wiringRole", _ROLE_AT_NODE[key])


def _tag_nodes(document: dict[str, Any]) -> None:
    """The applied nodes and the proposed ones are compared with each other, so both gain the tag."""

    for node in document.get("nodes") or []:
        _tag_node(node)
    for proposal in document.get("proposals") or []:
        for change in (proposal.get("changes") or []) if isinstance(proposal, dict) else []:
            if isinstance(change, dict) and change.get("collection") == "nodes":
                _tag_node(change.get("before"))
                _tag_node(change.get("after"))


def _upgrade_person(person: Any) -> None:
    """Before 2.55 a person had one side for every region there are two of; it becomes the side of the arms and of the legs."""

    if not isinstance(person, dict) or "side" not in person:
        return
    side = person.pop("side")
    regions = person.get("regions") or []
    person["arms"] = side if any(region in _ARM_REGIONS for region in regions) else None
    person["legs"] = side if any(region in _LEG_REGIONS for region in regions) else None
    ordered = {key: person[key] for key in ("regions", "arms", "legs", "heightMm") if key in person}
    # Any other key stays after those four, so both readers refuse the same malformed person.
    ordered.update({key: value for key, value in person.items() if key not in ordered})
    person.clear()
    person.update(ordered)


def upgrade_document(data: Any) -> Any:
    """Bring a saved document file to the current version. Other input is returned unchanged.

    Version 1.0 has no ports, material, source, mates or grounded flag. Versions 1.0 and
    2.0 have coincidence notes that constrain nothing. Versions 2.1 and 2.2 already carry
    real constraints, and lack only what is optional or new since: the design brief (2.2),
    proposals (2.4), the optional reference links (2.5), the cut, hole, fillet and chamfer
    feature kinds and face names (2.6), an assembly's system tree (2.7), the connector frame
    on mate ends (2.8), the stack primitive and optional instance demand (2.9), the optional
    drive on a mate (2.10), the optional per-part studies (2.11) and an assembly's nets and cable
    routes, with the optional connector type on ports (2.12) and the optional decision records
    (2.13), the optional print setup on a part (2.14), an assembly's optional analysis
    assumptions (2.15) and other processes and machine profiles on a part's process setup
    (2.16), a part's optional drawing setup (2.17) and its optional fabrication steps, with
    decision records and proposed changes for them (2.18), the saved solver result of a study
    (2.19), the optional one-piece requirement on a part (2.20), its optional measured
    mass (2.21), the optional evidence a decision rests on (2.22), the optional current and
    insulation rating of a net (2.23) and the optional pinion coupling of a slider with the
    assembly's grasp point (2.24) and the optional pins an assembly leaves unconnected on
    purpose (2.25). Version 2.26 added the optional ``wiringRole`` on components and plan
    nodes; before it the wiring plan found parts by plan node keys, so those nodes gain the
    role they were read as. Version 2.27 added plane, pattern and thread features, construction
    circles and reversed cuts, and 2.28 lets a design brief's statement be empty. Version 2.29
    added sketches on faces, construction lines, revolves and more than one extrusion, and 2.30
    added the optional standard screw a hole is made for, the fastener feature and a component's
    shear planes. Version 2.31 added the optional assembly ``layout``, and 2.32 the optional cable ``rope``, its end
    strength, design factor and pulley and anchor ``fittings``. Version 2.33 changes no shape: a hole may be held
    from edges and a sketch may record its snap relations, joins and dimension places, all in metadata. A held hole
    rebuilds differently, so a reader without that must refuse the file. Version 2.34 added countersunk screws and
    inch hex, pan and set screws, a hole's optional counterbore or countersink ``seat`` and the cone section of a
    stack primitive, 2.35 the keyway and ring groove features, 2.36 the loft feature, and 2.37 the optional
    ``measuredReference`` of a part or assembly. Version 2.38 added the O-ring and gasket groove feature. Version
    2.39 added dowel and clevis pins beside screws and a pin's stated shear strength, 2.40 a distance dimension's
    optional ``axis``, 2.41 a reading's optional ``photo`` values, 2.42 the bearing seat feature, 2.43 threaded
    inserts, blind rivets, die springs and jaw couplings, DIN 472 rings in bores and the coupling shaft end, and
    2.44 the ``point-line`` and ``line-line`` sketch dimensions. Version 2.45 changes no shape: a forearm cuff
    records what it was made from in metadata, which makes it a worn part, so a reader without that must refuse the
    file. Version 2.46 added the assembly's optional ``wristControl`` with the two wiring roles of its sensors.
    Version 2.47 added a layout link's optional ``hollow`` section and a stand-in's optional ``materialId``.
    Version 2.48 added a layout cable's optional ``drive``: the joint whose motor winds it and its drum. Version 2.49
    added the layout's optional ``massTargetKg``, a stand-in's optional ``kgPerMetre`` and ``allowance`` and a cable's optional
    ``kgPerMetre``, so an earlier file changes its number alone.
    Version 2.50 added the assembly's optional ``person``: the region of the body it is for, its side and the standing height.
    Version 2.51 added a measured reference's optional ``hand``: its length and breadth, for a hand assist.
    Version 2.52 added the assembly's optional ``liftLoadKg``: the load a person holds in the hand when an arm's motors are checked.
    Version 2.53 added a measured reference's optional ``forearmLengthMm``: the forearm's own length, which a simulated arm gives.
    Version 2.54 let a proposal's value be a force in ``N`` or a torque in ``N·m`` as well as a length in ``mm``.
    A 2.53 file changes its number alone.
    Version 2.55 replaced the person's one ``side`` with ``arms`` and ``legs``, each ``left``, ``right``, ``both`` or null. An
    earlier person keeps its side for the arm regions and for the leg regions it has, and has none for the others.
    A 2.54 file with no person changes its number alone.
    Every change is deterministic, so a part and the copy pinned inside an assembly stay identical.
    """

    if not isinstance(data, dict) or data.get("schema_version") not in _READABLE_VERSIONS:
        return data
    version = data["schema_version"]

    def before(added: str) -> bool:
        versions = (*_READABLE_VERSIONS, DOCUMENT_SCHEMA_VERSION)
        return versions.index(version) < versions.index(added)

    upgraded = deepcopy(data)
    upgraded["schema_version"] = DOCUMENT_SCHEMA_VERSION
    document = upgraded.get("document")
    # The kernel's face names arrived in 2.6.
    if before("2.6"):
        _rename_cap_faces(document)
    if not isinstance(document, dict):
        return upgraded
    kind = document.get("kind")
    # Since 2.4 nothing has been added but optional fields, feature kinds and new assembly records.
    if before("2.4"):
        if kind == "part":
            _upgrade_part(document, version)
        elif kind == "assembly":
            document.setdefault("proposals", [])
            if version == "1.0":
                document.setdefault("mates", [])
            for part in document.get("parts") or []:
                _upgrade_part(part, version)
            if version == "1.0":
                for instance in document.get("instances") or []:
                    if isinstance(instance, dict):
                        instance.setdefault("grounded", False)
    if kind == "assembly" and before("2.55"):
        _upgrade_person(document.get("person"))
    if kind == "assembly":
        # The system tree arrived in 2.7, wiring in 2.12.
        if before("2.7"):
            document.setdefault("nodes", [])
        document.setdefault("nets", [])
        document.setdefault("routes", [])
        if before("2.8"):
            for mate in document.get("mates") or []:
                _upgrade_mate(mate)
            # A proposed mate is compared with the applied one, so both gain the same field.
            for proposal in document.get("proposals") or []:
                for change in (proposal.get("changes") or []) if isinstance(proposal, dict) else []:
                    if isinstance(change, dict) and change.get("collection") == "mates":
                        _upgrade_mate(change.get("before"))
                        _upgrade_mate(change.get("after"))
        if before("2.26"):
            _tag_nodes(document)
    return upgraded


def read_document(source: str | bytes | dict[str, Any]) -> DocumentFile:
    """Read a saved document of any supported version."""

    data = json.loads(source) if isinstance(source, (str, bytes)) else source
    return DocumentFile.model_validate(upgrade_document(data))


def dump_document(file: DocumentFile) -> dict[str, Any]:
    """The JSON form of a document file. Absent optional fields stay absent."""

    return file.model_dump(mode="json", by_alias=True, exclude_unset=True)


def document_json_schema() -> dict[str, Any]:
    return {"$schema": "https://json-schema.org/draft/2020-12/schema", **DocumentFile.model_json_schema()}
