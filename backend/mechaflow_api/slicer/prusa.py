"""Finding PrusaSlicer and calling it. It is a separate program, installed by the
user; MechaFlow ships none of it."""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import threading
from dataclasses import dataclass
from pathlib import Path

from .models import Setting, SliceSettings

NAME = "PrusaSlicer"
PROGRAM_VARIABLE = "MECHAFLOW_PRUSASLICER"
CONFIG_VARIABLE = "MECHAFLOW_SLICER_CONFIG"
INSTALL = (
    "Install PrusaSlicer from https://www.prusa3d.com/prusaslicer/ (macOS: brew install --cask prusaslicer; "
    f"Ubuntu or Debian: sudo apt-get install prusa-slicer), or set {PROGRAM_VARIABLE} to its program."
)
SLICE_TIMEOUT_S = 300
COMMANDS = ("prusa-slicer", "PrusaSlicer", "prusa-slicer-console")


class SlicerError(Exception):
    """A reason to show the person who asked."""


def _usual_places() -> list[Path]:
    if sys.platform == "darwin":
        inside = "PrusaSlicer.app/Contents/MacOS/PrusaSlicer"
        folders = (Path("/Applications"), Path("/Applications/Original Prusa Drivers"), Path.home() / "Applications")
        return [folder / inside for folder in folders]
    if sys.platform == "win32":
        roots = (os.environ.get("ProgramFiles"), os.environ.get("ProgramW6432"))
        return [Path(root) / "Prusa3D" / "PrusaSlicer" / "prusa-slicer-console.exe" for root in roots if root]
    return []


def _runnable(path: Path) -> bool:
    return path.is_file() and os.access(path, os.X_OK)


def find_program() -> Path | None:
    """The named program, or the first on PATH or where its installer puts it. A named
    one that is missing is not replaced by another."""

    named = os.environ.get(PROGRAM_VARIABLE, "").strip()
    if named:
        found = shutil.which(named)
        return Path(found) if found else None
    for command in COMMANDS:
        found = shutil.which(command)
        if found:
            return Path(found)
    return next((place for place in _usual_places() if _runnable(place)), None)


VERSION_TIMEOUT_S = 30
# What each installed program answered, by path and modification time.
_answers: dict[tuple[str, int], str | None] = {}


def version_of(program: Path) -> str | None:
    """Kept once the program answers; an upgrade changes its modification time."""

    command = str(program)
    key = (command, program.stat().st_mtime_ns)
    if key in _answers:
        return _answers[key]
    try:
        completed = subprocess.run([command, "--help"], capture_output=True, text=True, timeout=VERSION_TIMEOUT_S, check=False)
    except (OSError, subprocess.TimeoutExpired):
        # Not kept, so the next status read or slice asks again: a first launch can outlast the timeout
        # or fail to start, and the launches after it answer.
        return None
    found = re.search(r"PrusaSlicer-(\d+\.\d+(?:\.\d+)?)", f"{completed.stdout}\n{completed.stderr}")
    _answers[key] = found.group(1) if found else None
    return _answers[key]


def user_config() -> tuple[Path | None, str | None]:
    """The configuration the user exported from PrusaSlicer, or why it cannot be read."""

    named = os.environ.get(CONFIG_VARIABLE, "").strip()
    if not named:
        return None, None
    path = Path(named).expanduser()
    if not path.is_file():
        return None, f"{CONFIG_VARIABLE} names {path}, which is not a file."
    return path, None


def _number(value: float) -> str:
    return f"{round(value, 4):g}"


@dataclass(frozen=True)
class Configuration:
    """An ini file for --load, and the same choices in words."""

    ini: str
    settings: list[Setting]


def configuration(settings: SliceSettings, own_printer: bool) -> Configuration:
    """The part's choices as PrusaSlicer keys. With `own_printer` the printer and the
    filament come from the user's file, so only the design's choices are set."""

    lines = [f"layer_height = {_number(settings.layer_height_mm)}", f"fill_density = {settings.infill_percent}%"]
    told = [
        Setting(label="Layer height", value=f"{_number(settings.layer_height_mm)} mm"),
        Setting(label="Infill", value=f"{settings.infill_percent}%"),
    ]
    # The default pattern cannot fill solid.
    if settings.infill_percent == 100:
        lines.append("fill_pattern = rectilinear")

    lines.append(f"support_material = {int(settings.supports)}")
    supports = "Not needed"
    if settings.supports:
        lines.append("support_material_auto = 1")
        supports = "On"
        if settings.overhang_deg is not None:
            # PrusaSlicer measures from horizontal, and reads 0 as "choose for me".
            lines.append(f"support_material_threshold = {max(1, round(90 - settings.overhang_deg))}")
            supports = f"On, past {_number(settings.overhang_deg)}° from vertical"
    told.append(Setting(label="Supports", value=supports))

    # The estimate and layer count are read from the file's comments.
    lines.append("binary_gcode = 0")

    if not own_printer:
        lines += ["printer_technology = FFF", f"first_layer_height = {_number(settings.layer_height_mm)}"]
        if settings.bed_mm:
            width, depth, height = (_number(value) for value in settings.bed_mm)
            lines += [f"bed_shape = 0x0,{width}x0,{width}x{depth},0x{depth}", f"max_print_height = {height}"]
            told.append(Setting(label="Print volume", value=f"{width} × {depth} × {height} mm"))
        if settings.nozzle_mm:
            lines.append(f"nozzle_diameter = {_number(settings.nozzle_mm)}")
            told.append(Setting(label="Nozzle", value=f"{_number(settings.nozzle_mm)} mm"))
        if settings.filament_density_g_cm3:
            lines.append(f"filament_density = {_number(settings.filament_density_g_cm3)}")
            told.append(Setting(label="Filament density", value=f"{_number(settings.filament_density_g_cm3)} g/cm³"))
    return Configuration(ini="\n".join(lines) + "\n", settings=told)


