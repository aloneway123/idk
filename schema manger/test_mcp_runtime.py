"""Offline MCP lifecycle and permission tests using a fake stdio server."""
import asyncio
import hashlib
import json
import os
import tempfile
import time
from datetime import datetime, timezone
from contextlib import asynccontextmanager
from types import SimpleNamespace
from urllib.parse import urlencode, urlsplit

import httpx
import mcp_runtime
from mcp.client.auth.exceptions import OAuthRegistrationError
from execute import execute_tool
from mcp.shared.auth import OAuthClientInformationFull, OAuthToken
from query import _tools_for_context
from registry import clear, find, register
from state import AppState, FileStateCache, ToolPermissionContext
from store import Store
from tool import ToolUseContext


class FakeSession:
    def __init__(self, _read_stream, _write_stream, **kwargs):
        self.calls = []
        self.message_handler = kwargs.get("message_handler")

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return None

    async def initialize(self):
        return None

    async def list_tools(self):
        return SimpleNamespace(tools=[
            SimpleNamespace(
                name="create_issue",
                description="Create an issue in the project tracker.",
                inputSchema={
                    "type": "object",
                    "properties": {"title": {"type": "string"}},
                    "required": ["title"],
                    "additionalProperties": False,
                },
            ),
            SimpleNamespace(
                name="search_issues",
                description="Search issues in the project tracker.",
                inputSchema={"type": "object", "properties": {}},
            ),
            SimpleNamespace(
                name="list_projects",
                description="List available workspaces.",
                inputSchema={"type": "object", "properties": {}},
            ),
        ])

    async def call_tool(self, name, arguments):
        self.calls.append((name, arguments))
        return SimpleNamespace(
            content=[SimpleNamespace(text="created")],
            structuredContent={"ok": True},
            isError=False,
        )


class FailingInitSession(FakeSession):
    async def initialize(self):
        raise BaseExceptionGroup("simulated AnyIO transport failure", [
            asyncio.CancelledError("transport cancelled after OAuth failure"),
            OAuthRegistrationError("Registration failed: 404 404 page not found"),
        ])


def make_context(root: str) -> ToolUseContext:
    state = AppState(
        messages=[],
        tool_permission_context=ToolPermissionContext(mode="bypassPermissions"),
        read_file_cache=FileStateCache(),
    )
    return ToolUseContext(
        get_app_state=lambda: state,
        set_app_state=lambda _update: None,
        read_file_state=state.read_file_cache,
        project_root=root,
    )


