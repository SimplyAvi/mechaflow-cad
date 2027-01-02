#!/usr/bin/env python3
"""Validate MechaFlow CAD seed catalog files."""

from __future__ import annotations

import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator, FormatChecker

ROOT = Path(__file__).resolve().parents[1]
REFERENCE_DESIGNS = ROOT / "catalog" / "reference-designs" / "reference-designs.seed.json"
REFERENCE_DESIGN_SCHEMA = ROOT / "catalog" / "schemas" / "reference-design.schema.json"
INTEGRATION_ADAPTERS = ROOT / "data" / "integration-adapters.seed.json"
BACKEND_FRONTEND_HANDOFF = ROOT / "data" / "backend-frontend-handoff.seed.json"
DATA_FILES = {
    "materials": ROOT / "data" / "materials.seed.json",
    "tasks": ROOT / "data" / "tasks.seed.json",
    "manufacturing-methods": ROOT / "data" / "manufacturing-methods.seed.json",
    "capability-ratings": ROOT / "data" / "capability-ratings.seed.json",
    "standards-advisory-rules": ROOT / "data" / "standards-advisory-rules.seed.json",
}
STANDARD_PARTS = ROOT / "data" / "standard-parts.seed.json"
SYSTEM_TEMPLATES = ROOT / "data" / "system-templates.json"
RATED_QUANTITIES = {"axialN", "shearN", "radialN", "torqueNm", "speedRpm", "temperatureC", "voltageV", "currentA", "powerW"}
ELECTRICAL_QUANTITIES = {"voltageV", "currentA", "powerW"}
HARDWARE_CATEGORIES = {"extrusion", "plunger", "phone", "tube", "constant-force", "buckle"}
ELECTRONICS_CATEGORIES = {"controller", "driver", "supply", "converter", "estop", "relay", "limit-switch", "fuse", "sensor"}
# A library records what a maker or distributor publishes about a part, never whether anyone has it to sell.
STOCK_CLAIM_RE = re.compile(r"in stock|out of stock|stock level|back-?order|availability|available now|ships (today|in)|lead time", re.IGNORECASE)
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
# The kinds a reference can be, as src/references/entry.ts reads them: the app refuses to start on any other.
REFERENCE_KINDS = frozenset({"standard", "regulation", "datasheet", "library-part", "advisory-rule"})
ROLE_RE = re.compile(r"^[a-z][a-z0-9]*(-[a-z0-9]+)*$")
BACKEND_JOB_TYPES = {
    "import_design",
    "generate_exploded_view",
    "extract_part_list",
    "estimate_mass_properties",
    "quick_load_heuristic",
    "run_fea",
    "rerate_payload_capability",
    "check_wire_routing",
    "generate_bom",
    "generate_manufacturing_report",
}
BACKEND_ARTIFACT_KINDS = {
    "cad_metadata",
    "exploded_view",
    "part_list",
    "mass_properties",
    "load_heuristic",
    "fea_summary",
    "payload_rerating",
    "wiring_check",
    "bom",
    "manufacturing_report",
}
CANONICAL_ARTIFACT_BY_JOB_TYPE = {
    "import_design": "cad_metadata",
    "generate_exploded_view": "exploded_view",
    "extract_part_list": "part_list",
    "estimate_mass_properties": "mass_properties",
    "quick_load_heuristic": "load_heuristic",
    "run_fea": "fea_summary",
    "rerate_payload_capability": "payload_rerating",
    "check_wire_routing": "wiring_check",
    "generate_bom": "bom",
    "generate_manufacturing_report": "manufacturing_report",
}
CROSS_REFERENCES = (
    ("example_task_ids", "tasks", "task"),
    ("primary_material_ids", "materials", "material"),
    ("manufacturing_method_ids", "manufacturing-methods", "manufacturing method"),
    ("capability_rating_ids", "capability-ratings", "capability rating"),
)


@dataclass(frozen=True)
class CapabilityContract:
    job_types: frozenset[str]
    artifact_kinds: frozenset[str]


@dataclass(frozen=True)
class AdapterContract:
    capabilities: tuple[CapabilityContract, ...]

    @property
    def job_types(self) -> frozenset[str]:
        return frozenset(job_type for capability in self.capabilities for job_type in capability.job_types)

    @property
    def artifact_kinds(self) -> frozenset[str]:
        return frozenset(
            artifact_kind
            for capability in self.capabilities
            for artifact_kind in capability.artifact_kinds
        )


def load_json(path: Path) -> Any:
    try:
        with path.open("r", encoding="utf-8") as handle:
            return json.load(handle)
    except json.JSONDecodeError as exc:
        raise ValueError(f"{path}: invalid JSON: {exc}") from exc


def ensure(condition: bool, message: str, errors: list[str]) -> None:
    if not condition:
        errors.append(message)


def list_value(value: Any, label: str, errors: list[str]) -> list[Any]:
    ensure(isinstance(value, list), f"{label} must be a list", errors)
    return value if isinstance(value, list) else []


def object_list(value: Any, label: str, errors: list[str]) -> list[dict[str, Any]]:
    items = list_value(value, label, errors)
    objects: list[dict[str, Any]] = []
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            ensure(False, f"{label}[{index}] must be an object", errors)
            continue
        objects.append(item)
    return objects


