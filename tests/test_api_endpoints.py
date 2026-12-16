import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from pathlib import Path
from threading import Barrier, local

from fastapi.testclient import TestClient

import mechaflow_api.main as main_module
from mechaflow_api.main import app
from mechaflow_api.models import (
    AnalysisJobType,
    LocalSolverToolAvailability,
    LocalSolverToolReviewStatus,
    LocalSolverToolStatus,
    ManufacturingProcess,
)
from mechaflow_api.storage import InMemoryProjectStore, build_sample_project


client = TestClient(app)
ROOT = Path(__file__).resolve().parents[1]


def test_health_and_status_endpoints() -> None:
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    status = client.get("/status")
    assert status.status_code == 200
    payload = status.json()
    assert payload["status"] == "degraded"
    assert {adapter["name"] for adapter in payload["adapters"]} >= {"freecad-worker", "calculix-fea-worker"}


def test_cors_defaults_to_local_vite_and_supports_configured_origins(monkeypatch) -> None:
    monkeypatch.delenv("MECHAFLOW_CORS_ORIGINS", raising=False)
    default_client = TestClient(main_module.create_app())

    allowed = default_client.get("/health", headers={"Origin": "http://127.0.0.1:5173"})
    foreign = default_client.get("/health", headers={"Origin": "https://foreign.example"})

    assert allowed.headers["access-control-allow-origin"] == "http://127.0.0.1:5173"
    assert "access-control-allow-origin" not in foreign.headers

    monkeypatch.setenv("MECHAFLOW_CORS_ORIGINS", "http://127.0.0.1:7332,http://localhost:7332")
    configured_client = TestClient(main_module.create_app())
    configured = configured_client.get("/health", headers={"Origin": "http://localhost:7332"})

    assert configured.headers["access-control-allow-origin"] == "http://localhost:7332"


def test_status_is_ok_when_adapters_are_no_longer_stubs(monkeypatch) -> None:
    ready_adapters = [adapter.model_copy(update={"status": "ready"}) for adapter in main_module.list_adapter_statuses()]
    monkeypatch.setattr(main_module, "list_adapter_statuses", lambda: ready_adapters)
    ready_client = TestClient(main_module.create_app())

    assert ready_client.get("/status").json()["status"] == "ok"


def test_metadata_exposes_frontend_concepts_and_schema_names() -> None:
    metadata = client.get("/api/metadata")
    assert metadata.status_code == 200
    concepts = set(metadata.json()["concepts"])
    assert {
        "projects",
        "reference_designs",
        "assemblies",
        "parts",
        "materials",
        "task_requirements",
        "analysis_jobs",
        "analysis_readiness",
        "manufacturing_options",
        "wiring_routes",
        "reports",
    }.issubset(concepts)

    schemas = client.get("/api/schemas")
    assert schemas.status_code == 200
    schema_payload = schemas.json()
    assert "Project" in schema_payload
    assert "ReferenceDesign" in schema_payload
    assert "AnalysisReport" in schema_payload
    assert "AnalysisReadinessPreview" in schema_payload
    assert "SolverInputSpec" in schema_payload


def test_catalog_and_sample_project_are_structured() -> None:
    designs = client.get("/api/reference-designs")
    assert designs.status_code == 200
    assert designs.json()[0]["example_tasks"][0]["kind"] == "lift_payload"

    catalog_designs = client.get("/api/catalog/reference-designs")
    assert catalog_designs.status_code == 200
    assert any(design["id"] == "gaiahand" for design in catalog_designs.json()["items"])
    assert any(design["id"] == "open-gripper-demo" for design in catalog_designs.json()["items"])

    catalog_tasks = client.get("/api/catalog/tasks")
    assert catalog_tasks.status_code == 200
    assert any(task["id"] == "lift-static-payload" for task in catalog_tasks.json()["items"])

    materials = client.get("/api/materials")
    assert materials.status_code == 200
    assert {material["id"] for material in materials.json()} >= {
        "mat-aluminum-6061-t6",
        "mat-carbon-fiber-nylon",
        "mat-low-carbon-steel",
    }

    tasks = client.get("/api/task-requirements/sample")
    assert tasks.status_code == 200
    assert tasks.json()[0]["kind"] == "lift_payload"

    seed = client.get("/api/catalog/seed")
    assert seed.status_code == 200
    seed_payload = seed.json()
    assert seed_payload["sample_project"]["id"] == "project-open-gripper-demo"
    assert seed_payload["task_requirements"][0]["safety_factor_min"] == 2.0

    project = client.get("/api/projects/sample")
    assert project.status_code == 200
    payload = project.json()
    assert payload["active_task"]["target_value"] == 50
    assert payload["assemblies"][0]["wiring_routes"][0]["bend_radius_min_mm"] == 12

    panel = client.get("/api/projects/sample/panel-data")
    assert panel.status_code == 200
    panel_payload = panel.json()
    assert panel_payload["project"]["id"] == "project-open-gripper-demo"
    assert any(
        preview["target_id"] == "part-finger-link"
        for preview in panel_payload["analysis_readiness_previews"]
    )


def test_frontend_mock_projection_keeps_backend_handoff_identity() -> None:
    backend_panel = client.get("/api/projects/project-open-gripper-demo/panel-data").json()
    with (ROOT / "src" / "data" / "backendPanelData.json").open(encoding="utf-8") as handle:
        frontend_panel = json.load(handle)

    assert frontend_panel["project"]["id"] == backend_panel["project"]["id"]
    assert frontend_panel["project"]["reference_design_id"] == backend_panel["project"]["reference_design_id"]
    assert frontend_panel["project"]["active_task"]["id"] == backend_panel["project"]["active_task"]["id"]
    backend_part_ids = {
        part["id"]
        for assembly in backend_panel["project"]["assemblies"]
        for part in assembly["parts"]
    }
    frontend_part_ids = {
        part["id"]
        for assembly in frontend_panel["project"]["assemblies"]
        for part in assembly["parts"]
    }
    assert {"part-finger-link", "part-palm-plate", "part-controller-pcb"} <= backend_part_ids
    assert {"part-finger-link", "part-palm-plate", "part-controller-pcb"} <= frontend_part_ids
    assert frontend_panel["project"]["name"]
    assert backend_panel["project"]["name"]


def test_project_panel_endpoints_expose_frontend_handoff_data() -> None:
    sample = client.get("/api/projects/sample").json()
    sample["id"] = "project-panel-flow"
    sample["analysis_jobs"] = []
    sample["reports"] = []
    client.put("/api/projects/project-panel-flow", json=sample)

    panel = client.get("/api/projects/project-panel-flow/panel-data")
    assert panel.status_code == 200
    panel_payload = panel.json()
    assert panel_payload["task_requirements"][0]["kind"] == "lift_payload"
    assert panel_payload["bom_items"][0]["part_id"] == "part-finger-link"
    assert panel_payload["manufacturing_options"][0]["options"][0]["process"] == "cnc_machining"
    assert panel_payload["wiring_routes"][0]["id"] == "route-finger-sensor"
    assert panel_payload["reports"] == []

    assert client.get("/api/projects/project-panel-flow/task-requirements").json()[0]["unit"] == "lb"
    assert client.get("/api/projects/project-panel-flow/bom").json()[0]["unit"] == "part"
    assert client.get("/api/projects/project-panel-flow/manufacturing-options").json()[0]["part_name"] == "Finger link"
    assert client.get("/api/projects/project-panel-flow/wiring-routes").json()[0]["clearance_min_mm"] == 2
    assert client.get("/api/projects/project-panel-flow/reports").json() == []


