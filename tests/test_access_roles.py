"""End-to-end role tests for the API token, role model and project audit log.

Intent: the captain asked for administrator and user roles with limits on what
each can see (SCR-132, part mecha-roles): per-launch token, refusal to bind
beyond loopback without it, six roles enforced in the API but dormant in local
single-user mode, and a project audit log.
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
    for path in ("/api/projects", f"/api/projects/{SAMPLE_ID}", f"/api/projects/{SAMPLE_ID}/bom"):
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
