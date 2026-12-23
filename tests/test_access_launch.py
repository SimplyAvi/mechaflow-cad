"""Starts the API as a person would, with `python -m mechaflow_api`, and checks the launch token."""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def launch(**env: str) -> subprocess.Popen[str]:
    clean = {k: v for k, v in os.environ.items() if not k.startswith("MECHAFLOW_")}
    return subprocess.Popen(
        [sys.executable, "-m", "mechaflow_api"],
        cwd=ROOT,
        env={**clean, "PYTHONPATH": str(ROOT / "backend"), **env},
        text=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )


def status(url: str, token: str | None = None) -> int:
    request = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"} if token else {})
    try:
        with urllib.request.urlopen(request, timeout=3) as response:  # noqa: S310 - loopback test URL
            return response.status
    except urllib.error.HTTPError as error:
        return error.code


def test_auto_prints_a_launch_token_the_api_then_requires(tmp_path: Path) -> None:
    port = free_port()
    process = launch(MECHAFLOW_API_PORT=str(port), MECHAFLOW_API_TOKEN="auto", MECHAFLOW_ARTIFACT_DIR=str(tmp_path))
    try:
        assert process.stderr is not None
        first_line = process.stderr.readline()
        assert first_line.startswith("MechaFlow API token for this launch")
        token = first_line.rsplit(" ", 1)[1].strip()
        base = f"http://127.0.0.1:{port}"
        deadline = time.time() + 15
        while time.time() < deadline:
            try:
                status(f"{base}/health")
                break
            except urllib.error.URLError:
                time.sleep(0.1)
        assert status(f"{base}/health") == 200
        assert status(f"{base}/api/projects") == 401
        assert status(f"{base}/api/projects", "wrong-token-wrong-token") == 401
        assert status(f"{base}/api/projects", token) == 200
    finally:
        process.terminate()
        process.wait(timeout=10)


def test_a_non_loopback_bind_without_a_token_does_not_start(tmp_path: Path) -> None:
    process = launch(MECHAFLOW_API_HOST="0.0.0.0", MECHAFLOW_API_PORT=str(free_port()), MECHAFLOW_ARTIFACT_DIR=str(tmp_path))
    _, error = process.communicate(timeout=30)
    assert process.returncode != 0
    assert "non-loopback" in error