def string_value(value: Any, label: str, errors: list[str]) -> str | None:
    ensure(isinstance(value, str), f"{label} must be a string", errors)
    return value if isinstance(value, str) else None


def string_list(value: Any, label: str, errors: list[str]) -> list[str]:
    items = list_value(value, label, errors)
    strings: list[str] = []
    for index, item in enumerate(items):
        parsed = string_value(item, f"{label}[{index}]", errors)
        if parsed is not None:
            strings.append(parsed)
    return strings


def validate_unique_ids(name: str, items: list[Any], errors: list[str]) -> set[str]:
    seen: set[str] = set()
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            ensure(False, f"{name}[{index}] must be an object", errors)
            continue
        item_id = item.get("id")
        ensure(isinstance(item_id, str) and bool(ID_RE.match(item_id)), f"{name}[{index}] has invalid id {item_id!r}", errors)
        if isinstance(item_id, str):
            ensure(item_id not in seen, f"{name} duplicate id {item_id}", errors)
            seen.add(item_id)
    return seen


def validate_reference_design_schema(designs: list[Any], errors: list[str]) -> set[int]:
    schema = load_json(REFERENCE_DESIGN_SCHEMA)
    Draft202012Validator.check_schema(schema)
    validator = Draft202012Validator(schema, format_checker=FormatChecker())
    invalid_indexes: set[int] = set()
    for index, design in enumerate(designs):
        validation_errors = sorted(
            validator.iter_errors(design),
            key=lambda item: tuple(map(str, item.absolute_path)),
        )
        if validation_errors:
            invalid_indexes.add(index)
        for error in validation_errors:
            location = ".".join(str(part) for part in error.absolute_path)
            suffix = f".{location}" if location else ""
            errors.append(f"reference-designs[{index}]{suffix}: {error.message}")
    return invalid_indexes


def validate_reference_designs(
    errors: list[str],
    adapter_ids: set[str],
    ids_by_name: dict[str, set[str]],
) -> set[str]:
    designs = load_json(REFERENCE_DESIGNS)
    ensure(isinstance(designs, list), "reference designs root must be a list", errors)
    if not isinstance(designs, list):
        return set()
    invalid_indexes = validate_reference_design_schema(designs, errors)
    design_ids = validate_unique_ids("reference-designs", designs, errors)

    for index, design in enumerate(designs):
        if index in invalid_indexes or not isinstance(design, dict):
            continue
        design_id = design.get("id", "<unknown>")
        license_data = design["license"]
        review = design["review"]
        compatibility = license_data.get("compatibility")
        ensure(bool(license_data.get("declared")), f"{design_id} must record declared license text", errors)
        ensure(bool(license_data.get("evidence")), f"{design_id} must record license evidence", errors)
        ensure(license_data.get("review_required_before_import") is True, f"{design_id} must require review before import", errors)
        if compatibility in {"uncertain", "conditional", "not-compatible"}:
            ensure(
                bool(license_data.get("cautions")),
                f"{design_id} must include cautions when compatibility is {compatibility}",
                errors,
            )
            ensure(
                review.get("status") in {"needs-license-review", "blocked"},
                f"{design_id} must not be marked ready while compatibility is {compatibility}",
                errors,
            )

        intent = design["engineering_intent"]
        for field, dataset, label in CROSS_REFERENCES:
            for value in intent.get(field, []):
                ensure(
                    value in ids_by_name.get(dataset, set()),
                    f"{design_id} references unknown {label} {value}",
                    errors,
                )

        handoff = design["handoff"]
        ensure(bool(handoff.get("license_gate")), f"{design_id} handoff must include license_gate", errors)
        for adapter_id in handoff.get("required_adapter_ids", []):
            ensure(adapter_id in adapter_ids, f"{design_id} handoff references unknown adapter {adapter_id}", errors)
        for job_type in handoff.get("recommended_job_types", []):
            ensure(job_type in BACKEND_JOB_TYPES, f"{design_id} handoff references unknown backend job type {job_type}", errors)

    return design_ids


def validate_datasets(errors: list[str]) -> dict[str, set[str]]:
    ids_by_name: dict[str, set[str]] = {}
    for name, path in DATA_FILES.items():
        items = load_json(path)
        ensure(isinstance(items, list), f"{name} root must be a list", errors)
        if not isinstance(items, list):
            continue
        ids = validate_unique_ids(name, items, errors)
        ensure(bool(ids), f"{name} must not be empty", errors)
        ids_by_name[name] = ids
    return ids_by_name


