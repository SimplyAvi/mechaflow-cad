#!/usr/bin/env python3
"""Run the backend and lightweight frontend together for local development."""

from __future__ import annotations

import functools
import http.server
import json
import os
import signal
import socket
import socketserver
import subprocess
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FRONTEND_DIR = ROOT / "frontend"


def find_free_port(host: str, excluded_ports: set[int] | None = None) -> int:
    excluded_ports = excluded_ports or set()
    while True:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.bind((host, 0))
            port = int(sock.getsockname()[1])
        if port not in excluded_ports:
            return port


def configured_env_port(name: str) -> int | None:
    raw = os.environ.get(name)
    if not raw:
        return None
    value = int(raw)
    if value < 1 or value > 65535:
        raise ValueError(f"{name} must be between 1 and 65535 for the dev runner")
    return value


class LocalHTTPServer(http.server.ThreadingHTTPServer):
    """Skip HTTPServer's reverse DNS lookup, which can stall startup for half a minute."""

    def server_bind(self) -> None:
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


class RuntimeConfigHandler(http.server.SimpleHTTPRequestHandler):
    api_base_url: str = ""

    def do_GET(self) -> None:  # noqa: N802 - inherited API name
        if self.path == "/runtime-config.js":
            payload = {
                "apiBaseUrl": self.api_base_url,
                "catalogApiUrl": f"{self.api_base_url}/api/catalog/reference-designs",
                "tasksApiUrl": f"{self.api_base_url}/api/catalog/tasks",
            }
            body = f"window.MECHA_FLOW_CONFIG = {json.dumps(payload)};\n".encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()


def main() -> int:
    api_host = os.environ.get("MECHAFLOW_API_HOST", "127.0.0.1")
    frontend_host = os.environ.get("MECHAFLOW_FRONTEND_HOST", "127.0.0.1")
    configured_api_port = configured_env_port("MECHAFLOW_API_PORT")
    configured_frontend_port = configured_env_port("MECHAFLOW_FRONTEND_PORT")
    if configured_api_port is not None and configured_api_port == configured_frontend_port:
        raise ValueError("MECHAFLOW_API_PORT and MECHAFLOW_FRONTEND_PORT must be different")
    api_port = configured_api_port or find_free_port(
        api_host,
        {configured_frontend_port} if configured_frontend_port is not None else set(),
    )
    frontend_port = configured_frontend_port or find_free_port(frontend_host, {api_port})
    api_base_url = f"http://{api_host}:{api_port}"
    frontend_origin = f"http://{frontend_host}:{frontend_port}"

    env = os.environ.copy()
    env["MECHAFLOW_API_HOST"] = api_host
    env["MECHAFLOW_API_PORT"] = str(api_port)
    env.setdefault("MECHAFLOW_CORS_ORIGINS", frontend_origin)
    pythonpath = str(ROOT / "backend")
    env["PYTHONPATH"] = f"{pythonpath}{os.pathsep}{env['PYTHONPATH']}" if env.get("PYTHONPATH") else pythonpath

    RuntimeConfigHandler.api_base_url = api_base_url
    handler = functools.partial(RuntimeConfigHandler, directory=str(FRONTEND_DIR))
    frontend = LocalHTTPServer((frontend_host, frontend_port), handler)
    frontend_thread = threading.Thread(target=frontend.serve_forever, daemon=True)
    backend: subprocess.Popen[bytes] | None = None

    try:
        backend = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "mechaflow_api.main:app", "--host", api_host, "--port", str(api_port)],
            cwd=ROOT,
            env=env,
        )
        frontend_thread.start()

        print(f"MechaFlow API:      {api_base_url}/api/docs")
        print(f"MechaFlow frontend: {frontend_origin}")
        print("Set MECHAFLOW_API_PORT and MECHAFLOW_FRONTEND_PORT to choose explicit ports.")

        def shutdown(signum: int, _frame: object) -> None:
            print(f"\nStopping dev servers after signal {signum}...")
            frontend.shutdown()
            backend.terminate()

        signal.signal(signal.SIGINT, shutdown)
        signal.signal(signal.SIGTERM, shutdown)
        return backend.wait()
    finally:
        if frontend_thread.is_alive():
            frontend.shutdown()
        frontend.server_close()
        if backend is not None and backend.poll() is None:
            backend.terminate()
            try:
                backend.wait(timeout=5)
            except subprocess.TimeoutExpired:
                backend.kill()
                backend.wait(timeout=5)


if __name__ == "__main__":
    raise SystemExit(main())
