"""Reading what CalculiX wrote: nodal fields from the .frd file and the total
reaction from the .dat file."""

from __future__ import annotations

import math
from pathlib import Path

from .process import SolveError


def read_frd(path: Path, fields: dict[str, int]) -> dict[str, dict[int, list[float]]]:
    """The first ``count`` components per node of each named block, in ASCII .frd."""
    found: dict[str, dict[int, list[float]]] = {}
    current: dict[int, list[float]] | None = None
    count = 0
    with path.open(encoding="utf-8", errors="replace") as lines:
        for line in lines:
            if line.startswith(" -4"):
                name = line.split()[1]
                if name in fields:
                    current, count = found.setdefault(name, {}), fields[name]
                else:
                    current = None
            elif line.startswith(" -3"):
                current = None
            elif current is not None and line.startswith(" -1"):
                # Fixed width: a ten-character node number, then twelve per value, with no
                # space between a value and a negative one after it.
                current[int(line[3:13])] = [float(line[13 + 12 * i:25 + 12 * i]) for i in range(count)]
    missing = [name for name in fields if not found.get(name)]
    if missing:
        raise SolveError(f"CalculiX wrote no {' or '.join(missing)} results.")
    return found


def von_mises(stress: list[float]) -> float:
    """From SXX, SYY, SZZ, SXY, SYZ, SZX."""
    xx, yy, zz, xy, yz, zx = stress
    return math.sqrt(((xx - yy) ** 2 + (yy - zz) ** 2 + (zz - xx) ** 2) / 2 + 3 * (xy * xy + yz * yz + zx * zx))


def read_total_reaction(path: Path) -> list[float] | None:
    if not path.is_file():
        return None
    lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    for index, line in enumerate(lines):
        if "total force (fx,fy,fz)" in line:
            values = next((candidate.split() for candidate in lines[index + 1:] if candidate.strip()), [])
            return [float(value) for value in values[:3]] if len(values) >= 3 else None
    return None