async def main() -> None:
    dcr_error = mcp_runtime.format_connection_error(
        RuntimeError("Registration failed: 404 404 page not found"),
    )
    assert "Dynamic Client Registration" in dcr_error
    assert "client_metadata_url" in dcr_error
    assert "executable" in mcp_runtime.format_connection_error(FileNotFoundError())
    assert "timed out" in mcp_runtime.format_connection_error(
        httpx.ConnectTimeout("connection timed out"),
    )
    assert "Could not reach the MCP endpoint" in mcp_runtime.format_connection_error(
        httpx.ConnectError("connection failed"),
    )
    for invalid_headers in (
        {"oauth": False, "http_headers": {"bad header": "value"}},
        {"oauth": False, "http_headers": {"Host": "mcp.example.test"}},
        {"oauth": False, "http_headers": {"X-Mode": "a", "x-mode": "b"}},
        {"http_headers": {"Authorization": "Bearer token"}},
    ):
        try:
            mcp_runtime._validate_remote_http_headers(invalid_headers)
            raise AssertionError("invalid or conflicting MCP HTTP headers accepted")
        except ValueError:
            pass

    assert mcp_runtime._validate_remote_url("https://mcp.example.test/mcp") == "https://mcp.example.test/mcp"
    assert mcp_runtime._validate_remote_url("http://127.0.0.1:8000/mcp") == "http://127.0.0.1:8000/mcp"
    for unsafe_url in (
        "http://mcp.example.test/mcp",
        "https://user:secret@mcp.example.test/mcp",
        "https://mcp.example.test/mcp?token=secret",
    ):
        try:
            mcp_runtime._validate_remote_url(unsafe_url)
            raise AssertionError(f"unsafe remote URL accepted: {unsafe_url}")
        except ValueError:
            pass

    provider = SimpleNamespace(context=SimpleNamespace(
        oauth_metadata=SimpleNamespace(issuer="https://login.example.test/"),
        auth_server_url="https://login.example.test/",
    ))
    mcp_runtime._validate_callback_issuer("https://login.example.test/", provider)
    try:
        mcp_runtime._validate_callback_issuer("https://attacker.example.test/", provider)
        raise AssertionError("mismatched OAuth issuer was accepted")
    except RuntimeError as error:
        assert "issuer did not match" in str(error)
    assert mcp_runtime._validate_redirect_uri(
        "https://agent.example.test/oauth/callback",
    ) == (None, None, "/oauth/callback")
    for invalid_redirect in (
        "http://agent.example.test/oauth/callback",
        "https://agent.example.test/other",
        "https://agent.example.test/oauth/callback?next=/",
    ):
        try:
            mcp_runtime._validate_redirect_uri(invalid_redirect)
            raise AssertionError(f"invalid OAuth redirect URI accepted: {invalid_redirect}")
        except ValueError:
            pass

    callback = mcp_runtime.LoopbackOAuthCallback()
    original_browser_open = mcp_runtime.webbrowser.open
    mcp_runtime.webbrowser.open = lambda _url: True
    try:
        await callback.start()
        await callback.redirect("https://login.example.test/authorize?state=expected-state")
        callback_port = urlsplit(callback.redirect_uri).port

        async def send_callback(parameters: dict[str, str]) -> bytes:
            reader, writer = await asyncio.open_connection("127.0.0.1", callback_port)
            query = urlencode(parameters)
            writer.write(
                f"GET /oauth/callback?{query} HTTP/1.1\r\n"
                f"Host: 127.0.0.1:{callback_port}\r\n\r\n".encode("ascii"),
            )
            await writer.drain()
            response = await reader.read()
            writer.close()
            await writer.wait_closed()
            return response

        rejected = await send_callback({"code": "wrong", "state": "wrong-state"})
        assert b"400 Bad Request" in rejected
        accepted = await send_callback({
            "code": "auth-code",
            "state": "expected-state",
            "iss": "https://login.example.test/",
        })
        assert b"200 OK" in accepted
        result = await callback.wait_for_callback()
        assert (result.code, result.state, result.issuer) == (
            "auth-code", "expected-state", "https://login.example.test/",
        )
    finally:
        await callback.close()
        mcp_runtime.webbrowser.open = original_browser_open
    print("✅ OAuth callback validates loopback state and captures issuer")

    public_callback = mcp_runtime.LoopbackOAuthCallback(
        "https://agent.example.test/oauth/callback",
    )
    published_urls = []

    async def publish_authorization_url(url: str) -> None:
        published_urls.append(url)

    try:
        await public_callback.start()
        await public_callback.redirect(
            "https://login.example.test/authorize?state=public-state",
            redirect_handler=publish_authorization_url,
        )
        assert published_urls == [
            "https://login.example.test/authorize?state=public-state",
        ]
        rejected_status, _ = await mcp_runtime.LoopbackOAuthCallback.accept_public_callback({
            "code": ["wrong"],
            "state": ["wrong-state"],
        })
        assert rejected_status == 400
        import chainlit_server

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=chainlit_server.app),
            base_url="https://agent.example.test",
        ) as client:
            response = await client.get("/oauth/callback", params={
                "code": "auth-code",
                "state": "public-state",
                "iss": "https://login.example.test/",
            })
        assert response.status_code == 200
        assert response.text.startswith("Authorization complete")
        replay_status, _ = await mcp_runtime.LoopbackOAuthCallback.accept_public_callback({
            "code": ["replayed-code"],
            "state": ["public-state"],
        })
        assert replay_status == 400
        result = await public_callback.wait_for_callback()
        assert (result.code, result.state, result.issuer) == (
            "auth-code", "public-state", "https://login.example.test/",
        )
    finally:
        await public_callback.close()
    print("✅ Public OAuth callback validates state and delivers the authorization code")

    class FakeKeyring:
        values = {}

        def get_password(self, service, account):
            return self.values.get((service, account))

        def set_password(self, service, account, value):
            self.values[(service, account)] = value

    fake_keyring = FakeKeyring()
    original_keyring = mcp_runtime.KeyringTokenStorage._keyring
    mcp_runtime.KeyringTokenStorage._keyring = staticmethod(lambda: fake_keyring)
    try:
        storage = mcp_runtime.KeyringTokenStorage("test-server:test-endpoint")
        token = OAuthToken(access_token="access-token", refresh_token="refresh-token")
        client_info = OAuthClientInformationFull(
            client_id="client-id",
            redirect_uris=["http://127.0.0.1:12345/oauth/callback"],
        )
        await storage.set_tokens(token)
        await storage.set_client_info(client_info)
        assert await storage.get_tokens() == token
        assert await storage.get_client_info() == client_info
    finally:
        mcp_runtime.KeyringTokenStorage._keyring = staticmethod(original_keyring)
    print("✅ OAuth tokens and registration data round-trip through credential storage")

    try:
        mcp_runtime.MCPManager._validate_tool_schema({
            "type": "object",
            "properties": {"value": {"$ref": "https://example.invalid/schema"}},
        })
        raise AssertionError("remote schema references should be rejected")
    except ValueError as error:
        assert "Remote MCP schema references" in str(error)

    original_stdio_client = mcp_runtime.stdio_client
    original_http_client = mcp_runtime.streamable_http_client
    original_client_session = mcp_runtime.ClientSession
    fake_sessions = []
    captured_http_headers = []

    @asynccontextmanager
    async def fake_stdio_client(_params):
        yield object(), object()

    @asynccontextmanager
    async def fake_http_client(url, *, http_client):
        assert url == "https://mcp.example.test/mcp"
        assert http_client is not None
        captured_http_headers.append(dict(http_client.headers))
        yield object(), object(), lambda: None

    def fake_client_session(read_stream, write_stream, **kwargs):
        session = FakeSession(read_stream, write_stream)
        session.message_handler = kwargs.get("message_handler")
        fake_sessions.append(session)
        return session

    mcp_runtime.stdio_client = fake_stdio_client
    mcp_runtime.streamable_http_client = fake_http_client
    mcp_runtime.ClientSession = fake_client_session
    clear()
    try:
        with tempfile.TemporaryDirectory() as root:
            config_path = os.path.join(root, "mcp.json")
            with open(config_path, "w", encoding="utf-8") as target:
                json.dump({
                    "servers": {
                        "tracker": {
                            "description": "Issue tracking and pull requests.",
                            "command": "trusted-server",
                            "args": ["--stdio"],
                        },
                        "calendar": {
                            "description": "Calendar and scheduling.",
                            "command": "unused-server",
                            "args": [],
                        },
                    },
                }, target)

            os.environ["MCP_TEST_TOKEN"] = "test-token"
            assert mcp_runtime.MCPManager._server_environment({
                "TRACKER_TOKEN": "${MCP_TEST_TOKEN}",
            })["TRACKER_TOKEN"] == "test-token"
            assert "MCP_TEST_TOKEN" not in mcp_runtime.MCPManager._server_environment({})
            del os.environ["MCP_TEST_TOKEN"]

            remote_config_path = os.path.join(root, "remote-mcp.json")
            previous_http_env = {
                name: os.environ.get(name)
                for name in ("MCP_TEST_BEARER", "MCP_TEST_API_KEY")
            }
            os.environ["MCP_TEST_BEARER"] = "test-bearer-secret"
            os.environ["MCP_TEST_API_KEY"] = "test-api-secret"
            with open(remote_config_path, "w", encoding="utf-8") as target:
                json.dump({
                    "servers": {
                        "remote": {
                            "transport": "streamable_http",
                            "url": "https://mcp.example.test/mcp",
                            "oauth": False,
                            "http_headers": {"X-Tenant": "test-team"},
                            "env_http_headers": {"X-API-Key": "MCP_TEST_API_KEY"},
                            "bearer_token_env_var": "MCP_TEST_BEARER",
                        },
                    },
                }, target)
            remote_manager = mcp_runtime.MCPManager(remote_config_path)
            remote_manager.save_server_config("local-added", {
                "command": "trusted-server",
                "args": ["--stdio"],
            })
            saved_config = json.loads(open(remote_config_path, encoding="utf-8").read())
            assert "local-added" in saved_config["servers"]
            assert os.stat(remote_config_path).st_mode & 0o777 == 0o600
            remote_manager.remove_server_config("local-added")
            await remote_manager.connect(["remote"])
            assert remote_manager.connected
            assert "mcp__remote__create_issue" in remote_manager._tools
            remote_config_text = open(remote_config_path, encoding="utf-8").read()
            assert "test-bearer-secret" not in remote_config_text
            assert "test-api-secret" not in remote_config_text
            assert captured_http_headers[0]["authorization"] == "Bearer test-bearer-secret"
            assert captured_http_headers[0]["x-api-key"] == "test-api-secret"
            assert captured_http_headers[0]["x-tenant"] == "test-team"
            await remote_manager.close()
            for name, value in previous_http_env.items():
                if value is None:
                    os.environ.pop(name, None)
                else:
                    os.environ[name] = value
            fake_sessions.clear()
            print("✅ Streamable HTTP connects through the existing tool adapter")

            oauth_config_path = os.path.join(root, "oauth-mcp.json")
            with open(oauth_config_path, "w", encoding="utf-8") as target:
                json.dump({
                    "servers": {
                        "oauth": {
                            "transport": "streamable_http",
                            "url": "https://mcp.example.test/mcp",
                        },
                    },
                }, target)
            oauth_manager = mcp_runtime.MCPManager(oauth_config_path)
            original_keyring = mcp_runtime.KeyringTokenStorage._keyring

            def unavailable_keyring():
                raise RuntimeError("OAuth requires an available OS credential-store backend")

            try:
                mcp_runtime.KeyringTokenStorage._keyring = staticmethod(unavailable_keyring)
                try:
                    await oauth_manager.connect(["oauth"])
                    raise AssertionError("OAuth connected without secure token storage")
                except RuntimeError as error:
                    assert "available OS credential-store backend" in str(error)
                assert not oauth_manager.connected
                assert not fake_sessions
                mcp_runtime.KeyringTokenStorage._keyring = staticmethod(
                    lambda: fake_keyring,
                )
                await oauth_manager.connect(["oauth"])
                assert oauth_manager.connected
                assert "mcp__oauth__create_issue" in oauth_manager._tools
                await oauth_manager.close()
                fake_sessions.clear()
            finally:
                mcp_runtime.KeyringTokenStorage._keyring = staticmethod(original_keyring)
            print("✅ OAuth-enabled remote connection initializes without a live login")

            static_oauth_path = os.path.join(root, "static-oauth-mcp.json")
            static_secret = "synthetic-test-secret"
            previous_client_secret = os.environ.get("MCP_TEST_CLIENT_SECRET")
            os.environ["MCP_TEST_CLIENT_SECRET"] = static_secret
            with open(static_oauth_path, "w", encoding="utf-8") as target:
                json.dump({
                    "servers": {
                        "registered": {
                            "transport": "streamable_http",
                            "url": "https://mcp.example.test/mcp",
                            "oauth": {
                                "client_id": "registered-client-id",
                                "client_secret_env": "MCP_TEST_CLIENT_SECRET",
                                "token_endpoint_auth_method": "client_secret_basic",
                            },
                        },
                    },
                }, target)
            static_manager = mcp_runtime.MCPManager(static_oauth_path)
            static_original_keyring = mcp_runtime.KeyringTokenStorage._keyring
            mcp_runtime.KeyringTokenStorage._keyring = staticmethod(lambda: fake_keyring)
            try:
                await static_manager.connect(["registered"])
                credential_identity = (
                    "https://mcp.example.test/mcp\0client_id:registered-client-id"
                )
                endpoint_key = hashlib.sha256(
                    credential_identity.encode("utf-8"),
                ).hexdigest()[:24]
                storage = mcp_runtime.KeyringTokenStorage(f"registered:{endpoint_key}")
                client_info = await storage.get_client_info()
                assert client_info is not None
                assert client_info.client_id == "registered-client-id"
                assert client_info.client_secret == static_secret
                assert client_info.token_endpoint_auth_method == "client_secret_basic"
                with open(static_oauth_path, encoding="utf-8") as source:
                    assert static_secret not in source.read()
                await static_manager.close()
            finally:
                mcp_runtime.KeyringTokenStorage._keyring = staticmethod(static_original_keyring)
                if previous_client_secret is None:
                    os.environ.pop("MCP_TEST_CLIENT_SECRET", None)
                else:
                    os.environ["MCP_TEST_CLIENT_SECRET"] = previous_client_secret
            print("✅ Pre-registered OAuth client secrets are seeded from env into keyring")

            cleanup_errors = []

            @asynccontextmanager
            async def tracking_http_client(_url, *, http_client):
                assert http_client is not None
                try:
                    yield object(), object(), lambda: None
                except BaseException as error:
                    cleanup_errors.append(type(error).__name__)
                    raise

            failed_manager = mcp_runtime.MCPManager(oauth_config_path)
            original_client_session = mcp_runtime.ClientSession
            original_streamable_http_client = mcp_runtime.streamable_http_client
            original_keyring = mcp_runtime.KeyringTokenStorage._keyring
            mcp_runtime.ClientSession = FailingInitSession
            mcp_runtime.streamable_http_client = tracking_http_client
            mcp_runtime.KeyringTokenStorage._keyring = staticmethod(lambda: fake_keyring)
            try:
                try:
                    await failed_manager.connect(["oauth"])
                    raise AssertionError("failing MCP initialization unexpectedly connected")
                except OAuthRegistrationError as error:
                    assert "Registration failed: 404" in str(error)
                assert cleanup_errors == []
                assert not failed_manager.connected
            finally:
                await failed_manager.close()
                mcp_runtime.ClientSession = original_client_session
                mcp_runtime.streamable_http_client = original_streamable_http_client
                mcp_runtime.KeyringTokenStorage._keyring = staticmethod(original_keyring)
            print("✅ Failed MCP initialization closes with the original error")

            multi_config_path = os.path.join(root, "multi-mcp.json")
            with open(multi_config_path, "w", encoding="utf-8") as target:
                json.dump({
                    "servers": {
                        "tracker": {"command": "tracker-server", "args": []},
                        "calendar": {"command": "calendar-server", "args": []},
                    },
                }, target)
            multi_manager = mcp_runtime.MCPManager(multi_config_path)
            await multi_manager.connect()
            assert len(multi_manager._connections) == 2
            await multi_manager.disconnect_server("tracker")
            assert set(multi_manager._connections) == {"calendar"}
            assert find("mcp__tracker__create_issue") is None
            assert find("mcp__calendar__create_issue") is not None
            assert multi_manager.connected
            await multi_manager.close()
            fake_sessions.clear()
            print("✅ Disconnecting one server leaves other MCP connections active")

            bound_config_path = os.path.join(root, "task-bound-mcp.json")
            with open(bound_config_path, "w", encoding="utf-8") as target:
                json.dump({
                    "servers": {
                        "bound": {"command": "bound-server", "args": []},
                    },
                }, target)
            context_owners = {}

            @asynccontextmanager
            async def task_bound_stdio(_params):
                context_owners["enter"] = asyncio.current_task()
                try:
                    yield object(), object()
                finally:
                    context_owners["exit"] = asyncio.current_task()

            original_bound_stdio = mcp_runtime.stdio_client
            mcp_runtime.stdio_client = task_bound_stdio
            bound_manager = mcp_runtime.MCPManager(bound_config_path)
            try:
                await asyncio.create_task(bound_manager.connect(["bound"]))
                await asyncio.create_task(bound_manager.disconnect_server("bound"))
                assert context_owners["enter"] is context_owners["exit"]
            finally:
                await bound_manager.close()
                mcp_runtime.stdio_client = original_bound_stdio
                fake_sessions.clear()
            print("✅ MCP transport context is closed by its owning task")

            task_capability_path = os.path.join(root, "task-capability-mcp.json")
            with open(task_capability_path, "w", encoding="utf-8") as target:
                json.dump({
                    "servers": {
                        "task-capable": {"command": "task-capable-server", "args": []},
                    },
                }, target)

            class TaskCapabilitySession(FakeSession):
                def __init__(self, read_stream, write_stream, **kwargs):
                    super().__init__(read_stream, write_stream, **kwargs)
                    fake_sessions.append(self)

                async def initialize(self):
                    return SimpleNamespace(capabilities=SimpleNamespace(
                        tasks=SimpleNamespace(requests=SimpleNamespace(
                            tools=SimpleNamespace(
                                call=mcp_runtime.mcp_types.TASK_OPTIONAL,
                            ),
                        )),
                    ))

                async def list_tools(self):
                    return SimpleNamespace(tools=[])

            mcp_runtime.ClientSession = TaskCapabilitySession
            mcp_runtime.stdio_client = task_bound_stdio
            capability_manager = mcp_runtime.MCPManager(task_capability_path)
            try:
                await capability_manager.connect(["task-capable"])
                capability_connection = capability_manager._connections["task-capable"]
                assert capability_connection.task_call_mode == mcp_runtime.mcp_types.TASK_OPTIONAL
                capability_connection.remote_task_ids.add("status-notification-task")
                timestamp = datetime.now(timezone.utc).isoformat()
                status_notification = mcp_runtime.mcp_types.TaskStatusNotification.model_validate({
                    "method": "notifications/tasks/status",
                    "params": {
                        "taskId": "status-notification-task",
                        "status": "completed",
                        "createdAt": timestamp,
                        "lastUpdatedAt": timestamp,
                        "ttl": 60_000,
                        "pollInterval": 1,
                    },
                })
                await fake_sessions[-1].message_handler(
                    mcp_runtime.mcp_types.ServerNotification(status_notification),
                )
                await capability_connection.wait_for_task_status(
                    "status-notification-task", 0.1,
                )
                assert capability_connection.task_status_updates[
                    "status-notification-task"
                ]["status"] == "completed"
            finally:
                await capability_manager.close()
                mcp_runtime.ClientSession = original_client_session
                mcp_runtime.stdio_client = original_bound_stdio
                fake_sessions.clear()
            print("✅ MCP backgrounding is enabled only by advertised tools/call task support")

            context = make_context(root)
            manager = mcp_runtime.MCPManager(config_path)
            context.mcp_manager = manager
            assert not manager.connected
            assert not manager._tools
            assert _tools_for_context(context) == []
            print("✅ MCP servers stay stopped until discovery")

            search_result = await manager.search_and_activate("create issue", context)
            assert manager.connected
            assert len(fake_sessions) == 1
            assert len(manager._tools) == 3
            assert "mcp__tracker__create_issue" in search_result
            assert context.active_mcp_tool_names == {
                "mcp__tracker__create_issue",
                "mcp__tracker__search_issues",
            }
            exposed = _tools_for_context(context)
            assert {tool.name for tool in exposed} == context.active_mcp_tool_names
            print("✅ ToolSearch activates only matching schema")

            denied = await execute_tool({
                "id": "mcp-denied",
                "name": "mcp__tracker__create_issue",
                "input": {"title": "Review request"},
            }, context, can_use_tool=lambda _decision: asyncio.sleep(0, result=False))
            assert denied.is_error
            assert not fake_sessions[0].calls
            print("✅ MCP call waits for explicit user approval")

            approved = await execute_tool({
                "id": "mcp-approved",
                "name": "mcp__tracker__create_issue",
                "input": {"title": "Review request"},
            }, context, can_use_tool=lambda _decision: asyncio.sleep(0, result=True))
            assert not approved.is_error
            assert "Untrusted data from MCP server" in approved.result_message.content
            assert fake_sessions[0].calls == [
                ("create_issue", {"title": "Review request"}),
            ]
            print("✅ MCP results are bounded and marked untrusted")

            inactive = await execute_tool({
                "id": "mcp-inactive",
                "name": "mcp__tracker__list_projects",
                "input": {},
            }, context)
            assert inactive.is_error
            assert "not been activated" in inactive.result_message.content
            print("✅ Unactivated MCP tools cannot be invoked")

            tool = find("mcp__tracker__create_issue")
            await manager.close()
            assert not manager.connected
            assert find("mcp__tracker__create_issue") is None
            assert tool is not None
            print("✅ MCP sessions close and unregister tool wrappers")

            reconnect_manager = mcp_runtime.MCPManager(config_path)
            dead_connection = mcp_runtime.MCPServerConnection(
                name="tracker", tool_names=[],
            )
            dead_connection.task_call_mode = mcp_runtime.mcp_types.TASK_OPTIONAL
            dead_connection.worker_task = asyncio.create_task(asyncio.sleep(0))
            await dead_connection.worker_task
            dead_close_modes = []

            async def close_dead_connection(*, cancel_remote_tasks=True):
                dead_close_modes.append(cancel_remote_tasks)

            dead_connection.close = close_dead_connection
            reconnect_manager._connections["tracker"] = dead_connection
            new_connection = mcp_runtime.MCPServerConnection(
                name="tracker", tool_names=[],
            )
            new_connection.task_call_mode = mcp_runtime.mcp_types.TASK_OPTIONAL
            new_connection.worker_task = asyncio.create_task(asyncio.Event().wait())
            new_connection_close_modes = []

            async def fake_request(operation, *arguments):
                return SimpleNamespace(
                    status="working", operation=operation, arguments=arguments,
                )

            async def close_new_connection(*, cancel_remote_tasks=True):
                new_connection_close_modes.append(cancel_remote_tasks)
                new_connection.worker_task.cancel()
                await asyncio.gather(new_connection.worker_task, return_exceptions=True)

            new_connection._request = fake_request
            new_connection.close = close_new_connection
            reconnect_calls = []

            async def fake_reconnect(_server_names=None):
                reconnect_calls.append("tracker")
                reconnect_manager._connections["tracker"] = new_connection
                reconnect_manager._connected = True

            reconnect_manager.connect = fake_reconnect
            recovered_remote = await reconnect_manager._task_request(
                "tracker", "get_task", "durable-remote-task",
            )
            assert recovered_remote.status == "working"
            assert reconnect_calls == ["tracker"]
            assert dead_close_modes == [False]
            assert "durable-remote-task" in new_connection.remote_task_ids
            await reconnect_manager.close()
            assert new_connection_close_modes == [False]
            print("✅ Remote MCP polling reconnects without cancelling a durable task")

            recovery_manager = mcp_runtime.MCPManager(config_path)
            failed_connection = mcp_runtime.MCPServerConnection(
                name="tracker", tool_names=[],
            )
            failed_connection.task_call_mode = mcp_runtime.mcp_types.TASK_OPTIONAL
            failed_connection.worker_task = asyncio.create_task(asyncio.Event().wait())
            failed_connection_close_modes = []

            async def close_failed_connection(*, cancel_remote_tasks=True):
                failed_connection_close_modes.append(cancel_remote_tasks)
                failed_connection.worker_task.cancel()
                await asyncio.gather(
                    failed_connection.worker_task,
                    return_exceptions=True,
                )

            failed_connection.close = close_failed_connection
            async def fail_task_request(_operation, *_arguments):
                request = httpx.Request("POST", "https://mcp.example.test/mcp")
                response = httpx.Response(404, request=request)
                raise httpx.HTTPStatusError(
                    "MCP session expired",
                    request=request,
                    response=response,
                )

            failed_connection._request = fail_task_request
            recovery_manager._connections["tracker"] = failed_connection
            recovered_connection = mcp_runtime.MCPServerConnection(
                name="tracker", tool_names=[],
            )
            recovered_connection.task_call_mode = mcp_runtime.mcp_types.TASK_OPTIONAL
            recovered_connection.worker_task = asyncio.create_task(asyncio.Event().wait())
            recovered_connection_close_modes = []

            async def recovered_request(operation, *_arguments):
                if operation == "get_task":
                    return SimpleNamespace(status="working")
                if operation == "cancel_task":
                    return SimpleNamespace(status="cancelled")
                raise AssertionError(f"Unexpected recovered request {operation}")

            async def close_recovered_connection(*, cancel_remote_tasks=True):
                recovered_connection_close_modes.append(cancel_remote_tasks)
                recovered_connection.worker_task.cancel()
                await asyncio.gather(
                    recovered_connection.worker_task,
                    return_exceptions=True,
                )

            recovered_connection._request = recovered_request
            recovered_connection.close = close_recovered_connection
            reconnect_attempts = []

            async def reconnect_after_failure(_server_names=None):
                reconnect_attempts.append("tracker")
                recovery_manager._connections["tracker"] = recovered_connection

            recovery_manager.connect = reconnect_after_failure
            recovered_status = await recovery_manager._task_request(
                "tracker", "get_task", "lost-session-task",
            )
            assert recovered_status.status == "working"
            assert reconnect_attempts == ["tracker"]
            assert failed_connection_close_modes == [False]
            assert "lost-session-task" in recovered_connection.remote_task_ids
            try:
                await recovery_manager._task_request(
                    "tracker", "start_tool_task", "slow_operation", {},
                )
                raise AssertionError("ambiguous task creation must not be replayed")
            except AssertionError as error:
                assert "Unexpected recovered request" in str(error)
            assert reconnect_attempts == ["tracker"]
            await recovery_manager.close()
            assert recovered_connection_close_modes == [False]
            print("✅ Failed status requests reconnect once without replaying task creation")

            task_session = mcp_runtime.MCPManager(config_path)
            task_connection = mcp_runtime.MCPServerConnection(
                name="task-server", tool_names=[],
            )
            task_connection.task_call_mode = mcp_runtime.mcp_types.TASK_OPTIONAL
            task_connection.worker_task = asyncio.create_task(asyncio.Event().wait())

            async def fake_task_request(operation, *arguments):
                if operation == "start_tool_task":
                    return SimpleNamespace(
                        taskId="durable-task-1", status="working",
                        ttl=60_000, pollInterval=1,
                    )
                if operation == "get_task":
                    return SimpleNamespace(status="completed", pollInterval=1)
                if operation == "get_task_result":
                    return SimpleNamespace(
                        result={
                            "content": [{"type": "text", "text": "completed remotely"}],
                        },
                        isError=False,
                    )
                if operation == "cancel_task":
                    return SimpleNamespace(status="cancelled")
                if operation == "close":
                    return None
                raise AssertionError(f"Unexpected MCP task request: {operation} {arguments}")

            task_connection._request = fake_task_request

            async def close_task_connection(*, cancel_remote_tasks=True):
                if not task_connection.worker_task.done():
                    task_connection.worker_task.cancel()
                    await asyncio.gather(
                        task_connection.worker_task,
                        return_exceptions=True,
                    )

            task_connection.close = close_task_connection
            task_session._connections["task-server"] = task_connection
            task_tool = task_session._make_tool(
                "task-server",
                task_connection,
                SimpleNamespace(
                    name="slow_operation",
                    description="Run a slow operation.",
                    inputSchema={"type": "object", "properties": {}},
                ),
            )
            task_context = make_context(root)
            task_context.session_id = "mcp-task-integration"
            task_context._store = Store(os.path.join(root, "mcp-task.db"))
            task_context.query_tracking = {"chainId": "turn-mcp-task"}
            task_context.active_mcp_tool_names = {task_tool.name}
            register(task_tool)
            task_session._tools[task_tool.name] = task_tool
            task_start = await execute_tool({
                "id": "mcp-task-call-1",
                "name": task_tool.name,
                "input": {},
            }, task_context, can_use_tool=lambda _decision: asyncio.sleep(0, result=True))
            assert not task_start.is_error, task_start.result_message.content
            from background_tasks import get_background_task_manager

            task_handles = get_background_task_manager(task_context)
            task_record = task_handles.list_tasks()[0]
            completed_task = await task_handles.wait(task_record["task_id"])
            assert completed_task["status"] == "completed", completed_task
            with open(completed_task["output_file"], encoding="utf-8") as output:
                task_output = output.read()
            assert task_output.startswith("[Untrusted data from MCP server.")
            assert task_output.endswith("completed remotely")
            await task_session.close()
            task_context._store.close()
            print("✅ Approved MCP tool call becomes a persisted background task")

            recovery_context = make_context(root)
            recovery_context.session_id = "mcp-task-search-recovery"
            recovery_context._store = Store(os.path.join(root, "mcp-search-recovery.db"))
            recovery_task_id = "bmcp-search-recovery"
            recovery_output = os.path.join(root, f"{recovery_task_id}.log")
            recovery_context._store.save_process_task(
                recovery_context.session_id,
                root,
                {
                    "schema_version": "1.0",
                    "task_id": recovery_task_id,
                    "type": "remote_mcp",
                    "status": "running",
                    "server_name": "tracker",
                    "remote_task_id": "search-recover-task",
                    "remote_expires_at": time.time() + 60,
                    "deadline": time.time() + 10,
                    "output_file": recovery_output,
                    "output_limit": 1024,
                    "output_bytes": 0,
                    "output_truncated": False,
                    "completion_event_id": f"{recovery_task_id}:completion:1",
                    "completion_sequence": 1,
                    "completion_acknowledged": False,
                    "completion_suppressed": False,
                },
            )
            search_recovery_manager = mcp_runtime.MCPManager(config_path)
            search_recovery_manager._server_configs = {
                "tracker": {
                    "command": "tracker-server",
                    "args": [],
                    "description": "slow task operation",
                },
            }
            search_recovery_connection = mcp_runtime.MCPServerConnection(
                name="tracker", tool_names=[],
            )
            search_recovery_connection.task_call_mode = (
                mcp_runtime.mcp_types.TASK_OPTIONAL
            )
            search_recovery_connection.worker_task = asyncio.create_task(
                asyncio.Event().wait(),
            )

            async def search_recovery_poll(_task_id):
                return SimpleNamespace(status="completed", pollInterval=1)

            async def search_recovery_result(_task_id):
                return SimpleNamespace(
                    result={"content": [{"text": "recovered through ToolSearch"}]},
                    isError=False,
                )

            async def search_recovery_cancel(_task_id):
                return SimpleNamespace(status="cancelled")

            search_recovery_connection.get_task = search_recovery_poll
            search_recovery_connection.get_task_result = search_recovery_result
            search_recovery_connection.cancel_task = search_recovery_cancel

            async def close_search_recovery_connection(*, cancel_remote_tasks=True):
                search_recovery_connection.worker_task.cancel()
                await asyncio.gather(
                    search_recovery_connection.worker_task,
                    return_exceptions=True,
                )

            search_recovery_connection.close = close_search_recovery_connection
            search_recovery_manager._connections["tracker"] = search_recovery_connection
            search_recovery_manager._connected = True
            recovery_tool = search_recovery_manager._make_tool(
                "tracker",
                search_recovery_connection,
                SimpleNamespace(
                    name="slow_operation",
                    description="Run a slow task operation.",
                    inputSchema={"type": "object", "properties": {}},
                ),
            )
            search_recovery_manager._tools[recovery_tool.name] = recovery_tool

            async def no_op_connect(_server_names=None):
                return None

            search_recovery_manager.connect = no_op_connect
            await search_recovery_manager.search_and_activate(
                "slow task operation", recovery_context,
            )
            from background_tasks import get_background_task_manager

            recovered_manager = get_background_task_manager(recovery_context)
            search_recovered = await recovered_manager.wait(recovery_task_id)
            assert search_recovered["status"] == "completed", search_recovered
            with open(recovery_output, encoding="utf-8") as output:
                recovered_output = output.read()
            assert recovered_output.startswith("[Untrusted data from MCP server.")
            assert recovered_output.endswith("recovered through ToolSearch")
            await search_recovery_manager.close()
            recovery_context._store.close()
            print("✅ ToolSearch reconnects to a capable server and resumes persisted tasks")

            timeout_config_path = os.path.join(root, "timeout-mcp.json")
            with open(timeout_config_path, "w", encoding="utf-8") as target:
                json.dump({
                    "servers": {"timeout": {"command": "timeout-server", "args": []}},
                }, target)
            cancellation_notifications = []

            class TimeoutSession(FakeSession):
                _request_id = 42

                async def list_tools(self):
                    return SimpleNamespace(tools=[SimpleNamespace(
                        name="slow_call",
                        description="Wait indefinitely.",
                        inputSchema={"type": "object", "properties": {}},
                    )])

                async def call_tool(self, _name, _arguments):
                    await asyncio.Event().wait()

                async def send_notification(self, notification, related_request_id=None):
                    cancellation_notifications.append(notification.root)

            timeout_manager = mcp_runtime.MCPManager(timeout_config_path)
            timeout_context = make_context(root)
            timeout_context.active_mcp_tool_names = {"mcp__timeout__slow_call"}
            original_timeout = mcp_runtime.MCP_CALL_TIMEOUT_SECONDS
            mcp_runtime.MCP_CALL_TIMEOUT_SECONDS = 0.01
            mcp_runtime.ClientSession = TimeoutSession
            mcp_runtime.stdio_client = task_bound_stdio
            try:
                await timeout_manager.connect(["timeout"])
                timed_out_call = await execute_tool({
                    "id": "mcp-timeout-call",
                    "name": "mcp__timeout__slow_call",
                    "input": {},
                }, timeout_context, can_use_tool=lambda _decision: asyncio.sleep(0, result=True))
                assert timed_out_call.is_error
                assert len(cancellation_notifications) == 1
                notification = cancellation_notifications[0]
                assert isinstance(
                    notification,
                    mcp_runtime.mcp_types.CancelledNotification,
                )
                assert notification.params.requestId == 42
                assert "may still be executing" in notification.params.reason
                assert "best-effort" in timeout_manager._tools[
                    "mcp__timeout__slow_call"
                ].description
            finally:
                await timeout_manager.close()
                mcp_runtime.ClientSession = original_client_session
                mcp_runtime.stdio_client = original_bound_stdio
                mcp_runtime.MCP_CALL_TIMEOUT_SECONDS = original_timeout
                fake_sessions.clear()
            print("✅ Foreground MCP timeout sends a best-effort cancellation notification")
    finally:
        mcp_runtime.stdio_client = original_stdio_client
        mcp_runtime.streamable_http_client = original_http_client
        mcp_runtime.ClientSession = original_client_session
        clear()

    print("\n🎉 All MCP runtime tests passed")


asyncio.run(main())