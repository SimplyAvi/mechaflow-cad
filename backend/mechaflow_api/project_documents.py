"""Read a version 1 project (the seed project or a ``.mfcad.json`` payload) as documents.

The project keeps its own format; this is a one-way reader. Cockpit geometry is a
dimensioned proxy, so each part becomes an imported primitive, and the original part
and assembly records are kept under ``metadata.project_v1``. Identities and version
ids derive from the input, so reading the same project twice gives the same documents.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
from typing import Any

from pydantic import ValidationError

from .documents import DOCUMENT_FORMAT, DOCUMENT_SCHEMA_VERSION, DesignBrief, DocumentFile
from .models import Assembly, Part, Project

_DEFAULT_COLOR = "#356caa"
# Cockpit joint labels. The original label stays in the mate's metadata.
_MATE_KINDS = {
    "fixed": "fastened",
    "tool_mount": "fastened",
    "revolute": "revolute",
    "prismatic": "slider",
    "linear": "slider",
}


def _record(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _vector(value: Any, scale: float = 1.0) -> list[float]:
    record = _record(value)
    return [
        float(number) * scale
        if isinstance(number := record.get(axis), (int, float)) and math.isfinite(number)
        else 0.0
        for axis in ("x", "y", "z")
    ]


def _version(document: dict[str, Any]) -> str:
    content = json.dumps(document, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(content.encode()).hexdigest()


def _primitive(part: Part, kind: str | None) -> dict[str, Any] | None:
    size = part.dimensions
    height = size.height_mm or size.thickness_mm
    if kind == "cylinder_joint" or (size.diameter_mm and not (size.length_mm and size.width_mm)):
        diameter = size.diameter_mm or size.width_mm or size.length_mm
        length = size.height_mm or size.length_mm or diameter
        return {"kind": "cylinder", "radius": diameter / 2, "length": length} if diameter else None
    if size.length_mm and size.width_mm and height:
        return {"kind": "box", "size": [size.length_mm, size.width_mm, height]}
    return None


def _connector_ports(project: Project, part_id: str) -> list[dict[str, Any]]:
    ports: dict[str, dict[str, Any]] = {}
    for assembly in project.assemblies:
        for route in assembly.wiring_routes:
            for connector in (route.from_connector, route.to_connector):
                if connector.part_id != part_id:
                    continue
                ports[connector.id] = {
                    "id": connector.id,
                    "name": connector.name.strip() or connector.id,
                    "kind": "electrical",
                    "frame": None,
                    "face": None,
                    "pins": [label for label in connector.pin_labels if label.strip()],
                    "metadata": {"project_v1": {"connector": connector.model_dump(mode="json")}},
                }
    return list(ports.values())


def _part_document(project: Project, part: Part) -> dict[str, Any]:
    identity = f"{project.id}/{part.id}"
    visual = _record(part.metadata.get("visual_authoring"))
    primitive = _primitive(part, visual.get("primitive"))
    color = visual.get("color")
    materials = {material.id: material.name for material in project.materials}
    document: dict[str, Any] = {
        "kind": "part",
        "id": identity,
        "definitionId": f"{identity}#definition",
        "revision": 1,
        "name": part.name.strip() or part.id,
        "units": project.units,
        "metadata": {"project_v1": {
            "projectId": project.id,
            "part": part.model_dump(mode="json", exclude=None if part.library_item else {"library_item"}),
        }},
        "origin": [0.0, 0.0, 0.0],
        "datumPlanes": [{"id": f"{identity}#{plane}", "name": plane, "plane": plane} for plane in ("XY", "XZ", "YZ")],
        "features": [],
        "body": None,
        "ports": _connector_ports(project, part.id),
        "material": None,
        "source": {
            "kind": "library", "libraryId": part.library_item.library_id,
            "itemId": part.library_item.item_id, "version": part.library_item.version,
        } if part.library_item else {"kind": "custom"},
        "proposals": [],
    }
    if part.material_id and part.material_id.strip():
        name = materials.get(part.material_id, "").strip() or part.material_id
        document["material"] = {"materialId": part.material_id, "name": name}
    if primitive:
        document["features"] = [
            {
                "id": f"{identity}#geometry",
                "kind": "imported-primitive",
                "name": "Imported primitive",
                "primitive": primitive,
                "metadata": {},
            }
        ]
        valid_color = isinstance(color, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", color)
        document["body"] = {
            "id": f"{identity}#body",
            "featureId": f"{identity}#geometry",
            "color": color if valid_color else _DEFAULT_COLOR,
        }
    document["versionId"] = _version(document)
    return document


def _pose(part: Part) -> dict[str, Any]:
    visual = _record(part.metadata.get("visual_authoring"))
    return {
        "id": part.id,
        "positionMm": _vector(visual.get("position_mm")),
        "rotationRad": _vector(visual.get("rotation_deg"), math.pi / 180),
    }


def _to_local(rotation: list[float], vector: list[float]) -> list[float]:
    """Undo an XYZ Euler rotation (R = Rx * Ry * Rz) on a world vector."""

    x, y, z = vector
    for angle, axis in zip(rotation, range(3), strict=True):
        cos, sin = math.cos(-angle), math.sin(-angle)
        if axis == 0:
            y, z = y * cos - z * sin, y * sin + z * cos
        elif axis == 1:
            x, z = x * cos + z * sin, -x * sin + z * cos
        else:
            x, y = x * cos - y * sin, x * sin + y * cos
    return [round(value, 9) or 0.0 for value in (x, y, z)]


def _mate_end(instance: dict[str, Any], origin: list[float]) -> dict[str, Any]:
    offset = [world - at for world, at in zip(origin, instance["positionMm"], strict=True)]
    rotation = instance["rotationRad"]
    return {
        "instanceId": instance["id"],
        "portId": None,
        "frame": {
            "originMm": _to_local(rotation, offset),
            "zAxis": _to_local(rotation, [0.0, 0.0, 1.0]),
            "xAxis": _to_local(rotation, [1.0, 0.0, 0.0]),
        },
    }


def _assembly_document(project: Project, assembly: Assembly, parts: dict[str, dict[str, Any]]) -> dict[str, Any]:
    placed = [part for part in assembly.parts if parts[part.id]["body"]]
    placed_ids = {part.id for part in placed}
    poses = {part.id: _pose(part) for part in placed}
    instances = []
    mates = []
    for part in placed:
        document = parts[part.id]
        visual = _record(part.metadata.get("visual_authoring"))
        instances.append(
            {
                "id": part.id,
                "name": document["name"],
                "reference": {
                    "documentId": document["id"],
                    "definitionId": document["definitionId"],
                    "revision": document["revision"],
                    "versionId": document["versionId"],
                },
                "positionMm": poses[part.id]["positionMm"],
                "rotationRad": poses[part.id]["rotationRad"],
                "grounded": False,
                "metadata": {},
            }
        )
        parent = visual.get("parent_part_id")
        if parent in placed_ids and parent != part.id:
            joint = visual.get("joint_type")
            # The cockpit records no joint position or axis: the joint sits at the
            # child's origin about Z, which keeps the saved placement.
            child = instances[-1]
            origin = child["positionMm"]
            mates.append(
                {
                    "id": f"mate:{part.id}",
                    "name": f"{document['name']} joint",
                    "kind": _MATE_KINDS.get(joint, "unspecified"),
                    "ends": [_mate_end(poses[parent], origin), _mate_end(child, origin)],
                    "motion": None,
                    "limits": None,
                    "metadata": {"project_v1": {"jointType": joint, "parentPartId": parent}},
                }
            )
    document = {
        "kind": "assembly",
        "id": f"{project.id}/{assembly.id}",
        "revision": 1,
        "name": assembly.name.strip() or assembly.id,
        "units": project.units,
        "metadata": {
            "project_v1": {
                "projectId": project.id,
                "assembly": assembly.model_dump(mode="json", exclude={"parts"}),
                # Parts without enough dimensions for a solid cannot be placed yet.
                "unplacedPartIds": [part.id for part in assembly.parts if part.id not in placed_ids],
            }
        },
        "parts": [parts[part.id] for part in placed],
        "instances": instances,
        "mates": mates,
        "nets": [],
        "routes": [],
        "nodes": [],
        "relationships": [],
        "proposals": [],
    }
    document["versionId"] = _version(document)
    return document


def _design_brief(project: Project) -> dict[str, Any] | None:
    """The brief a cockpit project records. A malformed one stays in the project only."""

    brief = project.metadata.get("design_brief")
    try:
        DesignBrief.model_validate(brief)
    except ValidationError:
        return None
    return brief


def documents_from_project(project: Project) -> list[DocumentFile]:
    """One document per part, then one per assembly."""

    parts = {part.id: _part_document(project, part) for assembly in project.assemblies for part in assembly.parts}
    assemblies = [_assembly_document(project, assembly, parts) for assembly in project.assemblies]
    # The brief describes the whole design, so it goes on the first assembly.
    brief = _design_brief(project)
    if brief and assemblies:
        assemblies[0]["brief"] = brief
        del assemblies[0]["versionId"]
        assemblies[0]["versionId"] = _version(assemblies[0])
    return [
        DocumentFile.model_validate(
            {
                "format": DOCUMENT_FORMAT,
                "schema_version": DOCUMENT_SCHEMA_VERSION,
                "document": document,
                "metadata": {},
                "extensions": {},
            }
        )
        for document in [*parts.values(), *assemblies]
    ]
