# API access, roles and audit log

The API has no sign-in screen. It is open in local single-user mode and enforces roles once a token is configured.

## When enforcement is on

| Setting | Effect |
| --- | --- |
| nothing set, bind `127.0.0.1` | Dormant: every request runs as the `local` actor. The audit log is kept in memory only. With no token the API also refuses any client that is not this computer (403), so `uvicorn --host 0.0.0.0` does not serve the network. |
| `MECHAFLOW_API_TOKEN=<16+ characters>` | The launch token, role `owner`. Every `/api` route and `/status` needs `Authorization: Bearer <token>`. `/health` stays public. |
| `MECHAFLOW_API_TOKEN=auto` with `mechaflow-api` | Generates a fresh token for this launch and prints it once to stderr. |
| `MECHAFLOW_ROLE_TOKENS=viewer=...,editor=...` | One token per other role. Each token needs 16 or more characters and may not repeat. |
| non-loopback `MECHAFLOW_API_HOST`, or `MECHAFLOW_LOCAL_MODE=false`, with no token | The app refuses to start (`AccessConfigError`). |

The host check lives in `create_app`, so it covers `scripts/run-dev.py` and the `MECHAFLOW_API_HOST` variable. A bind chosen only on the uvicorn command line is covered by the client-address refusal above.

`npm start`, `npm run dev:full` and `npm run desktop:dev` make a new token for each launch (`scripts/solver-service.mjs`), give it to the Python service they start and to the window as `VITE_SOLVER_API_TOKEN`. The window sends it in an `Authorization` header on solver and slicer calls, and a solver run's kept files are fetched with that header and saved as downloads, so the token is never in a URL, browser history or the service's access log. Keep tokens in the macOS Keychain or Secrets and pass them to the program, not in `.env` files.

## Roles

| Role | Can | Cannot |
| --- | --- | --- |
| viewer | read catalog, projects, jobs, artifacts | change anything, read audit |
| editor | viewer, plus change projects and run analysis jobs, solver and slicer | read audit, open local programs |
| reviewer | viewer, plus read a project's audit log | change anything |
| owner | everything, including the global audit log, platform status and opening local programs | |
| admin | catalog, platform status and integrations, every audit log | read or change project content or jobs, including the demo project and `/api/catalog/seed` |
| service | read projects, run analysis jobs, solver and slicer | change projects, read audit |

The arm assist's wearer, helper, clinician and technician ([in use](arm-assist-standard.md#in-use-faults-stop-repair-and-who-may-do-what)) are roles in a simulation in the window, not these: anyone at the window picks one, and the API enforces nothing for them. Their log of every action, done or refused, follows this audit log's pattern.

Routes are classified in `required_permission` in `backend/mechaflow_api/access.py`; a route not listed there is refused (403) while enforcement is on. A missing or wrong token gets 401, a role without the permission gets 403.

## Audit log

Every non-read request and every refused request is recorded with time, role, a short token fingerprint (never the token), method, path, project, outcome and status. A project's entries are at `GET /api/projects/{id}/audit` (reviewer, owner, admin); all entries are at `GET /api/audit` (owner, admin). With enforcement on the log is appended to `<artifact dir>/audit/audit.jsonl` and reloaded at start; in local mode it stays in memory.

`VITE_API_BASE_URL` must therefore point at the mock backend or at an API with no token: the window's project client (`src/lib/api.ts`) sends no token, so a token-protected API answers it 401. Only solver and slicer calls carry the launch token.

Local tool readiness (`/api/local-analysis/*`) is catalog-level, so every role that opens a project can read it.

Not yet built: the mock backend the window uses for projects has no token, only the Python service does; per-project membership (a role applies to all projects); audit file rotation.

Tests: `tests/test_access_roles.py`.
