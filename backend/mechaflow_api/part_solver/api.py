"""HTTP routes of the part solver."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from .jobs import QueueFull, SolveJobs
from .models import Run, SolveRequest, SolverStatus
from .process import SolveError
from .solve import material_for, require_tools
from .tools import solver_status


def solver_router(api_prefix: str, artifact_root: Path) -> tuple[APIRouter, SolveJobs]:
    base = f"{api_prefix.rstrip('/')}/solver"
    router = APIRouter(prefix=base, tags=["solver"])
    jobs = SolveJobs(artifact_root, f"{base}/runs")

    def found(run: Run | None) -> Run:
        if run is None:
            raise HTTPException(status_code=404, detail="That solve is not known here. The solver service may have restarted.")
        return run

    @router.get("/status", response_model=SolverStatus)
    def status() -> SolverStatus:
        return solver_status()

    @router.post("/runs", response_model=Run, status_code=202)
    def start(request: SolveRequest) -> Run:
        # Refuse here what could never run, rather than queueing it to fail.
        try:
            require_tools()
        except SolveError as error:
            raise HTTPException(status_code=503, detail=f"{error.message}\n{error.detail}") from error
        try:
            material_for(request.material_id, request.printing)
        except SolveError as error:
            raise HTTPException(status_code=422, detail=error.message) from error
        try:
            return jobs.start(request)
        except QueueFull as error:
            raise HTTPException(status_code=429, detail="Too many solves are waiting. Cancel one or let it finish.") from error

    @router.get("/runs/{run_id}", response_model=Run)
    def get(run_id: str) -> Run:
        return found(jobs.get(run_id))

    @router.delete("/runs/{run_id}", response_model=Run)
    def cancel(run_id: str) -> Run:
        return found(jobs.cancel(run_id))

    @router.get("/runs/{run_id}/files/{name}")
    def file(run_id: str, name: str) -> FileResponse:
        path = jobs.file(run_id, name)
        if path is None:
            raise HTTPException(status_code=404, detail="That file is not kept any more.")
        return FileResponse(path, media_type="text/plain", filename=name)

    return router, jobs