def test_material_substitution_options_preview_and_apply_update_bom_without_fake_quotes() -> None:
    local_client = TestClient(main_module.create_app())

    options = local_client.get(
        "/api/projects/project-open-gripper-demo/parts/part-finger-link/material-substitutions"
    )

    assert options.status_code == 200
    option_payload = options.json()
    assert any(
        option["material_id"] == "mat-carbon-fiber-nylon" and option["process"] == "additive_fdm"
        for option in option_payload
    )
    assert all(option["compatible"] and option["review_required"] for option in option_payload)
    assert all(option["material_id"] != "mat-fr4-generic" for option in option_payload)

    request = {
        "target_part_id": "part-finger-link",
        "material_id": "mat-carbon-fiber-nylon",
        "manufacturing_process": "additive_fdm",
    }
    original_project = local_client.get("/api/projects/project-open-gripper-demo").json()
    preview = local_client.post(
        "/api/projects/project-open-gripper-demo/material-substitutions/preview",
        json=request,
    )

    assert preview.status_code == 200
    preview_payload = preview.json()
    assert preview_payload["mode"] == "preview"
    assert preview_payload["persisted"] is False
    assert preview_payload["option"]["weight_delta_kg"] < 0
    assert preview_payload["panel_data"]["project"]["assemblies"][0]["parts"][0]["material_id"] == "mat-carbon-fiber-nylon"
    assert preview_payload["panel_data"]["bom_items"][0]["price"] == {
        "currency": "USD",
        "min": 3,
        "max": 12,
        "confidence": "estimated_from_heuristic",
    }
    assert "not a supplier quote" in preview_payload["panel_data"]["bom_items"][0]["license_or_terms"]
    assert local_client.get("/api/projects/project-open-gripper-demo").json() == original_project

    incompatible = local_client.post(
        "/api/projects/project-open-gripper-demo/material-substitutions/preview",
        json={**request, "manufacturing_process": "cnc_machining"},
    )
    assert incompatible.status_code == 422
    assert "not explicitly compatible" in incompatible.json()["detail"]
    assert local_client.get("/api/projects/project-open-gripper-demo").json() == original_project

    applied = local_client.post(
        "/api/projects/project-open-gripper-demo/material-substitutions/apply",
        json=request,
    )

    assert applied.status_code == 200
    applied_payload = applied.json()
    assert applied_payload["mode"] == "applied"
    assert applied_payload["persisted"] is True
    stored = local_client.get("/api/projects/project-open-gripper-demo").json()
    stored_finger = stored["assemblies"][0]["parts"][0]
    assert stored_finger["material_id"] == "mat-carbon-fiber-nylon"
    assert stored_finger["metadata"]["preferred_manufacturing_process"] == "additive_fdm"
    panel_after_apply = local_client.get("/api/projects/project-open-gripper-demo/panel-data").json()
    assert panel_after_apply["bom_items"][0]["price"]["min"] == 3
    assert panel_after_apply["bom_items"][0]["lead_time_days_max"] == 3
    finger_readiness = next(
        preview
        for preview in panel_after_apply["analysis_readiness_previews"]
        if preview["target_id"] == "part-finger-link"
    )
    assert finger_readiness["material_properties"]["material_id"] == "mat-carbon-fiber-nylon"


def test_wiring_electronics_endpoints_return_reviewable_harness_data() -> None:
    local_client = TestClient(main_module.create_app())

    wiring = local_client.get("/api/projects/sample/wiring-electronics")
    review = local_client.post("/api/projects/sample/wiring-review")

    assert wiring.status_code == 200
    wiring_payload = wiring.json()
    assert wiring_payload["electronics_components"][0]["id"] == "ec-controller-pcb"
    assert wiring_payload["wire_segments"][0]["bom_item_id"] == "bom-wire-finger-sensor-lead"
    assert wiring_payload["wiring_rules"][0]["evidence_basis"] == "heuristic"
    assert wiring_payload["wiring_review"]["summary"].endswith(
        "not exact electrical or CAD validation."
    )
    assert review.status_code == 200
    review_payload = review.json()
    route_statuses = {item["route_id"]: item["status"] for item in review_payload["route_reviews"]}
    assert route_statuses["route-main-harness"] == "pass"
    assert route_statuses["route-finger-sensor"] == "warning"
    assert any(
        evidence["check"] == "BOM linkage" and evidence["status"] == "pass"
        for route in review_payload["route_reviews"]
        for evidence in route["evidence"]
    )
    assert "Electrical current, voltage drop" in review_payload["assumptions"][2]



def test_project_file_import_rejects_inconsistent_non_empty_wiring_lists() -> None:
    local_client = TestClient(main_module.create_app())
    project_file = local_client.get("/api/projects/project-open-gripper-demo/export-file").json()
    project_file["project"]["wire_segments"] = []

    imported = local_client.post("/api/projects/import-file", json=project_file)

    assert imported.status_code == 422
    assert "unknown wire segments" in imported.json()["detail"]

    project_file = local_client.get("/api/projects/project-open-gripper-demo/export-file").json()
    project_file["project"]["assemblies"][0]["wiring_routes"][0]["from_connector"]["part_id"] = "part-finger-link"
    imported = local_client.post("/api/projects/import-file", json=project_file)

    assert imported.status_code == 422
    assert "inconsistent component ownership" in imported.json()["detail"]

    project_file = local_client.get("/api/projects/project-open-gripper-demo/export-file").json()
    project_file["project"]["assemblies"][0]["wiring_routes"][0]["wire_segment_ids"] = ["wire-main-palm-harness"]
    project_file["project"]["assemblies"][0]["wiring_routes"][0]["harness_bom"].append("bom-wire-main-palm-harness")
    imported = local_client.post("/api/projects/import-file", json=project_file)

    assert imported.status_code == 422
    assert "mismatched terminals" in imported.json()["detail"]


def test_project_file_import_rejects_stale_artifact_download_references() -> None:
    local_client = TestClient(main_module.create_app())
    project_file = local_client.get("/api/projects/project-open-gripper-demo/export-file").json()
    artifact = project_file["project"]["analysis_jobs"][0]["artifacts"][0]
    artifact["payload"] = {
        "file_manifest": [
            {
                "name": "report.json",
                "download_url": "/api/analysis-artifacts/another-artifact/report.json",
                "bytes": 12,
            }
        ]
    }

    imported = local_client.post("/api/projects/import-file", json=project_file)

    assert imported.status_code == 422
    assert "stale or impossible download_url" in imported.json()["detail"]



def test_project_file_export_import_round_trip_preserves_mvp_data() -> None:
    local_client = TestClient(main_module.create_app())
    pre_solver = local_client.post(
        "/api/projects/project-open-gripper-demo/analysis-jobs/pre-solver-runs",
        json={"target_id": "part-finger-link"},
    )
    assert pre_solver.status_code == 202

    export = local_client.get("/api/projects/project-open-gripper-demo/export-file")

    assert export.status_code == 200
    project_file = export.json()
    assert project_file["format"] == "mechaflow-cad.project"
    assert project_file["schema_version"] == "1.0"
    assert project_file["project"]["id"] == "project-open-gripper-demo"
    assert project_file["extensions"]["future_imports"]["step"]
    assert {preview["target_id"] for preview in project_file["analysis_readiness_previews"]} >= {
        "asm-open-gripper-demo",
        "part-finger-link",
        "part-palm-plate",
        "part-controller-pcb",
    }
    assert any(job["artifacts"] for job in project_file["project"]["analysis_jobs"])

    imported = local_client.post("/api/projects/import-file", json=project_file)

    assert imported.status_code == 200
    imported_payload = imported.json()
    imported_project = imported_payload["project"]
    assert imported_payload["project_id"] == "project-open-gripper-demo"
    assert imported_project == project_file["project"]
    assert imported_payload["panel_data"]["project"] == project_file["project"]
    assert {assembly["id"] for assembly in imported_project["assemblies"]} == {
        assembly["id"] for assembly in project_file["project"]["assemblies"]
    }
    assert {
        part["id"]
        for assembly in imported_project["assemblies"]
        for part in assembly["parts"]
    } == {
        part["id"]
        for assembly in project_file["project"]["assemblies"]
        for part in assembly["parts"]
    }
    assert imported_project["materials"] == project_file["project"]["materials"]
    assert imported_project["active_task"] == project_file["project"]["active_task"]
    assert [assembly["wiring_routes"] for assembly in imported_project["assemblies"]] == [
        assembly["wiring_routes"] for assembly in project_file["project"]["assemblies"]
    ]
    assert imported_project["analysis_jobs"] == project_file["project"]["analysis_jobs"]
    assert {preview["target_id"] for preview in imported_payload["panel_data"]["analysis_readiness_previews"]} >= {
        "part-finger-link",
        "part-palm-plate",
    }


