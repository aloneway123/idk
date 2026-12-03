"""Local stdio wire test for the isolated MCP 2.x adapter."""
import asyncio
import json
import os
import re
import sys
import tempfile
from types import SimpleNamespace

import mcp_runtime
from execute import execute_tool
from registry import register, unregister
from state import AppState, FileStateCache, ToolPermissionContext
from store import Store
from tool import ToolUseContext
from background_tasks import get_background_task_manager


def _context(root: str) -> ToolUseContext:
    state = AppState(
        messages=[],
        tool_permission_context=ToolPermissionContext(mode="bypassPermissions"),
        read_file_cache=FileStateCache(),
    )
    context = ToolUseContext(
        get_app_state=lambda: state,
        set_app_state=lambda _update: None,
        read_file_state=state.read_file_cache,
        project_root=root,
    )
    context.session_id = "modern-mcp-wire-test"
    context.active_mcp_tool_names = set()
    context.active_mcp_descriptor_hashes = {}
    return context


async def _main() -> None:
    modern_python = os.environ.get("AGENT_MCP_MODERN_PYTHON")
    modern_path = os.environ.get("AGENT_MCP_MODERN_PYTHONPATH")
    if not modern_python or not modern_path:
        print("⏭️ Modern MCP wire test skipped; configure AGENT_MCP_MODERN_PYTHON and AGENT_MCP_MODERN_PYTHONPATH")
        return
    if not os.path.isfile(modern_python) or not os.path.isdir(modern_path):
        raise RuntimeError("Modern MCP test interpreter or package path is invalid")

    previous_python = os.environ.get("AGENT_MCP_MODERN_PYTHON")
    previous_path = os.environ.get("AGENT_MCP_MODERN_PYTHONPATH")
    os.environ["AGENT_MCP_MODERN_PYTHON"] = modern_python
    os.environ["AGENT_MCP_MODERN_PYTHONPATH"] = modern_path
    with tempfile.TemporaryDirectory(prefix="schema-manager-modern-mcp-") as root:
        config_path = os.path.join(root, "mcp.json")
        with open(config_path, "w", encoding="utf-8") as target:
            json.dump({"servers": {
                "modern-fixture": {
                    "transport": "stdio",
                    "protocol_generation": "modern",
                    "command": modern_python,
                    "args": [os.path.join(os.path.dirname(__file__), "mcp_modern_fixture_server.py")],
                    "env": {"PYTHONPATH": modern_path},
                    "oauth": False,
                    "description": "Local modern protocol fixture.",
                },
            }}, target)
        manager = mcp_runtime.MCPManager(config_path)
        context = _context(root)
        context.mcp_manager = manager
        context._store = Store(os.path.join(root, "agent-store.db"))
        try:
            await manager.connect(["modern-fixture"])
            connection = manager._connections["modern-fixture"]
            assert connection.protocol_generation.startswith("modern:")
            assert "2026-07-28" in connection.supported_versions
            assert connection.subscriptions_active, connection.subscription_error_type
            names = await manager.refresh_server_tools("modern-fixture")
            tool_name = next(name for name in names if name.endswith("__greet"))
            await manager.search_and_activate(f"select:{tool_name}", context)
            context.active_mcp_tool_names.add(tool_name)
            context.active_mcp_descriptor_hashes[tool_name] = manager._tools[
                tool_name
            ].mcp_info["descriptorHash"]
            response = await execute_tool({
                "id": "modern-wire-call",
                "name": tool_name,
                "input": {"name": "Ada"},
            }, context, can_use_tool=lambda _decision: asyncio.sleep(0, result=True))
            assert not response.is_error, response
            assert "Hello, Ada." in response.result_message.content
            remote_connection = manager._connections["modern-fixture"]
            assert remote_connection.task_call_mode == mcp_runtime.MCP_TASK_OPTIONAL, (
                remote_connection.negotiated_capabilities
            )
            task_tool_name = next(
                name for name in remote_connection.tool_names
                if name.endswith("__delayed_echo")
            )
            assert manager._tools[task_tool_name].mcp_info["taskSupport"] == "optional", (
                manager._tools[task_tool_name].mcp_info,
                remote_connection.tool_task_support,
            )
            await manager.search_and_activate(f"select:{task_tool_name}", context)
            task_response = await execute_tool({
                "id": "modern-background-task",
                "name": task_tool_name,
                "input": {"value": "durable"},
            }, context, can_use_tool=lambda _decision: asyncio.sleep(0, result=True))
            assert not task_response.is_error, task_response
            task_id_match = re.search(r"MCP task `([^`]+)`", task_response.result_message.content)
            assert task_id_match, task_response.result_message.content
            task_manager = get_background_task_manager(context)
            completed_task = await task_manager.wait(task_id_match.group(1))
            assert completed_task["status"] == "completed", completed_task
            with open(completed_task["output_file"], encoding="utf-8") as task_output:
                assert task_output.read() == "Echo: durable"
            print("✅ Modern MCP Tasks persist, poll, and fetch through the process-handle manager")

            required_tool = manager._make_tool(
                "modern-fixture",
                remote_connection,
                SimpleNamespace(
                    name="required_operation",
                    description="Requires modern Tasks.",
                    inputSchema={"type": "object", "properties": {}},
                    execution=SimpleNamespace(taskSupport="required"),
                ),
            )
            register(required_tool)
            context.active_mcp_tool_names.add(required_tool.name)
            context.active_mcp_descriptor_hashes[required_tool.name] = required_tool.mcp_info[
                "descriptorHash"
            ]
            try:
                required_result = await execute_tool({
                    "id": "modern-required-task",
                    "name": required_tool.name,
                    "input": {},
                }, context, can_use_tool=lambda _decision: asyncio.sleep(0, result=True))
                assert required_result.is_error
                assert "requires task execution" in required_result.result_message.content
            finally:
                unregister(required_tool.name, expected=required_tool)
                context.active_mcp_tool_names.discard(required_tool.name)
                context.active_mcp_descriptor_hashes.pop(required_tool.name, None)

            add_tool_name = next(
                name for name in remote_connection.tool_names
                if name.endswith("__add_farewell_tool")
            )
            await manager.search_and_activate(f"select:{add_tool_name}", context)
            revision_before_event = remote_connection.catalog_revision
            remote_connection.catalog_refresh_completed.clear()
            add_tool_response = await execute_tool({
                "id": "modern-add-tool",
                "name": add_tool_name,
                "input": {"name": "Ada"},
            }, context, can_use_tool=lambda _decision: asyncio.sleep(0, result=True))
            assert not add_tool_response.is_error, add_tool_response
            await asyncio.wait_for(
                remote_connection.catalog_refresh_completed.wait(), timeout=3,
            )
            assert remote_connection.catalog_revision == revision_before_event + 1
            farewell_name = next(
                name for name in remote_connection.tool_names
                if name.endswith("__farewell")
            )
            refreshed_selection = await manager.search_and_activate(
                f"select:{farewell_name}", context,
            )
            assert farewell_name in refreshed_selection
            print("✅ Subscriptions/listen forwards tool changes into atomic catalog refresh")
            modern_resources = await manager.list_resources("modern-fixture", limit=10)
            assert any(item["uri"] == "docs://guide/start" for item in modern_resources)
            modern_resource = await manager.read_resource(
                "modern-fixture", "docs://guide/start",
            )
            assert modern_resource["contents"][0]["text"] == "Modern resource content."
            modern_prompts = await manager.list_prompts("modern-fixture", limit=10)
            assert any(item["name"] == "summarize_document" for item in modern_prompts)
            modern_prompt = await manager.get_prompt(
                "modern-fixture", "summarize_document", {"document": "a report"},
            )
            assert "Summarize: a report" in json.dumps(modern_prompt)
            print("✅ Modern resources and prompts use bounded manager adapters")

            original_call_tool = remote_connection.call_tool
            calls_for_input = []

            async def require_input(name, arguments):
                calls_for_input.append((name, arguments))
                return type("InputRequired", (), {
                    "resultType": "input_required",
                    "inputRequests": {"consent": {"message": "Approve this action?"}},
                    "requestState": "opaque-state",
                })()

            remote_connection.call_tool = require_input
            input_required = await execute_tool({
                "id": "modern-input-required",
                "name": tool_name,
                "input": {"name": "Ada"},
            }, context, can_use_tool=lambda _decision: asyncio.sleep(0, result=True))
            remote_connection.call_tool = original_call_tool
            assert input_required.is_error
            assert '"status":"input_required"' in input_required.result_message.content
            assert "Do not retry or replay" in input_required.result_message.content
            assert calls_for_input == [("greet", {"name": "Ada"})]
            print("✅ MCP 2 stateless discovery and stdio tool call pass over the isolated worker")
            print("✅ MCP input-required results are surfaced without replay")
        finally:
            await manager.close()
            context._store.close()
    if previous_python is None:
        os.environ.pop("AGENT_MCP_MODERN_PYTHON", None)
    else:
        os.environ["AGENT_MCP_MODERN_PYTHON"] = previous_python
    if previous_path is None:
        os.environ.pop("AGENT_MCP_MODERN_PYTHONPATH", None)
    else:
        os.environ["AGENT_MCP_MODERN_PYTHONPATH"] = previous_path


if __name__ == "__main__":
    asyncio.run(_main())