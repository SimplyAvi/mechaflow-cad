# API access, roles and audit log

The API has no sign-in screen. It is open in local single-user mode and enforces roles once a token is configured.

## When enforcement is on

| Setting | Effect |
| --- | --- |
| nothing set, bind `127.0.0.1` | Dormant: every request runs as the `local` actor. The audit log is kept in memory only. |
| `MECHAFLOW_API_TOKEN=<16+ characters>` | The launch token, role `owner`. Every `/api` route and `/status` needs `Authorization: Bearer <token>`. `/health` stays public. |
| `MECHAFLOW_API_TOKEN=auto` with `mechaflow-api` | Generates a fresh token for this launch and prints it once to stderr. |
| `MECHAFLOW_ROLE_TOKENS=viewer=...,editor=...` | One token per other role. Each token needs 16 or more characters and may not repeat. |
| non-loopback `MECHAFLOW_API_HOST`, or `MECHAFLOW_LOCAL_MODE=false`, with no token | The app refuses to start (`AccessConfigError`). |

The check lives in `create_app`, so it also covers `scripts/run-dev.py` and plain `uvicorn mechaflow_api.main:app`. Keep tokens in the macOS Keychain or Secrets and pass them to the program, not in `.env` files.

## Roles

| Role | Can | Cannot |
| --- | --- | --- |
| viewer | read catalog, projects, jobs, artifacts | change anything, read audit |
| editor | viewer, plus change projects and run analysis jobs, solver and slicer | read audit, open local programs |
| reviewer | viewer, plus read a project's audit log | change anything |
| owner | everything, including the global audit log, platform status and opening local programs | |
| admin | catalog, platform status and integrations, every audit log | read or change project content or jobs |
| service | read projects, run analysis jobs, solver and slicer | change projects, read audit |

Routes are classified in `required_permission` in `backend/mechaflow_api/access.py`; a route not listed there is refused (403) while enforcement is on. A missing or wrong token gets 401, a role without the permission gets 403.

## Audit log

Every non-read request and every refused request is recorded with time, role, a short token fingerprint (never the token), method, path, project, outcome and status. A project's entries are at `GET /api/projects/{id}/audit` (reviewer, owner, admin); all entries are at `GET /api/audit` (owner, admin). With enforcement on the log is appended to `<artifact dir>/audit/audit.jsonl` and reloaded at start; in local mode it stays in memory.

Not yet built: the frontend does not send a token, so a token-protected API needs a client that adds the header; per-project membership (a role applies to all projects); audit file rotation.

Tests: `tests/test_access_roles.py`.
