"""The CI run explainer, fed the records GitHub returns for each way a job ends."""

import importlib.util
import sys
from pathlib import Path

import pytest

SPEC = importlib.util.spec_from_file_location(
    "explain_run", Path(__file__).resolve().parents[1] / "scripts" / "ci" / "explain_run.py"
)
explain_run = importlib.util.module_from_spec(SPEC)
sys.modules["explain_run"] = explain_run
SPEC.loader.exec_module(explain_run)


def step(name, conclusion, start, end):
    return {
        "name": name,
        "conclusion": conclusion,
        "started_at": f"2026-01-01T10:{start}Z",
        "completed_at": f"2026-01-01T10:{end}Z",
    }


def job(conclusion, *steps):
    return {"name": "Python job", "conclusion": conclusion, "steps": list(steps)}


INSTALL = step("Install solver", "success", "00:00", "11:27")
LOG = "\n".join(
    [
        "2026-01-01T10:00:01.0000000Z Get:1 gmsh",
        "2026-01-01T10:11:30.0000000Z tests/test_a.py::test_one PASSED  [ 50%]",
        "2026-01-01T10:11:31.0000000Z tests/test_a.py::test_two ",
        "2026-01-01T10:15:00.0000000Z ##[error]The operation was canceled.",
    ]
)


def test_job_time_limit_names_the_step_the_test_and_the_slow_step():
    verdict = explain_run.explain(
        job("cancelled", INSTALL, step("Run tests", "cancelled", "11:28", "15:00")),
        ["The job has exceeded the maximum execution time of 15m0s", "The operation was canceled."],
        LOG,
    )

    assert verdict.headline == 'Hit the job\'s 15m0s time limit while running step "Run tests" (after 3m32s).'
    assert 'The longest step was "Install solver" at 11m27s.' in verdict.detail
    assert "The test running when it stopped: tests/test_a.py::test_two" in verdict.detail
    assert verdict.log_tail[0].startswith("tests/test_a.py::test_one")


def test_step_time_limit_is_not_reported_as_an_ordinary_failure():
    verdict = explain_run.explain(
        job("failure", INSTALL, step("Run tests", "failure", "11:28", "15:00")),
        ["The action 'Run tests' has timed out after 8 minutes."],
        LOG,
    )

    assert verdict.headline == 'Step "Run tests" hit its 8 minute time limit.'


def test_newer_push_is_reported_as_replaced():
    verdict = explain_run.explain(
        job("cancelled", INSTALL, step("Run tests", "cancelled", "11:28", "15:00")),
        ["Canceling since a higher priority waiting request for CI-refs/heads/main exists"],
        LOG,
    )

    assert verdict.headline.startswith("Replaced by a newer push, not a failure.")
    assert verdict.log_tail == []


def test_cancellation_with_no_recorded_cause_says_so():
    verdict = explain_run.explain(job("cancelled", step("Run tests", "cancelled", "11:28", "15:00")), [], LOG)

    assert "no time limit and no newer push" in verdict.headline


def test_failure_names_the_step_and_the_failed_test():
    log = "\n".join(
        [
            "2026-01-01T10:11:30.0000000Z tests/test_a.py::test_one \x1b[31mFAILED\x1b[0m [100%]",
            "2026-01-01T10:11:31.0000000Z FAILED tests/test_a.py::test_one - assert 1 == 2",
        ]
    )
    verdict = explain_run.explain(job("failure", step("Run tests", "failure", "11:28", "11:31")), [], log)

    assert verdict.headline == 'Step "Run tests" failed after 3s.'
    assert "`FAILED tests/test_a.py::test_one - assert 1 == 2`" in verdict.detail
    assert not any("running when it stopped" in line for line in verdict.detail)


def test_stopped_smoke_script_reports_its_last_stage():
    lines = ["[stage] desktop reliability: run 3 of 10 (at 40.0s)", "[run 03] [stage] desktop smoke: first launch"]

    assert explain_run.running_when_stopped(lines) == "The last stage it reported: desktop smoke: first launch"