def test_captain_demo_project_imports_into_real_backend() -> None:
    project_file = json.loads(
        (ROOT / "data" / "captain-demo-project.mfcad.json").read_text(encoding="utf-8")
    )
    local_client = TestClient(main_module.create_app())

    imported = local_client.post("/api/projects/import-file", json=project_file)

    assert imported.status_code == 200, imported.text
    assert imported.json()["project_id"] == project_file["project"]["id"]
    assert imported.json()["panel_data"]["project"]["name"] == project_file["project"]["name"]
    imported_jobs = {job["id"]: job for job in imported.json()["project"]["analysis_jobs"]}
    heuristic_job = imported_jobs["job-rerate-payload"]
    assert heuristic_job["adapter_name"] == "capability-heuristic-worker"
    assert heuristic_job["artifacts"][0]["generated_by"] == "capability-heuristic-worker"
    assert "heuristic" in heuristic_job["result_summary"]["message"].lower()


def test_project_file_import_rejects_malformed_and_unsupported_files_without_erasing_state() -> None:
    local_client = TestClient(main_module.create_app())
    original = local_client.get("/api/projects/project-open-gripper-demo").json()

    malformed = local_client.post(
        "/api/projects/import-file",
        content="not json",
        headers={"Content-Type": "application/json"},
    )
    assert malformed.status_code == 422
    assert "json" in malformed.text.lower()

    unsupported = local_client.post(
        "/api/projects/import-file",
        json={"format": "step", "schema_version": "1.0", "project": original},
    )
    assert unsupported.status_code == 422
    assert "mechaflow-cad.project" in unsupported.text

    missing_project = local_client.post(
        "/api/projects/import-file",
        json={"format": "mechaflow-cad.project", "schema_version": "1.0"},
    )
    assert missing_project.status_code == 422
    assert "project" in missing_project.text
    assert local_client.get("/api/projects/project-open-gripper-demo").json() == original


def test_project_endpoints_store_and_return_local_projects() -> None:
    sample = client.get("/api/projects/sample").json()
    sample["id"] = "project-test"
    sample["name"] = "Schema validation project"
    for job in sample["analysis_jobs"]:
        job["id"] = f"{job['id']}-project-test"

    response = client.post("/api/projects", json=sample)

    assert response.status_code == 201
    assert response.json()["id"] == "project-test"
    assert {job["project_id"] for job in response.json()["analysis_jobs"]} == {"project-test"}
    assert all(
        artifact["job_id"] == job["id"]
        for job in response.json()["analysis_jobs"]
        for artifact in job["artifacts"]
    )
    assert {report["project_id"] for report in response.json()["reports"]} == {"project-test"}

    duplicate = client.post("/api/projects", json=sample)
    assert duplicate.status_code == 409

    listed = client.get("/api/projects")
    assert listed.status_code == 200
    assert {project["id"] for project in listed.json()} >= {"project-open-gripper-demo", "project-test"}

    fetched = client.get("/api/projects/project-test")
    assert fetched.status_code == 200
    assert fetched.json()["name"] == "Schema validation project"

    sample["id"] = "ignored-client-id"
    sample["name"] = "Updated local project"
    updated = client.put("/api/projects/project-test", json=sample)
    assert updated.status_code == 200
    assert updated.json()["id"] == "project-test"
    assert updated.json()["name"] == "Updated local project"
    assert {job["project_id"] for job in updated.json()["analysis_jobs"]} == {"project-test"}
    assert all(
        artifact["job_id"] == job["id"]
        for job in updated.json()["analysis_jobs"]
        for artifact in job["artifacts"]
    )
    assert {report["project_id"] for report in updated.json()["reports"]} == {"project-test"}


def test_project_writes_reject_unknown_fields_without_erasing_state() -> None:
    local_client = TestClient(main_module.create_app())
    original = local_client.get("/api/projects/sample").json()
    project_id = original["id"]
    misspelled_project = deepcopy(original)
    misspelled_project["assemblie"] = misspelled_project.pop("assemblies")

    project_response = local_client.put(f"/api/projects/{project_id}", json=misspelled_project)

    assert project_response.status_code == 422
    assert local_client.get(f"/api/projects/{project_id}").json() == original

    misspelled_part = deepcopy(original)
    misspelled_part["assemblies"][0]["parts"][0]["purpoze"] = "Misspelled nested field"

    part_response = local_client.put(f"/api/projects/{project_id}", json=misspelled_part)

    assert part_response.status_code == 422
    assert local_client.get(f"/api/projects/{project_id}").json() == original


def test_project_rejects_duplicate_part_ids_across_assemblies() -> None:
    local_client = TestClient(main_module.create_app())
    project = local_client.get("/api/projects/sample").json()
    project["id"] = "project-duplicate-parts"
    project["analysis_jobs"] = []
    project["reports"] = []
    duplicate_assembly = deepcopy(project["assemblies"][0])
    duplicate_assembly["id"] = "assembly-duplicate-parts"
    project["assemblies"].append(duplicate_assembly)

    response = local_client.post("/api/projects", json=project)

    assert response.status_code == 422
    assert local_client.get("/api/projects/project-duplicate-parts").status_code == 404


def test_project_rejects_duplicate_assembly_and_wiring_route_ids() -> None:
    local_client = TestClient(main_module.create_app())
    sample = local_client.get("/api/projects/sample").json()
    sample["analysis_jobs"] = []
    sample["reports"] = []

    duplicate_assembly = deepcopy(sample)
    duplicate_assembly["id"] = "project-duplicate-assemblies"
    second_assembly = deepcopy(duplicate_assembly["assemblies"][0])
    second_assembly["parts"] = []
    second_assembly["wiring_routes"] = []
    duplicate_assembly["assemblies"].append(second_assembly)
    assert local_client.post("/api/projects", json=duplicate_assembly).status_code == 422

    duplicate_route = deepcopy(sample)
    duplicate_route["id"] = "project-duplicate-routes"
    second_assembly = deepcopy(duplicate_route["assemblies"][0])
    second_assembly["id"] = "assembly-duplicate-route"
    second_assembly["parts"] = []
    second_assembly["wiring_routes"] = [deepcopy(second_assembly["wiring_routes"][0])]
    duplicate_route["assemblies"].append(second_assembly)
    assert local_client.post("/api/projects", json=duplicate_route).status_code == 422


def test_project_derives_part_wiring_routes_from_connector_endpoints() -> None:
    local_client = TestClient(main_module.create_app())
    project = local_client.get("/api/projects/sample").json()
    project["id"] = "project-endpoint-wiring"
    project["analysis_jobs"] = []
    project["reports"] = []
    finger = next(
        part
        for assembly in project["assemblies"]
        for part in assembly["parts"]
        if part["id"] == "part-finger-link"
    )
    actuator_bracket = next(
        part
        for assembly in project["assemblies"]
        for part in assembly["parts"]
        if part["id"] == "part-actuator-bracket"
    )
    finger["wiring_route_ids"] = []
    actuator_bracket["wiring_route_ids"] = ["route-main-harness"]

    created = local_client.post("/api/projects", json=project)

    assert created.status_code == 201
    created_finger = next(
        part
        for assembly in created.json()["assemblies"]
        for part in assembly["parts"]
        if part["id"] == "part-finger-link"
    )
    assert created_finger["wiring_route_ids"] == ["route-finger-sensor"]
    created_actuator_bracket = next(
        part
        for assembly in created.json()["assemblies"]
        for part in assembly["parts"]
        if part["id"] == "part-actuator-bracket"
    )
    assert created_actuator_bracket["wiring_route_ids"] == []

    response = local_client.post(
        "/api/projects/project-endpoint-wiring/modifications",
        json={
            "id": "mod-endpoint-wiring",
            "target_part_id": "part-finger-link",
            "description": "Increase finger thickness while retaining endpoint-linked wiring.",
            "dimension_changes": {"thickness_mm": 7},
        },
    )

    assert response.status_code == 200
    assert response.json()["report"]["wiring_impacts"] == [
        "Target part has wiring routes; clearance and bend radius need a worker check."
    ]


