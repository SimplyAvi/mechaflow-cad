#!/usr/bin/env python3
"""Say in plain words why each job of this CI run did or did not pass.

Runs as the last job of the workflow, after the others have ended however they
ended, and reads GitHub's own records of them: step results and times, the
annotations that tell a time limit from a newer push, and the job logs. The
report goes to this job's log and to the run's summary page.

When everything that did not pass was a time limit or an infrastructure fault,
and this is the run's first attempt, it also starts one automatic retry. A test
or build that failed is never retried. See docs/ci.md.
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
# Jobs that only sum up other jobs: when one fails, a job it summed up is the reason, and may be retryable.
SUMMARY_JOBS = {"Design acceptance gate", "Frontend, smoke, and captain desktop smoke"}
LOG_TAIL_LINES = 40

ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
LOG_LINE = re.compile(r"^\ufeff?(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?Z ?(.*)$")
STEP_TIMEOUT = re.compile(r"The action '(?P<step>.*)' has timed out after (?P<limit>\d+) minutes?")
JOB_TIMEOUT = re.compile(r"exceeded the maximum execution time of (?P<limit>\w+)")
SUPERSEDED = "higher priority waiting request"
STAGE = re.compile(r"\[stage\] (?P<name>.+)")
# Playwright ending itself at `globalTimeout`, under the step's own limit.
SUITE_TIMEOUT = re.compile(r"Timed out waiting [\d.]+s for the ")
# The last line GitHub writes for a step that did not pass.
STEP_END = re.compile(r"^##\[error\](The action |The operation was canceled|Process completed with exit code)")
# A test that ran and failed, as each runner prints it. These are never retried.
TEST_FAILED = (
    re.compile(r"^(FAILED|ERROR) tests/"),
    re.compile(r"^tests/\S+::.*\b(FAILED|ERROR)\b"),
    re.compile(r"^(FAILED|ERROR)( +\[ *\d+%\])?$"),
    re.compile(r"^\s*(FAIL|×)\s+\S"),
)
RUNNER_LOST = re.compile(r"lost communication with the server|received a shutdown signal|not acquired by Runner")
# GitHub never gave the job a runner: it cancels a queued job it could not place after about 15 minutes.
NOT_ACQUIRED = "not acquired by Runner"
# Steps that fetch things and run none of the repository's code.
SETUP_STEP = re.compile(r"^(Set up|Install|Check out|Post )")
NETWORK_FAULT = re.compile(
    r"System package install failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|Could not resolve|Connection (timed out|reset)"
    r"|Failed to fetch|Read timed out|ReadTimeoutError|HTTP (Error )?(429|502|503|504)\b"
)
AUTOMATIC_ACTOR = "github-actions[bot]"
RETRY_WORKFLOW = "ci-retry.yml"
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
    # Why running this job again could help; None when it could not.
    retry_reason: str | None = None
    # A failure that only repeats another job's, so it never decides whether to retry.
    follows_others: bool = False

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
    # A step that ends within the same second as the next one starts shares its
    # timestamps, so GitHub's closing error line marks where this one stopped.
    end = parse_time(step.completed_at) + timedelta(seconds=1)
    lines = []
    for raw in log.splitlines():
        match = LOG_LINE.match(raw)
        if match and start <= parse_time(match[1]) <= end:
            lines.append(ANSI.sub("", match[2]))
            # The step before may have written within the first second too; this
            # step's own output begins at its command header.
            if parse_time(match[1]) == start and lines[-1].startswith("##[group]Run "):
                del lines[:-1]
            if STEP_END.match(lines[-1]):
                break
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
        generic = "operation was canceled" in line or "Process completed with exit code" in line
        if line not in found and not generic and any(p.match(line) for p in FAILURE_LINES):
            found.append(line)
    return found[:limit]


def retry_reason(headline: str, stopped: Step | None, lines: list[str], messages: str) -> str | None:
    if any(pattern.match(line) for line in lines for pattern in TEST_FAILED):
        return None  # A real failure, whatever else went wrong around it.
    if STEP_TIMEOUT.search(messages) or JOB_TIMEOUT.search(messages):
        return headline
    if any(SUITE_TIMEOUT.search(line) for line in lines):
        return f'Step "{stopped.name}" ran out of its test-suite time limit.' if stopped else headline
    if RUNNER_LOST.search(messages):
        return "GitHub lost the runner."
    if stopped and SETUP_STEP.match(stopped.name) and NETWORK_FAULT.search("\n".join([messages, *lines])):
        return f'Step "{stopped.name}" could not fetch what it needed (network or package mirror).'
    return None


def explain(job: dict, annotations: list[str], log: str, notices: list[str] | None = None) -> Verdict:
    """`annotations` are GitHub's failure messages for the job; `notices` its notices, read only when it got no runner."""
    steps = read_steps(job)
    name, conclusion = job["name"], job.get("conclusion") or "unfinished"
    verdict = Verdict(name, conclusion, "Passed.", steps=steps, url=job.get("html_url", ""))
    if conclusion == "success":
        return verdict
    if conclusion == "skipped":
        verdict.headline = "Skipped: the workflow did not ask for it to run."
        return verdict

    messages = "\n".join(annotations)
    if name in SUMMARY_JOBS:
        verdict.headline = "Failed because a job it sums up did not pass. Read that job."
        verdict.follows_others = True
        return verdict
    stopped = next((step for step in steps if step.conclusion in ("failure", "cancelled", "unfinished")), None)
    where = f'step "{stopped.name}" (after {duration(stopped.seconds)})' if stopped else "no step (none had started)"
    step_timeout = STEP_TIMEOUT.search(messages)
    job_timeout = JOB_TIMEOUT.search(messages)

    if SUPERSEDED in messages:
        verdict.headline = f"Replaced by a newer push, not a failure. It was stopped in {where}."
        verdict.detail.append("`cancel-in-progress` ends a run when the same branch gets a new commit. Read the newer run.")
        return verdict
    if NOT_ACQUIRED in messages and not any(step.started_at for step in steps):
        label = " or ".join(job.get("labels") or []) or "suitable"
        waited = ""
        if job.get("created_at") and job.get("completed_at"):
            waited = f" after {duration(int((parse_time(job['completed_at']) - parse_time(job['created_at'])).total_seconds()))}"
        verdict.headline = f"GitHub gave it no {label} runner and cancelled it{waited} in the queue. Nothing in it ran."
        verdict.detail.extend([*annotations, *(notices or []), "Nothing in the repository failed. Re-run it later."])
        verdict.retry_reason = f"GitHub had no {label} runner free."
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
    lines = step_log(log, stopped) if stopped else []
    if job_timeout and ran:
        longest = max(ran, key=lambda step: step.seconds or 0)
        verdict.detail.append(f'The longest step was "{longest.name}" at {duration(longest.seconds)}.')
    if stopped:
        running = running_when_stopped(lines)
        if running:
            verdict.detail.append(running)
        verdict.detail.extend(f"`{line.strip()}`" for line in failure_lines(lines))
        verdict.log_tail = lines[-LOG_TAIL_LINES:]
    if not stopped or not verdict.log_tail:
        verdict.detail.extend(annotations)
    verdict.retry_reason = retry_reason(verdict.headline, stopped, lines, messages)
    return verdict


