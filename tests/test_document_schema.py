"""The unified document schema: round trips, version 1 compatibility and seed data.

The fixtures under tests/fixtures/documents are shared with
src/precision/documentSchema.test.ts, so both sides are held to the same files.
"""

import copy
import json
import sys
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from mechaflow_api.catalog import DEFAULT_ASSEMBLY
from mechaflow_api.documents import _READABLE_VERSIONS, DOCUMENT_SCHEMA_VERSION, document_json_schema, dump_document, read_document
from mechaflow_api.main import create_app
from mechaflow_api.models import Project
from mechaflow_api.project_documents import documents_from_project
from mechaflow_api.storage import build_sample_project

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests" / "fixtures" / "documents"
sys.path.insert(0, str(ROOT / "scripts"))

from generate_document_schema import generated_files  # noqa: E402


def load(name: str) -> Any:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def load_current(name: str) -> Any:
    """A fixture at the current version: that number and, on an assembly, the empty records added since."""

    saved = {**load(name), "schema_version": DOCUMENT_SCHEMA_VERSION}
    if saved["document"]["kind"] == "assembly":
        for added in ("nodes", "nets", "routes"):
            saved["document"].setdefault(added, [])
    return saved


def unframed(value: Any) -> Any:
    """The same data with its mate ends as they were before they had connector frames."""

    if isinstance(value, list):
        return [unframed(item) for item in value]
    if not isinstance(value, dict):
        return value
    result = {key: unframed(item) for key, item in value.items()}
    if "instanceId" in result and "portId" in result:
        result["frame"] = None
    return result


def renamed_caps(value: Any) -> Any:
    return json.loads(json.dumps(value).replace('"start-cap"', '"start"').replace('"end-cap"', '"end"'))


def patched(document: dict[str, Any], changes: dict[str, Any]) -> dict[str, Any]:
    result = copy.deepcopy(document)
    for path, value in changes.items():
        *parents, last = path.strip("/").split("/")
        target: Any = result
        for key in parents:
            target = target[int(key)] if isinstance(target, list) else target[key]
        target[int(last) if isinstance(target, list) else last] = value
    return result


def schema_validator() -> Draft202012Validator:
    return Draft202012Validator(json.loads((ROOT / "schema" / "document.schema.json").read_text(encoding="utf-8")))


@pytest.mark.parametrize("path", sorted(generated_files()), ids=lambda path: path.name)
def test_generated_files_are_current(path: Path) -> None:
    # Regenerate with: python scripts/generate_document_schema.py
    assert json.loads(path.read_text(encoding="utf-8")) == json.loads(generated_files()[path])


def test_json_schema_is_valid_and_matches_the_models() -> None:
    Draft202012Validator.check_schema(document_json_schema())


@pytest.mark.parametrize(
    "name",
    ["full.mfassembly.json", "featured.mfpart.json", "modeled.mfpart.json", "standard-parts.mfassembly.json", "lined.mfpart.json", "v24-part.mfpart.json", "v24-assembly.mfassembly.json"],
)
def test_current_documents_round_trip_unchanged(name: str) -> None:
    saved = load(name) if name.startswith(("full", "featured", "standard")) else load_current(name)
    schema_validator().validate(saved)
    assert dump_document(read_document(json.dumps(saved))) == saved


@pytest.mark.parametrize("version", ["v1", "v2", "v21", "v24", "v25"])
@pytest.mark.parametrize("kind", ["part.mfpart.json", "assembly.mfassembly.json"])
def test_earlier_saved_documents_upgrade_without_changing_their_content(kind: str, version: str) -> None:
    saved = load(f"{version}-{kind}")
    untouched = copy.deepcopy(saved)
    upgraded = dump_document(read_document(saved))
    assert saved == untouched
    # The 2.5 assembly carries reference links, as the 2.6 full fixture does.
    linked = (version, kind) == ("v25", "assembly.mfassembly.json")
    assert upgraded == (unframed(load_current("v26-assembly.mfassembly.json")) if linked else load_current(f"v24-{kind}"))
    assert upgraded["schema_version"] == DOCUMENT_SCHEMA_VERSION
    assert upgraded["document"]["versionId"] == saved["document"]["versionId"]
    assert upgraded["document"]["revision"] == saved["document"]["revision"]


@pytest.mark.parametrize("name", ["v21-part.mfpart.json", "v22-part.mfpart.json", "v22-assembly.mfassembly.json"])
def test_a_2_2_document_from_before_proposals_opens_with_its_content(name: str) -> None:
    saved = {**load(name), "schema_version": "2.2"}
    expected = copy.deepcopy(saved)
    expected["schema_version"] = DOCUMENT_SCHEMA_VERSION
    # Its ports' cap faces take the kernel's names, and its mate ends gain an empty frame.
    expected = unframed(renamed_caps(expected))
    document = expected["document"]
    for record in [document, *document.get("parts", [])]:
        record["proposals"] = []
    if document["kind"] == "assembly":
        document.update(nodes=[], nets=[], routes=[])
    assert dump_document(read_document(saved)) == expected


@pytest.mark.parametrize(
    ("saved_name", "current_name"),
    [("v26-part.mfpart.json", "featured.mfpart.json"), ("v26-assembly.mfassembly.json", None)],
)
def test_a_2_6_document_opens_with_its_content(saved_name: str, current_name: str | None) -> None:
    saved = load(saved_name)
    assert saved["schema_version"] == "2.6"
    expected = load(current_name) if current_name else unframed(load_current(saved_name))
    assert dump_document(read_document(saved)) == expected


@pytest.mark.parametrize(
    ("saved_name", "current_name"),
    [("v27-part.mfpart.json", "featured.mfpart.json"), ("v27-assembly.mfassembly.json", "full.mfassembly.json")],
)
def test_a_2_7_document_opens_with_its_content(saved_name: str, current_name: str) -> None:
    saved = load(saved_name)
    assert saved["schema_version"] == "2.7"
    expected = unframed(load_current(saved_name)) if "assembly" in saved_name else load(current_name)
    assert dump_document(read_document(saved)) == expected


@pytest.mark.parametrize(
    ("saved_name", "current_name"),
    [("v28-part.mfpart.json", "featured.mfpart.json"), ("v28-assembly.mfassembly.json", "full.mfassembly.json")],
)
def test_a_2_8_document_opens_with_its_content(saved_name: str, current_name: str) -> None:
    saved = load(saved_name)
    assert saved["schema_version"] == "2.8"
    expected = load_current(saved_name) if "assembly" in saved_name else load(current_name)
    assert dump_document(read_document(saved)) == expected


@pytest.mark.parametrize(
    "saved_name",
    [
        f"v{version}-{kind}"
        for version in ("29", "210", "211", "212", "213", "214", "215", "216", "217")
        for kind in ("part.mfpart.json", "assembly.mfassembly.json", "standard-parts.mfassembly.json")
    ]
    + [f"v{version}-studied.mfassembly.json" for version in ("211", "212", "213", "214", "215", "216", "217")]
    + [f"v{version}-decided.mfassembly.json" for version in ("213", "214", "215", "216", "217")]
    + ["v214-printed.mfpart.json", "v215-printed.mfpart.json", "v216-printed.mfpart.json", "v217-printed.mfpart.json", "v217-drawn.mfpart.json"],
)
def test_a_2_9_or_later_document_opens_with_its_content(saved_name: str) -> None:
    saved = load(saved_name)
    assert saved["schema_version"] in ("2.9", "2.10", "2.11", "2.12", "2.13", "2.14", "2.15", "2.16", "2.17")
    opened = dump_document(read_document(saved))
    schema_validator().validate(opened)
    # Nothing changes but the version and, before wiring, an assembly's two empty lists.
    assert opened == load_current(saved_name)
    assert "assumptions" not in opened["document"]
    # Nothing was decided about fabrication before 2.18.
    assert '"fabrication"' not in json.dumps(opened)
    # A part had no print setup before 2.14.
    if "printed" not in saved_name:
        assert "manufacturing" not in json.dumps(opened)
    if saved["schema_version"] not in ("2.13", "2.14", "2.15", "2.16", "2.17"):
        assert "decisions" not in opened["document"]
    if saved["schema_version"] in ("2.9", "2.10"):
        assert "studies" not in opened["document"]


