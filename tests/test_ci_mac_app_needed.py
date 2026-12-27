"""Which CI runs build the Mac app.

Intent: GitHub's hosted Apple Silicon Macs ran short and GitHub cancelled the queued Mac app job without starting it,
so every pull request's run read failed. A pull request that changes nothing the job checks now skips it; a packaging
change, a change to the job and every push to main still build the app. The changed files are real pull requests'.
"""

import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("mac_app_needed", ROOT / "scripts" / "ci" / "mac_app_needed.py")
mac_app_needed = importlib.util.module_from_spec(SPEC)
sys.modules["mac_app_needed"] = mac_app_needed
SPEC.loader.exec_module(mac_app_needed)

PACKAGE = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
WORKFLOW = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
PULLS = json.loads((ROOT / "tests" / "fixtures" / "ci" / "pull-request-files.json").read_text(encoding="utf-8"))["pullRequests"]


def files(number):
    return PULLS[str(number)]["files"]


def test_a_pull_request_that_changes_nothing_the_mac_app_job_checks_skips_it():
    for number in (221, 222):
        needed, reason = mac_app_needed.decide("pull_request", files(number), PACKAGE)

        assert not needed, number
        assert "so that job is skipped" in reason


def test_a_packaging_change_builds_the_mac_app_and_names_the_files():
    needed, reason = mac_app_needed.decide("pull_request", files(211), PACKAGE)
    assert needed
    assert reason.endswith("checks: package-lock.json, package.json")

    needed, reason = mac_app_needed.decide("pull_request", files(204), PACKAGE)
    assert needed
    assert "desktop/main.cjs, desktop/smoke.cjs, package.json" in reason


def test_a_workflow_change_builds_the_mac_app_only_when_it_reaches_that_job():
    # Pull request 218 changed only another job's lines, as most workflow edits do. The job header is the anchor
    # because feature pull requests rename the gate journeys' display names.
    other_job = WORKFLOW.replace("\n  explain:\n", "\n  explain:\n    # Reads every job's result.\n", 1)
    assert other_job != WORKFLOW
    needed, _ = mac_app_needed.decide("pull_request", files(218), PACKAGE, (other_job, WORKFLOW))
    assert not needed

    # Pull request 73 added the `defaults` every job's steps run with.
    without_defaults = WORKFLOW.replace("defaults:\n  run:\n    shell: bash\n", "")
    assert without_defaults != WORKFLOW
    needed, reason = mac_app_needed.decide("pull_request", files(218), PACKAGE, (without_defaults, WORKFLOW))
    assert needed
    assert ".github/workflows/ci.yml" in reason

    # This change gave the Mac app job its condition.
    ungated = WORKFLOW.replace("    if: needs.mac-app-needed.outputs.needed != 'false'\n", "")
    assert ungated != WORKFLOW
    needed, _ = mac_app_needed.decide("pull_request", files(218), PACKAGE, (ungated, WORKFLOW))
    assert needed


def test_a_push_to_main_always_builds_the_mac_app():
    needed, _ = mac_app_needed.decide("push", files(221), PACKAGE)

    assert needed