def retry_decision(verdicts: list[Verdict], attempt: int) -> tuple[bool, list[str]]:
    """Whether to retry automatically, and what the report says about it."""
    broken = [verdict for verdict in verdicts if not verdict.passed and not verdict.follows_others]
    retryable = [verdict for verdict in broken if verdict.retry_reason]
    if not retryable:
        return False, []
    reasons = [f"{verdict.job}: {verdict.retry_reason}" for verdict in retryable]
    if attempt > 1:
        return False, [f"Not retried again: this was attempt {attempt}. Out of time or infrastructure twice is a real problem."]
    if len(retryable) < len(broken):
        return False, ["Not retried automatically: another job has a genuine failure, so the run fails now."]
    return True, ["Retrying automatically, once, with fresh time limits, because:", *reasons]


def annotation(level: str, title: str, message: str) -> str:
    """A workflow command, escaped as GitHub's runner reads it: `%`, CR and LF in both parts, `:` and `,` in the title."""
    def data(text: str) -> str:
        return text.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")

    return f"::{level} title={data(title).replace(':', '%3A').replace(',', '%2C')}::{data(message)}"


def retry_warnings(verdicts: list[Verdict], notes: list[str], retrying: bool, first: list[str]) -> list[str]:
    """Run annotations for an automatic retry, so that it shows on the run page of a run that ends green.

    The summary page holds the whole story, but nobody opens it for a passing run; the annotations are listed on the
    run's page and in the pull request's checks. A time limit that a retry hid would otherwise only show as slower CI.
    """
    if retrying:
        return [annotation("warning", "Retrying a failed run automatically", note) for note in notes[1:]]
    if first:
        outcome = "and it passed" if all(v.passed for v in verdicts) else "and it did not pass"
        stopped = "; ".join(first)
        return [annotation("warning", f"This run is the automatic retry, {outcome}", f"The first attempt stopped because: {stopped}")]
    return []


def step_table(steps: list[Step]) -> list[str]:
    table = ["| Step | Result | Took |", "| --- | --- | --- |"]
    table.extend(f"| {step.name} | {step.conclusion} | {duration(step.seconds)} |" for step in steps)
    return table


