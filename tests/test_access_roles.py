"""End-to-end role tests for the API token, role model and project audit log.

They run the real FastAPI app with a launch token and one token per role, and check that each of
the six roles (viewer, editor, reviewer, owner, admin, service) reaches only its own routes, that
an administrator reads no project content, that a bind beyond this computer needs a token, that
local mode with no token stays open, and that the audit log names who changed what without ever
holding a token.
"""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from mechaflow_api.access import AccessConfigError
from mechaflow_api.main import create_app
from mechaflow_api.settings import Settings
from mechaflow_api.storage import InMemoryProjectStore, build_sample_project

LAUNCH = "launch-token-0123456789abcdef"
ROLE_TOKENS = {
    "viewer": "viewer-token-0123456789abcdef",
    "editor": "editor-token-0123456789abcdef",
    "reviewer": "reviewer-token-0123456789abc",
    "admin": "admin-token-0123456789abcdefgh",
    "service": "service-token-0123456789abcdef",
}
ROLE_TOKEN_SETTING = ",".join(f"{role}={token}" for role, token in ROLE_TOKENS.items())
SAMPLE_ID = build_sample_project().id


def headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def make_client(tmp_path: Path, **overrides) -> TestClient:
    settings = Settings(
        host="127.0.0.1",
        api_token=LAUNCH,
        role_tokens=ROLE_TOKEN_SETTING,
        artifact_dir=tmp_path / "artifacts",
        **overrides,
    )
    store = InMemoryProjectStore(seed_projects=[build_sample_project()])
    return TestClient(create_app(settings, project_store=store))


@pytest.fixture()
def client(tmp_path: Path) -> TestClient:
    return make_client(tmp_path)


def test_token_is_required_and_a_wrong_one_is_refused(client: TestClient) -> None:
    assert client.get("/health").status_code == 200
    missing = client.get("/api/projects")
    assert missing.status_code == 401
    assert missing.headers["www-authenticate"] == "Bearer"
    assert client.get("/api/projects", headers=headers("not-the-launch-token-xxxx")).status_code == 401
    assert client.get("/api/projects", headers=headers(LAUNCH)).status_code == 200


def test_each_role_sees_only_what_it_may(client: TestClient) -> None:
    project_url = f"/api/projects/{SAMPLE_ID}"
    # (role token, project read, project write, run a job, project audit, platform status)
    expected = {
        "viewer": (200, 403, 403, 403, 403),
        "editor": (200, 200, 422, 403, 403),
        "reviewer": (200, 403, 403, 200, 403),
        "service": (200, 403, 422, 403, 403),
        "admin": (403, 403, 403, 200, 200),
        LAUNCH: (200, 200, 422, 200, 200),
    }
    for role, (read, write, job, audit, platform) in expected.items():
        token = ROLE_TOKENS.get(role, role)
        auth = headers(token)
        assert client.get(project_url, headers=auth).status_code == read, role
        sample = build_sample_project().model_dump(mode="json")
        assert client.put(project_url, json=sample, headers=auth).status_code == write, role
        assert client.post("/api/analysis-jobs", json={}, headers=auth).status_code == job, role
        assert client.get(f"{project_url}/audit", headers=auth).status_code == audit, role
        assert client.get("/status", headers=auth).status_code == platform, role


def test_admin_cannot_read_project_content_but_runs_the_platform(client: TestClient) -> None:
    admin = headers(ROLE_TOKENS["admin"])
    for path in (
        "/api/projects",
        f"/api/projects/{SAMPLE_ID}",
        f"/api/projects/{SAMPLE_ID}/bom",
        "/api/projects/sample",
        "/api/catalog/seed",
    ):
        assert client.get(path, headers=admin).status_code == 403, path
    assert client.get("/api/materials", headers=admin).status_code == 200
    assert client.get("/api/integrations", headers=admin).status_code == 200
    assert client.get("/api/audit", headers=admin).status_code == 200


def test_viewer_cannot_change_or_audit_and_only_owner_runs_local_programs(client: TestClient) -> None:
    viewer = headers(ROLE_TOKENS["viewer"])
    assert client.post("/api/projects", json={}, headers=viewer).status_code == 403
    assert client.get("/api/audit", headers=viewer).status_code == 403
    assert client.post("/api/slicer/open", headers=headers(ROLE_TOKENS["editor"])).status_code == 403
    # The slicer keeps its own loopback-caller guard, so the owner is let through to it.
    owner_open = client.post("/api/slicer/open", headers=headers(LAUNCH))
    assert owner_open.json()["detail"] != "this role may not do that"


def test_unclassified_route_is_refused_when_enforced(client: TestClient) -> None:
    assert client.get("/api/not-a-route", headers=headers(LAUNCH)).status_code == 403


def test_cors_preflight_needs_no_token(client: TestClient) -> None:
    response = client.options(
        "/api/projects",
        headers={"Origin": "http://127.0.0.1:5173", "Access-Control-Request-Method": "POST"},
    )
    assert response.status_code == 200
    # A refusal must carry the CORS headers too, or the window reads it as a network error.
    refused = client.get("/api/projects", headers={"Origin": "http://127.0.0.1:5173"})
    assert refused.status_code == 401
    assert refused.headers["access-control-allow-origin"] == "http://127.0.0.1:5173"


