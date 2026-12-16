"""Solves run one at a time in the background, so a request can watch and cancel one."""

from __future__ import annotations

import shutil
import tempfile
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from threading import Event, Lock
from uuid import uuid4

from ..solver_execution import ARTIFACT_STORE_LOCK, prepare_artifact_root
from .models import ResultFile, Run, RunError, SolveRequest, SolveResult
from .process import Cancelled, SolveError
from .solve import solve

MAX_WAITING = 4
MAX_REMEMBERED = 20
KEPT_FILES = ("study.inp", "part.brep", "gmsh.log", "ccx.log", "study.dat")
_ACTIVE = ("queued", "running")


class QueueFull(Exception):
    pass


@dataclass
class _Job:
    id: str
    request: SolveRequest | None
    created: float = field(default_factory=time.monotonic)
    finished: float | None = None
    state: str = "queued"
    stage: str = "queued"
    error: RunError | None = None
    result: SolveResult | None = None
    cancel: Event = field(default_factory=Event)

    def view(self) -> Run:
        return Run(
            id=self.id, state=self.state, stage=self.stage, error=self.error, result=self.result,
            elapsed_s=round((self.finished or time.monotonic()) - self.created, 2),
        )


class SolveJobs:
    def __init__(self, artifact_root: Path, url_prefix: str) -> None:
        self.artifact_root = artifact_root
        self.url_prefix = url_prefix
        self._jobs: OrderedDict[str, _Job] = OrderedDict()
        self._lock = Lock()
        self._worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="part-solver")

    def start(self, request: SolveRequest) -> Run:
        with self._lock:
            if sum(job.state in _ACTIVE for job in self._jobs.values()) >= MAX_WAITING:
                raise QueueFull
            job = _Job(id=f"solve-{uuid4().hex}", request=request)
            self._jobs[job.id] = job
            for old in [key for key, item in self._jobs.items() if item.state not in _ACTIVE][:-MAX_REMEMBERED]:
                del self._jobs[old]
        self._worker.submit(self._run, job)
        return job.view()

    def get(self, run_id: str) -> Run | None:
        with self._lock:
            job = self._jobs.get(run_id)
            return job.view() if job else None

    def cancel(self, run_id: str) -> Run | None:
        with self._lock:
            job = self._jobs.get(run_id)
            if job is None:
                return None
            if job.state in _ACTIVE:
                job.cancel.set()
                self._finish(job, "cancelled")
            return job.view()

    def file(self, run_id: str, name: str) -> Path | None:
        """A kept input or log of a finished run."""
        if name not in KEPT_FILES or self.get(run_id) is None:
            return None
        path = self.artifact_root.resolve() / run_id / name
        return path if path.is_file() else None

    def close(self) -> None:
        with self._lock:
            for job in self._jobs.values():
                job.cancel.set()
        self._worker.shutdown(wait=False, cancel_futures=True)

    def _finish(self, job: _Job, state: str, result: SolveResult | None = None, error: RunError | None = None) -> None:
        """Held under the lock."""
        job.state, job.result, job.error = state, result, error
        job.finished = time.monotonic()
        job.request = None

    def _stage(self, job: _Job, stage: str) -> None:
        with self._lock:
            if job.state in _ACTIVE:
                job.state, job.stage = "running", stage

    def _run(self, job: _Job) -> None:
        with self._lock:
            request = job.request
        if request is None or job.cancel.is_set():
            return
        workdir = Path(tempfile.mkdtemp(prefix="mechaflow-solve-"))
        try:
            outcome: tuple[str, SolveResult | None, RunError | None]
            try:
                result = solve(request, workdir, job.cancel, lambda stage: self._stage(job, stage))
                outcome = ("succeeded", result, None)
            except Cancelled:
                return
            except SolveError as error:
                outcome = ("failed", None, RunError(message=error.message, detail=error.detail))
            except Exception as error:  # the page must hear of it, or it waits forever
                outcome = ("failed", None, RunError(message="The solve stopped unexpectedly.", detail=f"{type(error).__name__}: {error}"))
            files = self._keep(job.id, workdir)
            if outcome[1] is not None:
                outcome[1].files = files
            with self._lock:
                if job.state in _ACTIVE:
                    self._finish(job, *outcome)
        finally:
            shutil.rmtree(workdir, ignore_errors=True)

    def _keep(self, run_id: str, workdir: Path) -> list[ResultFile]:
        """Copy the inputs and logs into the artifact store, under its retention rules."""
        present = [name for name in KEPT_FILES if (workdir / name).is_file()]
        try:
            with ARTIFACT_STORE_LOCK:
                prepare_artifact_root(self.artifact_root, reserved_bundles=1)
                destination = self.artifact_root.resolve() / run_id
                destination.mkdir()
                for name in present:
                    shutil.copy2(workdir / name, destination / name)
        except OSError:
            return []
        return [ResultFile(name=name, url=f"{self.url_prefix}/{run_id}/files/{name}") for name in present]
