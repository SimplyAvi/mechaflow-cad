"""Access control and audit log for the MechaFlow CAD API.

Local single-user mode keeps the API open: with no token configured the
middleware lets every request through as the ``local`` actor and only records
the audit log. Setting ``MECHAFLOW_API_TOKEN`` (the launch token, role owner)
and/or ``MECHAFLOW_ROLE_TOKENS`` turns enforcement on. A bind that is not
loopback, or hosted mode (``MECHAFLOW_LOCAL_MODE=false``), refuses to start
without a token.
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import json
import secrets
from collections import deque
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock
from typing import Any, Iterable
from urllib.parse import parse_qs
from uuid import uuid4

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

ROLES = ("viewer", "editor", "reviewer", "owner", "admin", "service")
MIN_TOKEN_LENGTH = 16
LAUNCH_TOKEN_ROLE = "owner"
AUDIT_MEMORY_LIMIT = 5000

CATALOG_READ = "catalog.read"
PROJECT_READ = "project.read"
PROJECT_WRITE = "project.write"
JOB_RUN = "job.run"
AUDIT_READ = "audit.read"
AUDIT_READ_ALL = "audit.read.all"
PLATFORM_READ = "platform.read"
LOCAL_EXEC = "local.exec"

# The admin role runs the platform and reads the audit trail but holds no
# project permission, so an administrator cannot read design content.
ROLE_PERMISSIONS: dict[str, frozenset[str]] = {
    "viewer": frozenset({CATALOG_READ, PROJECT_READ}),
    "editor": frozenset({CATALOG_READ, PROJECT_READ, PROJECT_WRITE, JOB_RUN}),
    "reviewer": frozenset({CATALOG_READ, PROJECT_READ, AUDIT_READ}),
    "owner": frozenset(
        {CATALOG_READ, PROJECT_READ, PROJECT_WRITE, JOB_RUN, AUDIT_READ, AUDIT_READ_ALL, PLATFORM_READ, LOCAL_EXEC}
    ),
    "admin": frozenset({CATALOG_READ, PLATFORM_READ, AUDIT_READ, AUDIT_READ_ALL}),
    "service": frozenset({CATALOG_READ, PROJECT_READ, JOB_RUN}),
}

LOOPBACK_NAMES = {"localhost"}
SAMPLE_PROJECT_ID = "project-open-gripper-demo"

# Nobody holds this, so an unclassified route is refused whenever enforcement is on.
UNCLASSIFIED = "unclassified"


class AccessConfigError(ValueError):
    """The access settings are unsafe or malformed; the API must not start."""


@dataclass(frozen=True)
class Actor:
    role: str
    token_id: str | None


LOCAL_ACTOR = Actor(role="local", token_id=None)
ANONYMOUS_ACTOR = Actor(role="anonymous", token_id=None)


def is_loopback_host(host: str) -> bool:
    name = host.strip().strip("[]").lower()
    if name in LOOPBACK_NAMES:
        return True
    try:
        address = ipaddress.ip_address(name)
    except ValueError:
        return False
    return _unmapped(address).is_loopback


def _unmapped(address: ipaddress.IPv4Address | ipaddress.IPv6Address) -> ipaddress.IPv4Address | ipaddress.IPv6Address:
    return getattr(address, "ipv4_mapped", None) or address


def is_foreign_client(host: str | None) -> bool:
    """True for a client that is an IP address and not this computer; unknown clients (a socket file, a test client) pass."""
    if not host:
        return False
    try:
        address = ipaddress.ip_address(host.split("%")[0])
    except ValueError:
        return False
    return not _unmapped(address).is_loopback


def _fingerprint(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()[:8]


def generate_launch_token() -> str:
    return secrets.token_urlsafe(32)


def parse_role_tokens(raw: str | None) -> list[tuple[str, str]]:
    if raw is None or raw.strip() == "":
        return []
    pairs: list[tuple[str, str]] = []
    for item in raw.split(","):
        item = item.strip()
        if not item:
            continue
        role, separator, token = item.partition("=")
        if not separator:
            raise AccessConfigError("MECHAFLOW_ROLE_TOKENS entries must look like role=token")
        pairs.append((role.strip().lower(), token.strip()))
    return pairs


class AccessPolicy:
    def __init__(self, tokens: Iterable[tuple[str, str]]):
        self._tokens: list[tuple[str, Actor]] = []
        for role, token in tokens:
            if role not in ROLES:
                raise AccessConfigError(f"unknown role {role!r}; roles are {', '.join(ROLES)}")
            if len(token) < MIN_TOKEN_LENGTH:
                raise AccessConfigError(f"the {role} token must be at least {MIN_TOKEN_LENGTH} characters")
            self._tokens.append((token, Actor(role=role, token_id=_fingerprint(token))))
        if len({token for token, _ in self._tokens}) != len(self._tokens):
            raise AccessConfigError("each role needs its own token; two roles share one")

    @property
    def enforced(self) -> bool:
        return bool(self._tokens)

    def authenticate(self, presented: str | None) -> Actor | None:
        if not presented:
            return None
        found: Actor | None = None
        for token, actor in self._tokens:
            if hmac.compare_digest(token.encode(), presented.encode()):
                found = actor
        return found


def build_policy(settings: Any) -> AccessPolicy:
    tokens: list[tuple[str, str]] = []
    if settings.api_token:
        tokens.append((LAUNCH_TOKEN_ROLE, settings.api_token))
    tokens.extend(parse_role_tokens(settings.role_tokens))
    if settings.api_token == "auto":
        raise AccessConfigError(
            "MECHAFLOW_API_TOKEN=auto only works through mechaflow-api, which generates the token at launch; "
            "set a real token of 16 or more characters to use another way of starting the API"
        )
    policy = AccessPolicy(tokens)
    if not policy.enforced:
        if not is_loopback_host(settings.host):
            raise AccessConfigError(
                f"refusing to bind {settings.host!r}: a non-loopback address needs MECHAFLOW_API_TOKEN "
                "(use MECHAFLOW_API_TOKEN=auto with mechaflow-api to generate one for this launch)"
            )
        if not settings.local_mode:
            raise AccessConfigError("hosted mode (MECHAFLOW_LOCAL_MODE=false) needs MECHAFLOW_API_TOKEN")
    return policy


def required_permission(method: str, path: str, api_prefix: str) -> str | None:
    """Permission a request needs; None means public. Unknown routes get UNCLASSIFIED."""
    prefix = api_prefix.rstrip("/")
    if path in ("/health",):
        return None
    if path == "/status":
        return PLATFORM_READ
    if not (path == prefix or path.startswith(prefix + "/")):
        return UNCLASSIFIED
    parts = [p for p in path[len(prefix):].split("/") if p]
    read = method in ("GET", "HEAD")
    if not parts:
        return UNCLASSIFIED
    head = parts[0]
    if head in ("docs", "redoc", "openapi.json"):
        return CATALOG_READ
    # The seed catalog embeds the stored demo project, so it is project content.
    if head == "catalog" and parts[1:] == ["seed"]:
        return PROJECT_READ if read else UNCLASSIFIED
    if head in ("metadata", "concepts", "schemas", "catalog", "reference-designs", "materials", "task-requirements", "assemblies"):
        return CATALOG_READ if read else UNCLASSIFIED
    if head == "local-analysis":
        return CATALOG_READ if read else UNCLASSIFIED
    if head == "integrations":
        return PLATFORM_READ if read else UNCLASSIFIED
    if head == "audit":
        return AUDIT_READ_ALL if read and len(parts) == 1 else UNCLASSIFIED
    if head == "projects":
        if len(parts) == 2 and parts[1] == "sample":
            return PROJECT_READ if read else UNCLASSIFIED
        if len(parts) == 1:
            return PROJECT_READ if read else (PROJECT_WRITE if method == "POST" else UNCLASSIFIED)
        if parts[1] == "import-file" and len(parts) == 2:
            return PROJECT_WRITE if method == "POST" else UNCLASSIFIED
        if len(parts) == 2:
            return PROJECT_READ if read else (PROJECT_WRITE if method == "PUT" else UNCLASSIFIED)
        tail = parts[2:]
        if tail == ["audit"]:
            return AUDIT_READ if read else UNCLASSIFIED
        if read:
            return PROJECT_READ
        if method != "POST":
            return UNCLASSIFIED
        if tail == ["modifications"] or tail == ["material-substitutions", "apply"]:
            return PROJECT_WRITE
        if tail[0] == "analysis-jobs" and tail[1:] in (["pre-solver-runs"], ["solver-readiness-runs"]):
            return JOB_RUN
        if tail in (
            ["analysis-readiness", "previews"],
            ["material-substitutions", "preview"],
            ["wiring-review"],
            ["analysis-jobs", "recommendation"],
        ):
            return PROJECT_READ
        return UNCLASSIFIED
    if head == "analysis-jobs":
        if read:
            return PROJECT_READ
        if method == "POST" and (len(parts) == 1 or (len(parts) == 3 and parts[2] in ("run-local", "run-stub"))):
            return JOB_RUN
        return UNCLASSIFIED
    if head == "analysis-artifacts":
        return PROJECT_READ if read else UNCLASSIFIED
    if head == "solver":
        if parts[1:] == ["status"] and read:
            return CATALOG_READ
        if parts[1:] == ["runs"] and method == "POST":
            return JOB_RUN
        if len(parts) >= 3 and parts[1] == "runs":
            if read:
                return PROJECT_READ
            if method == "DELETE" and len(parts) == 3:
                return JOB_RUN
        return UNCLASSIFIED
    if head == "slicer":
        if parts[1:] == ["status"] and read:
            return CATALOG_READ
        if parts[1:] == ["slice"] and method == "POST":
            return JOB_RUN
        if parts[1:] == ["open"] and method == "POST":
            return LOCAL_EXEC
        if parts[1:2] == ["files"] and read:
            return PROJECT_READ
        return UNCLASSIFIED
    return UNCLASSIFIED


def project_id_from_path(path: str, api_prefix: str) -> str | None:
    prefix = api_prefix.rstrip("/")
    parts = [p for p in path[len(prefix):].split("/") if p] if path.startswith(prefix + "/") else []
    if len(parts) >= 2 and parts[0] == "projects" and parts[1] != "import-file":
        return SAMPLE_PROJECT_ID if parts[1] == "sample" else parts[1]
    return None


class AuditLog:
    """Append-only record of who changed or was refused what; never holds a token."""

    def __init__(self, file: Path | None):
        self._file = file
        self._entries: deque[dict[str, Any]] = deque(maxlen=AUDIT_MEMORY_LIMIT)
        self._lock = Lock()
        if file is not None and file.is_file():
            for line in file.read_text(encoding="utf-8").splitlines()[-AUDIT_MEMORY_LIMIT:]:
                try:
                    self._entries.append(json.loads(line))
                except json.JSONDecodeError:
                    continue

    def record(self, entry: dict[str, Any]) -> None:
        with self._lock:
            self._entries.append(entry)
            if self._file is not None:
                self._file.parent.mkdir(parents=True, exist_ok=True)
                with self._file.open("a", encoding="utf-8") as handle:
                    handle.write(json.dumps(entry, sort_keys=True) + "\n")

    def entries(self, project_id: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
        with self._lock:
            matching = [e for e in self._entries if project_id is None or e.get("project_id") == project_id]
        return list(reversed(matching[-limit:]))


def _is_solver_kept_file(method: str, path: str, api_prefix: str) -> bool:
    """Only a link to a solver run's kept file, which opens from an anchor and so cannot send a header."""
    prefix = api_prefix.rstrip("/") + "/solver/runs/"
    parts = path[len(prefix):].split("/") if path.startswith(prefix) else []
    return method == "GET" and len(parts) == 3 and parts[1] == "files" and all(parts)


