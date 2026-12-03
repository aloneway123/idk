"""Isolated MCP 2.x worker for the current stateless protocol generation."""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
import sys
from contextlib import AsyncExitStack
from typing import Any
from urllib.parse import urlsplit


MAX_MESSAGE_BYTES = 2_000_000
MAX_RESULT_BYTES = 1_500_000


class KeyringTokenStorage:
    service_name = "schema-manager-mcp"

    def __init__(self, account: str) -> None:
        self.account = account
        self.lock = asyncio.Lock()

    @staticmethod
    def _keyring():
        import keyring

        if keyring.get_keyring().priority <= 0:
            raise RuntimeError("An operating-system credential store is required for MCP OAuth")
        return keyring

    def _read(self) -> dict[str, Any]:
        value = self._keyring().get_password(self.service_name, self.account)
        if value is None:
            return {}
        parsed = json.loads(value)
        if not isinstance(parsed, dict):
            raise RuntimeError("Stored MCP OAuth credentials are invalid")
        return parsed

    def _write(self, value: dict[str, Any]) -> None:
        self._keyring().set_password(
            self.service_name,
            self.account,
            json.dumps(value, separators=(",", ":")),
        )

    async def _get_model(self, key: str, model_type: type):
        async with self.lock:
            value = await asyncio.to_thread(self._read)
        model = value.get(key)
        return model_type.model_validate(model) if model is not None else None

    async def _set_model(self, key: str, model: Any) -> None:
        async with self.lock:
            value = await asyncio.to_thread(self._read)
            value[key] = model.model_dump(mode="json", exclude_none=True)
            await asyncio.to_thread(self._write, value)

    async def get_tokens(self):
        from mcp.shared.auth import OAuthToken

        return await self._get_model("tokens", OAuthToken)

    async def set_tokens(self, tokens) -> None:
        await self._set_model("tokens", tokens)

    async def get_client_info(self):
        from mcp.shared.auth import OAuthClientInformationFull

        return await self._get_model("client_info", OAuthClientInformationFull)

    async def set_client_info(self, client_info) -> None:
        await self._set_model("client_info", client_info)


def _oauth_account(server_name: str, url: str, config: dict[str, Any]) -> str:
    identity = url
    client_id = config.get("client_id")
    metadata_url = config.get("client_metadata_url")
    issuer = config.get("issuer")
    if client_id:
        identity += f"\0client_id:{client_id}\0issuer:{issuer}"
    elif metadata_url:
        identity += f"\0client_metadata_url:{metadata_url}"
    key = hashlib.sha256(identity.encode("utf-8")).hexdigest()[:24]
    return f"{server_name}:{key}"