@pytest.mark.parametrize(
    "setup",
    [
        {"process": "fdm", "buildDirection": [0, 0, 1], "layerHeightMm": 0.2, "infillPercent": 20},
        {"process": "sla", "buildDirection": [1, 0, 0], "layerHeightMm": 0.05},
        {"process": "sls", "buildDirection": [0, -0.6, 0.8], "layerHeightMm": 0.1},
        {
            "process": "fdm", "buildDirection": [0, 0, 1], "layerHeightMm": 0.2, "infillPercent": 20,
            "machine": {
                "id": "shop-printer", "name": "Shop printer", "process": "fdm", "materials": ["mat-petg-generic"],
                "limits": {
                    "buildVolumeMm": {"value": [300, 300, 300], "source": None},
                    "layerHeightMm": {"value": [0.1, 0.3], "source": None},
                    "minWallMm": {
                        "value": 1.2, "note": "Our nozzle.",
                        "source": {"title": "Maker’s page", "url": "https://example.org/printer"},
                    },
                    "maxOverhangDeg": {"value": None, "source": None},
                },
            },
        },
        {"process": "cnc-milling", "buildDirection": [0, 0, 1]},
        {"process": "sheet-metal", "buildDirection": [0, 1, 0]},
        {"process": "sand-casting", "buildDirection": [0, 0, 1], "feedstock": "aluminum"},
        {"process": "injection-molding", "buildDirection": [0, 0, 1], "feedstock": "abs"},
    ],
    ids=lambda setup: setup["process"],
)
def test_print_setups_round_trip(setup: dict[str, Any]) -> None:
    saved = load("printed.mfpart.json")
    saved["document"]["manufacturing"] = setup
    schema_validator().validate(saved)
    assert dump_document(read_document(json.dumps(saved))) == saved


def test_a_part_of_your_own_library_keeps_its_print_setup() -> None:
    saved = load("printed.mfpart.json")
    saved["document"]["source"] = {
        "kind": "library", "libraryId": "mechaflow-user", "itemId": "plate", "version": "1",
    }
    assert dump_document(read_document(json.dumps(saved))) == saved


@pytest.mark.parametrize("case", load("invalid-print-cases.json"), ids=lambda case: case["name"])
def test_invalid_print_setups_are_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("printed.mfpart.json"), case["set"]))


def test_a_drawing_setup_round_trips() -> None:
    saved = load("drawn.mfpart.json")
    schema_validator().validate(saved)
    assert dump_document(read_document(json.dumps(saved))) == saved


@pytest.mark.parametrize("case", load("invalid-drawing-cases.json"), ids=lambda case: case["name"])
def test_invalid_drawing_setups_are_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("drawn.mfpart.json"), case["set"]))


def test_a_standard_part_is_not_drawn() -> None:
    saved = load("drawn.mfpart.json")
    saved["document"]["source"] = {
        "kind": "library", "libraryId": "mechaflow-standard", "itemId": "bolt", "version": "1",
    }
    with pytest.raises(ValueError, match="not drawn"):
        read_document(saved)


def test_analysis_assumptions_round_trip_and_are_unique_per_figure() -> None:
    saved = load("full.mfassembly.json")
    assumption = {"id": "drag-coefficient", "label": "Drag coefficient", "value": 0.6, "unit": None, "reason": ""}
    saved["document"]["assumptions"] = [assumption]
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved
    saved["document"]["assumptions"] = [assumption, assumption]
    with pytest.raises(ValueError, match="assumption"):
        read_document(saved)


def test_decisions_round_trip() -> None:
    saved = load("decided.mfassembly.json")
    schema_validator().validate(saved)
    assert dump_document(read_document(json.dumps(saved))) == saved


@pytest.mark.parametrize("case", load("invalid-decision-cases.json"), ids=lambda case: case["name"])
def test_invalid_decisions_are_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("decided.mfassembly.json"), case["set"]))


def test_fabrication_choices_their_records_and_proposals_round_trip() -> None:
    saved = load("fabricated.mfpart.json")
    assert saved["schema_version"] == DOCUMENT_SCHEMA_VERSION
    opened = dump_document(read_document(saved))
    schema_validator().validate(opened)
    assert opened == saved


@pytest.mark.parametrize("case", load("invalid-fabrication-cases.json"), ids=lambda case: case["name"])
def test_invalid_fabrication_is_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("fabricated.mfpart.json"), case["set"]))


def test_a_part_decision_cannot_be_about_a_component() -> None:
    saved = load("featured.mfpart.json")
    saved["document"]["decisions"] = [load("decided.mfassembly.json")["document"]["decisions"][0]]
    with pytest.raises(ValueError, match="no component"):
        read_document(saved)


def test_studies_round_trip_with_their_bindings_and_suggestions() -> None:
    saved = load("studied.mfassembly.json")
    schema_validator().validate(saved)
    assert dump_document(read_document(json.dumps(saved))) == saved


@pytest.mark.parametrize("case", load("invalid-study-cases.json"), ids=lambda case: case["name"])
def test_invalid_studies_are_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("studied.mfassembly.json"), case["set"]))


def test_a_part_study_cannot_bind_to_a_mate() -> None:
    saved = load("featured.mfpart.json")
    saved["document"]["studies"] = [{**load("studied.mfassembly.json")["document"]["studies"][0], "instanceId": None}]
    with pytest.raises(ValueError, match="no mates"):
        read_document(saved)


@pytest.mark.parametrize(
    "change",
    [
        {"/document/instances/0/demand/safetyFactor": 0.5},
        {"/document/instances/0/demand/axialN": -1},
        {"/document/instances/0/demand/loadN": 5},
        {"/document/parts/0/features/0/primitive/sections": []},
        {"/document/parts/0/features/0/primitive/sections/0/boreMm": 500},
    ],
)
def test_invalid_demands_and_stacks_are_rejected(change: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("standard-parts.mfassembly.json"), change))


def test_a_project_design_brief_reaches_its_first_assembly() -> None:
    brief = load("full.mfassembly.json")["document"]["brief"]
    project = build_sample_project()
    plain = documents_from_project(project)
    project.metadata["design_brief"] = brief
    files = documents_from_project(project)
    assembly = next(file.document for file in files if file.document.kind == "assembly")
    assert dump_document(next(file for file in files if file.document is assembly))["document"]["brief"] == brief
    assert assembly.version_id != next(f.document for f in plain if f.document.kind == "assembly").version_id

    project.metadata["design_brief"] = {"statement": ""}
    assert documents_from_project(project) == plain, "a malformed brief is left in the project"


@pytest.mark.parametrize("case", load("invalid-feature-cases.json"), ids=lambda case: case["name"])
def test_invalid_features_are_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("featured.mfpart.json"), case["set"]))


@pytest.mark.parametrize("case", load("invalid-modeling-cases.json"), ids=lambda case: case["name"])
def test_invalid_bosses_revolves_and_face_sketches_are_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("modeled.mfpart.json"), case["set"]))


def test_a_2_25_part_opens_with_its_content() -> None:
    earlier = load("featured.mfpart.json")
    earlier["schema_version"] = "2.25"
    assert dump_document(read_document(earlier)) == load("featured.mfpart.json")