def validate_standard_parts(errors: list[str]) -> None:
    """Every figure and price in the standard-parts library names where it came from."""

    library = load_json(STANDARD_PARTS)
    sources = object_list(library.get("sources"), "standard parts sources", errors)
    source_ids = validate_unique_ids("standard parts sources", sources, errors)
    for source in sources:
        label = f"standard parts source {source.get('id')}"
        for field in ("issuingBody", "identifier", "title", "summary"):
            string_value(source.get(field), f"{label} {field}", errors)
        ensure(str(source.get("url", "")).startswith("https://"), f"{label} must link an https url", errors)
        ensure(bool(DATE_RE.match(str(source.get("retrievedOn", "")))), f"{label} needs a retrievedOn date", errors)
        ensure(source.get("kind") in REFERENCE_KINDS, f"{label} kind must be one of {', '.join(sorted(REFERENCE_KINDS))}", errors)

    def known(source_id: Any, label: str) -> None:
        ensure(source_id in source_ids, f"{label} names a missing source: {source_id}", errors)

    def check_price(price: Any, label: str) -> None:
        if price is None:
            return
        ensure(price.get("amountUsd", 0) > 0, f"{label} price must be positive", errors)
        ensure(bool(DATE_RE.match(str(price.get("retrievedOn", "")))), f"{label} price needs a retrievedOn date", errors)
        if price.get("sourceId") is None:
            ensure(str(price.get("url", "")).startswith("https://"), f"{label} price needs a source", errors)
        else:
            known(price["sourceId"], f"{label} price")

    def check_mass(grams: Any, source_id: Any, label: str) -> None:
        """A mass may be absent, but one that is given names its source."""
        if grams is None:
            return
        ensure(isinstance(grams, (int, float)) and grams > 0, f"{label} mass must be positive", errors)
        known(source_id, f"{label} mass")

    def check_ratings(part: dict[str, Any], label: str) -> None:
        rating_labels: list[Any] = []
        for rating in object_list(part.get("ratings"), f"{label} ratings", errors):
            known(rating.get("sourceId"), f"{label} rating")
            ensure(rating.get("quantity") in RATED_QUANTITIES, f"{label} rates an unknown quantity", errors)
            ensure(rating.get("limit", 0) > 0, f"{label} rating limit must be positive", errors)
            string_value(rating.get("basis"), f"{label} rating basis", errors)
            rating_labels.append(rating.get("label"))
            if "min" in rating:
                ensure(isinstance(rating["min"], (int, float)) and rating["min"] < rating.get("limit", 0), f"{label} rating {rating.get('label')} has a low end that is not below its limit", errors)
            if rating.get("quantity") in ELECTRICAL_QUANTITIES:
                # Voltage, current and power are shown and compared by name, so two of one part must not read alike.
                ensure(rating.get("quantity") != "voltageV" or "stall" not in rating, f"{label} rating {rating.get('label')}: a voltage has no stall figure", errors)
                ensure(not (rating.get("stall") and rating.get("peak")), f"{label} rating {rating.get('label')} cannot be both stall and peak", errors)
                ensure(rating.get("quantity") == "voltageV" or "min" not in rating, f"{label} rating {rating.get('label')}: only a voltage has a range", errors)
            else:
                ensure("peak" not in rating or rating.get("quantity") == "torqueNm", f"{label} rating {rating.get('label')}: only a torque, current or power is peak", errors)
            ensure(rating.get("quantity") == "speedRpm" or not ({"unloaded", "supplyV"} & rating.keys()), f"{label} rating {rating.get('label')}: only a speed is unloaded or says its supply", errors)
            if "supplyV" in rating or (rating.get("quantity") == "speedRpm" and "min" in rating):
                # A speed says the supply of each figure, so the check can follow it to the design's own.
                volts = rating.get("supplyV") if isinstance(rating.get("supplyV"), dict) else {}
                low, high = volts.get("min"), volts.get("limit")
                ensure(isinstance(high, (int, float)) and high > 0, f"{label} rating {rating.get('label')}: supplyV needs a positive limit", errors)
                if "min" in rating:
                    ensure(isinstance(low, (int, float)) and isinstance(high, (int, float)) and 0 < low < high,
                           f"{label} rating {rating.get('label')}: a speed range needs the supply voltage of each end, the lower first", errors)
                else:
                    ensure(low is None, f"{label} rating {rating.get('label')}: a single speed has one supply voltage", errors)
        ensure(len(rating_labels) == len(set(rating_labels)), f"{label} has two ratings with the same label", errors)

    def check_pack(pack: Any, quantity: Any, label: str) -> None:
        ensure(pack.get("packUsd", 0) > 0, f"{label} pack price must be positive", errors)
        ensure(isinstance(quantity, int) and quantity > 0, f"{label} needs a pack quantity", errors)
        ensure(str(pack.get("url", "")).startswith("https://"), f"{label} price needs a source", errors)

    for family in ("screws", "nuts", "washers"):
        table = library.get(family, {})
        for source_id in string_list(table.get("sourceIds"), f"standard {family} sourceIds", errors):
            known(source_id, f"standard {family}")
        sizes = object_list(table.get("sizes"), f"standard {family} sizes", errors)
        threads = [size.get("thread") for size in sizes]
        ensure(len(threads) == len(set(threads)), f"standard {family} lists a thread twice", errors)
        pricing = table.get("priceSource")
        if family != "nuts":
            pricing = pricing if isinstance(pricing, dict) else {}
            known(pricing.get("sourceId"), f"standard {family} price")
            ensure(bool(DATE_RE.match(str(pricing.get("retrievedOn", "")))), f"standard {family} prices need a retrievedOn date", errors)
        for size in sizes:
            label = f"standard {family} {size.get('thread')}"
            if family == "screws":
                lengths = {str(length) for length in size.get("lengthsMm", [])}
                for length, grams in size.get("massG", {}).items():
                    ensure(length in lengths, f"{label} weighs a length it does not list: {length}", errors)
                    check_mass(grams, table.get("massSourceId"), f"{label} x {length}")
                for length, pack in size.get("price", {}).items():
                    ensure(length in lengths, f"{label} prices a length it does not list: {length}", errors)
                    check_pack(pack, pricing.get("packQuantity"), f"{label} x {length}")
                continue
            check_mass(size.get("massG"), table.get("massSourceId"), label)
            if family == "washers" and size.get("price") is not None:
                check_pack(size["price"], size["price"].get("packQuantity"), label)
            else:
                check_price(size.get("price"), label)

    parts = object_list(library.get("bearings"), "standard bearings", errors)
    parts += object_list(library.get("motors"), "standard motors", errors)
    electronics = object_list(library.get("electronics"), "standard electronics", errors)
    cables = object_list(library.get("cables"), "standard cables", errors)
    parts += electronics
    hardware = object_list(library.get("hardware"), "standard hardware", errors)
    cells = object_list(library.get("cells"), "standard cells", errors)
    item_ids = [part.get("itemId") for part in parts + hardware + cells]
    ensure(len(item_ids) == len(set(item_ids)), "standard parts lists an itemId twice", errors)
    for cable in cables:
        label = f"standard cable {cable.get('itemId')}"
        ensure(cable.get("construction") in {"steel-7x7", "steel-7x19", "hmpe"}, f"{label} needs a known construction", errors)
        for field in ("diameterMm", "breakingN"):
            ensure(cable.get(field, 0) > 0, f"{label} {field} must be positive", errors)
        string_value(cable.get("basis"), f"{label} basis", errors)
        cited = string_list(cable.get("sourceIds"), f"{label} sourceIds", errors)
        ensure(bool(cited), f"{label} needs a source", errors)
        for source_id in cited:
            known(source_id, label)
    cable_ids = [cable.get("itemId") for cable in cables]
    ensure(len(cable_ids) == len(set(cable_ids)), "standard cables lists an itemId twice", errors)
    for part in parts:
        label = f"standard part {part.get('itemId')}"
        check_price(part.get("price"), label)
        check_mass(part.get("massG"), part.get("massSourceId"), label)
        if "staticLoadN" in part:
            known(part.get("sourceId"), label)
            for field in ("boreMm", "outerMm", "widthMm", "dynamicLoadN", "staticLoadN", "limitingSpeedRpm"):
                ensure(part.get(field, 0) > 0, f"{label} {field} must be positive", errors)
            continue
        for source_id in string_list(part.get("sourceIds"), f"{label} sourceIds", errors):
            known(source_id, label)
        check_ratings(part, label)
        if "internalRatio" in part:
            ensure(isinstance(part["internalRatio"], (int, float)) and part["internalRatio"] > 0, f"{label} internalRatio must be positive", errors)
        torques = [rating for rating in part.get("ratings", []) if isinstance(rating, dict) and rating.get("quantity") == "torqueNm"]
        # The motor checks that read a part's first torque rating must not read a peak as what it gives for good.
        ensure(not torques or not (torques[0].get("peak") or torques[0].get("stall")) or all(rating.get("peak") or rating.get("stall") for rating in torques),
               f"{label} lists a peak or stall torque before its continuous one", errors)
        validate_role_keys(part, label, errors)

    for part in cells:
        label = f"standard cell {part.get('itemId')}"
        ensure(part.get("category") == "cell", f"{label} must be a cell", errors)
        check_price(part.get("price"), label)
        check_mass(part.get("massG"), part.get("massSourceId"), label)
        battery = part.get("battery") if isinstance(part.get("battery"), dict) else {}
        for field in ("nominalV", "capacityAh", "minCapacityAh"):
            ensure(isinstance(battery.get(field), (int, float)) and battery.get(field) > 0, f"{label} battery {field} must be positive", errors)
        ensure(battery.get("minCapacityAh", 0) <= battery.get("capacityAh", 0), f"{label} guarantees more than its typical capacity", errors)
        cited = string_list(part.get("sourceIds"), f"{label} sourceIds", errors)
        ensure(bool(cited), f"{label} needs a source", errors)
        for source_id in cited:
            known(source_id, label)
        check_ratings(part, label)
        validate_envelope(part, label, errors)
        ensure(not STOCK_CLAIM_RE.search(json.dumps(part, ensure_ascii=False)), f"{label} makes a stock or availability claim", errors)

    for part in hardware:
        label = f"standard hardware {part.get('itemId')}"
        ensure(part.get("category") in HARDWARE_CATEGORIES, f"{label} has an unknown category: {part.get('category')}", errors)
        check_price(part.get("price"), label)
        check_mass(part.get("massG"), part.get("massSourceId"), label)
        cited = string_list(part.get("sourceIds"), f"{label} sourceIds", errors)
        ensure(bool(cited), f"{label} needs a source", errors)
        for source_id in cited:
            known(source_id, label)
        if "massPerMetreG" in part:
            per_metre = part["massPerMetreG"]
            ensure(isinstance(per_metre, (int, float)) and per_metre > 0, f"{label} massPerMetreG must be positive", errors)
            sections = (part.get("envelope") or {}).get("sections") or [[]]
            length = sections[0][2] if len(sections[0]) > 2 else None
            ensure(isinstance(per_metre, (int, float)) and isinstance(length, (int, float)) and part.get("massG") == round(per_metre * length / 1000, 2),
                   f"{label} massG is not its massPerMetreG over its length", errors)

    sources_by_id = {source.get("id"): source for source in library.get("sources", []) if isinstance(source, dict)}
    for part in electronics:
        validate_electronics_part(part, sources_by_id, errors)

    validate_rails(library, parts, errors)

    kinds = load_json(SYSTEM_TEMPLATES).get("standardItems", {})
    for kind, fitting in library.get("templateItems", {}).items():
        ensure(kind in kinds, f"standard parts fill an unknown template item: {kind}", errors)
        for item_id in string_list(fitting, f"standard parts templateItems {kind}", errors):
            ensure(item_id in item_ids, f"template item {kind} names a missing part: {item_id}", errors)


