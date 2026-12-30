"""Finding Gmsh and CalculiX, and saying how to get them when they are not there."""

from __future__ import annotations

from ..models import LocalSolverToolAvailability
from ..program_version import ask_version
from ..runners import list_local_solver_tool_statuses
from .models import SolverStatus, Tool

CONDA = "conda install -c conda-forge gmsh calculix"
INSTALL = {
    "Gmsh": f"macOS: brew install gmsh. Ubuntu or Debian: sudo apt-get install gmsh. Or: {CONDA}. The gmsh command must be on PATH.",
    "CalculiX": f"Ubuntu or Debian: sudo apt-get install calculix-ccx. macOS or Windows: {CONDA}. The ccx command must be on PATH.",
}
VERSION_ARGUMENT = {"Gmsh": "--version", "CalculiX": "-v"}
VERSION_TIMEOUT_S = 20
VERSION_PATTERN = r"\d+\.\d+(?:\.\d+)?"


def solver_status() -> SolverStatus:
    statuses = {status.open_source_tool: status for status in list_local_solver_tool_statuses()}
    tools = []
    for name, install in INSTALL.items():
        status = statuses[name]
        path = status.resolved_command if status.availability == LocalSolverToolAvailability.available else None
        version = None
        if path:
            version = ask_version(path, [VERSION_ARGUMENT[name]], VERSION_PATTERN, 0, VERSION_TIMEOUT_S)
        tools.append(Tool(name=name, available=path is not None, version=version, path=path, install=install))
    return SolverStatus(available=all(tool.available for tool in tools), tools=tools)