@pytest.mark.parametrize("name", ["v2-mated", "v21-mated", "v22-assembly", "v24-mated", "v25-assembly", "v26-assembly", "v27-mated"])
def test_saved_mates_keep_their_content_and_gain_empty_connector_frames(name: str) -> None:
    saved = load(f"{name}.mfassembly.json")
    untouched = copy.deepcopy(saved)
    expected = unframed(renamed_caps(load_current(f"{name}.mfassembly.json")))
    document = expected["document"]
    if name in ("v2-mated", "v21-mated", "v22-assembly"):
        for record in [document, *document["parts"]]:
            record["proposals"] = []
    if name == "v2-mated":
        # The old coincidence notes are dropped, as for every file before 2.1.
        for part in document["parts"]:
            for feature in part["features"]:
                if feature["kind"] == "sketch":
                    feature["constraints"] = [item for item in feature["constraints"] if "pointId" not in item]
    upgraded = dump_document(read_document(saved))
    assert saved == untouched
    assert document["mates"], "the fixture has to carry mates"
    assert upgraded == expected


@pytest.mark.parametrize("case", load("invalid-cases.json"), ids=lambda case: case["name"])
def test_invalid_documents_are_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("full.mfassembly.json"), case["set"]))


def test_non_finite_metadata_is_rejected() -> None:
    with pytest.raises(ValueError, match="non-finite"):
        read_document(patched(load("full.mfassembly.json"), {"/metadata": {"load": float("nan")}}))


def test_seed_project_reads_as_documents() -> None:
    project = build_sample_project()
    files = documents_from_project(project)
    parts = {file.document.name: file.document for file in files if file.document.kind == "part"}
    assemblies = {file.document.name: file.document for file in files if file.document.kind == "assembly"}

    assert set(parts) == {part.name for part in DEFAULT_ASSEMBLY.parts}
    assert set(assemblies) == {assembly.name for assembly in project.assemblies}
    gripper = assemblies[DEFAULT_ASSEMBLY.name]
    assert [instance.name for instance in gripper.instances] == [part.name for part in DEFAULT_ASSEMBLY.parts]

    finger = parts["Finger link"]
    assert finger.features[0].primitive.size == [140, 22, 6]
    assert finger.material.name == next(m.name for m in project.materials if m.id == "mat-aluminum-6061-t6")
    assert finger.source.kind == "custom"
    assert [(port.id, port.kind, port.pins) for port in finger.ports] == [
        ("conn-finger", "electrical", ["5V", "GND", "SIG+", "SIG-"])
    ]
    original = finger.metadata["project_v1"]["part"]
    # An unset library reference is left out, so documents from custom parts are unchanged.
    assert original == DEFAULT_ASSEMBLY.parts[0].model_dump(mode="json", exclude={"library_item"})

    assert documents_from_project(project) == files, "reading the same project twice must be stable"
    for file in files:
        schema_validator().validate(dump_document(file))


def test_project_pose_joints_and_missing_geometry_are_read() -> None:
    def part(identity: str, visual: dict[str, Any], dimensions: dict[str, float]) -> dict[str, Any]:
        return {
            "id": identity,
            "name": identity.title(),
            "category": "test",
            "dimensions": dimensions,
            "metadata": {"visual_authoring": visual},
        }

    box = {"length_mm": 100, "width_mm": 20, "height_mm": 10}
    project = Project.model_validate(
        {
            "id": "arm",
            "name": "Arm",
            "assemblies": [
                {
                    "id": "asm",
                    "name": "Arm assembly",
                    "root_node_id": "root",
                    "parts": [
                        part("base", {"color": "#38bdf8"}, box),
                        part(
                            "shoulder",
                            {
                                "primitive": "cylinder_joint",
                                "position_mm": {"x": 130, "y": -60, "z": 36},
                                "rotation_deg": {"x": 0, "y": 0, "z": 90},
                                "parent_part_id": "base",
                                "joint_type": "revolute",
                            },
                            {"diameter_mm": 72, "height_mm": 40},
                        ),
                        part("label", {"parent_part_id": "base", "joint_type": "fixed"}, {}),
                    ],
                }
            ],
        }
    )

    files = documents_from_project(project)
    assembly = files[-1].document
    shoulder = assembly.instances[1]
    assert shoulder.position_mm == [130, -60, 36]
    assert shoulder.rotation_rad == pytest.approx([0, 0, 1.5707963267948966])
    assert assembly.parts[1].features[0].primitive.radius == 36
    assert assembly.parts[0].body.color == "#38bdf8"
    assert [(mate.kind, [end.instance_id for end in mate.ends]) for mate in assembly.mates] == [
        ("revolute", ["base", "shoulder"])
    ]
    # Joint labels become mates with connectors at the child's origin, so placement holds.
    base_end, shoulder_end = assembly.mates[0].ends
    assert base_end.frame.origin_mm == [130, -60, 36]
    assert base_end.frame.z_axis == [0, 0, 1]
    assert shoulder_end.frame.origin_mm == [0, 0, 0]
    assert shoulder_end.frame.x_axis == pytest.approx([0, -1, 0])
    assert assembly.metadata["project_v1"]["unplacedPartIds"] == ["label"]
    assert [file.document.name for file in files if file.document.kind == "part"] == ["Base", "Shoulder", "Label"]


def test_captain_demo_project_reads_as_documents() -> None:
    saved = json.loads((ROOT / "data" / "captain-demo-project.mfcad.json").read_text(encoding="utf-8"))["project"]
    # Its analysis jobs use artifact kinds only the mock backend knows; documents do not read them.
    project = Project.model_validate({**saved, "analysis_jobs": [], "reports": []})
    files = documents_from_project(project)
    assembly = next(file.document for file in files if file.document.id.endswith("/asm-open-gripper-demo"))
    assert len(assembly.instances) == len(saved["assemblies"][0]["parts"])


def test_schemas_endpoint_publishes_the_document_models() -> None:
    schemas = TestClient(create_app()).get("/api/schemas").json()
    assert {"DocumentFile", "PartDocument", "AssemblyDocument"} <= set(schemas)
    assert "mates" in schemas["AssemblyDocument"]["properties"]


def sketch_part(entities: list[dict[str, Any]], points: dict[str, list[float]], constraints: list[dict[str, Any]]) -> dict[str, Any]:
    """The current part fixture with its sketch replaced, still extruded."""

    saved = load("v24-part.mfpart.json")
    sketch = saved["document"]["features"][0]
    sketch["points"] = [{"id": key, "uv": uv} for key, uv in points.items()]
    sketch["entities"] = entities
    sketch["constraints"] = constraints
    sketch["dimensions"] = []
    return saved


def test_an_extruded_sketch_may_be_a_circle_or_edges_joined_by_coincidence() -> None:
    read_document(sketch_part([{"id": "o", "kind": "circle", "center": "c", "radius": 5}], {"c": [0, 0]}, []))

    # Drawn out of order, one edge backwards, with a corner held together by a constraint.
    line = lambda name, start, end: {"id": name, "kind": "line", "start": start, "end": end}
    points = {"a": [0, 0], "b": [40, 0], "b2": [40, 0], "c": [0, 30]}
    edges = [line("ab", "a", "b"), line("ca", "a", "c"), line("bc", "b2", "c")]
    joined = [{"id": "j", "kind": "coincident", "refs": ["b", "b2"]}]
    read_document(sketch_part(edges, points, joined))
    with pytest.raises(ValueError, match="open profile"):
        read_document(sketch_part(edges, points, []))
    # Circles inside the loop are holes. Where they sit is profile geometry, checked by the frontend.
    hole = {"id": "o", "kind": "circle", "center": "h", "radius": 2}
    read_document(sketch_part([*edges, hole], {**points, "h": [10, 8]}, joined))
    read_document(sketch_part([{**hole, "center": "a"}, {**hole, "id": "i", "radius": 1, "center": "a"}], points, []))
    with pytest.raises(ValueError, match="open profile"):
        read_document(sketch_part([*edges, hole], {**points, "h": [10, 8]}, []))
    with pytest.raises(ValueError, match="degenerate"):
        read_document(sketch_part([*edges, {**hole, "radius": 0.001}], {**points, "h": [10, 8]}, joined))