def connectors_of(part: dict[str, Any]) -> list[dict[str, Any]]:
    """A part's connectors: an electronics part's own, or the leads of a motor."""
    found = part.get("connectors")
    if found is None:
        found = (part.get("leads") or {}).get("connectors")
    return [connector for connector in found or [] if isinstance(connector, dict)]


def validate_role_keys(part: dict[str, Any], label: str, errors: list[str]) -> None:
    """Ratings and pins carry stable machine keys the checks read them by, so a reworded label or note cannot change a check."""
    roles = [rating["role"] for rating in part.get("ratings", []) if isinstance(rating, dict) and "role" in rating]
    for role in roles:
        ensure(isinstance(role, str) and bool(ROLE_RE.match(role)), f"{label} rating role {role!r} is lower-case words joined by hyphens", errors)
    ensure(len(roles) == len(set(roles)), f"{label} has two ratings with the same role", errors)
    for connector in connectors_of(part):
        where = f"{label} connector {connector.get('id')}"
        pin_roles = connector.get("pinRoles", {})
        ensure(isinstance(pin_roles, dict), f"{where} pinRoles is a map from pin name to role", errors)
        if not isinstance(pin_roles, dict):
            continue
        for pin, role in pin_roles.items():
            ensure(pin in connector.get("pins", []), f"{where} gives a role to a pin it does not have: {pin}", errors)
            ensure(isinstance(role, str) and bool(ROLE_RE.match(role)), f"{where} pin role {role!r} is lower-case words joined by hyphens", errors)