@dataclass(frozen=True)
class Sliced:
    print_time: str | None
    filament_mm: float | None
    filament_cm3: float | None
    filament_g: float | None
    layers: int


def read_gcode(path: Path) -> Sliced:
    """The figures PrusaSlicer writes into its own G-code."""

    found: dict[str, str] = {}
    layers = support_only = 0
    # What the layer being read lays down. Support has heights of its own between the part's.
    roles: set[str] = set()

    def lays_only_support() -> bool:
        return bool(roles) and all(role.startswith("Support") for role in roles)

    wanted = {
        "estimated printing time (normal mode)": "time",
        "filament used [mm]": "mm",
        "filament used [cm3]": "cm3",
        "total filament used [g]": "g",
    }
    with path.open(encoding="utf-8", errors="replace") as handle:
        for line in handle:
            if line.startswith(";LAYER_CHANGE"):
                support_only += lays_only_support()
                layers += 1
                roles = set()
            elif line.startswith(";TYPE:"):
                roles.add(line[6:].strip())
            elif line.startswith("; ") and "=" in line:
                key, _, value = line[2:].partition("=")
                if key.strip() in wanted:
                    found[wanted[key.strip()]] = value.strip()

    def total(name: str) -> float | None:
        # One figure for each extruder, separated by commas. Zero means it was not worked out.
        try:
            value = sum(float(item) for item in found[name].split(","))
        except (KeyError, ValueError):
            return None
        return value or None

    part_layers = layers - support_only - lays_only_support()
    return Sliced(found.get("time"), total("mm"), total("cm3"), total("g"), part_layers)


def _complaint(output: str) -> str:
    """What PrusaSlicer said, without its progress lines and log stamps."""

    lines = [
        re.sub(r"^\[[^\]]*\] \[[^\]]*\] \[\w+\]\s*", "", line).strip()
        for line in output.splitlines()
        if line.strip() and not re.match(r"\s*\d+ =>", line)
    ]
    return " ".join(lines[-3:])


_slicing = threading.Lock()


def slice_model(program: Path, model: Path, ini: Configuration, own: Path | None, folder: Path) -> tuple[Path, Sliced]:
    """Slice one model into `folder`. One runs at a time."""

    overrides, output = folder / "mechaflow.ini", folder / f"{model.stem}.gcode"
    overrides.write_text(ini.ini, encoding="utf-8")
    # A settings folder of its own, so presets kept by the desktop app are neither read nor changed.
    command = [str(program), "--datadir", str(folder / "settings"), "--export-gcode"]
    if own:
        command += ["--load", str(own.resolve())]
    command += ["--load", str(overrides), "--output", str(output), str(model)]
    if not _slicing.acquire(blocking=False):
        raise SlicerError("PrusaSlicer is already slicing a part. Try again when it has finished.")
    try:
        completed = subprocess.run(command, capture_output=True, text=True, errors="replace", timeout=SLICE_TIMEOUT_S, check=False, cwd=folder)
    except subprocess.TimeoutExpired as error:
        raise SlicerError(f"PrusaSlicer did not finish within {SLICE_TIMEOUT_S} seconds and was stopped.") from error
    except OSError as error:
        raise SlicerError(f"PrusaSlicer could not be started: {error.strerror}.") from error
    finally:
        _slicing.release()
    # It exits with 0 when nothing fits the print volume, so the file is the proof.
    if completed.returncode != 0 or not output.is_file():
        said = _complaint(f"{completed.stdout}\n{completed.stderr}")
        raise SlicerError(f"PrusaSlicer did not slice it: {said or f'it exited with code {completed.returncode}.'}")
    return output, read_gcode(output)


def open_model(program: Path, model: Path) -> None:
    """Start PrusaSlicer's window on the model and leave it running."""

    if program.name == "prusa-slicer-console.exe" and (windowed := program.with_name("prusa-slicer.exe")).is_file():
        program = windowed
    try:
        process = subprocess.Popen(
            [str(program), str(model)],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
        )
    except OSError as error:
        raise SlicerError(f"PrusaSlicer could not be started: {error.strerror}.") from error
    try:
        code = process.wait(timeout=1.5)
    except subprocess.TimeoutExpired:
        # Still running: collect it when it is closed.
        threading.Thread(target=process.wait, daemon=True).start()
        return
    if code != 0:
        raise SlicerError(f"PrusaSlicer closed at once with code {code}.")