def timed_out(*log_lines):
    log = "\n".join(f"2026-01-01T10:11:{30 + i}.0000000Z {line}" for i, line in enumerate(log_lines))
    return explain_run.explain(
        job("failure", step("Run tests", "failure", "11:28", "15:00")),
        ["The action 'Run tests' has timed out after 8 minutes."],
        log,
    )


def test_time_limit_is_retried_once_but_not_twice():
    verdict = timed_out("tests/test_a.py::test_one ", "PASSED [ 50%]", "tests/test_a.py::test_two ")

    retry, notes = explain_run.retry_decision([verdict], attempt=1)
    assert retry
    assert 'Python job: Step "Run tests" hit its 8 minute time limit.' in notes
    retry, notes = explain_run.retry_decision([verdict], attempt=2)
    assert not retry
    assert notes[0].startswith("Not retried again")


def test_a_failed_test_is_never_retried():
    for line in ("FAILED [ 50%]", "tests/test_a.py::test_one FAILED", "  × src/a.test.ts > b 5ms"):
        assert timed_out(line).retry_reason is None, line

    broken = explain_run.explain(job("failure", step("Run tests", "failure", "11:28", "15:00")), [], LOG)
    assert broken.retry_reason is None
    assert explain_run.retry_decision([timed_out("ok"), broken], attempt=1)[0] is False


def test_only_fetching_steps_count_as_infrastructure():
    log = "2026-01-01T10:11:30.0000000Z npm error code ECONNRESET"

    def failed(name):
        return explain_run.explain(job("failure", step(name, "failure", "11:28", "11:40")), [], log)

    assert "could not fetch" in failed("Install Node.js dependencies").retry_reason
    assert failed("Run tests").retry_reason is None


def test_playwright_ending_itself_is_a_time_limit():
    log = "2026-01-01T10:11:30.0000000Z   Timed out waiting 540s for the test suite to run"
    verdict = explain_run.explain(job("failure", step("Drive", "failure", "11:28", "11:40")), [], log)

    assert "test-suite time limit" in verdict.retry_reason


def test_a_newer_push_is_not_retried():
    verdict = explain_run.explain(
        job("cancelled", step("Run tests", "cancelled", "11:28", "15:00")),
        ["Canceling since a higher priority waiting request for CI-refs/heads/main exists"],
        "",
    )

    assert explain_run.retry_decision([verdict], attempt=1) == (False, [])


def test_the_log_of_a_stopped_step_is_only_that_steps_output():
    log = "\n".join(
        [
            "2026-01-01T10:11:28.0000000Z [stage] the step before",
            "2026-01-01T10:11:28.0000000Z ##[group]Run pytest",
            "2026-01-01T10:14:59.0000000Z ##[error]The action 'Run tests' has timed out after 8 minutes.",
            "2026-01-01T10:15:00.0000000Z ##[group]Run actions/upload-artifact@v4",
        ]
    )
    lines = explain_run.step_log(log, explain_run.Step("Run tests", "failure", 212, "2026-01-01T10:11:28Z", "2026-01-01T10:15:00Z"))

    assert [line.split()[0] for line in lines] == ["##[group]Run", "##[error]The"]


def test_summary_page_leads_with_each_jobs_reason():
    passed = explain_run.explain(job("success", INSTALL), [], "")
    failed = explain_run.explain(
        job("failure", step("Run tests", "failure", "11:28", "15:00")),
        ["The action 'Run tests' has timed out after 8 minutes."],
        LOG,
    )

    report = explain_run.markdown([passed, failed])

    assert report.startswith("## CI did not pass")
    assert '❌ **Python job**: Step "Run tests" hit its 8 minute time limit.' in report
    assert "| Run tests | failure | 3m32s |" in report
    assert explain_run.markdown([passed]).startswith("## CI passed")


