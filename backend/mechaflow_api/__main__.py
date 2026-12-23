"""Command-line entry point for running the local API server."""

from __future__ import annotations

import os
import sys

import uvicorn

from .access import generate_launch_token
from .settings import get_settings


def main() -> None:
    if os.getenv("MECHAFLOW_API_TOKEN") == "auto":
        # Exported before uvicorn imports the app, so the app reads the same token.
        token = generate_launch_token()
        os.environ["MECHAFLOW_API_TOKEN"] = token
        print(f"MechaFlow API token for this launch (role owner): {token}", file=sys.stderr, flush=True)
    settings = get_settings()
    uvicorn.run(
        "mechaflow_api.main:app",
        host=settings.host,
        port=settings.port,
        reload=False,
        log_level="info",
    )


if __name__ == "__main__":
    main()