def test_project_rejects_wiring_endpoints_for_unknown_parts() -> None:
    local_client = TestClient(main_module.create_app())
    project = local_client.get("/api/projects/sample").json()
    project["id"] = "project-unknown-wiring-endpoint"
    project["analysis_jobs"] = []
    project["reports"] = []
    project["assemblies"][0]["wiring_routes"][0]["to_connector"]["part_id"] = "part-typo"

    response = local_client.post("/api/projects", json=project)

    assert response.status_code == 422
    assert "references unknown part 'part-typo'" in response.json()["detail"]
    assert local_client.get("/api/projects/project-unknown-wiring-endpoint").status_code == 404


def test_project_rejects_parts_with_unknown_materials() -> None:
    local_client = TestClient(main_module.create_app())
    project = local_client.get("/api/projects/sample").json()
    project["id"] = "project-unknown-part-material"
    project["analysis_jobs"] = []
    project["reports"] = []
    project["assemblies"][0]["parts"][0]["material_id"] = "mat-typo"

    response = local_client.post("/api/projects", json=project)

    assert response.status_code == 422
    assert "references unknown project material 'mat-typo'" in response.json()["detail"]
    assert local_client.get("/api/projects/project-unknown-part-material").status_code == 404


def test_project_rejects_invalid_ids_and_duplicate_material_ids() -> None:
    local_client = TestClient(main_module.create_app())
    sample = local_client.get("/api/projects/sample").json()
    sample["analysis_jobs"] = []
    sample["reports"] = []

    for project_id in ("team/a", "project with spaces", "sample", ".", ".."):
        invalid = deepcopy(sample)
        invalid["id"] = project_id
        assert local_client.post("/api/projects", json=invalid).status_code == 422

    path_authoritative = deepcopy(sample)
    path_authoritative["id"] = "project-valid-body-id"
    assert local_client.put("/api/projects/sample", json=path_authoritative).status_code == 422

    duplicate_materials = deepcopy(sample)
    duplicate_materials["id"] = "project-duplicate-materials"
    duplicate_materials["materials"].append(deepcopy(duplicate_materials["materials"][0]))
    assert local_client.post("/api/projects", json=duplicate_materials).status_code == 422


def test_project_write_rejects_nonfinite_part_dimensions() -> None:
    local_client = TestClient(main_module.create_app())
    project = local_client.get("/api/projects/sample").json()
    project["id"] = "project-nonfinite-dimensions"
    project["analysis_jobs"] = []
    project["reports"] = []
    project["assemblies"][0]["parts"][0]["dimensions"]["thickness_mm"] = 98765.4321
    request_body = json.dumps(project).replace("98765.4321", "1e309", 1)

    response = local_client.post(
        "/api/projects",
        content=request_body,
        headers={"content-type": "application/json"},
    )

    assert response.status_code == 422
    assert local_client.get("/api/projects/project-nonfinite-dimensions").status_code == 404


def test_storage_rejects_nonfinite_project_and_job_values() -> None:
    local_client = TestClient(main_module.create_app())
    project = local_client.get("/api/projects/sample").json()
    project["id"] = "project-nonfinite-mass"
    project["analysis_jobs"] = []
    project["reports"] = []
    project["assemblies"][0]["parts"][0]["mass_kg"] = 98765.4321
    project_body = json.dumps(project).replace("98765.4321", "1e309", 1)

    project_response = local_client.post(
        "/api/projects",
        content=project_body,
        headers={"content-type": "application/json"},
    )

    assert project_response.status_code == 422
    assert local_client.get("/api/projects/project-nonfinite-mass").status_code == 404

    existing_job_ids = {job["id"] for job in local_client.get("/api/analysis-jobs").json()}
    job_response = local_client.post(
        "/api/analysis-jobs",
        content=(
            '{"job_type":"run_fea","target_id":"part-finger-link",'
            '"project_id":"project-open-gripper-demo","input_summary":{"load":1e309}}'
        ),
        headers={"content-type": "application/json"},
    )

    assert job_response.status_code == 422
    assert {job["id"] for job in local_client.get("/api/analysis-jobs").json()} == existing_job_ids


def test_project_modification_endpoint_updates_part_and_returns_report() -> None:
    sample = client.get("/api/projects/sample").json()
    sample["id"] = "project-modification-flow"
    sample["analysis_jobs"] = []
    sample["reports"] = []
    client.put("/api/projects/project-modification-flow", json=sample)

    response = client.post(
        "/api/projects/project-modification-flow/modifications",
        json={
            "id": "mod-finger-material-thickness",
            "target_part_id": "part-finger-link",
            "description": "Switch finger link to printed composite and thicken it for prototype review.",
            "material_id": "mat-carbon-fiber-nylon",
            "dimension_changes": {"thickness_mm": 8},
            "manufacturing_process": ManufacturingProcess.additive_fdm.value,
        },
    )

    assert response.status_code == 200
    payload = response.json()
    edited_part = payload["project"]["assemblies"][0]["parts"][0]
    assert edited_part["material_id"] == "mat-carbon-fiber-nylon"
    assert edited_part["dimensions"]["thickness_mm"] == 8
    assert edited_part["mass_kg"] is None
    assert edited_part["metadata"]["preferred_manufacturing_process"] == "additive_fdm"
    assert payload["report"]["status"] == "requires_review"
    assert payload["report"]["task_results"][0]["status"] == "requires_review"

    stored = client.get("/api/projects/project-modification-flow").json()
    stored_part = next(
        part
        for assembly in stored["assemblies"]
        for part in assembly["parts"]
        if part["id"] == "part-finger-link"
    )
    assert stored_part["mass_kg"] is None
    assert stored["modifications"][0]["id"] == "mod-finger-material-thickness"
    assert stored["reports"][0]["id"] == payload["report"]["id"]


def test_idempotent_material_and_dimension_edits_preserve_mass() -> None:
    local_client = TestClient(main_module.create_app())
    project = local_client.get("/api/projects/sample").json()
    finger = next(
        part
        for assembly in project["assemblies"]
        for part in assembly["parts"]
        if part["id"] == "part-finger-link"
    )

    response = local_client.post(
        "/api/projects/project-open-gripper-demo/modifications",
        json={
            "id": "mod-idempotent-finger",
            "target_part_id": finger["id"],
            "description": "Resubmit the current finger material and thickness.",
            "material_id": finger["material_id"],
            "dimension_changes": {"thickness_mm": finger["dimensions"]["thickness_mm"]},
        },
    )

    assert response.status_code == 200
    payload = response.json()
    edited_finger = next(
        part
        for assembly in payload["project"]["assemblies"]
        for part in assembly["parts"]
        if part["id"] == finger["id"]
    )
    assert edited_finger["mass_kg"] == finger["mass_kg"]
    assert payload["report"]["task_results"][0]["notes"] == [
        "Material unchanged.",
        "No dimensions changed.",
        "Manufacturing process unchanged.",
    ]
    assert not any("mass properties" in item.lower() for item in payload["report"]["unknowns"])
    assert not any("mass properties" in item.lower() for item in payload["report"]["recommendations"])