def test_a_part_may_require_one_piece_and_a_2_19_document_opens_without_it() -> None:
    saved = load("printed.mfpart.json")
    required = patched(saved, {"/document/onePiece": {"reason": "Must stay rigid"}})
    schema_validator().validate(required)
    assert dump_document(read_document(required)) == required

    before = {**saved, "schema_version": "2.19"}
    assert dump_document(read_document(before)) == saved
    with pytest.raises(ValueError):
        read_document(patched(saved, {"/document/onePiece": {"why": "x"}}))


def test_a_part_may_carry_the_mass_it_was_weighed_at_and_a_2_20_document_opens_without_it() -> None:
    saved = load("printed.mfpart.json")
    weighed = patched(saved, {"/document/measuredMassKg": 0.083})
    schema_validator().validate(weighed)
    assert dump_document(read_document(weighed)) == weighed

    before = {**saved, "schema_version": "2.20"}
    assert dump_document(read_document(before)) == saved
    for refused in (0, -1, 1e7):
        with pytest.raises(ValueError):
            read_document(patched(saved, {"/document/measuredMassKg": refused}))

    standard = load("standard-parts.mfassembly.json")
    index = next(i for i, part in enumerate(standard["document"]["parts"])
                 if part["source"]["kind"] == "library" and part["source"]["libraryId"] != "mechaflow-user")
    with pytest.raises(ValueError, match="publishes"):
        read_document(patched(standard, {f"/document/parts/{index}/measuredMassKg": 0.01}))


def test_a_decision_may_carry_its_evidence_and_a_2_21_document_opens_without_it() -> None:
    saved = load("evidenced.mfassembly.json")
    assert [item["kind"] for item in saved["document"]["decisions"][0]["evidence"]] == ["analysis", "hand-calculation", "rule-of-thumb"]
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved

    plain = load("decided.mfassembly.json")
    assert all("evidence" not in decision for decision in plain["document"]["decisions"])
    assert dump_document(read_document({**plain, "schema_version": "2.21"})) == plain


@pytest.mark.parametrize("case", load("invalid-evidence-cases.json"), ids=lambda case: case["name"])
def test_invalid_evidence_is_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("evidenced.mfassembly.json"), case["set"]))


def test_a_net_may_carry_the_current_of_its_wires_and_a_2_22_document_opens_without_it() -> None:
    saved = load("wired.mfassembly.json")
    assert saved["document"]["nets"][0]["currentA"] == 0.05
    assert saved["document"]["nets"][0]["insulationC"] == 200
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved

    earlier = copy.deepcopy(saved)
    earlier["schema_version"] = "2.22"
    del earlier["document"]["nets"][0]["currentA"]
    del earlier["document"]["nets"][0]["insulationC"]
    upgraded = dump_document(read_document(earlier))
    assert "currentA" not in upgraded["document"]["nets"][0]
    assert upgraded["schema_version"] == DOCUMENT_SCHEMA_VERSION


def test_a_slider_may_follow_a_pinion_and_an_assembly_may_hold_a_grasp_point_and_a_2_23_document_opens_without_them() -> None:
    saved = load("gripper.mfassembly.json")
    left, right = saved["document"]["mates"][1], saved["document"]["mates"][2]
    assert left["coupling"] == {"mateId": saved["document"]["mates"][0]["id"], "pinionRadiusMm": 8}
    assert right["coupling"]["opposite"] is True
    assert saved["document"]["graspPoint"]["basis"] == "between-jaws"
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved

    earlier = copy.deepcopy(saved)
    earlier["schema_version"] = "2.23"
    for mate in earlier["document"]["mates"]:
        mate.pop("coupling", None)
    del earlier["document"]["graspPoint"]
    upgraded = dump_document(read_document(earlier))
    assert all("coupling" not in mate for mate in upgraded["document"]["mates"])
    assert "graspPoint" not in upgraded["document"]
    assert upgraded["schema_version"] == DOCUMENT_SCHEMA_VERSION


def test_pins_may_be_left_unused_with_a_reason_and_a_2_24_document_opens_without_them() -> None:
    saved = load("wired.mfassembly.json")
    assert saved["document"]["unusedPins"][0]["reason"]
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved

    earlier = copy.deepcopy(saved)
    earlier["schema_version"] = "2.24"
    del earlier["document"]["unusedPins"]
    upgraded = dump_document(read_document(earlier))
    assert "unusedPins" not in upgraded["document"]
    assert upgraded["schema_version"] == DOCUMENT_SCHEMA_VERSION


def test_a_2_25_arm_gains_the_wiring_roles_its_nodes_were_read_as() -> None:
    earlier = load("v225-arm-nodes.mfassembly.json")
    assert not any("wiringRole" in node for node in earlier["document"]["nodes"])
    upgraded = dump_document(read_document(earlier))
    roles = {node["name"]: node.get("wiringRole") for node in upgraded["document"]["nodes"]}
    assert roles == {
        "Base": None,
        "Base plate": None,
        "Base yaw motor": "yaw-motor",
        "Electrical": None,
        "Controller": "controller",
    }
    proposed = {
        change["after"]["name"]: change["after"].get("wiringRole")
        for proposal in upgraded["document"]["proposals"]
        for change in proposal["changes"]
        if change["collection"] == "nodes"
    }
    assert proposed == roles
    schema_validator().validate(upgraded)
    assert dump_document(read_document(upgraded)) == upgraded


def test_a_wiring_role_is_one_the_plan_has() -> None:
    saved = dump_document(read_document(load("v225-arm-nodes.mfassembly.json")))
    saved["document"]["nodes"][-1]["wiringRole"] = "flux-capacitor"
    assert list(schema_validator().iter_errors(saved))
    with pytest.raises(ValueError, match="wiringRole"):
        read_document(saved)


@pytest.mark.parametrize(
    "changes",
    [
        {"/document/unusedPins/0/reason": ""},
        {"/document/unusedPins/0/reason": "   "},
        {"/document/unusedPins/0/pin": "NOPE"},
        {"/document/unusedPins/0/portId": "output"},
        {"/document/unusedPins/0/instanceId": "ghost"},
    ],
    ids=["empty reason", "blank reason", "pin not on the connector", "port is not electrical", "no such component"],
)
def test_a_pin_left_unused_must_exist_and_say_why(changes: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("wired.mfassembly.json"), changes))


def test_a_pin_cannot_be_both_on_a_net_and_left_unused_or_listed_twice() -> None:
    saved = load("wired.mfassembly.json")
    on_net = copy.deepcopy(saved)
    on_net["document"]["unusedPins"][0]["pin"] = "SIG"
    with pytest.raises(ValueError):
        read_document(on_net)
    twice = copy.deepcopy(saved)
    twice["document"]["unusedPins"].append(copy.deepcopy(twice["document"]["unusedPins"][0]))
    with pytest.raises(ValueError):
        read_document(twice)