def _jsonable(value: Any) -> Any:
    dump = getattr(value, "model_dump", None)
    if callable(dump):
        value = dump(mode="json", by_alias=True, exclude_none=True)
    if isinstance(value, dict):
        return {str(key): _jsonable(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_jsonable(item) for item in value]
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    return str(value)


def _validate_http_endpoint(value: Any) -> str:
    if not isinstance(value, str) or any(char.isspace() for char in value):
        raise ValueError("Modern MCP endpoint is invalid")
    parsed = urlsplit(value)
    if (
        parsed.scheme not in {"https", "http"}
        or not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError("Modern MCP endpoint must be HTTPS without credentials or query data")
    hostname = parsed.hostname.casefold()
    if parsed.scheme == "http" and hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise ValueError("HTTP is allowed only for a loopback modern MCP endpoint")
    return value


class ModernConnection:
    def __init__(self) -> None:
        self.stack: AsyncExitStack | None = None
        self.session: Any = None
        self.discovery: Any = None
        self.notifications: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=128)
        self.event_sink: Any = None
        self.authorization_future: asyncio.Future | None = None
        self.subscriptions_active = False
        self.subscription_ready = asyncio.Event()
        self.subscription_task: asyncio.Task | None = None
        self.subscription_error_type: str | None = None
        self.stage = "transport"

    async def open(self, config: dict[str, Any]) -> dict[str, Any]:
        from mcp import ClientSession, StdioServerParameters, types
        from mcp.client.stdio import stdio_client
        from mcp.client.streamable_http import streamable_http_client

        transport = config.get("transport", "stdio")
        stack = AsyncExitStack()
        await stack.__aenter__()
        self.stack = stack

        async def message_handler(message: Any) -> None:
            root = getattr(message, "root", message)
            method = getattr(root, "method", None)
            if method == "notifications/subscriptions/acknowledged":
                self.subscription_ready.set()
                return
            if isinstance(method, str) and method in {
                "notifications/tools/list_changed",
                "notifications/resources/list_changed",
                "notifications/prompts/list_changed",
                "notifications/tasks/status",
            }:
                try:
                    await self.event_sink({"event": _jsonable(root)})
                except Exception:
                    return

        if transport == "stdio":
            command = config.get("command")
            args = config.get("args", [])
            if not isinstance(command, str) or not command.strip():
                raise ValueError("Modern stdio server command is required")
            if not isinstance(args, list) or not all(isinstance(item, str) for item in args):
                raise ValueError("Modern stdio server args must be strings")
            env = config.get("resolved_env", {})
            if not isinstance(env, dict) or not all(
                isinstance(key, str) and isinstance(value, str)
                for key, value in env.items()
            ):
                raise ValueError("Modern stdio environment must contain strings")
            cwd = config.get("cwd")
            if cwd is not None and (
                not isinstance(cwd, str) or not os.path.isabs(cwd) or not os.path.isdir(cwd)
            ):
                raise ValueError("Modern stdio cwd must be an existing absolute directory")
            read_stream, write_stream = await stack.enter_async_context(stdio_client(
                StdioServerParameters(command=command, args=args, env=env, cwd=cwd),
            ))
        elif transport == "streamable_http":
            import httpx2
            from mcp.client.auth import OAuthClientProvider
            from mcp.shared.auth import (
                AuthorizationCodeResult,
                OAuthClientInformationFull,
                OAuthClientMetadata,
            )

            endpoint = _validate_http_endpoint(config.get("url"))
            headers = config.get("resolved_http_headers", {})
            if not isinstance(headers, dict) or not all(
                isinstance(key, str) and isinstance(value, str)
                for key, value in headers.items()
            ):
                raise ValueError("Modern MCP HTTP headers must contain strings")
            oauth_config = config.get("oauth", False)
            auth_provider = None
            if oauth_config is not False:
                if not isinstance(oauth_config, dict):
                    raise ValueError("Modern OAuth config must be an object or false")
                redirect_uri = config.get("oauth_redirect_uri")
                server_name = config.get("server_name")
                if not isinstance(redirect_uri, str) or not isinstance(server_name, str):
                    raise ValueError("Modern OAuth needs a host redirect and configured server ID")
                client_metadata_url = oauth_config.get("client_metadata_url")
                if client_metadata_url is not None and (
                    not isinstance(client_metadata_url, str)
                    or not client_metadata_url.startswith("https://")
                ):
                    raise ValueError("Modern client metadata URL must use HTTPS")
                auth_method = oauth_config.get("token_endpoint_auth_method", "none")
                storage = KeyringTokenStorage(
                    _oauth_account(server_name, endpoint, oauth_config),
                )
                await storage.get_tokens()
                client_id = oauth_config.get("client_id")
                if client_id:
                    issuer = oauth_config.get("issuer")
                    if not isinstance(issuer, str) or not issuer.startswith("https://"):
                        raise ValueError("Modern pre-registered OAuth client needs an HTTPS issuer")
                    secret_env = oauth_config.get("client_secret_env")
                    client_secret = os.environ.get(secret_env) if secret_env else None
                    if auth_method != "none" and not client_secret:
                        raise ValueError("Modern OAuth client secret environment variable is unset")
                    await storage.set_client_info(OAuthClientInformationFull(
                        client_id=client_id,
                        client_secret=client_secret,
                        redirect_uris=[redirect_uri],
                        grant_types=["authorization_code", "refresh_token"],
                        response_types=["code"],
                        token_endpoint_auth_method=auth_method,
                        issuer=issuer,
                        application_type="native",
                    ))
                metadata = OAuthClientMetadata(
                    client_name="Schema Manager",
                    redirect_uris=[redirect_uri],
                    grant_types=["authorization_code", "refresh_token"],
                    response_types=["code"],
                    token_endpoint_auth_method=auth_method,
                    application_type="native",
                )

                async def redirect_handler(authorization_url: str) -> None:
                    self.authorization_future = asyncio.get_running_loop().create_future()
                    await self.event_sink({
                        "event_type": "oauth_redirect",
                        "authorization_url": authorization_url,
                    })

                async def callback_handler():
                    if self.authorization_future is None:
                        raise RuntimeError("Modern OAuth callback was not initialized")
                    return await asyncio.wait_for(self.authorization_future, timeout=300)

                auth_provider = OAuthClientProvider(
                    server_url=endpoint,
                    client_metadata=metadata,
                    storage=storage,
                    redirect_handler=redirect_handler,
                    callback_handler=callback_handler,
                    client_metadata_url=client_metadata_url,
                )
            client = httpx2.AsyncClient(
                auth=auth_provider,
                headers=headers,
                follow_redirects=False,
            )
            await stack.enter_async_context(client)
            read_stream, write_stream, _session_id = await stack.enter_async_context(
                streamable_http_client(endpoint, http_client=client),
            )
        else:
            raise ValueError("Unsupported modern MCP transport")

        from fastmcp_tasks.client import TasksClientExtension

        tasks_extension = TasksClientExtension()
        self.session = await stack.enter_async_context(ClientSession(
            read_stream,
            write_stream,
            message_handler=message_handler,
            extensions={tasks_extension.identifier: tasks_extension.settings()},
            result_claims={tasks_extension.identifier: tasks_extension.claims()},
        ))
        self.stage = "server/discover"
        self.discovery = await self.session.discover()
        if self.discovery.result_type != "complete":
            raise RuntimeError("MCP discovery requires additional input")
        self.stage = "tools/list"
        listed = await self.session.list_tools()
        capabilities = self.discovery.capabilities
        subscription_filter = types.SubscriptionFilter(
            tools_list_changed=getattr(
                getattr(capabilities, "tools", None), "list_changed", False,
            ) is True,
            resources_list_changed=getattr(
                getattr(capabilities, "resources", None), "list_changed", False,
            ) is True,
            prompts_list_changed=getattr(
                getattr(capabilities, "prompts", None), "list_changed", False,
            ) is True,
        )
        if any(subscription_filter.model_dump(exclude_none=True).values()):
            self.stage = "subscriptions/listen"
            async def listen_for_changes() -> None:
                try:
                    result = await self.session.send_request(
                        types.SubscriptionsListenRequest(
                            params=types.SubscriptionsListenRequestParams(
                                notifications=subscription_filter,
                            ),
                        ),
                        types.SubscriptionsListenResult,
                    )
                    if result.result_type == "complete":
                        self.subscriptions_active = False
                except asyncio.CancelledError:
                    raise
                except Exception as error:
                    self.subscription_error_type = type(error).__name__

            self.subscription_task = asyncio.create_task(
                listen_for_changes(), name="modern-mcp-subscriptions-listen",
            )
            try:
                await asyncio.wait_for(self.subscription_ready.wait(), timeout=2.0)
                self.subscriptions_active = True
            except asyncio.TimeoutError:
                self.subscriptions_active = False
                if self.subscription_error_type is None:
                    self.subscription_error_type = "AcknowledgementTimeout"
                self.subscription_task.cancel()
                try:
                    await self.subscription_task
                except BaseException:
                    pass
        else:
            self.subscription_error_type = None
        self.stage = "ready"
        return {
            "supported_versions": self.discovery.supported_versions,
            "protocol_version": self.session.protocol_version,
            "ttl_ms": self.discovery.ttl_ms,
            "cache_scope": self.discovery.cache_scope,
            "subscriptions_active": self.subscriptions_active,
            "subscription_error_type": self.subscription_error_type,
            "instructions": self.discovery.instructions,
            "capabilities": _jsonable(capabilities),
            "tools": _jsonable(listed.tools),
        }

    async def request(self, operation: str, arguments: list[Any]) -> Any:
        if operation == "oauth_callback":
            if self.authorization_future is None or self.authorization_future.done():
                raise RuntimeError("Modern OAuth callback is not pending")
            payload = arguments[0] if arguments else {}
            if not isinstance(payload, dict):
                raise ValueError("Modern OAuth callback result is invalid")
            if payload.get("error"):
                self.authorization_future.set_exception(
                    RuntimeError("MCP OAuth authorization was denied"),
                )
            else:
                from mcp.shared.auth import AuthorizationCodeResult

                self.authorization_future.set_result(AuthorizationCodeResult(
                    code=str(payload.get("code", "")),
                    state=payload.get("state"),
                    iss=payload.get("iss"),
                ))
            self.authorization_future = None
            return {"accepted": True}
        if self.session is None:
            raise RuntimeError("Modern MCP worker is not connected")
        if operation == "list_tools":
            return _jsonable(await self.session.list_tools())
        if operation == "call_tool":
            name, tool_arguments = arguments
            result = await self.session.call_tool(
                name,
                tool_arguments,
                allow_input_required=True,
            )
            return _jsonable(result)
        if operation == "start_tool_task":
            name, tool_arguments = arguments
            result = await self.session.call_tool(
                name,
                tool_arguments,
                allow_input_required=True,
                allow_claimed=True,
            )
            return _jsonable(result)
        if operation == "get_task":
            from fastmcp_tasks.client_models import ClientGetTaskResult, GetTaskRequest, GetTaskRequestParams

            task = await self.session.send_request(
                GetTaskRequest(params=GetTaskRequestParams(task_id=str(arguments[0]))),
                ClientGetTaskResult,
            )
            return _jsonable(task)
        if operation == "get_task_result":
            task = await self.request("get_task", arguments)
            return task.get("result") if isinstance(task, dict) else None
        if operation == "cancel_task":
            import mcp_types
            from fastmcp_tasks.client_models import CancelTaskRequest, CancelTaskRequestParams

            result = await self.session.send_request(
                CancelTaskRequest(params=CancelTaskRequestParams(task_id=str(arguments[0]))),
                mcp_types.Result,
            )
            return _jsonable(result)
        if operation == "list_resources":
            cursor = arguments[0] if arguments else None
            from mcp import types

            return _jsonable(await self.session.list_resources(
                params=types.PaginatedRequestParams(cursor=cursor),
            ))
        if operation == "read_resource":
            return _jsonable(await self.session.read_resource(arguments[0]))
        if operation == "list_prompts":
            cursor = arguments[0] if arguments else None
            from mcp import types

            return _jsonable(await self.session.list_prompts(
                params=types.PaginatedRequestParams(cursor=cursor),
            ))
        if operation == "get_prompt":
            return _jsonable(await self.session.get_prompt(arguments[0], arguments[1]))
        if operation == "next_notification":
            timeout = float(arguments[0]) if arguments else 0.0
            try:
                return await asyncio.wait_for(self.notifications.get(), timeout=max(0.0, timeout))
            except asyncio.TimeoutError:
                return None
        if operation == "close":
            if self.subscription_task is not None and not self.subscription_task.done():
                self.subscription_task.cancel()
                try:
                    await self.subscription_task
                except BaseException:
                    pass
                self.subscription_task = None
            if self.stack is not None:
                await self.stack.aclose()
                self.stack = None
                self.session = None
            return None
        raise ValueError("Unsupported modern MCP operation")


async def _serve() -> None:
    connection = ModernConnection()
    output_lock = asyncio.Lock()
    connected = False

    async def emit(payload: dict[str, Any]) -> None:
        encoded = json.dumps(payload, ensure_ascii=True, separators=(",", ":"))
        if len(encoded.encode("utf-8")) > MAX_RESULT_BYTES:
            encoded = json.dumps({
                "id": payload.get("id"),
                "error": {"type": "ResultTooLarge", "message": "MCP result exceeded the worker limit"},
            }, separators=(",", ":"))
        async with output_lock:
            sys.stdout.write(encoded + "\n")
            sys.stdout.flush()

    connection.event_sink = emit

    async def handle(payload: dict[str, Any]) -> None:
        nonlocal connected
        request_id = payload.get("id")
        operation = payload.get("operation")
        connection.stage = str(operation or "unknown")[:64]
        try:
            if operation == "connect":
                if connected:
                    raise RuntimeError("Modern MCP worker is already connected")
                result = await connection.open(payload.get("config", {}))
                connected = True
            else:
                result = await connection.request(
                    str(operation), payload.get("arguments", []),
                )
            await emit({"id": request_id, "result": result})
        except Exception as error:
            await emit({
                "id": request_id,
                "error": {
                    "type": type(error).__name__,
                    "stage": connection.stage,
                    "operation": str(operation or "unknown")[:64],
                    "code": getattr(error, "code", None),
                    "message": f"Modern MCP operation failed ({type(error).__name__})",
                },
            })

    active_requests: set[asyncio.Task] = set()
    while True:
        line = await asyncio.to_thread(sys.stdin.readline)
        if not line:
            break
        if len(line.encode("utf-8")) > MAX_MESSAGE_BYTES:
            await emit({"id": None, "error": {"type": "MessageTooLarge", "message": "Request exceeded the worker limit"}})
            continue
        try:
            payload = json.loads(line)
        except json.JSONDecodeError:
            await emit({"id": None, "error": {"type": "InvalidJSON", "message": "Request was not valid JSON"}})
            continue
        if not isinstance(payload, dict):
            await emit({"id": None, "error": {"type": "InvalidRequest", "message": "Request must be an object"}})
            continue
        task = asyncio.create_task(handle(payload))
        active_requests.add(task)
        task.add_done_callback(active_requests.discard)
        if payload.get("operation") == "close":
            break

    if active_requests:
        await asyncio.gather(*active_requests, return_exceptions=True)

    if connection.stack is not None:
        await connection.stack.aclose()


def main() -> None:
    try:
        asyncio.run(_serve())
    except KeyboardInterrupt:
        return


if __name__ == "__main__":
    main()