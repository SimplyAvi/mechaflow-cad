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
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator
from pydantic.alias_generators import to_camel

DOCUMENT_FORMAT = "mechaflow-cad.document"
DOCUMENT_SCHEMA_VERSION = "2.0"
_MAX_LENGTH_MM = 100000
_MAX_METADATA_DEPTH = 40

Text = Annotated[str, Field(min_length=1, max_length=4096, pattern=r"\S")]
Coordinate = Annotated[float, Field(ge=-_MAX_LENGTH_MM, le=_MAX_LENGTH_MM)]
Length = Annotated[float, Field(gt=0, le=_MAX_LENGTH_MM)]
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
    id: Text
    kind: Literal["line"]
    start: Text
    end: Text


class SketchArc(DocumentModel):
    id: Text
    kind: Literal["arc"]
    start: Text
    end: Text
    center: Text
    clockwise: bool


SketchEntity = Annotated[SketchLine | SketchArc, Field(discriminator="kind")]


class SketchDimension(DocumentModel):
    id: Text
    kind: Literal["distance"]
    start: Text
    end: Text
    value_mm: Length


class SketchConstraint(DocumentModel):
    id: Text
    kind: Literal["coincident"]
    point_id: Text


class SketchFeature(DocumentModel):
    id: Text
    kind: Literal["sketch"]
    name: Text
    plane_id: Text
    points: list[SketchPoint] = Records
    entities: list[SketchEntity] = Records
    dimensions: list[SketchDimension] = Records
    constraints: list[SketchConstraint] = Records
    metadata: Metadata

    @model_validator(mode="after")
    def check_topology(self) -> SketchFeature:
        ids = _unique(self.points, "sketch point")
        _unique(self.entities, "sketch entity")
        _unique(self.dimensions, "sketch dimension")
        _unique(self.constraints, "sketch constraint")
        for entity in self.entities:
            if entity.start not in ids or entity.end not in ids or entity.start == entity.end:
                raise ValueError("invalid sketch endpoint topology")
            if isinstance(entity, SketchArc) and entity.center not in ids:
                raise ValueError("invalid circular arc")
        points = {point.id: point.uv for point in self.points}
        for dimension in self.dimensions:
            if dimension.start not in ids or dimension.end not in ids:
                raise ValueError("unsupported or dangling sketch dimension")
            measured = math.dist(points[dimension.start], points[dimension.end])
            if abs(measured - dimension.value_mm) > 1e-8 * max(1.0, dimension.value_mm):
                raise ValueError("dimension disagrees with canonical sketch points")
        if any(constraint.point_id not in ids for constraint in self.constraints):
            raise ValueError("unsupported sketch constraint")
        return self

    def check_closed_loop(self) -> None:
        """An extrusion needs one ordered loop over shared point identities."""

        points = {point.id: point.uv for point in self.points}
        entities = self.entities
        if len(entities) < 2 or any(
            entity.end != entities[(index + 1) % len(entities)].start for index, entity in enumerate(entities)
        ):
            raise ValueError("open profile: use shared endpoint identities to close the ordered loop")
        if len({entity.start for entity in entities}) != len(entities):
            raise ValueError("profile revisits an endpoint")
        for entity in entities:
            if math.dist(points[entity.start], points[entity.end]) < 0.01:
                raise ValueError("degenerate profile edge")
            if isinstance(entity, SketchArc):
                radius = math.dist(points[entity.start], points[entity.center])
                other = math.dist(points[entity.end], points[entity.center])
                if radius < 0.01 or abs(radius - other) > 1e-8 * max(1.0, radius):
                    raise ValueError("arc endpoints must have the same nonzero radius")


class ExtrudeFeature(DocumentModel):
    id: Text
    kind: Literal["extrude"]
    name: Text
    sketch_id: Text
    depth_mm: Length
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


Primitive = Annotated[BoxPrimitive | ExtrusionPrimitive | CylinderPrimitive, Field(discriminator="kind")]


class ImportedPrimitiveFeature(DocumentModel):
    id: Text
    kind: Literal["imported-primitive"]
    name: Text
    primitive: Primitive
    metadata: Metadata


PartFeature = Annotated[SketchFeature | ExtrudeFeature | ImportedPrimitiveFeature, Field(discriminator="kind")]


class Body(DocumentModel):
    """Identity of the derived solid. Meshes and faces are rebuilt from features, never stored."""

    id: Text
    feature_id: Text
    color: Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]


# Ports, material and provenance


class FaceReference(DocumentModel):
    """A face named relative to the feature that makes it."""

    feature_id: Text
    face: Text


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