def _resolved(saved: dict[str, Any], changes: dict[str, Any]) -> dict[str, Any]:
    """A case may name a mate's id as ``$mates/<index>/id``, since the fixture's ids are generated."""

    def resolve(value: Any) -> Any:
        if isinstance(value, str) and value.startswith("$mates/"):
            return saved["document"]["mates"][int(value.split("/")[1])]["id"]
        return value

    return {path: resolve(value) for path, value in changes.items()}


@pytest.mark.parametrize("case", load("invalid-gripper-cases.json"), ids=lambda case: case["name"])
def test_an_invalid_pinion_coupling_or_grasp_point_is_rejected(case: dict[str, Any]) -> None:
    saved = load("gripper.mfassembly.json")
    with pytest.raises(ValueError):
        read_document(patched(saved, _resolved(saved, case["set"])))


def test_a_wrist_control_round_trips() -> None:
    saved = load("wristed.mfassembly.json")
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved
    assert saved["schema_version"] == DOCUMENT_SCHEMA_VERSION


@pytest.mark.parametrize("case", load("invalid-wrist-cases.json"), ids=lambda case: case["name"])
def test_an_invalid_wrist_control_is_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("wristed.mfassembly.json"), case["set"]))


@pytest.mark.parametrize("version", ["2.44", "2.45", "2.46"])
def test_an_earlier_gripper_opens_unchanged_as_the_current_version(version: str) -> None:
    """2.46 adds only the wrist control and its two wiring roles."""
    saved = load("gripper.mfassembly.json")
    assert dump_document(read_document({**saved, "schema_version": version})) == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}


def test_planes_patterns_and_threads_round_trip_and_a_2_26_document_opens_without_them() -> None:
    saved = load("referenced.mfpart.json")
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved
    kinds = {feature["kind"] for feature in saved["document"]["features"]}
    assert {"plane", "pattern", "thread"} <= kinds

    earlier = copy.deepcopy(load("featured.mfpart.json"))
    earlier["schema_version"] = "2.26"
    assert dump_document(read_document(earlier))["schema_version"] == DOCUMENT_SCHEMA_VERSION


@pytest.mark.parametrize("version", ["2.27", "2.28", "2.29", "2.30", "2.31", "2.32", "2.33", "2.34", "2.35", "2.36", "2.37", "2.38", "2.39", "2.40", "2.41", "2.42", "2.43", "2.44", "2.45", "2.46"])
def test_an_earlier_document_with_planes_patterns_and_threads_opens_unchanged_as_the_current_version(version: str) -> None:
    saved = load("referenced.mfpart.json")
    opened = dump_document(read_document({**saved, "schema_version": version}))
    assert opened == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}


@pytest.mark.parametrize("version", ["2.29", "2.30", "2.31", "2.32", "2.33", "2.34", "2.35", "2.36", "2.37", "2.38", "2.39", "2.40", "2.41", "2.42", "2.43", "2.44", "2.45", "2.46"])
def test_an_earlier_part_with_sketches_on_faces_and_revolves_opens_unchanged_as_the_current_version(version: str) -> None:
    """Every step since 2.29 adds only optional fields, feature kinds and metadata records, so it changes the number alone."""
    saved = load("modeled.mfpart.json")
    opened = dump_document(read_document({**saved, "schema_version": version}))
    assert opened == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}


def test_a_2_33_part_opens_as_the_current_version_and_keeps_the_records_2_33_adds_in_metadata() -> None:
    saved = load("modeled.mfpart.json")
    assert dump_document(read_document({**saved, "schema_version": "2.32"})) == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}

    held = [{"edge": {"faces": [{"featureId": "extrude", "face": "end"}, {"featureId": "extrude", "face": "side:a"}], "index": 0}, "distanceMm": -8.5}]
    sketch = next(feature for feature in saved["document"]["features"] if feature["kind"] == "sketch")
    sketch["metadata"] = {**sketch["metadata"], "snapRelations": [], "joinedPoints": [], "dimensionPlacement": {}}
    saved["document"]["features"][-1]["metadata"] = {"holePosition": held}
    assert dump_document(read_document({**saved, "schema_version": "2.33"})) == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}


def test_a_distance_may_be_held_across_or_up_alone_and_must_agree_with_the_sketch_on_that_axis() -> None:
    saved = load("modeled.mfpart.json")
    sketch = next(feature for feature in saved["document"]["features"] if feature["kind"] == "sketch")
    start, end = sketch["points"][0], sketch["points"][2]
    across = end["uv"][0] - start["uv"][0]
    assert across and end["uv"][1] != start["uv"][1]
    ends = (start, end) if across > 0 else (end, start)
    held = {"id": "across", "kind": "distance", "start": ends[0]["id"], "end": ends[1]["id"], "valueMm": abs(across), "axis": "u"}
    sketch["dimensions"] = [held]
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved
    # The other way along the axis, or the straight distance, is a different value.
    for wrong in ({**held, "start": held["end"], "end": held["start"]}, {**held, "axis": "v"}, {key: value for key, value in held.items() if key != "axis"}):
        sketch["dimensions"] = [wrong]
        with pytest.raises(ValueError):
            read_document(saved)


def test_a_2_34_counterbored_hole_opens_unchanged_as_the_current_version() -> None:
    """2.39 added only pins beside screws, so a screw's hole from 2.34 or 2.33 changes the number alone."""
    saved = load("featured.mfpart.json")
    hole = next(feature for feature in saved["document"]["features"] if feature["kind"] == "hole")
    screw = {"component": "screw", "type": "socket-head", "thread": "M5x0.8", "grade": "8.8", "lengthMm": None, "fit": "normal", "check": {"shearN": 250, "planes": 2, "through": "threads"}}
    for version, standard in (("2.34", {**screw, "seat": "counterbore"}), ("2.33", screw)):
        hole["standard"] = standard
        opened = dump_document(read_document({**saved, "schema_version": version}))
        assert opened == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}


def test_a_2_35_shaft_with_its_keyway_and_ring_groove_opens_unchanged_as_the_current_version() -> None:
    saved = load("shafted.mfpart.json")
    opened = dump_document(read_document({**saved, "schema_version": "2.35"}))
    assert opened == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}


def test_a_2_36_loft_opens_unchanged_as_the_current_version() -> None:
    saved = load("lofted.mfpart.json")
    opened = dump_document(read_document({**saved, "schema_version": "2.36"}))
    assert opened == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}


def test_a_2_39_hole_made_for_a_pin_opens_unchanged_as_the_current_version() -> None:
    """The last version before a distance dimension could be held across or up alone."""
    saved = load("featured.mfpart.json")
    hole = next(feature for feature in saved["document"]["features"] if feature["kind"] == "hole")
    hole["standard"] = {"component": "pin", "type": "clevis", "diameterMm": 6, "grade": "St", "lengthMm": None, "fit": "clearance"}
    opened = dump_document(read_document({**saved, "schema_version": "2.39"}))
    assert opened == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}


@pytest.mark.parametrize("name", ["featured.mfpart.json", "lined.mfpart.json"])
def test_a_2_44_part_opens_unchanged_as_the_current_version(name: str) -> None:
    """2.45 adds only the record a forearm cuff keeps in metadata, which a 2.44 reader would not know is worn."""
    saved = load(name)
    opened = dump_document(read_document({**saved, "schema_version": "2.44"}))
    assert opened == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}


def test_a_hole_made_for_a_pin_is_kept_and_an_unknown_pin_is_refused() -> None:
    saved = load("featured.mfpart.json")
    hole = next(feature for feature in saved["document"]["features"] if feature["kind"] == "hole")
    hole["standard"] = {"component": "pin", "type": "clevis", "diameterMm": 6, "grade": "St", "lengthMm": None, "fit": "clearance", "check": {"shearN": 250, "planes": None, "strengthMpa": 300}}
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved
    for wrong in ({"type": "taper"}, {"grade": "8.8"}, {"fit": "tapped"}):
        with pytest.raises(ValueError):
            read_document({**saved, "document": {**saved["document"], "features": [{**feature, "standard": {**feature["standard"], **wrong}} if feature is hole else feature for feature in saved["document"]["features"]]}})