def validate_rails(library: dict[str, Any], parts: list[dict[str, Any]], errors: list[str]) -> None:
    """The rail table names pin roles, and every part of a category it names has them."""
    rails = library.get("rails")
    ensure(isinstance(rails, dict), "standard parts needs a rails table", errors)
    if not isinstance(rails, dict):
        return
    pin_roles = lambda part: {role for connector in connectors_of(part) for role in (connector.get("pinRoles") if isinstance(connector.get("pinRoles"), dict) else {}).values()}
    has_rating_role = lambda part, role: any(rating.get("role") == role for rating in part.get("ratings", []))
    for category, role in (rails.get("sources") or {}).items():
        ensure(category in ELECTRONICS_CATEGORIES, f"rails source names an unknown category: {category}", errors)
        for part in [part for part in parts if part.get("category") == category]:
            ensure(role in pin_roles(part), f"rails: {part.get('itemId')} has no {role} pin, where a {category} makes its rail", errors)
            ensure(has_rating_role(part, "output-voltage"), f"rails: {part.get('itemId')} has no output-voltage rating, which a rail source gives", errors)
    for category, passes in (rails.get("passes") or {}).items():
        ensure(category in ELECTRONICS_CATEGORIES, f"rails pass names an unknown category: {category}", errors)
        for entry in passes:
            ensure(entry.get("kind") in {"fuse", "stop", "contact", "closed-contact", "converter"}, f"rails pass has an unknown kind: {entry.get('kind')}", errors)
            for part in [part for part in parts if part.get("category") == category]:
                for end in ("from", "to"):
                    ensure(entry.get(end) in pin_roles(part), f"rails: {part.get('itemId')} has no {entry.get(end)} pin, which a {category} rail passes", errors)


def validate_envelope(part: dict[str, Any], label: str, errors: list[str]) -> None:
    """An envelope the picture and the fit check are drawn from."""
    envelope = part.get("envelope") or {}
    if envelope.get("kind") == "box":
        size = envelope.get("sizeMm", [])
        ensure(len(size) == 3 and all(isinstance(value, (int, float)) and value > 0 for value in size), f"{label} envelope needs three positive sizes", errors)
    elif envelope.get("kind") == "stack":
        ensure(bool(envelope.get("sections")), f"{label} envelope needs sections", errors)
    else:
        errors.append(f"{label} needs a box or stack envelope")