def test_project_modification_rejects_unknown_material_and_dimension() -> None:
    sample = client.get("/api/projects/sample").json()
    sample["id"] = "project-invalid-modification-flow"
    sample["analysis_jobs"] = []
    client.put("/api/projects/project-invalid-modification-flow", json=sample)

    bad_material = client.post(
        "/api/projects/project-invalid-modification-flow/modifications",
        json={
            "id": "mod-bad-material",
            "target_part_id": "part-finger-link",
            "description": "Use unknown material.",
            "material_id": "mat-does-not-exist",
        },
    )
    assert bad_material.status_code == 422

    blank_material = client.post(
        "/api/projects/project-invalid-modification-flow/modifications",
        json={
            "id": "mod-blank-material",
            "target_part_id": "part-finger-link",
            "description": "Reject blank material id.",
            "material_id": "",
        },
    )
    assert blank_material.status_code == 422

    bad_dimension = client.post(
        "/api/projects/project-invalid-modification-flow/modifications",
        json={
            "id": "mod-bad-dimension",
            "target_part_id": "part-finger-link",
            "description": "Use unsupported dimension key.",
            "dimension_changes": {"diameter_mm": 10},
        },
    )
    assert bad_dimension.status_code == 422

    misspelled_dimension = client.post(
        "/api/projects/project-invalid-modification-flow/modifications",
        json={
            "id": "mod-misspelled-dimension",
            "target_part_id": "part-finger-link",
            "description": "Reject a misspelled dimension field.",
            "dimension_change": {"thickness_mm": 10},
        },
    )
    assert misspelled_dimension.status_code == 422

    original = client.get("/api/projects/project-invalid-modification-flow").json()
    original_thickness = original["assemblies"][0]["parts"][0]["dimensions"]["thickness_mm"]
    nonfinite_dimension = client.post(
        "/api/projects/project-invalid-modification-flow/modifications",
        content=(
            '{"id":"mod-infinite-dimension","target_part_id":"part-finger-link",'
            '"description":"Reject a non-finite dimension.",'
            '"dimension_changes":{"thickness_mm":1e309}}'
        ),
        headers={"content-type": "application/json"},
    )
    assert nonfinite_dimension.status_code == 422
    stored = client.get("/api/projects/project-invalid-modification-flow").json()
    assert stored["assemblies"][0]["parts"][0]["dimensions"]["thickness_mm"] == original_thickness


def test_project_modification_enforces_part_material_process_compatibility() -> None:
    local_client = TestClient(main_module.create_app())
    sample = local_client.get("/api/projects/sample").json()
    sample["id"] = "project-compatibility-flow"
    sample["analysis_jobs"] = []
    sample["reports"] = []
    assert local_client.put("/api/projects/project-compatibility-flow", json=sample).status_code == 200

    incompatible = local_client.post(
        "/api/projects/project-compatibility-flow/modifications",
        json={
            "id": "mod-controller-aluminum",
            "target_part_id": "part-controller-pcb",
            "description": "Attempt to machine the controller from aluminum.",
            "material_id": "mat-aluminum-6061-t6",
            "manufacturing_process": ManufacturingProcess.cnc_machining.value,
        },
    )

    assert incompatible.status_code == 422
    stored = local_client.get("/api/projects/project-compatibility-flow").json()
    controller = next(
        part
        for assembly in stored["assemblies"]
        for part in assembly["parts"]
        if part["id"] == "part-controller-pcb"
    )
    assert controller["material_id"] == "mat-fr4-generic"


def test_material_only_change_rejects_incompatible_retained_process() -> None:
    local_client = TestClient(main_module.create_app())
    sample = local_client.get("/api/projects/sample").json()
    sample["id"] = "project-effective-process-flow"
    sample["analysis_jobs"] = []
    sample["reports"] = []
    assert local_client.put("/api/projects/project-effective-process-flow", json=sample).status_code == 200

    first = local_client.post(
        "/api/projects/project-effective-process-flow/modifications",
        json={
            "id": "mod-finger-composite",
            "target_part_id": "part-finger-link",
            "description": "Print the finger from composite.",
            "material_id": "mat-carbon-fiber-nylon",
            "manufacturing_process": ManufacturingProcess.additive_fdm.value,
        },
    )
    assert first.status_code == 200

    incompatible = local_client.post(
        "/api/projects/project-effective-process-flow/modifications",
        json={
            "id": "mod-finger-aluminum",
            "target_part_id": "part-finger-link",
            "description": "Return to aluminum without changing the retained process.",
            "material_id": "mat-aluminum-6061-t6",
        },
    )

    assert incompatible.status_code == 422
    stored = local_client.get("/api/projects/project-effective-process-flow").json()
    finger = next(
        part
        for assembly in stored["assemblies"]
        for part in assembly["parts"]
        if part["id"] == "part-finger-link"
    )
    assert finger["material_id"] == "mat-carbon-fiber-nylon"
    assert finger["metadata"]["preferred_manufacturing_process"] == "additive_fdm"


def test_project_modification_requires_explicit_compatibility_data() -> None:
    local_client = TestClient(main_module.create_app())
    sample = local_client.get("/api/projects/sample").json()
    sample["id"] = "project-compatibility-review"
    sample["analysis_jobs"] = []
    sample["reports"] = []
    finger = next(
        part
        for assembly in sample["assemblies"]
        for part in assembly["parts"]
        if part["id"] == "part-finger-link"
    )
    finger["manufacturing_options"] = []
    assert local_client.put("/api/projects/project-compatibility-review", json=sample).status_code == 200

    response = local_client.post(
        "/api/projects/project-compatibility-review/modifications",
        json={
            "id": "mod-missing-compatibility",
            "target_part_id": "part-finger-link",
            "description": "Require review when compatibility metadata is missing.",
            "material_id": "mat-carbon-fiber-nylon",
            "manufacturing_process": ManufacturingProcess.additive_fdm.value,
        },
    )

    assert response.status_code == 422
    assert "requires review" in response.json()["detail"]


def test_analysis_readiness_preview_exposes_pre_solver_contract_without_running_fea() -> None:
    response = client.get("/api/projects/project-open-gripper-demo/analysis-readiness/part-finger-link")

    assert response.status_code == 200
    payload = response.json()
    assert payload["target_id"] == "part-finger-link"
    assert payload["state"] == "review_required"
    assert payload["trust_label"] == "pre_solver_input"
    assert "no study binds loads and fixtures to named faces" in payload["summary"]
    assert "No FEA was run" in payload["summary"]
    assert payload["load_cases"][0]["load_type"] == "force"
    assert payload["load_cases"][0]["magnitude"] == 50
    assert payload["material_properties"]["material_id"] == "mat-aluminum-6061-t6"
    assert payload["thermal_guidance"]["review_required"] is True
    assert {artifact["kind"] for artifact in payload["expected_result_artifacts"]} >= {
        "geometry_prep",
        "mesh",
        "solver_deck",
        "solver_results",
    }
    assert [step["open_source_tool"] for step in payload["solver_pipeline"]] == [
        "FreeCAD",
        "Gmsh",
        "CalculiX",
        "Python, VTK, and open report templates",
    ]
    assert any("Demo estimate only" in estimate for estimate in payload["demo_estimates"])

    created_preview = client.post(
        "/api/projects/project-open-gripper-demo/analysis-readiness/previews",
        json={"target_id": "part-controller-pcb"},
    )
    assert created_preview.status_code == 200
    assert created_preview.json()["target_id"] == "part-controller-pcb"
    assert created_preview.json()["state"] in {"review_required", "blocked_missing_inputs"}
    assert client.get("/api/projects/project-open-gripper-demo/analysis-readiness/part-typo").status_code == 404


def test_analysis_readiness_preview_covers_assemblies_and_honors_demo_estimate_flag() -> None:
    assembly_response = client.get(
        "/api/projects/project-open-gripper-demo/analysis-readiness/asm-open-gripper-demo"
    )

    assert assembly_response.status_code == 200
    assembly = assembly_response.json()
    assert assembly["target_kind"] == "assembly"
    assert assembly["state"] == "blocked_missing_inputs"
    assert assembly["material_properties"] is None
    assert any("aggregate" in message.lower() for message in assembly["review_required"])

    without_estimates = client.post(
        "/api/projects/project-open-gripper-demo/analysis-readiness/previews",
        json={"target_id": "part-finger-link", "include_demo_estimates": False},
    )

    assert without_estimates.status_code == 200
    assert without_estimates.json()["demo_estimates"] == []


