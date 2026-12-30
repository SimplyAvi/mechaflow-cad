"""Asking an installed program for its version without waiting on one that never answers."""

from __future__ import annotations

import re
import subprocess
from collections.abc import Sequence
from pathlib import Path

# A first launch can outlast the timeout or fail to start, as an Intel build's does while Apple Silicon
# translates it, and the launches after it answer, so a failed ask is repeated. A program that hangs on
# every launch would hold each status read, solve and slice for the whole timeout, so it is asked this
# many times and no more.
VERSION_ATTEMPTS = 3

_Key = tuple[str, tuple[str, ...], int]
# What each installed program answered, by path, arguments and modification time, so an upgrade is asked again.
_answers: dict[_Key, str | None] = {}
_failures: dict[_Key, int] = {}


def ask_version(command: str, args: Sequence[str], pattern: str, group: int, timeout: float) -> str | None:
    """The version ``command`` prints when run with ``args``: ``group`` of the first match of ``pattern``.

    None when it prints no version, or has not answered within ``timeout`` seconds; after
    ``VERSION_ATTEMPTS`` launches without an answer it is not launched again until the program changes
    or the service restarts."""

    key = (command, tuple(args), Path(command).stat().st_mtime_ns)
    if key in _answers:
        return _answers[key]
    if _failures.get(key, 0) >= VERSION_ATTEMPTS:
        return None
    try:
        # CalculiX exits non-zero after printing its version on some builds.
        completed = subprocess.run([command, *args], capture_output=True, text=True, timeout=timeout, check=False)
    except (OSError, subprocess.TimeoutExpired):
        _failures[key] = _failures.get(key, 0) + 1
        return None
    found = re.search(pattern, f"{completed.stdout}\n{completed.stderr}")
    _answers[key] = found.group(group) if found else None
    return _answers[key]