@pytest.mark.parametrize("case", load("invalid-reference-cases.json"), ids=lambda case: case["name"])
def test_invalid_planes_patterns_and_threads_are_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("referenced.mfpart.json"), case["set"]))


def test_a_shaft_keeps_its_keyway_and_ring_groove() -> None:
    saved = load("shafted.mfpart.json")
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved


def test_a_part_keeps_its_bearing_journal_and_bearing_bore() -> None:
    saved = load("seated.mfpart.json")
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved


@pytest.mark.parametrize("case", load("invalid-seat-cases.json"), ids=lambda case: case["name"])
def test_invalid_bearing_seats_are_rejected(case: dict[str, Any]) -> None:
    broken = patched(load("seated.mfpart.json"), case["set"])
    with pytest.raises(ValueError):
        read_document(broken)


def test_fitted_standard_parts_satisfy_the_schema_and_round_trip() -> None:
    saved = load("fitted.mfassembly.json")
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved


@pytest.mark.parametrize("case", load("invalid-fitting-cases.json"), ids=lambda case: case["name"])
def test_invalid_fittings_are_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("fitted.mfassembly.json"), case["set"]))


@pytest.mark.parametrize("name", ["shafted.mfpart.json", "seated.mfpart.json"])
def test_a_2_42_part_opens_unchanged_as_the_current_version(name: str) -> None:
    """2.43 adds only new kinds of reference and the coupling seat, so a 2.42 file changes its number alone."""
    saved = load(name)
    opened = dump_document(read_document({**saved, "schema_version": "2.42"}))
    assert opened == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}


def test_a_2_41_shaft_opens_unchanged_as_the_current_version() -> None:
    """2.42 adds only the bearing seat feature, so a 2.41 file changes its number alone."""
    saved = load("shafted.mfpart.json")
    opened = dump_document(read_document({**saved, "schema_version": "2.41"}))
    assert opened == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}


@pytest.mark.parametrize("case", load("invalid-shaft-cases.json"), ids=lambda case: case["name"])
def test_invalid_keyways_and_ring_grooves_are_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("shafted.mfpart.json"), case["set"]))


@pytest.mark.parametrize("case", load("invalid-line-distance-cases.json"), ids=lambda case: case["name"])
def test_invalid_distances_to_lines_are_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("lined.mfpart.json"), case["set"]))


def test_a_2_43_sketch_opens_unchanged_as_the_current_version() -> None:
    """2.44 adds only the two dimensions to a line, so a 2.43 file changes its number alone."""
    saved = load("drawn.mfpart.json")
    opened = dump_document(read_document({**saved, "schema_version": "2.43"}))
    assert opened == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}


def test_the_documented_schema_versions_are_the_ones_the_reader_accepts() -> None:
    """docs/document-schema.md says which versions are read and which is written; so does the reader."""
    import re

    sentence = re.search(r"Readers accept (.+?) and write `([\d.]+)`", (ROOT / "docs" / "document-schema.md").read_text(encoding="utf-8"))
    assert sentence, "docs/document-schema.md no longer has its 'Readers accept ... and write ...' sentence"
    documented = re.findall(r"`([\d.]+)`", sentence.group(1))
    assert tuple(documented) == _READABLE_VERSIONS
    assert sentence.group(2) == DOCUMENT_SCHEMA_VERSION


def test_a_brief_may_record_requirements_with_nothing_said_and_an_earlier_document_opens_at_the_current_version() -> None:
    saved = load("full.mfassembly.json")
    brief = {
        "statement": "",
        "templateId": None,
        "requirements": [{"id": "custom:waterproof depth", "label": "Waterproof depth", "value": 2, "unit": "m", "provenance": "user-stated"}],
    }
    saved["document"]["brief"] = brief
    saved["document"].pop("referenceLinks", None)
    for node in saved["document"].get("nodes", []):
        if node.get("origin"):
            node["origin"]["requirementIds"] = []
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved

    for version in ("2.27", "2.28", "2.29", "2.30", "2.31", "2.32", "2.33", "2.34", "2.35", "2.36", "2.37", "2.38", "2.39", "2.40", "2.41", "2.42", "2.43", "2.44", "2.45", "2.46"):
        earlier = copy.deepcopy(saved)
        earlier["schema_version"] = version
        assert dump_document(read_document(earlier)) == saved
    assert saved["schema_version"] == DOCUMENT_SCHEMA_VERSION
    with pytest.raises(ValueError):
        read_document(patched(saved, {"document.brief.statement": "   "}))


def test_an_assembly_may_hold_a_layout_whose_points_links_and_cables_agree() -> None:
    saved = load("laid-out.mfassembly.json")
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved
    for changes in (
        {"document.layout.standIns.0.shape.to": "p1"},
        {"document.layout.standIns.1.shape.atId": "gone"},
        {"document.layout.cables.0.via": ["p3", "p3"]},
        {"document.layout.points.0.joint.axis": [0, 2, 0]},
        {"document.layout.points.2.on": "s1"},
    ):
        with pytest.raises(ValueError):
            read_document(patched(saved, changes))


def test_a_hollow_link_and_the_material_of_a_link_round_trip() -> None:
    saved = load("hollowed.mfassembly.json")
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved
    assert saved["schema_version"] == DOCUMENT_SCHEMA_VERSION


@pytest.mark.parametrize("case", load("invalid-hollow-cases.json"), ids=lambda case: case["name"])
def test_an_invalid_hollow_link_is_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("hollowed.mfassembly.json"), case["set"]))


def test_a_cable_wound_by_a_motor_round_trips_and_a_drive_with_no_turning_joint_is_rejected() -> None:
    saved = load("wound.mfassembly.json")
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved
    assert saved["document"]["layout"]["cables"][0]["drive"] == {"pointId": "p1", "drumDiameterMm": 50}
    for changes in (
        {"document.layout.cables.0.drive.pointId": "p2"},
        {"document.layout.cables.0.drive.pointId": "p3"},
        {"document.layout.cables.0.drive.pointId": "gone"},
        {"document.layout.cables.0.drive.drumDiameterMm": 0},
    ):
        with pytest.raises(ValueError):
            read_document(patched(saved, changes))
    twice = copy.deepcopy(saved)
    twice["document"]["layout"]["cables"].append({**twice["document"]["layout"]["cables"][0], "id": "c2", "name": "Cable 2"})
    with pytest.raises(ValueError):
        read_document(twice)


def test_the_load_set_for_lifting_round_trips_and_a_load_that_is_not_a_weight_is_rejected() -> None:
    saved = load("lifted.mfassembly.json")
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved
    assert saved["document"]["liftLoadKg"] == 9.0718474
    for value in (0, -1, 1000.5, float("inf")):
        with pytest.raises(ValueError):
            read_document(patched(saved, {"/document/liftLoadKg": value}))
    # Left out, it is 25 lb, so a design that never set one is saved without it.
    assert "liftLoadKg" not in load("laid-out.mfassembly.json")["document"]


@pytest.mark.parametrize("version", ["2.49", "2.51"])
def test_an_earlier_file_with_a_load_set_for_lifting_keeps_it_and_takes_the_current_number(version: str) -> None:
    saved = load("lifted.mfassembly.json")
    opened = dump_document(read_document({**saved, "schema_version": version}))
    assert opened == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}
    assert opened["document"]["liftLoadKg"] == 9.0718474