def test_audit_log_records_changes_and_refusals_without_tokens(client: TestClient, tmp_path: Path) -> None:
    project_url = f"/api/projects/{SAMPLE_ID}"
    sample = build_sample_project().model_dump(mode="json")
    assert client.put(project_url, json=sample, headers=headers(ROLE_TOKENS["editor"])).status_code == 200
    assert client.put(project_url, json=sample, headers=headers(ROLE_TOKENS["viewer"])).status_code == 403
    assert client.put(project_url, json=sample).status_code == 401
    created = {**sample, "id": "project-audit-created", "analysis_jobs": []}
    assert client.post("/api/projects", json=created, headers=headers(ROLE_TOKENS["editor"])).status_code == 201

    entries = client.get(f"{project_url}/audit", headers=headers(ROLE_TOKENS["reviewer"])).json()
    assert [(e["role"], e["method"], e["outcome"], e["status"]) for e in entries] == [
        ("anonymous", "PUT", "denied", 401),
        ("viewer", "PUT", "denied", 403),
        ("editor", "PUT", "allowed", 200),
    ]
    assert all(e["project_id"] == SAMPLE_ID for e in entries)

    # A project created through the body is attributed to the id in the body.
    created_entries = client.get("/api/projects/project-audit-created/audit", headers=headers(LAUNCH)).json()
    assert [(e["role"], e["method"], e["status"]) for e in created_entries] == [("editor", "POST", 201)]

    log_text = (tmp_path / "artifacts" / "audit" / "audit.jsonl").read_text()
    assert "editor-token" not in log_text and LAUNCH not in log_text
    assert entries[2]["token_id"] and entries[2]["token_id"] != ROLE_TOKENS["editor"]


def test_audit_log_survives_a_restart(tmp_path: Path) -> None:
    first = make_client(tmp_path)
    sample = build_sample_project().model_dump(mode="json")
    first.put(f"/api/projects/{SAMPLE_ID}", json=sample, headers=headers(ROLE_TOKENS["editor"]))
    second = make_client(tmp_path)
    entries = second.get(f"/api/projects/{SAMPLE_ID}/audit", headers=headers(LAUNCH)).json()
    assert [e["role"] for e in entries] == ["editor"]


@pytest.mark.parametrize("host", ["0.0.0.0", "192.168.1.20", "::"])
def test_non_loopback_bind_without_a_token_is_refused(tmp_path: Path, host: str) -> None:
    with pytest.raises(AccessConfigError, match="non-loopback"):
        create_app(Settings(host=host, api_token=None, role_tokens=None, artifact_dir=tmp_path))
    app = create_app(Settings(host=host, api_token=LAUNCH, role_tokens=None, artifact_dir=tmp_path))
    assert TestClient(app).get("/api/projects").status_code == 401


def test_hosted_mode_without_a_token_is_refused(tmp_path: Path) -> None:
    with pytest.raises(AccessConfigError, match="hosted"):
        create_app(Settings(host="127.0.0.1", local_mode=False, api_token=None, role_tokens=None, artifact_dir=tmp_path))


@pytest.mark.parametrize(
    "token, roles, message",
    [
        ("short", None, "at least"),
        (LAUNCH, "boss=boss-token-0123456789abcdef", "unknown role"),
        (LAUNCH, f"viewer={LAUNCH}", "share one"),
        (None, "viewer", "role=token"),
    ],
)
def test_unsafe_token_settings_are_refused(tmp_path: Path, token, roles, message) -> None:
    with pytest.raises(AccessConfigError, match=message):
        create_app(Settings(host="127.0.0.1", api_token=token, role_tokens=roles, artifact_dir=tmp_path))


def test_local_mode_without_a_token_stays_open_and_still_audits(tmp_path: Path) -> None:
    settings = Settings(host="127.0.0.1", api_token=None, role_tokens=None, artifact_dir=tmp_path / "artifacts")
    store = InMemoryProjectStore(seed_projects=[build_sample_project()])
    local = TestClient(create_app(settings, project_store=store))
    sample = build_sample_project().model_dump(mode="json")
    assert local.get("/api/projects").status_code == 200
    assert local.get("/status").status_code == 200
    assert local.put(f"/api/projects/{SAMPLE_ID}", json=sample).status_code == 200
    entries = local.get(f"/api/projects/{SAMPLE_ID}/audit").json()
    assert [(e["role"], e["outcome"]) for e in entries] == [("local", "allowed")]
    assert not (tmp_path / "artifacts").exists()


def test_every_non_admin_role_reads_what_the_cockpit_loads_on_opening_a_project(client: TestClient) -> None:
    for role in ("viewer", "editor", "reviewer", "service"):
        auth = headers(ROLE_TOKENS[role])
        for path in (
            "/api/local-analysis/solver-readiness",
            "/api/local-analysis/tool-boundaries",
            "/api/projects/sample",
            "/api/catalog/seed",
        ):
            assert client.get(path, headers=auth).status_code == 200, (role, path)


