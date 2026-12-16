"""The CI run explainer, fed the records GitHub returns for each way a job ends."""

import importlib.util
import sys
from pathlib import Path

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
