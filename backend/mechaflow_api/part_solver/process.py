"""Running a solver binary so that it can be cancelled or timed out."""

from __future__ import annotations

import os
import signal
import subprocess
import time
from pathlib import Path
from threading import Event

LOG_TAIL = 4000


class SolveError(Exception):
    """A run that could not finish, in words for the person who asked for it."""

    def __init__(self, message: str, detail: str = "") -> None:
        super().__init__(message)
        self.message = message
        self.detail = detail


class Cancelled(Exception):
    pass


def tail(path: Path) -> str:
    if not path.is_file():
        return ""
    return path.read_text(encoding="utf-8", errors="replace")[-LOG_TAIL:]


def _kill(process: subprocess.Popen) -> None:
    try:
        if os.name == "posix":
            os.killpg(process.pid, signal.SIGKILL)
        else:
            process.kill()
    except ProcessLookupError:
        pass
    process.wait()


def run(command: list[str], workdir: Path, log: Path, cancel: Event, timeout_s: float, env: dict[str, str] | None = None) -> int:
    """The exit code. Output goes to ``log``; a cancel or timeout kills the whole process group."""
    if cancel.is_set():
        raise Cancelled
    deadline = time.monotonic() + timeout_s
    with log.open("wb") as output:
        process = subprocess.Popen(
            command, cwd=workdir, stdout=output, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
            env={**os.environ, **(env or {})}, start_new_session=os.name == "posix",
        )
        try:
            while process.poll() is None:
                if cancel.wait(0.05):
                    raise Cancelled
                if time.monotonic() > deadline:
                    raise SolveError(f"{Path(command[0]).name} ran longer than {round(timeout_s)} s and was stopped. Try a coarser mesh.", tail(log))
        finally:
            if process.poll() is None:
                _kill(process)
    return process.returncode
