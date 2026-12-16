"""Finding Gmsh and CalculiX, and saying how to get them when they are not there."""

from __future__ import annotations

import re
import subprocess
from functools import lru_cache
from pathlib import Path

from ..models import LocalSolverToolAvailability
from ..runners import list_local_solver_tool_statuses
from .models import SolverStatus, Tool

CONDA = "conda install -c conda-forge gmsh calculix"
INSTALL = {
    "Gmsh": f"macOS: brew install gmsh. Ubuntu or Debian: sudo apt-get install gmsh. Or: {CONDA}. The gmsh command must be on PATH.",
    "CalculiX": f"Ubuntu or Debian: sudo apt-get install calculix-ccx. macOS or Windows: {CONDA}. The ccx command must be on PATH.",
}
VERSION_ARGUMENT = {"Gmsh": "--version", "CalculiX": "-v"}


@lru_cache(maxsize=16)
def _version(command: str, argument: str, modified_ns: int) -> str | None:
    """Ask once per installed binary; an upgrade changes its modification time."""
    try:
        # CalculiX exits non-zero after printing its version on some builds.
        completed = subprocess.run([command, argument], capture_output=True, text=True, timeout=20, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return None
    found = re.search(r"\d+\.\d+(?:\.\d+)?", f"{completed.stdout}\n{completed.stderr}")
    return found.group(0) if found else None


def solver_status() -> SolverStatus:
    statuses = {status.open_source_tool: status for status in list_local_solver_tool_statuses()}
    tools = []
    for name, install in INSTALL.items():
        status = statuses[name]
        path = status.resolved_command if status.availability == LocalSolverToolAvailability.available else None
        version = None
        if path:
            version = _version(path, VERSION_ARGUMENT[name], Path(path).stat().st_mtime_ns)
        tools.append(Tool(name=name, available=path is not None, version=version, path=path, install=install))
    return SolverStatus(available=all(tool.available for tool in tools), tools=tools)