@pytest.mark.parametrize("version", ["2.45", "2.46", "2.47", "2.48", "2.49", "2.50", "2.51", "2.52", "2.53", "2.54"])
def test_an_earlier_layout_opens_unchanged_as_the_current_version(version: str) -> None:
    """2.52 adds only the assembly's optional lifting load, so a 2.51 file changes its number alone."""
    saved = load("laid-out.mfassembly.json")
    assert dump_document(read_document({**saved, "schema_version": version})) == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}


def test_a_layout_keeps_what_it_weighs_and_a_2_48_layout_opens_unchanged() -> None:
    """2.49 adds the layout's weight target, a link's and a cable's mass for each metre and a stand-in's allowance."""
    saved = load("laid-out.mfassembly.json")
    layout = saved["document"]["layout"]
    assert layout["massTargetKg"] == 5 and layout["cables"][0]["kgPerMetre"] == 0.0074
    assert [item.get("kgPerMetre") for item in layout["standIns"]] == [None, None, 0.178]
    assert layout["standIns"][1]["allowance"] is True
    assert dump_document(read_document({**saved, "schema_version": "2.48"})) == saved
    for changes in (
        {"document.layout.standIns.1.kgPerMetre": 0.2},
        {"document.layout.standIns.2.kgPerMetre": -1},
        {"document.layout.cables.0.kgPerMetre": -0.1},
        {"document.layout.massTargetKg": 0},
        {"document.layout.standIns.1.allowance": "yes"},
    ):
        with pytest.raises(ValueError):
            read_document(patched(saved, changes))


def test_a_design_for_a_person_round_trips_and_the_head_and_trunk_have_no_side() -> None:
    saved = load("personed.mfassembly.json")
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved
    assert saved["document"]["person"] == {"regions": ["forearm", "wrist", "hand"], "arms": "left", "legs": None, "heightMm": 1750}
    for regions in (["head-neck"], ["trunk"], ["head-neck", "trunk"]):
        alone = patched(saved, {"/document/person/regions": regions, "/document/person/arms": None})
        schema_validator().validate(alone)
        assert dump_document(read_document(alone))["document"]["person"] == {"regions": regions, "arms": None, "legs": None, "heightMm": 1750}
    # The arms' side is kept for the arm regions beside the trunk.
    mixed = patched(saved, {"/document/person/regions": ["shoulder", "trunk"]})
    assert dump_document(read_document(mixed))["document"]["person"]["arms"] == "left"


def test_one_design_holds_both_arms_both_legs_or_the_whole_body() -> None:
    saved = load("personed.mfassembly.json")
    for arms, legs, regions in (
        ("both", None, ["shoulder", "elbow", "hand"]),
        (None, "both", ["hip", "thigh", "knee"]),
        ("both", "both", ["shoulder", "hand", "trunk", "hip", "knee"]),
        ("left", "right", ["forearm", "hip"]),
    ):
        design = patched(saved, {"/document/person/regions": regions, "/document/person/arms": arms, "/document/person/legs": legs})
        schema_validator().validate(design)
        assert dump_document(read_document(design))["document"]["person"] == {"regions": regions, "arms": arms, "legs": legs, "heightMm": 1750}


@pytest.mark.parametrize("name, arms, legs", [
    ("v253-personed.mfassembly.json", "left", None),
    ("v253-arm-designed.mfassembly.json", "left", None),
    ("v253-hand-designed.mfassembly.json", "right", None),
    ("v253-hips-designed.mfassembly.json", None, "right"),
    ("v253-whole-body.mfassembly.json", "left", "left"),
    ("v253-trunk-only.mfassembly.json", None, None),
    ("v254-personed.mfassembly.json", "left", None),
])
def test_a_2_53_or_2_54_design_opens_with_its_one_side_given_to_the_arms_and_legs_it_has(name: str, arms: str | None, legs: str | None) -> None:
    """Expected sides are typed from the saved designs: the 2.53 and 2.54 person had one side for every region there are two of."""
    saved = load(name)
    assert saved["schema_version"] in ("2.53", "2.54") and "side" in saved["document"]["person"]
    opened = dump_document(read_document(saved))
    schema_validator().validate(opened)
    person = opened["document"]["person"]
    assert (person["arms"], person["legs"], "side" in person) == (arms, legs, False)
    assert person["regions"] == saved["document"]["person"]["regions"] and person["heightMm"] == saved["document"]["person"]["heightMm"]
    # Nothing else of the design changes: it opens as the current version and reads back as itself.
    rest = lambda file: {**file, "document": {key: value for key, value in file["document"].items() if key != "person"}}
    assert rest(opened) == {**rest(saved), "schema_version": DOCUMENT_SCHEMA_VERSION}
    assert dump_document(read_document(opened)) == opened


@pytest.mark.parametrize("case", load("invalid-person-cases.json"), ids=lambda case: case["name"])
def test_an_invalid_person_is_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("personed.mfassembly.json"), case["set"]))


@pytest.mark.parametrize("version", ["2.47", "2.48", "2.49"])
def test_an_earlier_assembly_opens_unchanged_as_the_current_version_without_a_person(version: str) -> None:
    """2.50 adds only the assembly's optional person."""
    saved = load("wristed.mfassembly.json")
    assert dump_document(read_document({**saved, "schema_version": version})) == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}


def test_a_loft_round_trips_and_earlier_documents_open_unchanged_without_one() -> None:
    saved = load("lofted.mfpart.json")
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved
    assert [feature["kind"] for feature in saved["document"]["features"]].count("loft") == 1

    # The counterbored hole 2.34 added is kept, in a file of its own version and beside a loft.
    standard = {"component": "screw", "type": "socket-head", "thread": "M5x0.8", "lengthMm": None, "grade": "8.8", "fit": "normal", "seat": "counterbore"}
    for name in ("featured.mfpart.json", "lofted.mfpart.json"):
        seated = load(name)
        hole = next(feature for feature in seated["document"]["features"] if feature["kind"] == "hole")
        hole.update(diameterMm=5.5, standard=standard)
        schema_validator().validate(seated)
        assert dump_document(read_document(seated)) == seated
        if name == "featured.mfpart.json":
            assert dump_document(read_document({**seated, "schema_version": "2.34"})) == seated

    # So are the keyway and ring groove 2.35 added.
    shaft = load("shafted.mfpart.json")
    assert {"keyway", "ring-groove"} <= {feature["kind"] for feature in shaft["document"]["features"]}
    assert dump_document(read_document({**shaft, "schema_version": "2.35"})) == shaft

    # And the loft itself, in a file of the version that added it.
    assert dump_document(read_document({**saved, "schema_version": "2.36"})) == saved


@pytest.mark.parametrize("case", load("invalid-loft-cases.json"), ids=lambda case: case["name"])
def test_an_invalid_loft_is_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(patched(load("lofted.mfpart.json"), case["set"]))


MEASURED_REFERENCE = {
    "id": "arm",
    "kind": "forearm",
    "arm": "right",
    "readings": [
        {"id": "r1", "distanceMm": 15, "circumferenceMm": 165, "widthMm": 58, "method": "calipers"},
        {"id": "r2", "distanceMm": None, "circumferenceMm": None, "widthMm": None, "method": None},
    ],
    "points": [{"id": "p1", "kind": "sore", "name": "Patch", "distanceMm": 40, "around": "top-thumb"}],
    "posture": "Palm down",
    "takenOn": "2026-12-19",
    "notes": "",
}


def with_measurement(saved: dict, reference: dict) -> dict:
    return {**saved, "document": {**saved["document"], "measuredReference": reference}}


