"""Build commands inside a read-only, network-isolated bubblewrap namespace."""
from __future__ import annotations

import os
import shutil
import tempfile


_SYSTEM_BINDS = ("/usr", "/bin", "/lib", "/lib64", "/sbin")
MAX_SANDBOX_TMP_BYTES = 64 * 1024 * 1024
MAX_SANDBOX_FILE_BYTES = 16 * 1024 * 1024
MAX_SANDBOX_PROCESSES = 64
MAX_SANDBOX_OPEN_FILES = 256
MAX_SANDBOX_CPU_SECONDS = 60
MAX_TASK_SANDBOX_INPUT_BYTES = 32 * 1024 * 1024
MAX_TASK_SANDBOX_FILES = 100

_CREDENTIAL_NAMES = frozenset({
    ".aws", ".config", ".git", ".gnupg", ".netrc", ".npmrc", ".pypirc", ".ssh",
    "credentials", "id_ed25519", "id_rsa",
})


def is_credential_like_path(path: str) -> bool:
    parts = path.replace("\\", "/").lower().split("/")
    basename = parts[-1]
    return (
        any(part in _CREDENTIAL_NAMES for part in parts)
        or basename.startswith(".env")
        or "secret" in basename
        or "credential" in basename
        or basename.endswith((".pem", ".key", ".p12", ".pfx"))
    )


def materialize_task_sandbox(scope: Any) -> tempfile.TemporaryDirectory:
    """Copy only declared Task files into an isolated, disposable workspace."""
    root = os.path.realpath(os.path.abspath(scope.project_root))
    workspace = tempfile.TemporaryDirectory(prefix="agent-task-sandbox-")
    paths = sorted(scope.read_paths | scope.write_paths)
    if not paths or len(paths) > MAX_TASK_SANDBOX_FILES:
        workspace.cleanup()
        raise ValueError("Sandboxed Task Bash requires 1-100 declared files")
    total_bytes = 0
    try:
        for path in paths:
            canonical = os.path.realpath(os.path.abspath(path))
            try:
                if os.path.commonpath((root, canonical)) != root:
                    raise ValueError("Task sandbox path is outside the project")
            except ValueError as error:
                if str(error) == "Task sandbox path is outside the project":
                    raise
                raise ValueError("Task sandbox path is outside the project") from error
            relative = os.path.relpath(canonical, root)
            if is_credential_like_path(relative):
                raise ValueError("Credential-like files cannot enter a Task sandbox")
            source = scope.execution_path("Read", canonical)
            destination = os.path.join(workspace.name, relative)
            os.makedirs(os.path.dirname(destination), exist_ok=True)
            if not os.path.exists(source):
                if canonical not in scope.write_paths:
                    raise ValueError("Declared Task read file is missing")
                continue
            if not os.path.isfile(source) or os.path.islink(source):
                raise ValueError("Task sandbox inputs must be regular files")
            total_bytes += os.path.getsize(source)
            if total_bytes > MAX_TASK_SANDBOX_INPUT_BYTES:
                raise ValueError("Task sandbox inputs exceed the 32 MiB limit")
            shutil.copyfile(source, destination)
        return workspace
    except Exception:
        workspace.cleanup()
        raise


def build_readonly_sandbox_command(workspace_root: str, command: str) -> list[str]:
    return _build_sandbox_command(workspace_root, command, writable_workspace=False)


def build_task_sandbox_command(workspace_root: str, command: str) -> list[str]:
    """Run a worker shell in a writable disposable snapshot with no network."""
    return _build_sandbox_command(workspace_root, command, writable_workspace=True)


def _build_sandbox_command(
    workspace_root: str,
    command: str,
    *,
    writable_workspace: bool,
) -> list[str]:
    bwrap = shutil.which("bwrap")
    prlimit = shutil.which("prlimit")
    if bwrap is None or prlimit is None:
        raise RuntimeError(
            "Sandboxed commands require bubblewrap and prlimit."
        )
    if not isinstance(command, str) or not command.strip():
        raise ValueError("Sandbox command must not be empty")

    workspace = os.path.realpath(os.path.abspath(workspace_root))
    if not os.path.isdir(workspace):
        raise ValueError("Sandbox workspace must be an existing directory")

    args = [
        bwrap,
        "--unshare-all",
        "--die-with-parent",
        "--new-session",
        "--cap-drop",
        "ALL",
    ]
    for path in _SYSTEM_BINDS:
        if os.path.exists(path):
            args.extend(("--ro-bind", path, path))
    workspace_bind = "--bind" if writable_workspace else "--ro-bind"
    args.extend((
        "--proc", "/proc",
        "--dev", "/dev",
        "--size", str(MAX_SANDBOX_TMP_BYTES),
        "--tmpfs", "/tmp",
        "--dir", "/workspace",
        workspace_bind, workspace, "/workspace",
        "--chdir", "/workspace",
        "--clearenv",
        "--setenv", "PATH", "/usr/bin:/bin",
        "--setenv", "HOME", "/tmp",
        "--setenv", "WORKFLOW_ROOT", "/workspace",
        "--", prlimit,
        f"--nproc={MAX_SANDBOX_PROCESSES}:{MAX_SANDBOX_PROCESSES}",
        f"--nofile={MAX_SANDBOX_OPEN_FILES}:{MAX_SANDBOX_OPEN_FILES}",
        f"--fsize={MAX_SANDBOX_FILE_BYTES}:{MAX_SANDBOX_FILE_BYTES}",
        f"--cpu={MAX_SANDBOX_CPU_SECONDS}:{MAX_SANDBOX_CPU_SECONDS}",
        "--", "/bin/sh", "-c", command,
    ))
    return args


__all__ = [
    "build_readonly_sandbox_command", "build_task_sandbox_command",
    "is_credential_like_path", "materialize_task_sandbox",
]