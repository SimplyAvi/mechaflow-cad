"""HTTP routes of the slicer hand-off. They start a program on this computer, so they
answer only this computer, and only pages the service was told to trust."""

from __future__ import annotations

import base64
import binascii
import os
import re
import shutil
import struct
import sys
import uuid
from collections.abc import Sequence
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse

from . import prusa
from .models import Model, SliceRequest, SliceResult, SlicerStatus

LOOPBACK = {"127.0.0.1", "localhost", "::1"}
# Runs kept for their files; older ones are removed.
KEPT = 10


def model_bytes(model: Model) -> bytes:
    """The request's binary STL, or a refusal. STL holds triangles and nothing else."""

    try:
        data = base64.b64decode(model.stl_base64, validate=True)
    except (binascii.Error, ValueError) as error:
        raise HTTPException(status_code=422, detail="The model is not valid base64.") from error
    count = struct.unpack_from("<I", data, 80)[0] if len(data) >= 84 else 0
    if not count or len(data) != 84 + 50 * count:
        raise HTTPException(status_code=422, detail="The model is not a binary STL file.")
    return data


def file_stem(name: str) -> str:
    return re.sub(r"[^\w .-]+", "-", name).strip(" .-")[:80] or "part"


def slicer_router(api_prefix: str, artifact_root: Path, host: str, origins: Sequence[str]) -> APIRouter:
    base = f"{api_prefix.rstrip('/')}/slicer"
    root = artifact_root.resolve() / "slicer"

    def trusted(origin: str) -> bool:
        # A service open to every origin still starts programs only for pages on this computer.
        return origin in origins or (tuple(origins) == ("*",) and urlsplit(origin).hostname in LOOPBACK)

    def local_caller(request: Request) -> None:
        client = request.client.host if request.client else ""
        origin = request.headers.get("origin")
        # A page under another name resolving to this computer is refused too.
        addressed = request.url.hostname
        if client not in LOOPBACK or addressed not in LOOPBACK | {host} or (origin and not trusted(origin)):
            raise HTTPException(status_code=403, detail="The slicer is offered only to this app on this computer.")
        if request.method == "POST" and request.headers.get("content-type", "").split(";")[0].strip() != "application/json":
            raise HTTPException(status_code=415, detail="Send JSON.")

    router = APIRouter(prefix=base, tags=["slicer"], dependencies=[Depends(local_caller)])

    def new_run() -> Path:
        root.mkdir(parents=True, exist_ok=True)
        for old in sorted(root.iterdir(), key=lambda path: path.stat().st_mtime, reverse=True)[KEPT - 1:]:
            shutil.rmtree(old, ignore_errors=True)
        folder = root / uuid.uuid4().hex
        folder.mkdir()
        return folder

    def installed() -> Path:
        program = prusa.find_program()
        if program is None:
            raise HTTPException(status_code=503, detail=f"PrusaSlicer is not installed here. {prusa.INSTALL}")
        return program

    @router.get("/status", response_model=SlicerStatus)
    def status() -> SlicerStatus:
        program = prusa.find_program()
        config, problem = prusa.user_config()
        return SlicerStatus(
            name=prusa.NAME,
            available=program is not None,
            version=prusa.version_of(program) if program else None,
            path=str(program) if program else None,
            install=prusa.INSTALL,
            config=config.name if config else None,
            config_problem=problem,
        )

    @router.post("/slice", response_model=SliceResult)
    def slice_part(request: SliceRequest) -> SliceResult:
        program = installed()
        data = model_bytes(request)
        own, problem = prusa.user_config()
        if problem:
            raise HTTPException(status_code=409, detail=problem)
        folder = new_run()
        model = folder / f"{file_stem(request.name)}.stl"
        model.write_bytes(data)
        ini = prusa.configuration(request.settings, own_printer=own is not None)
        try:
            gcode, sliced = prusa.slice_model(program, model, ini, own, folder)
        except prusa.SlicerError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
        return SliceResult(
            slicer=prusa.NAME,
            version=prusa.version_of(program),
            print_time=sliced.print_time,
            filament_mm=sliced.filament_mm,
            filament_cm3=sliced.filament_cm3,
            filament_g=sliced.filament_g,
            layers=sliced.layers,
            settings=ini.settings,
            config=own.name if own else None,
            # Without the user's printer in it, the file starts and heats as no printer expects.
            gcode_url=f"{base}/files/{folder.name}/{gcode.name}" if own else None,
            gcode_name=gcode.name if own else None,
        )

    @router.post("/open", status_code=204)
    def open_part(request: Model) -> None:
        program = installed()
        if sys.platform.startswith("linux") and not (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")):
            raise HTTPException(status_code=409, detail="The service has no display to open a window on.")
        data = model_bytes(request)
        model = new_run() / f"{file_stem(request.name)}.stl"
        model.write_bytes(data)
        try:
            prusa.open_model(program, model)
        except prusa.SlicerError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error

    @router.get("/files/{run_id}/{name}")
    def file(run_id: str, name: str) -> FileResponse:
        path = (root / run_id / name).resolve()
        if not re.fullmatch(r"[0-9a-f]{32}", run_id) or path.parent != root / run_id or path.suffix != ".gcode" or not path.is_file():
            raise HTTPException(status_code=404, detail="That file is not kept any more.")
        return FileResponse(path, media_type="text/plain", filename=path.name)

    return router