def test_local_solver_tool_boundaries_report_availability_without_invoking_tools() -> None:
    response = client.get("/api/local-analysis/tool-boundaries")

    assert response.status_code == 200
    payload = response.json()
    assert [item["open_source_tool"] for item in payload] == ["FreeCAD", "Gmsh", "CalculiX"]
    assert {item["adapter_name"] for item in payload} == {
        "freecad-fea-prep-worker",
        "gmsh-meshing-worker",
        "calculix-fea-worker",
    }
    assert all(item["availability"] in {"available", "unavailable"} for item in payload)
    assert all(
        item["review_status"] in {"available_not_invoked", "unavailable_review_required"}
        for item in payload
    )


def test_local_solver_readiness_reports_missing_tools_with_install_guidance(monkeypatch) -> None:
    monkeypatch.setattr("mechaflow_api.runners.shutil.which", lambda _candidate: None)
    local_client = TestClient(main_module.create_app())

    response = local_client.get("/api/local-analysis/solver-readiness")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "solver_unavailable"
    assert set(payload["missing_tools"]) == {"FreeCAD", "Gmsh", "CalculiX"}
    assert any("CalculiX" in guidance for guidance in payload["install_guidance"])
    fixture_mode = next(mode for mode in payload["execution_modes"] if mode["id"] == "calculix_fixture")
    assert fixture_mode["status"] == "solver_unavailable"
    assert fixture_mode["missing_tools"] == ["CalculiX"]
    assert all(status["install_guidance"] for status in payload["tool_statuses"])


def test_solver_readiness_fixture_generates_input_manifest_when_calculix_is_missing(monkeypatch) -> None:
    monkeypatch.setattr("mechaflow_api.runners.shutil.which", lambda _candidate: None)
    local_client = TestClient(main_module.create_app())

    response = local_client.post(
        "/api/projects/project-open-gripper-demo/analysis-jobs/solver-readiness-runs",
        json={"target_id": "part-finger-link"},
    )

    assert response.status_code == 202
    payload = response.json()
    assert payload["adapter_name"] == "local-calculix-fixture-runner"
    assert payload["status"] == "solver_unavailable"
    assert payload["result_summary"]["review_status"] == "solver_unavailable_review_required"
    assert payload["result_summary"]["trust_label"] == "pre_solver_input"
    assert payload["result_summary"]["missing_tools"] == ["CalculiX"]
    artifact = payload["artifacts"][-1]
    assert artifact["title"] == "CalculiX solver fixture prepared, solver unavailable"
    assert artifact["payload"]["not_project_fea"] is True
    assert artifact["payload"]["result_label"] == "solver_unavailable_review_required"
    input_manifest = next(item for item in artifact["payload"]["file_manifest"] if item["name"].endswith(".inp"))
    assert "*NODE" in input_manifest["content_preview"]
    assert "*CLOAD" in input_manifest["content_preview"]
    assert any(item.get("missing") for item in artifact["payload"]["file_manifest"] if item["name"].endswith(".dat"))


def test_solver_readiness_fixture_runs_calculix_when_available(monkeypatch) -> None:
    def fake_which(candidate: str) -> str | None:
        return "/opt/test/bin/ccx" if candidate == "ccx" else None

    def fake_run_calculix(_resolved_command: str, workdir: Path) -> subprocess.CompletedProcess[str]:
        (workdir / "mechaflow_static_fixture.dat").write_text("displacements and stresses", encoding="utf-8")
        (workdir / "mechaflow_static_fixture.frd").write_text("fixture result", encoding="utf-8")
        (workdir / "mechaflow_static_fixture.sta").write_text("complete", encoding="utf-8")
        return subprocess.CompletedProcess(["ccx", "mechaflow_static_fixture"], 0, "ccx completed", "")

    monkeypatch.setattr("mechaflow_api.runners.shutil.which", fake_which)
    monkeypatch.setattr("mechaflow_api.solver_execution._run_calculix", fake_run_calculix)
    local_client = TestClient(main_module.create_app())

    response = local_client.post(
        "/api/projects/project-open-gripper-demo/analysis-jobs/solver-readiness-runs",
        json={"target_id": "part-finger-link"},
    )

    assert response.status_code == 202
    payload = response.json()
    assert payload["status"] == "completed"
    assert payload["result_summary"]["trust_label"] == "solver_result"
    assert payload["result_summary"]["review_status"] == "fixture_solver_result_not_project_fea"
    assert "mechaflow_static_fixture.dat" in payload["result_summary"]["produced_outputs"]
    artifact_payload = payload["artifacts"][-1]["payload"]
    assert artifact_payload["result_label"] == "real_solver_fixture_not_project_fea"
    assert artifact_payload["not_project_fea"] is True
    assert artifact_payload["resolved_command"] == "/opt/test/bin/ccx"
    assert any(item["name"] == "mechaflow_static_fixture.inp" for item in artifact_payload["file_manifest"])


def test_project_pre_solver_run_creates_review_required_artifact(monkeypatch) -> None:
    monkeypatch.setattr("mechaflow_api.runners.shutil.which", lambda _candidate: None)
    local_client = TestClient(main_module.create_app())

    response = local_client.post(
        "/api/projects/project-open-gripper-demo/analysis-jobs/pre-solver-runs",
        json={"target_id": "part-finger-link"},
    )

    assert response.status_code == 202
    payload = response.json()
    assert payload["adapter_name"] == "local-pre-solver-runner"
    assert payload["status"] == "completed"
    assert payload["result_summary"]["progress"] == 100
    assert payload["result_summary"]["trust_label"] == "demo_pre_solver_not_fea"
    assert payload["result_summary"]["review_status"] == "review_required"
    assert set(payload["result_summary"]["unavailable_solver_tools"]) == {"FreeCAD", "Gmsh", "CalculiX"}
    artifact = payload["artifacts"][-1]
    assert artifact["kind"] == "fea_summary"
    assert artifact["generated_by"] == "local-pre-solver-runner"
    assert artifact["payload"]["trust_label"] == "demo_pre_solver_not_fea"
    assert artifact["payload"]["demo_screening_estimates"]["nominal_section_stress_mpa_demo"] is not None
    assert {tool["review_status"] for tool in artifact["payload"]["tool_boundaries"]} == {
        "unavailable_review_required"
    }

    fetched = local_client.get(f"/api/analysis-jobs/{payload['id']}")
    assert fetched.status_code == 200
    assert fetched.json()["status"] == "completed"
    panel_jobs = local_client.get("/api/projects/project-open-gripper-demo/panel-data").json()["project"]["analysis_jobs"]
    assert any(job["id"] == payload["id"] for job in panel_jobs)


def _unavailable_tool_statuses() -> list[LocalSolverToolStatus]:
    return [
        LocalSolverToolStatus(
            adapter_name=f"{tool.lower()}-worker",
            open_source_tool=tool,
            role="Test unavailable local tool boundary.",
            binary_candidates=[tool.lower()],
            availability=LocalSolverToolAvailability.unavailable,
            review_status=LocalSolverToolReviewStatus.unavailable_review_required,
            message=f"{tool} is not installed for this deterministic test.",
        )
        for tool in ["FreeCAD", "Gmsh", "CalculiX"]
    ]


def test_analysis_job_queue_explains_targets_estimates_and_cached_artifacts(monkeypatch) -> None:
    monkeypatch.setattr(main_module, "list_local_solver_tool_statuses", _unavailable_tool_statuses)
    local_client = TestClient(main_module.create_app())

    completed = local_client.post(
        "/api/projects/project-open-gripper-demo/analysis-jobs/pre-solver-runs",
        json={"target_id": "part-finger-link"},
    )
    queue = local_client.get("/api/projects/project-open-gripper-demo/analysis-job-queue")

    assert completed.status_code == 202
    assert queue.status_code == 200
    payload = queue.json()
    assert payload["project_id"] == "project-open-gripper-demo"
    assert payload["status_counts"]["completed"] >= 1
    assert "cloud-planning only" in payload["summary"]
    job = next(item for item in payload["jobs"] if item["id"] == completed.json()["id"])
    assert job["recommendation"]["recommended_target"] == "local"
    assert job["recommendation"]["cost_estimate"] == {
        "label": "local pre-solver cost estimate",
        "min": 0,
        "max": 0,
        "unit": "USD",
        "basis": "deterministic_local_heuristic",
        "confidence": "estimated_from_heuristic",
        "notice": "Local pre-solver packaging uses the desktop machine. This is not paid compute.",
    }
    assert job["cached_artifact_refs"][0]["status"] == "metadata_only"
    assert job["artifacts"][-1]["payload"]["result_label"] == "review_required_not_fea"


