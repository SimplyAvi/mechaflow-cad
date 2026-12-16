#!/usr/bin/env python3
"""Say in plain words why each job of this CI run did or did not pass.

Runs as the last job of the workflow, after the others have ended however they
ended, and reads GitHub's own records of them: step results and times, the
annotations that tell a time limit from a newer push, and the job logs. The
report goes to this job's log and to the run's summary page. See docs/ci.md.
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime, timedelta

SELF_NAME = "Why the run passed or failed"
LOG_TAIL_LINES = 40

ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
LOG_LINE = re.compile(r"^\ufeff?(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?Z ?(.*)$")
STEP_TIMEOUT = re.compile(r"The action '(?P<step>.*)' has timed out after (?P<limit>\d+) minutes?")
JOB_TIMEOUT = re.compile(r"exceeded the maximum execution time of (?P<limit>\w+)")
SUPERSEDED = "higher priority waiting request"
STAGE = re.compile(r"\[stage\] (?P<name>.+)")
# `pytest -v` prints a test's name when it starts and its result when it ends.
PYTEST_TEST = re.compile(r"^(?P<test>tests/\S+\.py::\S+(?: ?\[[^\]]*\])?)(?P<rest>.*)$")
PYTEST_RESULT = re.compile(r"\b(PASSED|FAILED|ERROR|SKIPPED|XFAIL|XPASS)\b")
FAILURE_LINES = (
    re.compile(r"^(FAILED|ERROR) tests/\S+.*"),  # pytest summary
    re.compile(r"^E\s{2,}.*(Error|Timeout|assert).*"),  # pytest traceback
    re.compile(r"^\s*(FAIL|×|✘)\s+.*"),  # vitest, Playwright
    re.compile(r"^\s*(\w*Error|AssertionError)\b.*:.*"),  # Node
    re.compile(r"^##\[error\].*"),
)


@dataclass
class Step:
    name: str
    conclusion: str
    seconds: int | None
    started_at: str | None = None
    completed_at: str | None = None


@dataclass
class Verdict:
    job: str
    conclusion: str
    headline: str
    detail: list[str] = field(default_factory=list)
    steps: list[Step] = field(default_factory=list)
    log_tail: list[str] = field(default_factory=list)
    url: str = ""

    @property
    def passed(self) -> bool:
        return self.conclusion in ("success", "skipped")


def parse_time(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00")).replace(tzinfo=None)


def duration(seconds: int | None) -> str:
    if seconds is None:
        return "-"
    minutes, seconds = divmod(seconds, 60)
    return f"{minutes}m{seconds:02d}s" if minutes else f"{seconds}s"


def read_steps(job: dict) -> list[Step]:
    steps = []
    for raw in job.get("steps") or []:
        started, completed = raw.get("started_at"), raw.get("completed_at")
        seconds = None
        if started and completed and raw.get("conclusion") != "skipped":
            seconds = int((parse_time(completed) - parse_time(started)).total_seconds())
        steps.append(Step(raw["name"], raw.get("conclusion") or "unfinished", seconds, started, completed))
    return steps


def step_log(log: str, step: Step) -> list[str]:
    """The job log's lines written while this step ran. Step times have 1 s resolution."""
    if not step.started_at or not step.completed_at:
        return []
    start = parse_time(step.started_at)
    end = parse_time(step.completed_at) + timedelta(seconds=1)
    lines = []
    for raw in log.splitlines():
        match = LOG_LINE.match(raw)
        if match and start <= parse_time(match[1]) <= end:
            lines.append(ANSI.sub("", match[2]))
    return lines


def running_when_stopped(lines: list[str]) -> str | None:
    test = stage = None
    for line in lines:
        found = PYTEST_TEST.match(line)
        if found:
            test = None if PYTEST_RESULT.search(found["rest"]) else found["test"]
        elif test and PYTEST_RESULT.match(line.strip()):
            test = None  # A test that printed something reports its result on a later line.
        marked = STAGE.search(line)
        if marked:
            stage = marked["name"]
    if test:
        return f"The test running when it stopped: {test}"
    if stage:
        return f"The last stage it reported: {stage}"
    return None


def failure_lines(lines: list[str], limit: int = 12) -> list[str]:
    found: list[str] = []
    for line in lines:
        if line not in found and any(p.match(line) for p in FAILURE_LINES) and "operation was canceled" not in line:
            found.append(line)
    return found[:limit]


def explain(job: dict, annotations: list[str], log: str) -> Verdict:
    steps = read_steps(job)
    name, conclusion = job["name"], job.get("conclusion") or "unfinished"
    verdict = Verdict(name, conclusion, "Passed.", steps=steps, url=job.get("html_url", ""))
    if conclusion == "success":
        return verdict
    if conclusion == "skipped":
        verdict.headline = "Skipped: the workflow did not ask for it to run."
        return verdict

    messages = "\n".join(annotations)
    stopped = next((step for step in steps if step.conclusion in ("failure", "cancelled", "unfinished")), None)
    where = f'step "{stopped.name}" (after {duration(stopped.seconds)})' if stopped else "no step (none had started)"
    step_timeout = STEP_TIMEOUT.search(messages)
    job_timeout = JOB_TIMEOUT.search(messages)

    if SUPERSEDED in messages:
        verdict.headline = f"Replaced by a newer push, not a failure. It was stopped in {where}."
        verdict.detail.append("`cancel-in-progress` ends a run when the same branch gets a new commit. Read the newer run.")
        return verdict
    if job_timeout:
        verdict.headline = f"Hit the job's {job_timeout['limit']} time limit while running {where}."
    elif step_timeout:
        verdict.headline = f'Step "{step_timeout["step"]}" hit its {step_timeout["limit"]} minute time limit.'
        stopped = next((step for step in steps if step.name == step_timeout["step"]), stopped)
    elif conclusion == "cancelled":
        verdict.headline = (
            f"Cancelled in {where}. GitHub recorded no time limit and no newer push, "
            "so a person cancelled it or the runner was lost."
        )
    elif stopped:
        verdict.headline = f'Step "{stopped.name}" failed after {duration(stopped.seconds)}.'
    else:
        verdict.headline = "Failed before any step ran. The annotations below are all GitHub recorded."

    ran = [step for step in steps if step.seconds is not None]
    if job_timeout and ran:
        longest = max(ran, key=lambda step: step.seconds or 0)
        verdict.detail.append(f'The longest step was "{longest.name}" at {duration(longest.seconds)}.')
    if stopped:
        lines = step_log(log, stopped)
        running = running_when_stopped(lines)
        if running:
            verdict.detail.append(running)
        verdict.detail.extend(f"`{line.strip()}`" for line in failure_lines(lines))
        verdict.log_tail = lines[-LOG_TAIL_LINES:]
    if not stopped or not verdict.log_tail:
        verdict.detail.extend(annotations)
    return verdict