@pytest.mark.parametrize("path", ["/api/slicer", "/api/slicer/", "/api/solver", "/api/solver/runs/x"])
def test_a_bare_router_path_answers_404_or_403_never_500(client: TestClient, path: str) -> None:
    assert client.get(path, headers=headers(LAUNCH)).status_code in (403, 404)
    assert client.get(path).status_code == 401


def test_bare_slicer_path_is_not_a_server_error_in_local_mode(tmp_path: Path) -> None:
    settings = Settings(host="127.0.0.1", api_token=None, role_tokens=None, artifact_dir=tmp_path)
    assert TestClient(create_app(settings)).get("/api/slicer").status_code == 404


def test_kept_file_links_take_the_token_in_the_query_and_nothing_else_does(client: TestClient) -> None:
    link = "/api/solver/runs/missing/files/study.inp"
    assert client.get(link).status_code == 401
    assert client.get(f"{link}?access_token={LAUNCH}").status_code == 404
    assert client.get(f"/api/projects?access_token={LAUNCH}").status_code == 401
    # The slicer's files are fetched with the header, so its route does not take the query token.
    assert client.get(f"/api/slicer/files/run/out.gcode?access_token={LAUNCH}").status_code == 401
    assert client.get(f"/api/solver/runs/missing/files?access_token={LAUNCH}").status_code == 401


def test_without_a_token_a_client_beyond_this_computer_is_refused(tmp_path: Path) -> None:
    settings = Settings(host="0.0.0.0", api_token=LAUNCH, role_tokens=None, artifact_dir=tmp_path)
    open_settings = Settings(host="127.0.0.1", api_token=None, role_tokens=None, artifact_dir=tmp_path)
    # uvicorn --host 0.0.0.0 never reads MECHAFLOW_API_HOST, so the client address is what is checked.
    lan = TestClient(create_app(open_settings), client=("203.0.113.9", 50000))
    assert lan.get("/health").status_code == 403
    assert lan.get("/api/projects").status_code == 403
    for address in ("127.0.0.1", "::1", "::ffff:127.0.0.1"):
        assert TestClient(create_app(open_settings), client=(address, 50000)).get("/api/projects").status_code == 200
    with_token = TestClient(create_app(settings), client=("203.0.113.9", 50000))
    assert with_token.get("/api/projects", headers=headers(LAUNCH)).status_code == 200


def test_a_failing_write_is_still_audited_as_a_server_error(tmp_path: Path) -> None:
    class FailingStore(InMemoryProjectStore):
        def upsert_project(self, project_id, project):  # noqa: ANN001
            raise RuntimeError("disk full")

    settings = Settings(host="127.0.0.1", api_token=LAUNCH, role_tokens=None, artifact_dir=tmp_path)
    app = create_app(settings, project_store=FailingStore(seed_projects=[build_sample_project()]))
    failing = TestClient(app, raise_server_exceptions=False)
    sample = build_sample_project().model_dump(mode="json")
    assert failing.put(f"/api/projects/{SAMPLE_ID}", json=sample, headers=headers(LAUNCH)).status_code == 500
    entries = failing.get(f"/api/projects/{SAMPLE_ID}/audit", headers=headers(LAUNCH)).json()
    assert [(e["method"], e["status"], e["outcome"]) for e in entries] == [("PUT", 500, "allowed")]


def test_audit_names_the_project_a_write_really_changes(client: TestClient) -> None:
    owner = headers(LAUNCH)
    exported = client.get(f"/api/projects/{SAMPLE_ID}/export-file", headers=owner).json()
    exported["project"]["analysis_jobs"] = []
    imported = client.post("/api/projects/import-file?project_id=project-renamed-import", json=exported, headers=owner)
    assert imported.status_code == 200
    assert [e["method"] for e in client.get("/api/projects/project-renamed-import/audit", headers=owner).json()] == ["POST"]

    # Rejected writes are audited too; what matters is the project they were aimed at.
    client.post("/api/projects/sample/modifications", json={}, headers=owner)
    client.post("/api/analysis-jobs", json={"job_type": "x", "target_id": "t", "project_id": "project-from-body"}, headers=owner)
    sample_paths = [e["path"] for e in client.get(f"/api/projects/{SAMPLE_ID}/audit", headers=owner).json()]
    assert "/api/projects/sample/modifications" in sample_paths
    body_entries = client.get("/api/projects/project-from-body/audit", headers=owner)
    assert body_entries.status_code == 404  # no such project, but the log below names it
    assert [e["path"] for e in client.get("/api/audit", headers=owner).json() if e["project_id"] == "project-from-body"] == [
        "/api/analysis-jobs"
    ]


def test_auto_outside_mechaflow_api_is_refused_with_its_own_message(tmp_path: Path) -> None:
    with pytest.raises(AccessConfigError, match="only works through mechaflow-api"):
        create_app(Settings(host="127.0.0.1", api_token="auto", role_tokens=None, artifact_dir=tmp_path))
