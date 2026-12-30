"""Asking an installed program for its version without waiting on one that never answers."""

from __future__ import annotations

import os
import re
import signal
import subprocess
from collections import defaultdict
from collections.abc import Sequence
from pathlib import Path
from threading import Lock

# A first launch can outlast the timeout or fail to start, as an Intel build's does while Apple Silicon
# translates it, and the launches after it answer, so a failed ask is repeated. A program that hangs on
# every launch would hold each status read, solve and slice for the whole timeout, so it is asked this
# many times and no more.
VERSION_ATTEMPTS = 3

_Key = tuple[str, tuple[str, ...], str, int, int]
# What each installed program answered, by path, arguments, pattern and modification time, so an upgrade
# is asked again.
_answers: dict[_Key, str | None] = {}
_failures: dict[_Key, int] = {}
# One launch of a program at a time: requests arriving while it is asked wait for that answer instead of
# each launching it, which would pass the limit above.
_asking: defaultdict[_Key, Lock] = defaultdict(Lock)


def _output(command: list[str], timeout: float) -> str:
    """What the command printed, or TimeoutExpired once its whole process group is stopped."""
    process = subprocess.Popen(
        command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        start_new_session=os.name == "posix",
    )
    try:
        out, err = process.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        # Killing a wrapper script alone would leave its hung child running after every ask, holding
        # the output open, so the read below would wait for as long as the child lives.
        try:
            if os.name == "posix":
                os.killpg(process.pid, signal.SIGKILL)
            else:
                process.kill()
        except ProcessLookupError:
            pass
        process.communicate()
        raise
    return f"{out}\n{err}"


def ask_version(command: str, args: Sequence[str], pattern: str, group: int, timeout: float) -> str | None:
    """The version ``command`` prints when run with ``args``: ``group`` of the first match of ``pattern``.

    None when it prints no version, or has not answered within ``timeout`` seconds; after
    ``VERSION_ATTEMPTS`` launches without an answer it is not launched again until the program changes
    or the service restarts."""

    key = (command, tuple(args), pattern, group, Path(command).stat().st_mtime_ns)
    with _asking[key]:
        if key in _answers:
            return _answers[key]
        if _failures.get(key, 0) >= VERSION_ATTEMPTS:
            return None
        try:
            # CalculiX exits non-zero after printing its version on some builds, so the exit code is not read.
            printed = _output([command, *args], timeout)
        except (OSError, subprocess.TimeoutExpired):
            _failures[key] = _failures.get(key, 0) + 1
            return None
        found = re.search(pattern, printed)
        _answers[key] = found.group(group) if found else None
        return _answers[key]