def markdown(verdicts: list[Verdict], notes: list[str] | None = None) -> str:
    broken = [verdict for verdict in verdicts if not verdict.passed]
    out = ["## CI did not pass" if broken else "## CI passed", ""]
    out.extend(f"- {'✅' if v.passed else '❌'} **{v.job}**: {v.headline}" for v in verdicts)
    if notes:
        out.extend(["", "### Automatic retry", "", *(f"{note}  " for note in notes)])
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
        out.extend(f"  {line.removeprefix('`').removesuffix('`')}" for line in verdict.detail)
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


def github(path: str, body: bytes | None = None) -> bytes:
    request = urllib.request.Request(
        f"{os.environ.get('GITHUB_API_URL', 'https://api.github.com')}/repos/{os.environ['GITHUB_REPOSITORY']}{path}",
        data=body,
        headers={"Authorization": f"Bearer {os.environ['GITHUB_TOKEN']}", "Accept": "application/vnd.github+json"},
    )
    with urllib.request.build_opener(_DropAuthOnRedirect).open(request, timeout=30) as response:
        return response.read()


def start_retry() -> str:
    """Start ci-retry.yml for this run. Returns what happened, for the report."""
    error = None
    # The default branch holds the workflow once merged; before that, this branch.
    own_branch = os.environ.get("GITHUB_HEAD_REF") or os.environ.get("GITHUB_REF_NAME")
    for ref in (os.environ.get("DEFAULT_BRANCH") or "main", own_branch):
        body = json.dumps({"ref": ref, "inputs": {"run_id": os.environ["GITHUB_RUN_ID"]}}).encode()
        try:
            github(f"/actions/workflows/{RETRY_WORKFLOW}/dispatches", body)
            return "The retry is started; it appears as a new attempt of this run."
        except (urllib.error.URLError, TimeoutError) as failure:
            error = failure
    return f"The retry could not be started ({error}). Use \"Re-run failed jobs\"."


def try_github(path: str, fallback: bytes, attempts: int = 3) -> bytes:
    for attempt in range(attempts):
        try:
            return github(path)
        except (urllib.error.URLError, TimeoutError) as error:
            print(f"Could not read {path} (attempt {attempt + 1}): {error}")
            time.sleep(3)
    return fallback


def finished_jobs(attempt: int) -> list[dict]:
    run = f"/actions/runs/{os.environ['GITHUB_RUN_ID']}/attempts/{attempt}/jobs?per_page=100"
    jobs: list[dict] = []
    # GitHub can lag a few seconds in recording a job that just ended.
    for _ in range(10):
        jobs = [job for job in json.loads(github(run))["jobs"] if job["name"] != SELF_NAME]
        if jobs and all(job["status"] == "completed" for job in jobs):
            break
        time.sleep(3)
    return jobs


def explain_attempt(attempt: int) -> list[Verdict]:
    verdicts = []
    for job in finished_jobs(attempt):
        annotations: list[str] = []
        notices: list[str] = []
        log = ""
        if job.get("conclusion") not in ("success", "skipped"):
            raw = json.loads(try_github(f"/check-runs/{job['id']}/annotations", b"[]"))
            annotations = [item["message"] for item in raw if item["annotation_level"] == "failure"]
            notices = [item["message"] for item in raw if item["annotation_level"] == "notice"]
            log = try_github(f"/actions/jobs/{job['id']}/logs", b"").decode("utf-8", errors="replace")
        verdicts.append(explain(job, annotations, log, notices))
    return verdicts


def main() -> int:
    attempt = int(os.environ["GITHUB_RUN_ATTEMPT"])
    verdicts = explain_attempt(attempt)
    retry, notes = retry_decision(verdicts, attempt)
    if retry:
        notes.append(start_retry())
    first: list[str] = []
    if attempt > 1 and os.environ.get("GITHUB_TRIGGERING_ACTOR") == AUTOMATIC_ACTOR:
        first = [f"{v.job}: {v.headline}" for v in explain_attempt(attempt - 1) if not v.passed and not v.follows_others]
        passed = all(v.passed for v in verdicts)
        outcome = "and it passed" if passed else "and it did not pass"
        notes = [f"This was the automatic retry, {outcome}. Attempt {attempt - 1} stopped because:", *first, *notes]

    print(plain_text(verdicts))
    print("\n".join(["", *notes]))
    print("\n".join(retry_warnings(verdicts, notes, retry, first)))
    for verdict in verdicts:
        if not verdict.passed:
            level = "notice" if verdict.headline.startswith("Replaced") else "error"
            print(annotation(level, verdict.job, verdict.headline))
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as handle:
            handle.write(markdown(verdicts, notes))
    return 0


if __name__ == "__main__":
    sys.exit(main())
