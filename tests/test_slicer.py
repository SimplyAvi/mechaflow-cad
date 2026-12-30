"""The slicer hand-off: what it refuses, what it passes to PrusaSlicer and what it reads
back. A stand-in program plays PrusaSlicer; the last tests run the real one when it is
installed here or named by MECHAFLOW_PRUSASLICER."""

from __future__ import annotations

import base64
import json
import os
import shlex
import struct
import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from mechaflow_api.main import create_app
from mechaflow_api.settings import Settings
from mechaflow_api.slicer import prusa

ORIGIN = "http://127.0.0.1:5173"
REAL_PROGRAM = prusa.find_program()

FAKE = """import json, sys, pathlib
args = sys.argv[1:]
if args == ["--help"]:
    print("PrusaSlicer-9.9.9 based on Slic3r")
    sys.exit(0)
pathlib.Path({log!r}).write_text(json.dumps(args))
if "--export-gcode" not in args:
    sys.exit(0)
if "huge" in args[-1]:
    print("10 => Processing triangulated mesh")
    print("All objects are outside of the print volume.")
    sys.exit(0)
if "crash" in args[-1]:
    print("[2026-01-01 00:00:00.0] [0x1] [error]   Loading of a model file failed.", file=sys.stderr)
    sys.exit(1)
pathlib.Path(args[args.index("--output") + 1]).write_text(
    ";LAYER_CHANGE\\n;TYPE:Perimeter\\nG1 X1\\n;LAYER_CHANGE\\n;TYPE:Support material\\nG1 X2\\n;LAYER_CHANGE\\n"
    "; filament used [mm] = 1717.16\\n; filament used [cm3] = 4.13\\n"
    "; total filament used [g] = 5.25\\n; estimated printing time (normal mode) = 22m 0s\\n"
)
"""