def validate_electronics_part(part: dict[str, Any], sources: dict[Any, Any], errors: list[str]) -> None:
    """An electronics part carries a published source, a picture's envelope, and wired connectors that say what their pins rest on."""
    label = f"standard electronics {part.get('itemId')}"
    ensure(part.get("category") in ELECTRONICS_CATEGORIES, f"{label} has an unknown category: {part.get('category')}", errors)
    string_value(part.get("name"), f"{label} name", errors)
    string_value(part.get("designation"), f"{label} designation", errors)
    # Every item cites a published page: its sources have a link and the day it was read.
    cited = [sources.get(source_id) for source_id in part.get("sourceIds", [])]
    ensure(bool(cited) and all(isinstance(source, dict) for source in cited), f"{label} cites no source", errors)
    for source in cited:
        if isinstance(source, dict):
            ensure(str(source.get("url", "")).startswith("https://"), f"{label} source {source.get('id')} needs an https link", errors)
            ensure(bool(DATE_RE.match(str(source.get("retrievedOn", "")))), f"{label} source {source.get('id')} needs a retrievedOn date", errors)
    if part.get("category") == "relay":
        validate_relay_coil(part, label, errors)
    validate_envelope(part, label, errors)
    ensure(part.get("price") is None or isinstance(part.get("price"), dict), f"{label} price is a price or null", errors)
    connectors = object_list(part.get("connectors"), f"{label} connectors", errors)
    ensure(bool(connectors), f"{label} needs a connector with pins", errors)
    for connector in connectors:
        where = f"{label} connector {connector.get('id')}"
        pins = string_list(connector.get("pins"), f"{where} pins", errors)
        ensure(bool(pins) and len(pins) == len(set(pins)), f"{where} needs pins with distinct names", errors)
        if "pinNotes" in connector:
            ensure(len(connector["pinNotes"]) == len(pins), f"{where} has a note for every pin or none", errors)
        ensure(connector.get("pinout") in {"published", "generic"}, f"{where} pinout is published or generic", errors)
        string_value(connector.get("basis"), f"{where} basis", errors)
        ensure(connector.get("sourceId") in sources, f"{where} names a missing source: {connector.get('sourceId')}", errors)
        for field in ("atMm", "directionAxis"):
            ensure(isinstance(connector.get(field), list) and len(connector[field]) == 3, f"{where} needs {field} as three numbers", errors)
    # No stock claim anywhere in what is recorded.
    ensure(not STOCK_CLAIM_RE.search(json.dumps(part, ensure_ascii=False)), f"{label} makes a stock or availability claim", errors)


def validate_relay_coil(part: dict[str, Any], label: str, errors: list[str]) -> None:
    """A relay's coil is judged over the maker's operate-to-maximum range, so the library gives that range and it holds the rated voltage."""
    ratings = [rating for rating in part.get("ratings", []) if isinstance(rating, dict) and rating.get("quantity") == "voltageV"]
    rated = [rating for rating in ratings if rating.get("label") == "Coil voltage"]
    ranged = [rating for rating in ratings if rating.get("label") == "Coil operating voltage range"]
    ensure(len(rated) == 1, f"{label} needs one Coil voltage rating", errors)
    ensure(len(ranged) == 1, f"{label} needs one Coil operating voltage range rating", errors)
    if len(rated) != 1 or len(ranged) != 1:
        return
    low, high, nominal = ranged[0].get("min"), ranged[0].get("limit"), rated[0].get("limit")
    ensure(isinstance(low, (int, float)) and isinstance(high, (int, float)) and isinstance(nominal, (int, float)) and low < nominal < high,
           f"{label} coil operating voltage range must hold the rated coil voltage", errors)
    ensure(ranged[0].get("sourceId") in part.get("sourceIds", []), f"{label} coil operating voltage range must cite one of the part's sources", errors)


def validate_integration_adapters(errors: list[str]) -> tuple[set[str], dict[str, AdapterContract]]:
    adapters = load_json(INTEGRATION_ADAPTERS)
    ensure(isinstance(adapters, list), "integration adapters root must be a list", errors)
    if not isinstance(adapters, list):
        return set(), {}
    adapter_ids = validate_unique_ids("integration-adapters", adapters, errors)
    adapter_contracts: dict[str, AdapterContract] = {}
    for adapter in adapters:
        if not isinstance(adapter, dict):
            continue
        adapter_id = adapter.get("id", "<unknown>")
        doc_path = adapter.get("documentation_path")
        ensure(isinstance(doc_path, str) and (ROOT / doc_path).exists(), f"{adapter_id} documentation_path is missing", errors)
        ensure(bool(adapter.get("stub_class")), f"{adapter_id} must record stub_class", errors)
        ensure(isinstance(adapter.get("required_tools"), list), f"{adapter_id} required_tools must be a list", errors)
        ensure(adapter.get("dependency_policy") is not None, f"{adapter_id} must record dependency_policy", errors)
        capabilities = adapter.get("capabilities", [])
        ensure(isinstance(capabilities, list), f"{adapter_id} capabilities must be a list", errors)
        if not isinstance(capabilities, list):
            continue
        capability_contracts: list[CapabilityContract] = []
        for capability in capabilities:
            if not isinstance(capability, dict):
                ensure(False, f"{adapter_id} capability must be an object", errors)
                continue
            capability_id = capability.get("id", "<unknown>")
            job_types = string_list(
                capability.get("backend_job_types", []),
                f"{adapter_id}:{capability_id} backend_job_types",
                errors,
            )
            for job_type in job_types:
                ensure(
                    job_type in BACKEND_JOB_TYPES,
                    f"{adapter_id}:{capability_id} has unknown job type {job_type}",
                    errors,
                )
            artifact_kinds = string_list(
                capability.get("expected_artifacts", []),
                f"{adapter_id}:{capability_id} expected_artifacts",
                errors,
            )
            for artifact_kind in artifact_kinds:
                ensure(
                    artifact_kind in BACKEND_ARTIFACT_KINDS,
                    f"{adapter_id}:{capability_id} has unknown artifact kind {artifact_kind}",
                    errors,
                )
            capability_contracts.append(
                CapabilityContract(
                    job_types=frozenset(job_types),
                    artifact_kinds=frozenset(artifact_kinds),
                )
            )
        if isinstance(adapter_id, str):
            adapter_contracts[adapter_id] = AdapterContract(
                capabilities=tuple(capability_contracts),
            )
    return adapter_ids, adapter_contracts