# Parts and assemblies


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

    @model_validator(mode="after")
    def check_references(self) -> PartDocument:
        if any(self.origin):
            raise ValueError("part origin is local zero")
        plane_ids = _unique(self.datum_planes, "datum plane")
        if len({plane.plane for plane in self.datum_planes}) != 3:
            raise ValueError("the three default datum planes are required")
        feature_ids = _unique(self.features, "feature")
        sketches: dict[str, SketchFeature] = {}
        solid: str | None = None
        for feature in self.features:
            if isinstance(feature, SketchFeature):
                if feature.plane_id not in plane_ids:
                    raise ValueError("sketch has a missing datum plane")
                sketches[feature.id] = feature
                continue
            if isinstance(feature, ExtrudeFeature):
                source = sketches.get(feature.sketch_id)
                if source is None:
                    raise ValueError("extrusion must depend on an earlier sketch")
                source.check_closed_loop()
            if solid is not None:
                raise ValueError("one solid-producing feature per part is supported")
            solid = feature.id
        if self.body is None:
            if solid is not None:
                raise ValueError("solid feature is missing its body identity")
        elif self.body.feature_id != solid:
            raise ValueError("invalid solid body or feature dependency")
        _unique(self.ports, "port")
        if any(port.face is not None and port.face.feature_id not in feature_ids for port in self.ports):
            raise ValueError("port face refers to a missing feature")
        return self


class PartReference(DocumentModel):
    document_id: Text
    definition_id: Text
    revision: Revision
    version_id: Text
    managed: ManagedReference = Field(default=None)


class AssemblyInstance(DocumentModel):
    """One placement of a pinned part version. Transform is position plus XYZ Euler rotation."""

    id: Text
    name: Text
    reference: PartReference
    position_mm: Vec3
    rotation_rad: Vec3
    grounded: bool
    metadata: Metadata


class MateEnd(DocumentModel):
    instance_id: Text
    port_id: Text | None


Range = Annotated[list[float], Field(min_length=2, max_length=2)]


class MateLimits(DocumentModel):
    translation_mm: Range | None
    rotation_rad: Range | None

    @model_validator(mode="after")
    def check_order(self) -> MateLimits:
        if any(limit is not None and limit[0] > limit[1] for limit in (self.translation_mm, self.rotation_rad)):
            raise ValueError("mate limits must be [minimum, maximum]")
        return self


class Mate(DocumentModel):
    """A recorded joint between two instances. Nothing solves it yet."""

    id: Text
    name: Text
    kind: Literal["fastened", "revolute", "slider", "cylindrical", "planar", "unspecified"]
    ends: Annotated[list[MateEnd], Field(min_length=2, max_length=2)]
    motion: Literal["static", "driven", "free"] | None
    limits: MateLimits | None
    metadata: Metadata


class ReferenceRelationship(DocumentModel):
    id: Text
    kind: Literal["reference"]
    instance_ids: Annotated[list[Text], Field(min_length=1)]
    metadata: Metadata


class AssemblyDocument(DocumentModel):
    kind: Literal["assembly"]
    id: Text
    revision: Revision
    version_id: Text
    name: Text
    units: Units
    metadata: Metadata
    managed_dependencies: list[ManagedReference] = Field(default=None, max_length=1000)
    parts: list[PartDocument] = Records
    instances: list[AssemblyInstance] = Records
    mates: list[Mate] = Records
    relationships: list[ReferenceRelationship] = Records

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
        _unique(self.relationships, "relationship")
        if any(set(item.instance_ids) - instance_ids for item in self.relationships):
            raise ValueError("unsupported or dangling assembly relationship")
        return self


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
    schema_version: Literal["2.0"] = Field(alias="schema_version")
    document: CadDocument
    metadata: Metadata
    extensions: Metadata

    @model_validator(mode="before")
    @classmethod
    def check_json_values(cls, data: Any) -> Any:
        _check_json(data)
        return data


# Compatibility reader


def _upgrade_part(part: Any) -> None:
    if isinstance(part, dict):
        part.setdefault("ports", [])
        part.setdefault("material", None)
        part.setdefault("source", {"kind": "custom"})


def upgrade_document(data: Any) -> Any:
    """Bring a saved document file to the current version. Other input is returned unchanged.

    Version 1.0 has no ports, material, source, mates or grounded flag. Defaults are
    deterministic, so a part and the copy pinned inside an assembly stay identical.
    """

    if not isinstance(data, dict) or data.get("schema_version") != "1.0":
        return data
    upgraded = deepcopy(data)
    upgraded["schema_version"] = DOCUMENT_SCHEMA_VERSION
    document = upgraded.get("document")
    if not isinstance(document, dict):
        return upgraded
    if document.get("kind") == "part":
        _upgrade_part(document)
    elif document.get("kind") == "assembly":
        document.setdefault("mates", [])
        for part in document.get("parts") or []:
            _upgrade_part(part)
        for instance in document.get("instances") or []:
            if isinstance(instance, dict):
                instance.setdefault("grounded", False)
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