def boxes(*corners: tuple[float, float, float, float, float, float]) -> bytes:
    """Closed boxes, each from its low corner to its high one, facing out."""

    quads = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (1, 3, 7, 5), (3, 2, 6, 7), (2, 0, 4, 6)]
    triangles = []
    for x0, y0, z0, x1, y1, z1 in corners:
        points = [(x, y, z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
        triangles += [[points[i] for i in tri] for a, b, c, d in quads for tri in ((a, b, c), (a, c, d))]
    body = b"".join(struct.pack("<12fH", 0, 0, 0, *(value for point in tri for value in point), 0) for tri in triangles)
    return bytes(80) + struct.pack("<I", len(triangles)) + body


def cube_stl(side: float = 20) -> bytes:
    """A cube resting on the bed."""

    return boxes((0, 0, 0, side, side, side))


def model(name: str = "Bracket", data: bytes | None = None) -> dict:
    return {"name": name, "stl_base64": base64.b64encode(data or cube_stl()).decode()}


def sliced(name: str = "Bracket", **settings) -> dict:
    chosen = {
        "bed_mm": [220, 220, 250], "nozzle_mm": 0.4, "layer_height_mm": 0.2, "infill_percent": 20,
        "supports": False, "overhang_deg": 45, "filament_density_g_cm3": 1.27,
    }
    return {**model(name), "settings": {**chosen, **settings}}


@pytest.fixture
def app(tmp_path: Path):
    return create_app(Settings(artifact_dir=tmp_path / "artifacts", cors_origins=(ORIGIN,)))


@pytest.fixture
def client(app):
    return TestClient(app, base_url="http://127.0.0.1", client=("127.0.0.1", 50000), headers={"Origin": ORIGIN})


@pytest.fixture
def fake(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    if sys.platform == "win32":
        pytest.skip("The stand-in is a shell script.")
    log = tmp_path / "args.json"
    script = tmp_path / "prusa-slicer.py"
    script.write_text(FAKE.format(log=str(log)))
    # A shebang line cannot name an interpreter whose path holds a space, such as a
    # virtual environment under a folder like "Application Support", so the shell starts it.
    # Python is reached through such a folder here, so runs whose own path has no space,
    # as in CI, still fail if the stand-in goes back to naming it on a shebang line.
    python = tmp_path / "Application Support" / "python"
    python.parent.mkdir()
    python.symlink_to(sys.executable)
    program = tmp_path / "prusa-slicer"
    program.write_text(f'#!/bin/sh\nexec {shlex.quote(str(python))} {shlex.quote(str(script))} "$@"\n')
    program.chmod(0o755)
    monkeypatch.setenv(prusa.PROGRAM_VARIABLE, str(program))
    monkeypatch.delenv(prusa.CONFIG_VARIABLE, raising=False)
    monkeypatch.setenv("DISPLAY", ":0")
    return log


def ini_of(log: Path) -> dict[str, str]:
    args = json.loads(log.read_text())
    ini = Path([args[i + 1] for i, arg in enumerate(args) if arg == "--load"][-1])
    return dict(line.split(" = ", 1) for line in ini.read_text().splitlines())


def test_says_plainly_when_prusaslicer_is_not_installed(client, monkeypatch, tmp_path):
    monkeypatch.setenv(prusa.PROGRAM_VARIABLE, str(tmp_path / "nowhere"))
    status = client.get("/api/slicer/status").json()
    assert status["available"] is False and status["version"] is None
    assert "Install PrusaSlicer" in status["install"]
    for path, body in (("/api/slicer/slice", sliced()), ("/api/slicer/open", model())):
        response = client.post(path, json=body)
        assert response.status_code == 503
        assert "PrusaSlicer is not installed here" in response.json()["detail"]


def test_reports_the_installed_version(client, fake):
    status = client.get("/api/slicer/status").json()
    assert (status["available"], status["version"], status["config"]) == (True, "9.9.9", None)


def test_a_status_after_a_slow_first_launch_names_the_version(client, fake, tmp_path, monkeypatch):
    """A version read cut off by a slow first launch is not kept, so a later status names the version."""
    stand_in = prusa.find_program()
    slow = tmp_path / "slow" / "prusa-slicer"
    slow.parent.mkdir()
    held = slow.parent / "first-launch-held"
    slow.write_text(f'#!/bin/sh\nmkdir {shlex.quote(str(held))} 2>/dev/null && exec sleep 600\nexec {shlex.quote(str(stand_in))} "$@"\n')
    slow.chmod(0o755)
    monkeypatch.setenv(prusa.PROGRAM_VARIABLE, str(slow))
    # Long enough for the stand-in to start on a busy runner, short enough to keep the test quick.
    monkeypatch.setattr(prusa, "VERSION_TIMEOUT_S", 5)

    first = client.get("/api/slicer/status").json()
    assert (first["available"], first["version"]) == (True, None)
    assert client.get("/api/slicer/status").json()["version"] == "9.9.9"


def test_a_slicer_that_never_answers_is_asked_three_times_until_it_is_replaced(client, fake, tmp_path, monkeypatch):
    """Dec 30 review of the version read: a program that hangs on its version flag must not hold every status
    read and slice for the whole timeout. An upgrade is a different program and is asked afresh."""
    stand_in = prusa.find_program()
    hung = tmp_path / "hung" / "prusa-slicer"
    hung.parent.mkdir()
    launches = hung.parent / "version-launches"
    hung.write_text(
        "#!/bin/sh\n"
        f'[ "$1" = --help ] && echo launched >> {shlex.quote(str(launches))} && exec sleep 600\n'
        f'exec {shlex.quote(str(stand_in))} "$@"\n'
    )
    hung.chmod(0o755)
    monkeypatch.setenv(prusa.PROGRAM_VARIABLE, str(hung))
    # Long enough for the stand-in to record its launch on a busy runner before it is stopped.
    monkeypatch.setattr(prusa, "VERSION_TIMEOUT_S", 2)

    for _ in range(5):
        status = client.get("/api/slicer/status").json()
        assert (status["available"], status["version"]) == (True, None)
    result = client.post("/api/slicer/slice", json=sliced())
    assert result.status_code == 200, result.text
    assert result.json()["version"] is None
    assert len(launches.read_text().splitlines()) == 3

    replaced = hung.stat().st_mtime_ns + 1_000_000_000
    hung.write_text(f'#!/bin/sh\nexec {shlex.quote(str(stand_in))} "$@"\n')
    os.utime(hung, ns=(replaced, replaced))
    # Long enough for the stand-in to start on a busy runner.
    monkeypatch.setattr(prusa, "VERSION_TIMEOUT_S", 5)
    assert client.get("/api/slicer/status").json()["version"] == "9.9.9"


def test_slices_with_the_part_settings_and_gives_no_gcode_without_the_users_printer(client, fake):
    response = client.post("/api/slicer/slice", json=sliced(supports=True, overhang_deg=50))
    assert response.status_code == 200, response.text
    result = response.json()
    assert (result["print_time"], result["filament_mm"], result["filament_g"], result["layers"]) == ("22m 0s", 1717.16, 5.25, 2)
    assert result["gcode_url"] is None and result["config"] is None
    assert {item["label"]: item["value"] for item in result["settings"]}["Supports"] == "On, past 50° from vertical"
    ini = ini_of(fake)
    assert ini["bed_shape"] == "0x0,220x0,220x220,0x220"
    assert ini["max_print_height"] == "250"
    assert ini["nozzle_diameter"] == "0.4"
    assert ini["layer_height"] == ini["first_layer_height"] == "0.2"
    assert ini["fill_density"] == "20%"
    assert ini["support_material"] == "1"
    # PrusaSlicer measures from horizontal.
    assert ini["support_material_threshold"] == "40"
    assert ini["binary_gcode"] == "0"
    assert "post_process" not in ini


def test_keeps_the_users_printer_and_offers_the_gcode(client, fake, tmp_path, monkeypatch):
    own = tmp_path / "my-printer.ini"
    own.write_text("nozzle_diameter = 0.6\n")
    monkeypatch.setenv(prusa.CONFIG_VARIABLE, str(own))
    result = client.post("/api/slicer/slice", json=sliced(infill_percent=100)).json()
    assert result["config"] == "my-printer.ini"
    ini = ini_of(fake)
    assert not {"bed_shape", "nozzle_diameter", "filament_density", "printer_technology"} & ini.keys()
    assert (ini["fill_density"], ini["fill_pattern"]) == ("100%", "rectilinear")
    loads = json.loads(fake.read_text())
    assert loads.index(str(own.resolve())) < [i for i, arg in enumerate(loads) if arg == "--load"][-1]
    downloaded = client.get(result["gcode_url"])
    assert downloaded.status_code == 200 and ";LAYER_CHANGE" in downloaded.text
    assert result["gcode_name"] == "Bracket.gcode"


def test_reports_a_missing_config_instead_of_slicing_without_it(client, fake, tmp_path, monkeypatch):
    monkeypatch.setenv(prusa.CONFIG_VARIABLE, str(tmp_path / "gone.ini"))
    assert "not a file" in client.get("/api/slicer/status").json()["config_problem"]
    assert client.post("/api/slicer/slice", json=sliced()).status_code == 409


@pytest.mark.parametrize(("name", "said"), [("huge", "All objects are outside of the print volume."), ("crash", "Loading of a model file failed.")])
def test_passes_on_why_prusaslicer_did_not_slice(client, fake, name, said):
    # It exits with 0 for the first, so only the missing file gives it away.
    response = client.post("/api/slicer/slice", json=sliced(name))
    assert response.status_code == 422
    assert response.json()["detail"] == f"PrusaSlicer did not slice it: {said}"


def test_opens_the_model_in_prusaslicer(client, fake):
    response = client.post("/api/slicer/open", json=model("Arm / left"))
    assert response.status_code == 204, response.text
    deadline = time.monotonic() + 5
    while not (fake.exists() and "stl" in fake.read_text()) and time.monotonic() < deadline:
        time.sleep(0.05)
    [opened] = json.loads(fake.read_text())
    assert Path(opened).name == "Arm - left.stl"
    assert Path(opened).read_bytes() == cube_stl()


@pytest.mark.parametrize("data", [b"solid text", cube_stl()[:-1], bytes(84)])
def test_takes_only_binary_stl(client, fake, data):
    response = client.post("/api/slicer/slice", json={**sliced(), **model(data=data)})
    assert response.status_code == 422


@pytest.mark.parametrize("settings", [{"post_process": "/bin/sh"}, {"layer_height_mm": "0.2\npost_process = x"}, {"nozzle_mm": 0}, {"infill_percent": 101}])
def test_takes_no_setting_it_does_not_know_and_no_text(client, fake, settings):
    assert client.post("/api/slicer/slice", json=sliced(**settings)).status_code == 422
    assert not fake.exists() or "--export-gcode" not in fake.read_text()


def test_answers_only_this_app_on_this_computer(app, client, fake):
    elsewhere = TestClient(app, base_url="http://127.0.0.1", client=("192.0.2.7", 50000), headers={"Origin": ORIGIN})
    renamed = TestClient(app, base_url="http://evil.example", client=("127.0.0.1", 50000))
    foreign = {"Origin": "http://evil.example"}
    for response in (
        elsewhere.post("/api/slicer/open", json=model()),
        renamed.post("/api/slicer/open", json=model()),
        client.post("/api/slicer/open", json=model(), headers=foreign),
        client.get("/api/slicer/status", headers=foreign),
    ):
        assert response.status_code == 403
    # A form or a plain fetch from another page needs no preflight, so only JSON is read.
    plain = client.post("/api/slicer/open", content=json.dumps(model()), headers={"Content-Type": "text/plain"})
    assert plain.status_code == 415
    assert not fake.exists()


def test_a_service_open_to_every_origin_still_opens_nothing_for_other_sites(tmp_path, fake):
    open_app = create_app(Settings(artifact_dir=tmp_path / "artifacts", cors_origins=("*",)))
    client = TestClient(open_app, base_url="http://127.0.0.1", client=("127.0.0.1", 50000))
    assert client.post("/api/slicer/open", json=model(), headers={"Origin": "http://evil.example"}).status_code == 403
    assert client.get("/api/slicer/status", headers={"Origin": "http://localhost:8080"}).status_code == 200


def test_serves_no_file_outside_a_run(client, fake):
    for path in ("/api/slicer/files/0/x.gcode", f"/api/slicer/files/{'0' * 32}/..%2F..%2Fargs.json", f"/api/slicer/files/{'0' * 32}/x.stl"):
        assert client.get(path).status_code == 404


@pytest.mark.skipif(REAL_PROGRAM is None, reason="PrusaSlicer is not installed")
def test_real_prusaslicer_slices_the_cube_with_these_settings(client, monkeypatch, tmp_path):
    monkeypatch.delenv(prusa.CONFIG_VARIABLE, raising=False)
    assert client.get("/api/slicer/status").json()["version"]
    result = client.post("/api/slicer/slice", json=sliced()).json()
    # 20 mm of 0.2 mm layers.
    assert result["layers"] == 100, result
    assert result["print_time"] and result["filament_mm"] > 0 and result["filament_g"] > 0
    solid = client.post("/api/slicer/slice", json=sliced(infill_percent=100, supports=True)).json()
    assert solid["filament_mm"] > result["filament_mm"], solid
    # A table on one leg needs support, which has heights of its own; the part still has 100 layers.
    table = client.post("/api/slicer/slice", json={**sliced(supports=True), **model(data=boxes((5, 5, 0, 10, 10, 15), (0, 0, 15, 20, 20, 20)))}).json()
    assert table["layers"] == 100, table
    refused = client.post("/api/slicer/slice", json=sliced(bed_mm=[10, 10, 10]))
    assert refused.status_code == 422 and "print volume" in refused.json()["detail"]
    own = tmp_path / "own.ini"
    own.write_text("bed_shape = 0x0,250x0,250x210,0x210\nmax_print_height = 220\nnozzle_diameter = 0.4\nbinary_gcode = 1\n")
    monkeypatch.setenv(prusa.CONFIG_VARIABLE, str(own))
    mine = client.post("/api/slicer/slice", json=sliced()).json()
    gcode = client.get(mine["gcode_url"]).text
    assert "; bed_shape = 0x0,250x0,250x210,0x210" in gcode and "; layer_height = 0.2" in gcode