def test_analysis_job_enqueue_projects_recommendation_blocker_into_status(monkeypatch) -> None:
    monkeypatch.setattr(main_module, "list_local_solver_tool_statuses", _unavailable_tool_statuses)
    local_client = TestClient(main_module.create_app())

    response = local_client.post(
        "/api/analysis-jobs",
        json={
            "job_type": AnalysisJobType.run_fea.value,
            "target_id": "part-finger-link",
            "project_id": "project-open-gripper-demo",
        },
    )

    assert response.status_code == 202
    assert response.json()["status"] == "review_required"


def test_analysis_recommendation_prefers_cloud_planning_when_local_tools_are_missing(monkeypatch) -> None:
    monkeypatch.setattr(main_module, "list_local_solver_tool_statuses", _unavailable_tool_statuses)
    local_client = TestClient(main_module.create_app())

    local_response = local_client.post(
        "/api/projects/project-open-gripper-demo/analysis-jobs/recommendation",
        json={
            "job_type": AnalysisJobType.quick_load_heuristic.value,
            "target_id": "part-finger-link",
            "project_id": "ignored-by-path",
        },
    )
    cloud_response = local_client.post(
        "/api/projects/project-open-gripper-demo/analysis-jobs/recommendation",
        json={
            "job_type": AnalysisJobType.generate_exploded_view.value,
            "target_id": "asm-open-gripper-demo",
            "project_id": "ignored-by-path",
        },
    )

    assert local_response.status_code == 200
    assert local_response.json()["recommended_target"] == "unavailable"
    assert local_response.json()["cloud_execution_available"] is False
    assert local_response.json()["cloud_configuration_required"] is True
    assert cloud_response.status_code == 200
    cloud_payload = cloud_response.json()
    assert cloud_payload["recommended_target"] == "cloud_recommended_when_configured"
    assert cloud_payload["cloud_execution_available"] is False
    assert cloud_payload["cloud_configuration_required"] is True
    assert cloud_payload["cost_estimate"]["basis"] == "cloud_planning_estimate"
    assert "not real billing" in cloud_payload["cost_estimate"]["notice"]
    assert "FreeCAD" in cloud_payload["missing_local_tools"]


def test_existing_analysis_job_can_run_local_pre_solver_boundary() -> None:
    local_client = TestClient(main_module.create_app())
    created = local_client.post(
        "/api/analysis-jobs",
        json={
            "job_type": AnalysisJobType.run_fea.value,
            "target_id": "part-palm-plate",
            "project_id": "project-open-gripper-demo",
        },
    ).json()

    completed = local_client.post(f"/api/analysis-jobs/{created['id']}/run-local")

    assert completed.status_code == 409
    assert completed.json()["detail"] == "local execution is unavailable for this analysis job adapter"


def test_project_pre_solver_run_rejects_unknown_targets_and_unsupported_jobs() -> None:
    local_client = TestClient(main_module.create_app())
    missing = local_client.post(
        "/api/projects/project-open-gripper-demo/analysis-jobs/pre-solver-runs",
        json={"target_id": "part-typo"},
    )
    unsupported = local_client.post(
        "/api/projects/project-open-gripper-demo/analysis-jobs/pre-solver-runs",
        json={"target_id": "part-finger-link", "job_type": AnalysisJobType.generate_bom.value},
    )

    assert missing.status_code == 404
    assert unsupported.status_code == 422


def test_project_rejects_ambiguous_part_and_assembly_target_ids() -> None:
    local_client = TestClient(main_module.create_app())
    sample = local_client.get("/api/projects/sample").json()
    project = deepcopy(sample)
    project["id"] = "project-ambiguous-targets"
    project["assemblies"][0]["id"] = project["assemblies"][0]["parts"][0]["id"]

    response = local_client.post("/api/projects", json=project)

    assert response.status_code == 422
    assert "must not overlap" in json.dumps(response.json()["detail"])


def test_create_analysis_job_selects_matching_stub_adapter() -> None:
    response = client.post(
        "/api/analysis-jobs",
        json={
            "job_type": AnalysisJobType.run_fea.value,
            "target_id": "part-finger-link",
            "project_id": "project-open-gripper-demo",
        },
    )

    assert response.status_code == 202
    payload = response.json()
    assert payload["status"] == "review_required"
    assert payload["adapter_name"] == "calculix-fea-worker"
    assert payload["result_summary"]["message"].startswith("Job accepted")
    assert payload["result_summary"]["queue_name"] == "fea-local"

    panel_jobs = client.get("/api/projects/project-open-gripper-demo/panel-data").json()["project"]["analysis_jobs"]
    assert any(job["id"] == payload["id"] for job in panel_jobs)


def test_concurrent_analysis_job_creates_do_not_lose_accepted_jobs() -> None:
    class CoordinatedProjectStore(InMemoryProjectStore):
        def __init__(self) -> None:
            super().__init__(seed_projects=[build_sample_project()])
            self._request_reads = local()
            self._second_read_barrier = Barrier(2)

        def get_project(self, project_id: str):
            project = super().get_project(project_id)
            if project_id != "project-open-gripper-demo":
                return project
            read_count = getattr(self._request_reads, "count", 0) + 1
            self._request_reads.count = read_count
            if read_count == 2:
                self._second_read_barrier.wait(timeout=2)
            return project

    concurrent_app = main_module.create_app(project_store=CoordinatedProjectStore())

    def create_job(target_id: str):
        with TestClient(concurrent_app) as concurrent_client:
            return concurrent_client.post(
                "/api/analysis-jobs",
                json={
                    "job_type": AnalysisJobType.run_fea.value,
                    "target_id": target_id,
                    "project_id": "project-open-gripper-demo",
                },
            )

    with ThreadPoolExecutor(max_workers=2) as executor:
        responses = list(executor.map(create_job, ["part-finger-link", "part-palm-plate"]))

    assert [response.status_code for response in responses] == [202, 202]
    created_ids = {response.json()["id"] for response in responses}
    with TestClient(concurrent_app) as concurrent_client:
        stored_jobs = concurrent_client.get(
            "/api/analysis-jobs",
            params={"project_id": "project-open-gripper-demo"},
        ).json()
    assert created_ids.issubset({job["id"] for job in stored_jobs})


def test_analysis_job_requires_an_existing_project() -> None:
    local_client = TestClient(main_module.create_app())

    missing_owner = local_client.post(
        "/api/analysis-jobs",
        json={
            "job_type": AnalysisJobType.extract_part_list.value,
            "target_id": "assembly-without-owner",
        },
    )

    response = local_client.post(
        "/api/analysis-jobs",
        json={
            "job_type": AnalysisJobType.extract_part_list.value,
            "target_id": "assembly-later",
            "project_id": "project-later",
        },
    )

    assert missing_owner.status_code == 422
    assert response.status_code == 404
    assert local_client.get("/api/analysis-jobs", params={"project_id": "project-later"}).json() == []


def test_analysis_job_ids_have_one_global_project_owner() -> None:
    local_client = TestClient(main_module.create_app())
    job = local_client.get("/api/projects/sample").json()["analysis_jobs"][0]
    job["id"] = "job-shared-client-id"
    job["artifacts"] = []

    first = local_client.post(
        "/api/projects",
        json={"id": "project-first-owner", "name": "First owner", "analysis_jobs": [job]},
    )
    second = local_client.post(
        "/api/projects",
        json={"id": "project-second-owner", "name": "Second owner", "analysis_jobs": [job]},
    )

    assert first.status_code == 201
    assert second.status_code == 409
    listed = local_client.get("/api/analysis-jobs/job-shared-client-id").json()
    assert listed["project_id"] == "project-first-owner"


