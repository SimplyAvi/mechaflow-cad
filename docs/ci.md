# Reading a CI run that did not pass

The workflow is `.github/workflows/ci.yml`; what each job checks is listed in `docs/validation.md`.

## Start at the run's summary page

Open the run and read the **Summary** page. The last job, "Why the run passed or failed", writes one line per job there, then for each job that did not pass: the reason, the test or script stage that was running, the failing lines, how long every step took, and the last lines of the step that stopped. The same text is in that job's log, so this also works from a terminal:

```sh
gh run view <run-id> --log --job <explain-job-id>
```

GitHub shows both a time limit and a replaced run as "cancelled" in the run list, so read the reason:

| The summary says | What happened | What to do |
| --- | --- | --- |
| Step "…" failed | A command exited with an error. | Read the failing lines; download the artifact. |
| Step "…" hit its N minute time limit | That one step was stuck or too slow. | Look at the test or stage it names. |
| Hit the job's N time limit | Every step stayed under its own limit but together they did not fit. | Use the step times to find what grew. |
| Replaced by a newer push | `cancel-in-progress` stopped the run. Nothing failed. | Read the newer run. |
| Cancelled … no time limit and no newer push | A person cancelled it, or GitHub lost the runner. | Re-run. |
| GitHub gave it no … runner and cancelled it … in the queue | GitHub had no free runner of that kind and gave up after about 15 minutes. Its hosted Apple Silicon Macs (`macos-latest`) run short at busy times, and GitHub adds a notice saying so. Nothing ran. | Re-run later. |
| System package install failed | Both Ubuntu mirrors were unreachable or too slow. | Re-run. Nothing in the repository was tested. |

## The one automatic retry

If everything that did not pass was a time limit or an infrastructure fault (a setup or install step that could not download, a lost runner, no runner given), CI re-runs the failed jobs once, with fresh time limits. The summary page lists why under "Automatic retry", and the retried attempt's summary says what stopped attempt 1. The run shows as failed until the new attempt starts, a few seconds later.

A retry is also an annotation, so a run that ends green says so: the retried run lists "Retrying a failed run automatically" and its second attempt "This run is the automatic retry, and it passed" with what attempt 1 hit, on the run's page and in its checks. A green run with that annotation passed only because of the retry: treat the time limit it names as a failure to fix, not noise.

It is never retried when a test or build failed, when a newer push replaced the run, when a person cancelled it, or on a second attempt: out of time twice is a real problem. Runs from forks get a read-only token and are not retried.

The retry is started by the explain job through `.github/workflows/ci-retry.yml`, because a run cannot re-run itself. Re-running by hand never starts another automatic retry.

## Logs and outputs

A job that does not pass uploads an artifact: `python-validation-logs` (pytest log and JUnit XML, local app smoke log), `frontend-tests-logs-<part>` (test log and JSON report of that part), `frontend-smoke-logs` (smoke logs), `design-acceptance-failures-<journey>` (gate log, screenshots and Playwright traces of that journey's job), `mac-app-logs` (the Mac app's build log and the log of each of its two smokes) or `video-check-logs` (the video steps' log, Playwright's error context of each failed video step, and its screenshot from `video-out/failures/`). Each frontend test part that passes also keeps `frontend-test-times-<part>`, its vitest JSON report, which the record of test times below is refreshed from.

```sh
gh run download <run-id> -n python-validation-logs
```

## What keeps a failure explainable

- The design gate runs one journey to a job, so a slow journey cannot take the others' time, and `Design acceptance gate` is a last job that fails if any of them did (the branch rule requires it by that name). Its journey jobs are named `Gate journey - ...`; the retry reads those, not the summing job. See `docs/design-acceptance-gate.md#time-limits`.
- The frontend tests run in seven parallel parts (`Frontend tests - part N of 7`, vitest's `--shard`) beside `Frontend lint, build and smokes`. `Frontend, smoke, and captain desktop smoke` is a last job that fails if any of them did, required by that name and treated by the retry like the gate's.
- The parts are split by how long each test file took, as recorded in `src/test/fileSeconds.json`: `src/test/timedSequencer.ts` gives each file, longest first, to the part with the least time so far, and each part starts its longest files first. A file not in the record counts as an average one. vitest's own split, by file count in hash order, left one part at 406 s and another at 161 s on the same run, and an eighth part would not have evened them out. The record now holds the times of one CI run's seven parts: a replay of that run puts every part at 274 to 276 s, where the record measured on a laptop had put them at 230 to 329 s.
- Refresh the record from CI's own times when a part nears 70% of its limit, or once many test files are new to it, since each of those counts as an average one. Each part that passes keeps its vitest JSON report as the artifact `frontend-test-times-<part>`; take the seven of one passing run:

  ```sh
  gh run download <run-id> -p 'frontend-test-times-*' -D <folder>
  node scripts/test-times.mjs <folder>/*/frontend-tests.json
  ```

  It replaces the record with each file's time, and writes nothing if a test failed or a part is missing. `npm run test:times` measures the whole suite on a computer of your own instead; only the times relative to each other matter, but they differ from CI's, where three workers share four processors. A file runs on one worker, so a file that alone takes more than half of a part's share cannot be evened out: `src/test/timedSequencer.test.ts` fails on it, and the file must be split. Add a part only once the parts are even and still too long.
- Every step has `timeout-minutes`, set well above its usual time. A stuck step then fails by name while the job can still upload its logs. Give a new step one too, and do not raise a job's limit to hide a slow step.
- System packages are installed through `.github/actions/apt-install`. It caches the downloaded files, limits each download attempt and falls back to a second mirror, because a slow Ubuntu mirror has taken over 11 minutes for under 100 MB.
- A pull request runs `Mac app, packaged and installer smokes` only when it changes something that job checks, because GitHub's hosted Apple Silicon Macs run short at busy times and a job GitHub gave no runner fails the run. Every push to `main` runs it. See [Packaged Mac app](validation.md#packaged-mac-app).
- The Mac app's smoke script ends the app itself after 240 s, because macOS checks a newly built or newly mounted app before its first run. Each smoke step of `Mac app, packaged and installer smokes` has a limit above that, so a slow first launch fails with the script's message and not as a step's time limit, and is not retried. Its build step also downloads electron-builder's own helper tools; a failed download there fails the step and is not retried either, so re-run it.
- `pytest` runs with `-v`, so each test is named before it runs, lists the 15 slowest, and fails any single test after 120 s with its stack (`PYTEST_TIMEOUT`).
- Smoke scripts print `[stage]` lines (`scripts/ci-stage.mjs`), and the design gate prints each journey as it starts and ends itself before its step limit, so that traces are kept.
- After a job-level time limit GitHub still runs that job's `if: always()` and `if: ${{ !success() }}` steps, so logs are uploaded then too.
- A `run:` step that pipes into `ci-logs/` keeps its exit code, because the workflow's shell is `bash` with `pipefail`.