# The two checks the branch rule requires by name that only sum up other jobs (.github/workflows/ci.yml).
@pytest.mark.parametrize("name", ["Design acceptance gate", "Frontend, smoke, and captain desktop smoke"])
def test_a_summing_job_follows_the_jobs_it_sums_up_and_never_blocks_a_retry(name):
    gate = explain_run.explain(
        {"name": name, "conclusion": "failure", "steps": [step("Every job passed", "failure", "00:00", "00:01")]},
        [],
        "",
    )
    assert gate.follows_others
    assert "Read that job" in gate.headline
    # One job ran out of time and the summing job failed with it: that is still one retry, not a genuine failure.
    retry, notes = explain_run.retry_decision([timed_out("ok"), gate], attempt=1)
    assert retry
    assert 'Python job: Step "Run tests" hit its 8 minute time limit.' in notes
    # The summing job alone is no reason to retry.
    assert explain_run.retry_decision([gate], attempt=1) == (False, [])


def test_a_retried_time_limit_is_an_annotation_on_the_run_page():
    passed = explain_run.explain(job("success", step("Run tests", "success", "00:00", "00:30")), [], "")
    first = ['Python job: Step "Run tests" hit its 8 minute time limit.']

    starting = explain_run.retry_warnings([timed_out("ok")], ["Retrying automatically, once, because:", "why", "The retry is started."], True, [])
    assert starting == [
        "::warning title=Retrying a failed run automatically::why",
        "::warning title=Retrying a failed run automatically::The retry is started.",
    ]
    ended_green = explain_run.retry_warnings([passed], [], False, first)
    assert ended_green == [
        "::warning title=This run is the automatic retry%2C and it passed::The first attempt stopped because: " + first[0]
    ]
    assert explain_run.retry_warnings([passed], [], False, []) == []


def test_annotations_are_escaped_as_github_reads_workflow_commands():
    # GitHub's workflow-command contract (actions/toolkit escapeProperty and escapeData): a property escapes
    # % CR LF : and , ; the message escapes % CR LF. An unescaped comma would end the title there.
    assert explain_run.annotation("error", "Gate journey - arm, model: 100%", "a, b: 5%\r\nnext") == (
        "::error title=Gate journey - arm%2C model%3A 100%25::a, b: 5%25%0D%0Anext"
    )
    stopped = explain_run.retry_warnings([timed_out("ok")], ["Retrying:", "The retry could not be started (HTTP 403\nForbidden)."], True, [])
    assert stopped == ["::warning title=Retrying a failed run automatically::The retry could not be started (HTTP 403%0AForbidden)."]



# GitHub's records of run 52134431722's Mac app job, attempt 1, which never got a runner.
NO_RUNNER = {
    "name": "Mac app, packaged and installer smokes",
    "conclusion": "cancelled",
    "created_at": "2026-12-27T16:02:56Z",
    "started_at": "2026-12-27T16:02:56Z",
    "completed_at": "2026-12-27T16:17:57Z",
    "labels": ["macos-latest"],
    "runner_name": "",
    "steps": [],
}
NO_RUNNER_FAILURE = ["The job was not acquired by Runner of type hosted even after multiple attempts"]
NO_RUNNER_NOTICE = ["Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times."]


def test_a_job_github_gave_no_runner_says_so_and_is_retried_once():
    verdict = explain_run.explain(NO_RUNNER, NO_RUNNER_FAILURE, "", NO_RUNNER_NOTICE)

    assert verdict.headline == (
        "GitHub gave it no macos-latest runner and cancelled it after 15m01s in the queue. Nothing in it ran."
    )
    assert NO_RUNNER_NOTICE[0] in verdict.detail
    assert explain_run.retry_decision([verdict], attempt=1) == (
        True,
        [
            "Retrying automatically, once, with fresh time limits, because:",
            "Mac app, packaged and installer smokes: GitHub had no macos-latest runner free.",
        ],
    )
