#!/usr/bin/env python3
"""Say whether this CI run builds the Mac app (docs/validation.md#packaged-mac-app).

GitHub's hosted Apple Silicon Macs run short at busy times. GitHub then cancels a queued job after about 15 minutes
without starting it ("The job was not acquired by Runner of type hosted even after multiple attempts"), and the run
reads failed although nothing in it did. So a pull request builds the Mac app only when it changes something that job
checks and the Linux jobs do not: the packaging settings, the files the app's shell ships, the step that opens the
built app, or the job itself. Every push to main builds it whatever changed, so a break that gets past a pull request
shows on main.

Run it at the root of the checkout. A pull request's run checks out GitHub's merge of it into its base, so the
merge's first parent is the base and the difference between them is what the pull request changes. Writes `needed=true` or `needed=false` to $GITHUB_OUTPUT
and says which files decided it, in the log and on the run's summary page.
"""

from __future__ import annotations

import fnmatch
import json
import os
import re
import subprocess
import sys
from pathlib import Path

WORKFLOW = ".github/workflows/ci.yml"
# The jobs of WORKFLOW that decide and build the Mac app.
MAC_JOBS = ("mac-app-needed", "mac-app")

# Read with package.json's `build.files` and `build.afterPack`, so a file added to what the app ships counts at once.
ALSO_CHECKED = (
    "package-lock.json",  # the Electron and electron-builder versions, and the overrides they install
    "index.html",  # the entry and build settings of the page the app serves to its window
    "vite.config.ts",
    "src/lib/api.ts",  # reads the API address the app swaps in when it serves that page
    "scripts/desktop-smoke-packaged.mjs",  # opens the built app and the app inside the .dmg
)

JOB_HEADER = re.compile(r"^  (?P<job>[A-Za-z0-9_-]+):\s*$")


def checked_patterns(package: dict) -> list[str]:
    build = package.get("build") or {}
    shipped = [pattern for pattern in build.get("files") or [] if not pattern.startswith("!")]
    signing = [build["afterPack"]] if build.get("afterPack") else []
    return [*shipped, *signing, *ALSO_CHECKED]


def workflow_parts(text: str) -> dict[str, str]:
    """The workflow's text split into what every job shares (key "") and each job's own block, by job id."""
    parts: dict[str, list[str]] = {"": []}
    current = ""
    in_jobs = False
    for line in text.splitlines():
        if line and not line[0].isspace() and not line.startswith("#"):
            in_jobs = line.startswith("jobs:")
            current = ""
        elif in_jobs and (header := JOB_HEADER.match(line)):
            current = header["job"]
        parts.setdefault(current, []).append(line)
    return {key: "\n".join(lines) for key, lines in parts.items()}


def workflow_reaches_mac_app(before: str, after: str) -> bool:
    """Whether a change to the workflow touches what every job shares (triggers, concurrency, defaults) or a Mac job."""
    old, new = workflow_parts(before), workflow_parts(after)
    return any(old.get(key) != new.get(key) for key in ("", *MAC_JOBS))


def decide(event: str, files: list[str], package: dict, workflow: tuple[str, str] | None = None) -> tuple[bool, str]:
    """`workflow` is WORKFLOW's text before and after the change, when the change touches it."""
    if event != "pull_request":
        return True, f"A {event} event builds the Mac app whatever it changes."
    patterns = checked_patterns(package)
    # fnmatch's `*` also crosses `/`, so `desktop/*.cjs` covers files deeper down too. A wider match only builds the
    # app more often, never less.
    found = [name for name in files if any(fnmatch.fnmatchcase(name, pattern) for pattern in patterns)]
    if WORKFLOW in files and (workflow is None or workflow_reaches_mac_app(*workflow)):
        found.append(f"{WORKFLOW} (the Mac app job or what every job shares)")
    if found:
        return True, "This pull request changes what the Mac app job checks: " + ", ".join(found)
    count = "1 file" if len(files) == 1 else f"{len(files)} files"
    return False, (
        f"This pull request changes {count}, and none is a packaging setting, a file the Mac app's shell ships or the "
        "Mac app job, so that job is skipped. The next push to main builds the app."
    )


def git(*args: str) -> str:
    return subprocess.run(["git", *args], check=True, capture_output=True, text=True).stdout


def main() -> int:
    event = os.environ["GITHUB_EVENT_NAME"]
    files: list[str] = []
    workflow = None
    if event == "pull_request":
        files = git("diff", "--name-only", "HEAD^1", "HEAD").splitlines()
        if WORKFLOW in files:
            existed = git("ls-tree", "--name-only", "HEAD^1", "--", WORKFLOW).strip()
            before = git("show", f"HEAD^1:{WORKFLOW}") if existed else ""
            workflow = (before, Path(WORKFLOW).read_text(encoding="utf-8"))
    package = json.loads(Path("package.json").read_text(encoding="utf-8"))
    needed, reason = decide(event, files, package, workflow)
    print(reason)
    for name, text in (("GITHUB_OUTPUT", f"needed={str(needed).lower()}\n"), ("GITHUB_STEP_SUMMARY", f"{reason}\n")):
        if os.environ.get(name):
            with open(os.environ[name], "a", encoding="utf-8") as handle:
                handle.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