def step_table(steps: list[Step]) -> list[str]:
    table = ["| Step | Result | Took |", "| --- | --- | --- |"]
    table.extend(f"| {step.name} | {step.conclusion} | {duration(step.seconds)} |" for step in steps)
    return table


def markdown(verdicts: list[Verdict]) -> str:
    broken = [verdict for verdict in verdicts if not verdict.passed]
    out = ["## CI did not pass" if broken else "## CI passed", ""]
    out.extend(f"- {'✅' if v.passed else '❌'} **{v.job}**: {v.headline}" for v in verdicts)
    for verdict in broken:
        out.extend(["", f"### {verdict.job}", "", verdict.headline, ""])
        out.extend(f"- {line}" for line in verdict.detail)
        if verdict.url:
            out.extend(["", f"[Full job log]({verdict.url})"])
        out.extend(["", *step_table(verdict.steps)])
        if verdict.log_tail:
            out.extend(["", "<details><summary>Last lines of the step that stopped</summary>", "", "~~~text"])
            out.extend(verdict.log_tail)
            out.extend(["~~~", "", "</details>"])
    for verdict in verdicts:
        if verdict.passed and verdict.steps:
            out.extend(["", f"<details><summary>{verdict.job}: step times</summary>", ""])
            out.extend([*step_table(verdict.steps), "", "</details>"])
    return "\n".join(out) + "\n"


def plain_text(verdicts: list[Verdict]) -> str:
    out = []
    for verdict in verdicts:
        out.append(f"\n=== {verdict.job}: {verdict.headline}")
        if verdict.passed:
            continue
        out.extend(f"  {line}" for line in verdict.detail)
        out.append("  Steps:")
        out.extend(f"    {duration(s.seconds):>7}  {s.conclusion:<10} {s.name}" for s in verdict.steps)
        if verdict.log_tail:
            out.append("  Last lines of the step that stopped:")
            out.extend(f"    | {line}" for line in verdict.log_tail)
    return "\n".join(out)


class _DropAuthOnRedirect(urllib.request.HTTPRedirectHandler):
    """Job logs redirect to file storage, which rejects the GitHub token."""

    def redirect_request(self, request, *args, **kwargs):
        redirected = super().redirect_request(request, *args, **kwargs)
        if redirected:
            redirected.remove_header("Authorization")
        return redirected


def github(path: str) -> bytes:
    request = urllib.request.Request(
        f"{os.environ.get('GITHUB_API_URL', 'https://api.github.com')}/repos/{os.environ['GITHUB_REPOSITORY']}{path}",
        headers={"Authorization": f"Bearer {os.environ['GITHUB_TOKEN']}", "Accept": "application/vnd.github+json"},
    )
    with urllib.request.build_opener(_DropAuthOnRedirect).open(request, timeout=30) as response:
        return response.read()


def try_github(path: str, fallback: bytes, attempts: int = 3) -> bytes:
    for attempt in range(attempts):
        try:
            return github(path)
        except (urllib.error.URLError, TimeoutError) as error:
            print(f"Could not read {path} (attempt {attempt + 1}): {error}")
            time.sleep(3)
    return fallback


def finished_jobs() -> list[dict]:
    run = f"/actions/runs/{os.environ['GITHUB_RUN_ID']}/attempts/{os.environ['GITHUB_RUN_ATTEMPT']}/jobs?per_page=100"
    jobs: list[dict] = []
    # GitHub can lag a few seconds in recording a job that just ended.
    for _ in range(10):
        jobs = [job for job in json.loads(github(run))["jobs"] if job["name"] != SELF_NAME]
        if jobs and all(job["status"] == "completed" for job in jobs):
            break
        time.sleep(3)
    return jobs


def main() -> int:
    verdicts = []
    for job in finished_jobs():
        annotations: list[str] = []
        log = ""
        if job.get("conclusion") not in ("success", "skipped"):
            raw = try_github(f"/check-runs/{job['id']}/annotations", b"[]")
            annotations = [item["message"] for item in json.loads(raw) if item["annotation_level"] == "failure"]
            log = try_github(f"/actions/jobs/{job['id']}/logs", b"").decode("utf-8", errors="replace")
        verdicts.append(explain(job, annotations, log))

    print(plain_text(verdicts))
    for verdict in verdicts:
        if not verdict.passed:
            level = "notice" if verdict.headline.startswith("Replaced") else "error"
            print(f"::{level} title={verdict.job}::{verdict.headline}")
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as handle:
            handle.write(markdown(verdicts))
    return 0


if __name__ == "__main__":
    sys.exit(main())