def test_panel_data_deduplicates_a_roundtripped_runtime_job() -> None:
    local_client = TestClient(main_module.create_app())
    sample = local_client.get("/api/projects/sample").json()
    sample["id"] = "project-job-roundtrip"
    sample["analysis_jobs"] = []
    sample["reports"] = []
    local_client.put("/api/projects/project-job-roundtrip", json=sample)
    job = local_client.post(
        "/api/analysis-jobs",
        json={
            "job_type": AnalysisJobType.run_fea.value,
            "target_id": "part-finger-link",
            "project_id": "project-job-roundtrip",
        },
    ).json()

    first_panel = local_client.get("/api/projects/project-job-roundtrip/panel-data").json()
    local_client.put("/api/projects/project-job-roundtrip", json=first_panel["project"])
    second_panel = local_client.get("/api/projects/project-job-roundtrip/panel-data").json()

    assert [item["id"] for item in second_panel["project"]["analysis_jobs"]].count(job["id"]) == 1


def test_project_updates_are_the_effective_owner_of_job_state() -> None:
    local_client = TestClient(main_module.create_app())
    project = local_client.get("/api/projects/sample").json()
    for job in project["analysis_jobs"]:
        if job["id"] == "job-rerate-payload":
            job["status"] = "failed"

    updated = local_client.put(f"/api/projects/{project['id']}", json=project)
    assert updated.status_code == 200

    stored_job = next(
        job
        for job in local_client.get(f"/api/projects/{project['id']}").json()["analysis_jobs"]
        if job["id"] == "job-rerate-payload"
    )
    panel_job = next(
        job
        for job in local_client.get(f"/api/projects/{project['id']}/panel-data").json()["project"]["analysis_jobs"]
        if job["id"] == "job-rerate-payload"
    )
    listed_job = next(
        job
        for job in local_client.get("/api/analysis-jobs", params={"project_id": project["id"]}).json()
        if job["id"] == "job-rerate-payload"
    )

    assert {stored_job["status"], panel_job["status"], listed_job["status"]} == {"failed"}
    completed = local_client.post("/api/analysis-jobs/job-rerate-payload/run-stub")
    assert completed.status_code == 200
    assert completed.json()["status"] == "completed"
    refreshed = local_client.get(f"/api/projects/{project['id']}").json()
    assert next(job for job in refreshed["analysis_jobs"] if job["id"] == "job-rerate-payload")["status"] == "completed"


def test_overlapping_job_types_have_explicit_adapter_owners() -> None:
    expected_adapters = {
        AnalysisJobType.quick_load_heuristic: "calculix-fea-worker",
        AnalysisJobType.check_wire_routing: "wireviz-harness-worker",
        AnalysisJobType.generate_bom: "supplier-options-worker",
    }

    for job_type, adapter_name in expected_adapters.items():
        response = client.post(
            "/api/analysis-jobs",
            json={
                "job_type": job_type.value,
                "target_id": "project-open-gripper-demo",
                "project_id": "project-open-gripper-demo",
            },
        )
        assert response.status_code == 202
        assert response.json()["adapter_name"] == adapter_name


def test_persisted_adapter_owner_controls_job_planning_and_execution() -> None:
    local_client = TestClient(main_module.create_app())
    project = local_client.get("/api/projects/sample").json()
    project["id"] = "project-persisted-adapter"
    wire_job = next(job for job in project["analysis_jobs"] if job["job_type"] == "check_wire_routing")
    project["analysis_jobs"] = [wire_job]
    project["reports"] = []
    wire_job["id"] = "job-persisted-kicad"
    wire_job["adapter_name"] = "kicad-electronics-worker"
    wire_job["artifacts"] = []

    assert local_client.post("/api/projects", json=project).status_code == 201
    plan = local_client.get("/api/analysis-jobs/job-persisted-kicad/plan")
    completed = local_client.post("/api/analysis-jobs/job-persisted-kicad/run-stub")

    assert plan.status_code == 200
    assert plan.json()["adapter_name"] == "kicad-electronics-worker"
    assert plan.json()["queue_name"] == "electronics-local"
    assert completed.status_code == 200
    assert completed.json()["adapter_name"] == "kicad-electronics-worker"
    assert completed.json()["artifacts"][-1]["generated_by"] == "kicad-electronics-worker"

    invalid_project = deepcopy(project)
    invalid_project["id"] = "project-invalid-adapter-owner"
    invalid_project["analysis_jobs"][0]["id"] = "job-invalid-adapter-owner"
    invalid_project["analysis_jobs"][0]["job_type"] = AnalysisJobType.run_fea.value
    rejected = local_client.post("/api/projects", json=invalid_project)

    assert rejected.status_code == 422
    assert local_client.get("/api/projects/project-invalid-adapter-owner").status_code == 404


def test_persisted_job_artifacts_must_match_their_job_type() -> None:
    local_client = TestClient(main_module.create_app())
    project = local_client.get("/api/projects/sample").json()
    project["id"] = "project-invalid-artifact-kind"
    project["reports"] = []
    project["analysis_jobs"] = [project["analysis_jobs"][0]]
    job = project["analysis_jobs"][0]
    job["id"] = "job-invalid-artifact-kind"
    job["job_type"] = AnalysisJobType.run_fea.value
    job["adapter_name"] = "calculix-fea-worker"
    job["artifacts"][0]["job_id"] = job["id"]
    job["artifacts"][0]["id"] = "artifact-invalid-job-kind"
    job["artifacts"][0]["kind"] = "bom"

    response = local_client.post("/api/projects", json=project)

    assert response.status_code == 422
    assert "requires artifact kind 'fea_summary', not 'bom'" in response.json()["detail"]
    assert local_client.get("/api/projects/project-invalid-artifact-kind").status_code == 404


def test_analysis_job_contract_supports_planning_and_local_stub_execution() -> None:
    created = client.post(
        "/api/analysis-jobs",
        json={
            "job_type": AnalysisJobType.generate_manufacturing_report.value,
            "target_id": "project-open-gripper-demo",
            "project_id": "project-open-gripper-demo",
            "input_summary": {"selected_part_ids": ["part-finger-link"]},
        },
    ).json()

    listed = client.get("/api/analysis-jobs", params={"project_id": "project-open-gripper-demo"})
    assert listed.status_code == 200
    assert any(job["id"] == created["id"] for job in listed.json())

    fetched = client.get(f"/api/analysis-jobs/{created['id']}")
    assert fetched.status_code == 200
    assert fetched.json()["input_summary"]["selected_part_ids"] == ["part-finger-link"]

    plan = client.get(f"/api/analysis-jobs/{created['id']}/plan")
    assert plan.status_code == 200
    plan_payload = plan.json()
    assert plan_payload["adapter_name"] == "supplier-options-worker"
    assert plan_payload["queue_name"] == "supplier-local"
    assert "manufacturing_report" in plan_payload["expected_artifacts"]

    completed = client.post(f"/api/analysis-jobs/{created['id']}/run-stub")
    assert completed.status_code == 200
    completed_payload = completed.json()
    assert completed_payload["status"] == "completed"
    assert completed_payload["artifacts"][0]["generated_by"] == "supplier-options-worker"
    assert completed_payload["result_summary"]["artifact_kind"] == "manufacturing_report"


def test_analysis_job_request_accepts_unrelated_extension_fields() -> None:
    response = client.post(
        "/api/analysis-jobs",
        json={
            "job_type": AnalysisJobType.run_fea.value,
            "target_id": "project-open-gripper-demo",
            "project_id": "project-open-gripper-demo",
            "trace_id": "trace-review-contract",
        },
    )

    assert response.status_code == 202
    assert "trace_id" not in response.json()
