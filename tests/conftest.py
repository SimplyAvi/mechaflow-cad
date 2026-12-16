import os

import pytest


@pytest.hookimpl(trylast=True)
def pytest_runtest_logstart(nodeid, location):
    """In CI, end the line `pytest -v` starts with the test's name.

    GitHub drops a half-written line when it stops a step, which would lose the
    name of the very test that was running (docs/ci.md).
    """
    if os.environ.get("CI"):
        print(flush=True)