def _query_value(scope: Scope, name: str) -> str | None:
    return (parse_qs(scope.get("query_string", b"").decode("latin-1")).get(name) or [None])[0]


def _bearer(scope: Scope, api_prefix: str) -> str | None:
    for name, value in scope["headers"]:
        if name == b"authorization":
            scheme, _, token = value.decode("latin-1").partition(" ")
            if scheme.lower() == "bearer":
                return token.strip()
    # A link to a kept solver file cannot carry a header, so only that route also takes ?access_token=.
    if _is_solver_kept_file(scope["method"], scope["path"], api_prefix):
        return _query_value(scope, "access_token")
    return None


async def _project_id_from_body(receive: Receive, path: str, api_prefix: str) -> tuple[str | None, Receive]:
    """Creating, importing or queueing a job names the project only in the body; read it and replay the body."""
    prefix = api_prefix.rstrip("/")
    wanted = {
        f"{prefix}/projects": ("id",),
        f"{prefix}/projects/import-file": ("project", "id"),
        f"{prefix}/analysis-jobs": ("project_id",),
    }.get(path)
    if wanted is None:
        return None, receive
    messages: list[Message] = []
    body = b""
    while True:
        message = await receive()
        messages.append(message)
        if message["type"] != "http.request":
            break
        body += message.get("body", b"")
        if not message.get("more_body", False):
            break
    found: Any = None
    try:
        found = json.loads(body)
        for key in wanted:
            found = found[key]
    except (ValueError, KeyError, TypeError, IndexError):
        found = None
    queue = iter(messages)

    async def replay() -> Message:
        return next(queue, {"type": "http.disconnect"})

    return (found if isinstance(found, str) else None), replay


