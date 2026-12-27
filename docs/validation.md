# Validation policy

MechaFlow CAD keeps pull-request validation local-first and CI-safe. CI runs only open-source checks that need no secrets, paid services, solver licenses, deployment credentials, or desktop user session.

## CI coverage

The GitHub Actions workflow in `.github/workflows/ci.yml` runs on pull requests and pushes to `main`. To read a failed or cancelled run, see `docs/ci.md`.

### Python, catalog, and local app smoke

CI installs the backend package with development dependencies and runs:

```sh
pytest
python scripts/validate_catalog.py
python -m unittest discover -s tests -p 'test_seed_data_validation.py'
PYTHONPATH=src python tests/smoke_test.py
```

This covers FastAPI contracts, Pydantic schemas, seed data, catalog validation, and the standard-library local app smoke path. The smoke path also installs npm dependencies because it imports the served frontend module under browser-like globals.

### Frontend, mock API, and captain smoke

CI installs the Python backend (`pip install -e .`, so the launcher can start the solver service) and npm dependencies, and runs:

```sh
npm run lint
npm test
npm run build
npm run smoke
xvfb-run -a npm run captain:smoke
xvfb-run -a npm run desktop:smoke
xvfb-run -a npm run desktop:reliability
```

`npm test` is split over parallel jobs by each test file's recorded time ([how, and what to do when one nears its limit](ci.md#what-keeps-a-failure-explainable)) and the rest run in a job of their own; the required check `Frontend, smoke, and captain desktop smoke` passes only when all of them did.

These commands cover TypeScript compilation, Vite production build, React unit and component tests, frontend lint, the mock API plus built frontend smoke, and the captain demo smoke. React tests include visual authoring coverage for unit selection, primitive creation, dimension editing, parent and joint metadata, and visible wire routing. `captain:smoke` includes the Electron desktop launcher smoke, fixture import, material substitution preview, local-safe analysis endpoints, solver-unavailable boundary, and project-file export round trip.

### Design acceptance gate

CI drives each design journey in a real browser as a job of its own (locally, `npm run gate` runs them all), and a last job named `Design acceptance gate` that fails if any of them did. See `docs/design-acceptance-gate.md` for what it proves, how each job is kept under 70% of its time limit and the merge rule.

### Video steps

A job named `Video steps` installs the solvers, PrusaSlicer and a headless display, then runs `xvfb-run -a npm run video:check`: every walkthrough and short-video step as a test, without recording or narration, then the file-name, `ORDER.md` and cover-art checks, which pass with nothing to check in CI because no video is assembled there. A change that breaks a video step fails this job. See `docs/walkthrough-video.md` for what the steps show.

### Packaged Mac app

A job named `Mac app, packaged and installer smokes` runs on a GitHub-hosted Apple Silicon Mac (`macos-latest`):

```sh
npm run package:mac:installer
codesign --verify --deep --strict "release/mac-arm64/MechaFlow CAD.app"
npm run desktop:smoke:packaged
npm run desktop:smoke:installer
```

It builds the app with its `.dmg` and `.zip`, checks that the app is ad-hoc signed and that nothing in the bundle changed after signing, then opens the built app and the app inside the mounted `.dmg` through the desktop smoke walk. The Mac runner needs no virtual display. A break in the electron-builder settings or in the list of shipped files fails here instead of in an installed app; `npm test` also covers the app's page server, built-in API start and shipped-file list (`tests/desktop-packaged.test.mjs`, `tests/desktop-shipped-files.test.mjs`).

It runs on every push to `main`. A pull request runs it only when it changes something the job checks and the Linux jobs do not: `package.json`, `package-lock.json`, a file in `build.files` or `build.afterPack`, `index.html`, `vite.config.ts`, `src/lib/api.ts`, `scripts/desktop-smoke-packaged.mjs`, or the part of `.github/workflows/ci.yml` that defines this job or what every job shares. Otherwise the job is skipped, and the job `Mac app, whether this change needs it` says why (`scripts/ci/mac_app_needed.py`). GitHub's hosted Apple Silicon Macs run short at busy times. When none is free for about 15 minutes, GitHub cancels the queued job without starting it, so a run that did not need a Mac read failed for that alone. A frontend change that breaks only the packaged app therefore shows on `main`'s next run rather than on its pull request.

The job uses no certificate, keychain or secret. A hosted Mac runner is free for a public repository; in a private one GitHub charges for its minutes, at a higher rate than for Linux. It does not check an Intel build or how macOS treats a downloaded copy; see [Install as a Mac app](desktop.md#install-as-a-mac-app).

## Local validation before handoff

Use the same project-owned commands locally before opening a PR:

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -e '.[dev]'
npm ci
pytest
python scripts/validate_catalog.py
python -m unittest discover -s tests -p 'test_seed_data_validation.py'
PYTHONPATH=src python3 tests/smoke_test.py
npm run lint
npm test
npm run build
npm run smoke
npm run captain:smoke
npx playwright install chromium
npm run gate
```

On a Mac, a change to the desktop shell, the packaging settings or the files the app ships can be checked before the push with the commands of the [packaged Mac app](#packaged-mac-app) job, after `npm ci`.

For future Precision CAD Canvas reboot-section publication branches, also run the branch-ancestry check documented in `docs/reboot-section-publication.md`:

```sh
npm run publication:path -- --candidate <publication-branch> --target origin/main --supported-base <accepted-reboot-base>
```

## Manual desktop demo coverage

CI uses `xvfb-run` to provide a headless display for the Electron smoke path and disables Electron's Linux setuid sandbox only for the GitHub-hosted runner, where the downloaded helper cannot retain its required ownership and mode. That proves the one-command desktop launcher can start the mock API, Vite frontend, and Electron shell noninteractively without claiming a full desktop security environment.

CI does not replace a human visual review of the desktop cockpit. Before release handoff, run the manual checklist in `docs/desktop.md` with `npm start` and inspect the actual window for layout, XYZ grid clarity, orbit/pan/zoom feel, part creation, geometry selection, dimension controls, motor and connector placement, visible wire routing, material controls, downstream panels, analysis queue labels, reports, and project-file import/export behavior.

## Unsuitable checks for CI

The full manual desktop demo requires a visible desktop session and human inspection, so it remains a local/manual release-readiness check. Project-level FEA is also outside CI because the MVP does not require FreeCAD, cloud providers, licensed standards packs, billing policy, or solver credentials. CI installs Gmsh and CalculiX for the part solver tests, the design gate and the video steps. CI keeps those project paths honest by exercising the documented local-safe pre-solver package and solver-unavailable states instead of faking solver success.
