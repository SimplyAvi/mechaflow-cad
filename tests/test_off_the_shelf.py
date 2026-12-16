"""Off-the-shelf parts are checked by selection, so analysis is never offered for them."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from mechaflow_api.main import create_app
from mechaflow_api.models import AnalysisReadinessState, LibraryItemRef, Project
from mechaflow_api.project_documents import documents_from_project
from mechaflow_api.services import OFF_THE_SHELF_REASON, build_analysis_readiness_preview
from mechaflow_api.storage import build_sample_project

BEARING = LibraryItemRef(library_id="mechaflow-standard", item_id="bearing-608zz", version="1")


def bought(*part_ids: str) -> Project:
    """The sample project with the named parts taken from the library, or all of them."""

    # A deep copy: the sample project shares its parts with the module's defaults.
    project = build_sample_project().model_copy(deep=True)
    project.id = "project-bought"
    project.analysis_jobs = []
    for assembly in project.assemblies:
        for part in assembly.parts:
            if not part_ids or part.id in part_ids:
                part.library_item = BEARING
    return project


def test_a_library_part_has_no_analysis_to_prepare() -> None:
    project = bought("part-finger-link")
    preview = build_analysis_readiness_preview(project, "part-finger-link")
    assert preview.state == AnalysisReadinessState.not_applicable
    assert preview.summary == OFF_THE_SHELF_REASON
    assert not preview.load_cases and not preview.constraints and not preview.solver_pipeline
    assert not preview.expected_result_artifacts and not preview.demo_estimates
    assert preview.recommended_job_request is None


def test_an_assembly_analyzes_only_the_parts_to_be_made() -> None:
    project = bought("part-finger-link")
    assembly = project.assemblies[0]
    preview = build_analysis_readiness_preview(project, assembly.id)
    assert preview.state != AnalysisReadinessState.not_applicable
    targeted = {part for load in preview.load_cases for part in load.target_part_ids}
    assert targeted == {part.id for part in assembly.parts} - {"part-finger-link"}
    assert any("left out" in line for line in preview.criteria)

    everything = bought()
    assert build_analysis_readiness_preview(everything, assembly.id).state == AnalysisReadinessState.not_applicable


@pytest.mark.parametrize("job_type", ["run_fea", "quick_load_heuristic", "rerate_payload_capability"])
def test_structural_jobs_are_refused_for_library_parts(job_type: str) -> None:
    client = TestClient(create_app())
    project = bought("part-finger-link")
    created = client.post("/api/projects", json=project.model_dump(mode="json"))
    assert created.status_code == 201, created.text
    request = {"job_type": job_type, "target_id": "part-finger-link", "project_id": project.id}

    refused = client.post("/api/analysis-jobs", json=request)
    assert (refused.status_code, refused.json()["detail"]) == (409, OFF_THE_SHELF_REASON)
    # The two runners take only the job types they can run at all.
    runners = {"run_fea": ["pre-solver-runs", "solver-readiness-runs"], "quick_load_heuristic": ["pre-solver-runs"]}
    for runner in runners.get(job_type, []):
        assert client.post(f"/api/projects/{project.id}/analysis-jobs/{runner}", json=request).status_code == 409

    recommendation = client.post(f"/api/projects/{project.id}/analysis-jobs/recommendation", json=request).json()
    assert (recommendation["recommended_target"], recommendation["summary"]) == ("unavailable", OFF_THE_SHELF_REASON)


def test_the_document_keeps_the_pinned_library_item() -> None:
    files = documents_from_project(bought("part-finger-link"))
    sources = {file.document.name: file.document.source for file in files if file.document.kind == "part"}
    assert sources["Finger link"].item_id == "bearing-608zz"
    assert sources["Palm plate"].kind == "custom"