class AccessMiddleware:
    def __init__(self, app: ASGIApp, policy: AccessPolicy, audit: AuditLog, api_prefix: str):
        self.app = app
        self.policy = policy
        self.audit = audit
        self.api_prefix = api_prefix

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            if scope["type"] == "websocket" and self.policy.enforced:
                await send({"type": "websocket.close", "code": 1008})
                return
            await self.app(scope, receive, send)
            return
        method, path = scope["method"], scope["path"]
        if method == "OPTIONS":
            await self.app(scope, receive, send)
            return
        permission = required_permission(method, path, self.api_prefix)
        actor = LOCAL_ACTOR
        denial: tuple[int, str] | None = None
        if not self.policy.enforced:
            # A bind beyond this computer (uvicorn --host 0.0.0.0) with no token must not serve the network.
            client = scope.get("client")
            if client and is_foreign_client(client[0]):
                actor, denial = ANONYMOUS_ACTOR, (403, "this API answers only this computer until MECHAFLOW_API_TOKEN is set")
        elif permission is not None:
            found = self.policy.authenticate(_bearer(scope, self.api_prefix))
            if found is None:
                actor, denial = ANONYMOUS_ACTOR, (401, "a valid API token is required")
            else:
                actor = found
                if permission not in ROLE_PERMISSIONS[found.role]:
                    denial = (403, "this role may not do that")
        project_id = project_id_from_path(path, self.api_prefix)
        if method == "POST" and path == f"{self.api_prefix.rstrip('/')}/projects/import-file":
            project_id = _query_value(scope, "project_id")
        if project_id is None and denial is None and method in ("POST", "PUT"):
            project_id, receive = await _project_id_from_body(receive, path, self.api_prefix)
        status = {"code": 0}

        async def send_recording(message: Message) -> None:
            if message["type"] == "http.response.start":
                status["code"] = message["status"]
            await send(message)

        try:
            if denial is not None:
                response = JSONResponse(
                    {"detail": denial[1]},
                    status_code=denial[0],
                    headers={"WWW-Authenticate": "Bearer"} if denial[0] == 401 else None,
                )
                await response(scope, receive, send_recording)
            else:
                await self.app(scope, receive, send_recording)
        finally:
            if denial is not None or method not in ("GET", "HEAD"):
                self.audit.record(
                    {
                        "id": uuid4().hex,
                        "at": datetime.now(timezone.utc).isoformat(),
                        "role": actor.role,
                        "token_id": actor.token_id,
                        "method": method,
                        "path": path,
                        "project_id": project_id,
                        "permission": permission,
                        "outcome": "denied" if denial is not None else "allowed",
                        "status": status["code"] or 500,
                    }
                )