@pytest.mark.parametrize("fixture", ["referenced.mfpart.json", "full.mfassembly.json"])
def test_a_measured_reference_round_trips_and_a_2_36_document_opens_without_one(fixture: str) -> None:
    saved = load(fixture)
    measured = with_measurement(saved, MEASURED_REFERENCE)
    schema_validator().validate(measured)
    assert dump_document(read_document(measured)) == measured
    assert dump_document(read_document({**saved, "schema_version": "2.36"})) == saved


@pytest.mark.parametrize(
    ("change", "said"),
    [
        ({"readings": [MEASURED_REFERENCE["readings"][0]] * 2}, "body reading"),
        ({"points": [MEASURED_REFERENCE["points"][0]] * 2}, "body point"),
        ({"takenOn": "19 December"}, "takenOn"),
        ({"readings": [{**MEASURED_REFERENCE["readings"][0], "widthMm": -1}]}, "widthMm"),
    ],
)
def test_a_measured_reference_that_cannot_be_right_is_refused(change: dict, said: str) -> None:
    saved = load("referenced.mfpart.json")
    with pytest.raises(ValueError, match=said):
        read_document(with_measurement(saved, {**MEASURED_REFERENCE, **change}))


def test_a_forearm_length_round_trips_is_refused_when_not_a_length_and_a_2_52_arm_opens_without_one() -> None:
    saved = load("referenced.mfpart.json")
    measured = with_measurement(saved, {**MEASURED_REFERENCE, "forearmLengthMm": 262})
    schema_validator().validate(measured)
    assert dump_document(read_document(measured)) == measured
    for value in (0, -1, "long"):
        with pytest.raises(ValueError, match="forearmLengthMm"):
            read_document(with_measurement(saved, {**MEASURED_REFERENCE, "forearmLengthMm": value}))
    plain = with_measurement(saved, MEASURED_REFERENCE)
    assert dump_document(read_document({**plain, "schema_version": "2.52"})) == plain


def test_a_proposal_value_may_be_a_force_or_a_torque_and_a_2_53_file_opens_unchanged() -> None:
    """Asked: a US customary project shows and takes the hand assist proposal's stiffness and grip in lbf·in and lbf,
    so since 2.54 a proposal's value says it is a torque or a force, as a length says it is in millimetres."""
    saved = load("full.mfassembly.json")
    unit = "/document/parts/0/proposals/0/source/parameters/0/unit"
    for value in ("N", "N·m"):
        changed = patched(saved, {unit: value})
        schema_validator().validate(changed)
        assert dump_document(read_document(changed)) == changed
    for value in ("lbf", "Nm"):
        with pytest.raises(ValueError, match="unit"):
            read_document(patched(saved, {unit: value}))
    assert dump_document(read_document({**saved, "schema_version": "2.53"})) == saved


def test_a_measured_hand_round_trips_and_a_2_50_arm_opens_unchanged_with_no_hand() -> None:
    handed = with_measurement(load("referenced.mfpart.json"), {**MEASURED_REFERENCE, "hand": {"lengthMm": 189, "breadthMm": 87}})
    schema_validator().validate(handed)
    assert dump_document(read_document(handed)) == handed
    untyped = with_measurement(load("referenced.mfpart.json"), {**MEASURED_REFERENCE, "hand": {"lengthMm": None, "breadthMm": None}})
    assert dump_document(read_document(untyped)) == untyped
    for wrong in ({"lengthMm": 189, "breadthMm": -1}, {"lengthMm": 189}, {"lengthMm": 189, "breadthMm": 87, "widthMm": 80}):
        with pytest.raises(ValueError):
            read_document(with_measurement(load("referenced.mfpart.json"), {**MEASURED_REFERENCE, "hand": wrong}))
    saved = with_measurement(load("referenced.mfpart.json"), MEASURED_REFERENCE)
    assert dump_document(read_document({**saved, "schema_version": "2.50"})) == saved


def _sealed(**changes: Any) -> dict[str, Any]:
    """The featured plate with one face seal groove on its top."""

    saved = load("featured.mfpart.json")
    groove: dict[str, Any] = {
        "id": "seal", "kind": "seal-groove", "name": "Seal groove 1", "face": {"featureId": "extrude", "face": "end"},
        "seal": {"series": "metric", "crossSectionMm": 2.65, "insideDiameterMm": 10},
        "placement": {"on": "face", "at": [20, 15], "path": {"shape": "circle"}, "pressure": "internal"},
        "metadata": {},
    }
    saved["document"]["features"].append({**groove, **changes})
    return saved


@pytest.mark.parametrize("changes", [
    {},
    {"seal": {"series": "as568", "dash": "214"}, "placement": {"on": "round", "offsetMm": 0, "fromFarEnd": True}},
    {"seal": {"series": "cord", "crossSectionMm": 3.55}, "depthMm": 2.6, "widthMm": 5, "gapMm": 0,
     "squeeze": {"minPercent": 20, "maxPercent": 30},
     "placement": {"on": "face", "at": [0, 0], "pressure": "external",
                   "path": {"shape": "rectangle", "lengthMm": 40, "widthMm": 20, "cornerRadiusMm": 6}}},
    {"squeeze": {"minPercent": 25}},
    {"squeeze": {"maxPercent": 28}},
], ids=["face groove", "round groove", "cord gasket with its own figures", "only the least squeeze", "only the most squeeze"])
def test_a_seal_groove_is_kept_as_saved(changes: dict[str, Any]) -> None:
    saved = _sealed(**changes)
    schema_validator().validate(saved)
    assert dump_document(read_document(saved)) == saved


def test_a_2_37_part_opens_as_the_current_version_with_only_its_version_changed() -> None:
    saved = load("featured.mfpart.json")
    assert dump_document(read_document({**saved, "schema_version": "2.37"})) == {**saved, "schema_version": DOCUMENT_SCHEMA_VERSION}


@pytest.mark.parametrize("changes", [
    {"seal": {"series": "cord", "crossSectionMm": 3.55}, "placement": {"on": "round", "offsetMm": 4}},
    {"placement": {"on": "face", "at": [0, 0], "pressure": "internal",
                   "path": {"shape": "rectangle", "lengthMm": 40, "widthMm": 20, "cornerRadiusMm": 6}}},
    {"squeeze": {"minPercent": 30, "maxPercent": 20}},
    {"depthMm": 0},
    {"gapMm": -1},
    {"face": {"featureId": "gone", "face": "end"}},
], ids=["cord round a shaft", "a ring on a rectangle", "squeeze limits reversed", "no depth", "negative gap", "missing face"])
def test_an_impossible_seal_groove_is_rejected(changes: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        read_document(_sealed(**changes))


def test_a_2_40_measured_arm_opens_unchanged_and_2_41_keeps_what_photos_made_of_a_line() -> None:
    saved = with_measurement(load("referenced.mfpart.json"), MEASURED_REFERENCE)
    assert dump_document(read_document({**saved, "schema_version": "2.40"})) == saved

    first, second = MEASURED_REFERENCE["readings"]
    photo = {"distanceMm": 15, "circumferenceMm": 162, "widthMm": 60, "used": ["width"]}
    photographed = with_measurement(load("referenced.mfpart.json"), {**MEASURED_REFERENCE, "readings": [{**first, "photo": photo}, second]})
    schema_validator().validate(photographed)
    assert dump_document(read_document(photographed)) == photographed
    for wrong in ({**photo, "used": ["depth"]}, {key: value for key, value in photo.items() if key != "circumferenceMm"}):
        with pytest.raises(ValueError, match="photo"):
            read_document(with_measurement(load("referenced.mfpart.json"), {**MEASURED_REFERENCE, "readings": [{**first, "photo": wrong}]}))
