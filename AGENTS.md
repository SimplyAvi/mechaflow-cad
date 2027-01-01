# Project agent memory

This file is the project's committed home for project-intrinsic agent knowledge: build, test, release, architecture, and sharp-edge notes that should travel with the code.

- The suit core both assists wear (parts, docks, cord family, shared checks): `docs/suit-core.md`.
- The suit standard SU-1 (any mix of arm and leg modules on the core, each module's own standard, then the whole-suit checks): `docs/suit-standard.md`.
- Backend setup, configurable local ports, project file import/export, wiring/electronics review, integration stubs, local solver-readiness execution boundaries, reboot-section publication branch checks, and test commands are documented in `docs/backend.md`, `docs/project-files.md`, `docs/wiring-electronics.md`, `docs/local-solver-execution.md`, `docs/reboot-section-publication.md`, and `docs/validation.md`. API token, roles and audit log: `docs/access.md`. The plant simulation and its shared engine: `docs/plant-simulation.md`.
- Run validation using the local and CI command policy in `docs/validation.md` after installing `.[dev]` and npm dependencies.
- Frontend setup, configurable ports, local mock backend, desktop demo launch, the captain demo script, and smoke test commands are documented in `docs/frontend.md`, `docs/desktop.md`, and `docs/validation.md`.
- Seed catalog, integration contracts, and handoff projections are documented in `docs/reference-design-catalog.md`, `docs/integrations/README.md`, `docs/dependency-license-verification.md`, `data/integration-adapters.seed.json`, and `data/backend-frontend-handoff.seed.json`.
- Validate catalog changes with `python3 scripts/validate_catalog.py`; run `python3 -m unittest discover -s tests -p 'test_seed_data_validation.py'` and the local frontend plus backend smoke path with `PYTHONPATH=src python3 tests/smoke_test.py` (Node.js is needed for the browser-like frontend proof). Run `npm run captain:smoke` for the desktop captain demo import/export and local-safe analysis flow using `data/captain-demo-project.mfcad.json`.

## Maintaining this file

Keep this file for knowledge useful to almost every future agent session in this project.
Do not repeat what the codebase already shows; point to the authoritative file or command instead.
Prefer rewriting or pruning existing entries over appending new ones.
When updating this file, preserve this bar for all agents and keep entries concise.