def validate_handoff(
    errors: list[str],
    ids_by_name: dict[str, set[str]],
    design_ids: set[str],
    adapter_ids: set[str],
    adapter_contracts: dict[str, AdapterContract] | None = None,
) -> None:
    adapter_contracts = adapter_contracts or {}
    handoff = load_json(BACKEND_FRONTEND_HANDOFF)
    ensure(isinstance(handoff, dict), "backend frontend handoff root must be an object", errors)
    if not isinstance(handoff, dict):
        return
    ensure(handoff.get("schema_version") == "backend-frontend-handoff.v1", "handoff has wrong schema_version", errors)

    aliases_value = handoff.get("id_aliases", {})
    ensure(isinstance(aliases_value, dict), "handoff id_aliases must be an object", errors)
    aliases = aliases_value if isinstance(aliases_value, dict) else {}
    reference_aliases = object_list(aliases.get("reference_designs", []), "handoff reference aliases", errors)
    material_aliases = object_list(aliases.get("materials", []), "handoff material aliases", errors)
    manufacturing_aliases = object_list(
        aliases.get("manufacturing_methods", []),
        "handoff manufacturing method aliases",
        errors,
    )
    task_aliases = object_list(aliases.get("tasks", []), "handoff task aliases", errors)
    rating_aliases = object_list(aliases.get("capability_ratings", []), "handoff capability rating aliases", errors)
    adapter_aliases = object_list(aliases.get("adapters", []), "handoff adapter aliases", errors)
    for item in reference_aliases:
        catalog_id = string_value(item.get("catalog_id"), "handoff reference alias catalog_id", errors)
        ensure(
            catalog_id is not None and catalog_id in design_ids,
            f"handoff aliases unknown reference design {catalog_id}",
            errors,
        )
    for item in material_aliases:
        catalog_id = string_value(item.get("catalog_id"), "handoff material alias catalog_id", errors)
        ensure(
            catalog_id is not None and catalog_id in ids_by_name.get("materials", set()),
            f"handoff aliases unknown material {catalog_id}",
            errors,
        )
    for item in manufacturing_aliases:
        catalog_id = string_value(item.get("catalog_id"), "handoff manufacturing alias catalog_id", errors)
        ensure(
            catalog_id is not None and catalog_id in ids_by_name.get("manufacturing-methods", set()),
            f"handoff aliases unknown manufacturing method {catalog_id}",
            errors,
        )
    for item in task_aliases:
        catalog_id = string_value(item.get("catalog_id"), "handoff task alias catalog_id", errors)
        ensure(
            catalog_id is not None and catalog_id in ids_by_name.get("tasks", set()),
            f"handoff aliases unknown task {catalog_id}",
            errors,
        )
    for item in rating_aliases:
        catalog_id = string_value(item.get("catalog_id"), "handoff rating alias catalog_id", errors)
        artifact_kind = string_value(
            item.get("backend_artifact_kind"),
            "handoff rating alias backend_artifact_kind",
            errors,
        )
        ensure(
            catalog_id is not None and catalog_id in ids_by_name.get("capability-ratings", set()),
            f"handoff aliases unknown rating {catalog_id}",
            errors,
        )
        ensure(
            artifact_kind is not None and artifact_kind in BACKEND_ARTIFACT_KINDS,
            f"handoff aliases unknown artifact kind {artifact_kind}",
            errors,
        )
    for item in adapter_aliases:
        catalog_id = string_value(item.get("catalog_id"), "handoff adapter alias catalog_id", errors)
        ensure(catalog_id is not None and catalog_id in adapter_ids, f"handoff aliases unknown adapter {catalog_id}", errors)

    project_value = handoff.get("mvp_seed_project", {})
    ensure(isinstance(project_value, dict), "handoff mvp_seed_project must be an object", errors)
    project = project_value if isinstance(project_value, dict) else {}
    reference_design_id = string_value(
        project.get("reference_design_id"),
        "handoff mvp_seed_project reference_design_id",
        errors,
    )
    ensure(
        reference_design_id is not None and reference_design_id in design_ids,
        f"handoff mvp_seed_project references unknown design {reference_design_id}",
        errors,
    )
    ensure(bool(project.get("license_gate")), "handoff mvp_seed_project must keep license_gate visible", errors)
    sample_parts = object_list(project.get("sample_parts", []), "handoff sample_parts", errors)
    parts_by_id = {
        part.get("id"): part
        for part in sample_parts
        if isinstance(part, dict) and isinstance(part.get("id"), str)
    }
    sample_routes = object_list(project.get("sample_wiring_routes", []), "handoff sample_wiring_routes", errors)
    routes_by_id = {
        route.get("id"): route
        for route in sample_routes
        if isinstance(route, dict) and isinstance(route.get("id"), str)
    }
    for part in sample_parts:
        part_id = string_value(part.get("id"), "handoff sample part id", errors) or "<unknown>"
        material_id = string_value(part.get("material_id"), f"{part_id} material_id", errors)
        manufacturing_method_id = string_value(
            part.get("manufacturing_method_id"),
            f"{part_id} manufacturing_method_id",
            errors,
        )
        ensure(
            material_id is not None and material_id in ids_by_name.get("materials", set()),
            f"{part_id} references unknown material",
            errors,
        )
        ensure(
            manufacturing_method_id is not None
            and manufacturing_method_id in ids_by_name.get("manufacturing-methods", set()),
            f"{part_id} references unknown manufacturing method",
            errors,
        )
        for rating_id in string_list(
            part.get("capability_rating_ids", []),
            f"{part_id} capability_rating_ids",
            errors,
        ):
            ensure(
                rating_id in ids_by_name.get("capability-ratings", set()),
                f"{part_id} references unknown rating {rating_id}",
                errors,
            )
        for route_id in string_list(part.get("wiring_route_ids", []), f"{part_id} wiring_route_ids", errors):
            route = routes_by_id.get(route_id)
            ensure(route is not None, f"{part_id} references unknown wiring route {route_id}", errors)
            if route is not None:
                from_part_id = string_value(route.get("from_part_id"), f"{route_id} from_part_id", errors)
                to_part_id = string_value(route.get("to_part_id"), f"{route_id} to_part_id", errors)
                ensure(
                    part_id in {from_part_id, to_part_id},
                    f"{part_id} lists unrelated wiring route {route_id}",
                    errors,
                )
    for route in sample_routes:
        route_id = string_value(route.get("id"), "handoff sample route id", errors) or "<unknown>"
        for endpoint_field in ("from_part_id", "to_part_id"):
            endpoint_id = string_value(route.get(endpoint_field), f"{route_id} {endpoint_field}", errors)
            endpoint = parts_by_id.get(endpoint_id) if endpoint_id is not None else None
            ensure(endpoint is not None, f"{route_id} references unknown endpoint part {endpoint_id}", errors)
            if endpoint is not None:
                ensure(
                    route_id
                    in string_list(
                        endpoint.get("wiring_route_ids", []),
                        f"{endpoint_id} wiring_route_ids",
                        errors,
                    ),
                    f"{endpoint_id} does not list endpoint wiring route {route_id}",
                    errors,
                )
        for adapter_id in string_list(route.get("adapter_ids", []), f"{route_id} adapter_ids", errors):
            ensure(adapter_id in adapter_ids, f"{route_id} references unknown adapter {adapter_id}", errors)
    analysis_jobs = object_list(project.get("analysis_job_sequence", []), "handoff analysis_job_sequence", errors)
    for job in analysis_jobs:
        job_type = string_value(job.get("job_type"), "handoff job_type", errors)
        adapter_id = string_value(job.get("adapter_id"), "handoff job adapter_id", errors)
        artifact_kind = string_value(job.get("artifact_kind"), "handoff job artifact_kind", errors)
        ensure(
            job_type is not None and job_type in BACKEND_JOB_TYPES,
            f"handoff job has unknown job_type {job_type}",
            errors,
        )
        ensure(
            adapter_id is not None and adapter_id in adapter_ids,
            f"handoff job references unknown adapter {adapter_id}",
            errors,
        )
        ensure(
            artifact_kind is not None and artifact_kind in BACKEND_ARTIFACT_KINDS,
            f"handoff job has unknown artifact {artifact_kind}",
            errors,
        )
        adapter_contract = adapter_contracts.get(adapter_id) if adapter_id is not None else None
        if adapter_contract is not None and job_type in BACKEND_JOB_TYPES:
            ensure(
                job_type in adapter_contract.job_types,
                f"handoff adapter {adapter_id} does not support job type {job_type}",
                errors,
            )
        if adapter_contract is not None and artifact_kind in BACKEND_ARTIFACT_KINDS:
            ensure(
                artifact_kind in adapter_contract.artifact_kinds,
                f"handoff adapter {adapter_id} does not produce artifact {artifact_kind}",
                errors,
            )
        if (
            adapter_contract is not None
            and job_type in adapter_contract.job_types
            and artifact_kind in adapter_contract.artifact_kinds
        ):
            ensure(
                any(
                    job_type in capability.job_types and artifact_kind in capability.artifact_kinds
                    for capability in adapter_contract.capabilities
                ),
                f"handoff adapter {adapter_id} has no capability for job type {job_type} and artifact {artifact_kind}",
                errors,
            )
        if job_type in CANONICAL_ARTIFACT_BY_JOB_TYPE and artifact_kind in BACKEND_ARTIFACT_KINDS:
            expected_artifact = CANONICAL_ARTIFACT_BY_JOB_TYPE[job_type]
            ensure(
                artifact_kind == expected_artifact,
                f"handoff job type {job_type} must produce artifact {expected_artifact}, not {artifact_kind}",
                errors,
            )
        ensure(
            adapter_id is not None and any(alias.get("catalog_id") == adapter_id for alias in adapter_aliases),
            f"handoff job adapter {adapter_id} has no backend alias",
            errors,
        )


def main() -> int:
    errors: list[str] = []
    try:
        ids_by_name = validate_datasets(errors)
        validate_standard_parts(errors)
        adapter_ids, adapter_contracts = validate_integration_adapters(errors)
        design_ids = validate_reference_designs(errors, adapter_ids, ids_by_name)
        validate_handoff(errors, ids_by_name, design_ids, adapter_ids, adapter_contracts)
    except ValueError as exc:
        errors.append(str(exc))

    if errors:
        print("Catalog validation failed:")
        for error in errors:
            print(f" - {error}")
        return 1
    print("Catalog validation passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
