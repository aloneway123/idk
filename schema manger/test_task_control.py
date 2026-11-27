"""Offline tests for TaskList and approval-gated TaskStop."""
import asyncio
import json
import os
import tempfile
import time

from execute import execute_tool
from background_tasks import (
    BackgroundTaskError,
    BackgroundTaskManager,
    MAX_CHILD_BACKGROUND_OUTPUT_BYTES,
    MAX_CHILD_BACKGROUND_TASKS,
    MAX_CHILD_BACKGROUND_TIMEOUT_MS,
    close_owned_task_managers,
    get_background_task_manager,
)
from registry import clear, register
from state import AppState, FileStateCache, ToolPermissionContext
from store import Store
from tool import ToolUseContext
from tools.bash import BashTool
from tools.task_control import (
    TaskAdoptTool, TaskForgetTool, TaskListTool, TaskStopTool,
)


approval_messages = []


async def approve(_decision):
    approval_messages.append(_decision.message)
    return True


async def main():
    clear()
    register(BashTool)
    register(TaskListTool)
    register(TaskStopTool)
    register(TaskForgetTool)
    register(TaskAdoptTool)
    with tempfile.TemporaryDirectory() as root:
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
            session_id="task-control-test",
        )
        context._store = Store(os.path.join(root, "agent.db"))

        launched = await execute_tool({
            "id": "bash-1",
            "name": "Bash",
            "input": {
                "command": "sleep 60",
                "timeout": 60_000,
                "run_in_background": True,
            },
        }, context, approve)
        assert not launched.is_error, launched.result_message.content
        task = context._background_task_manager.list_tasks()[0]

        listed = await execute_tool({
            "id": "list-1",
            "name": "TaskList",
            "input": {"include_completed": False},
        }, context, approve)
        assert not listed.is_error
        listing = json.loads(listed.result_message.content)
        assert listing["tasks"][0]["task_id"] == task["task_id"]
        print("✅ TaskList returns owned active handles")

        child_manager = BackgroundTaskManager(
            context._store,
            "child-session",
            root,
            owner_agent_id="child-agent",
            parent_session_id=context.session_id,
            parent_session_chain=[context.session_id],
            owner_chain=["child-agent"],
        )
        child_record = await child_manager.start(
            "sleep 10",
            timeout_ms=10_000,
            description="child-owned monitor record",
            owner_agent_id="child-agent",
            task_type="monitor",
        )
        context._background_task_managers[
            ("child-session", os.path.realpath(root), "child-agent")
        ] = child_manager
        child_listed = await execute_tool({
            "id": "list-children",
            "name": "TaskList",
            "input": {"include_children": True},
        }, context, approve)
        child_listing = json.loads(child_listed.result_message.content)
        assert any(
            item["task_id"] == child_record["task_id"]
            for item in child_listing["tasks"]
        )
        child_stopped = await execute_tool({
            "id": "stop-child",
            "name": "TaskStop",
            "input": {"task_id": child_record["task_id"]},
        }, context, approve)
        assert json.loads(child_stopped.result_message.content)["task"]["status"] == "cancelled"
        print("✅ Parent TaskList and TaskStop are limited to persisted descendants")

        quota_context = type("ChildQuotaContext", (), {
            "_store": context._store,
            "session_id": "quota-child-session",
            "project_root": root,
            "agent_id": "quota-child",
            "agent_type": "task_worker",
            "parent_agent_id": context.agent_id,
            "parent_session_id": context.session_id,
            "parent_session_chain": [context.session_id],
            "owner_chain": ["quota-child"],
        })()
        quota_manager = get_background_task_manager(quota_context)
        assert quota_manager.max_active == MAX_CHILD_BACKGROUND_TASKS == 6
        assert quota_manager.max_output_bytes == MAX_CHILD_BACKGROUND_OUTPUT_BYTES
        assert quota_manager.max_task_timeout_ms == MAX_CHILD_BACKGROUND_TIMEOUT_MS
        try:
            await quota_manager.start("sleep 1", timeout_ms=1_000)
            raise AssertionError("Task workers must not start an unsandboxed handle")
        except BackgroundTaskError as error:
            assert "explicitly adoption-enabled sandboxed Bash" in str(error)
        with tempfile.TemporaryDirectory(prefix="quota-sandbox-") as quota_sandbox:
            try:
                await quota_manager.start(
                    "sleep 1",
                    timeout_ms=MAX_CHILD_BACKGROUND_TIMEOUT_MS + 1,
                    sandbox_root=quota_sandbox,
                    allow_adoption=True,
                )
                raise AssertionError("child task runtime cap must be enforced")
            except BackgroundTaskError as error:
                assert "timeout" in str(error)
        nested_quota_context = type("NestedQuotaContext", (), {
            "_store": context._store,
            "session_id": "nested-quota-session",
            "project_root": root,
            "agent_id": "nested-worker",
            "agent_type": "task_worker",
            "owner_chain": ["root-worker", "nested-worker"],
        })()
        try:
            get_background_task_manager(nested_quota_context)
            raise AssertionError("Task worker nesting must stop at depth one")
        except BackgroundTaskError as error:
            assert "nesting is limited to depth 1" in str(error)
        print("✅ Child handle count, output, timeout, and sandbox-launch caps are enforced")

        sandbox_workspace = tempfile.TemporaryDirectory(prefix="adoptable-task-")
        adoption_manager = BackgroundTaskManager(
            context._store,
            "adoption-child-session",
            root,
            owner_agent_id="adoption-child",
            parent_agent_id=context.agent_id,
            parent_session_id=context.session_id,
            parent_session_chain=[context.session_id],
            owner_chain=["adoption-child"],
        )
        adoptable = await adoption_manager.start(
            "sleep 60",
            timeout_ms=60_000,
            owner_agent_id="adoption-child",
            sandbox_root=sandbox_workspace.name,
            sandbox_workspace=sandbox_workspace,
            allow_adoption=True,
        )
        context._background_task_managers[
            ("adoption-child-session", os.path.realpath(root), "adoption-child")
        ] = adoption_manager
        child_context = type("ChildContext", (), {
            "session_id": "adoption-child-session",
            "agent_id": "adoption-child",
            "project_root": root,
            "_background_task_managers": context._background_task_managers,
        })()
        await close_owned_task_managers(child_context)
        assert adoption_manager._closed is False
        assert adoption_manager._records[adoptable["task_id"]]["awaiting_adoption"]
        assert os.path.isdir(sandbox_workspace.name)
        adopted = await execute_tool({
            "id": "adopt-child-task",
            "name": "TaskAdopt",
            "input": {"task_id": adoptable["task_id"]},
        }, context, approve)
        assert not adopted.is_error, adopted.result_message.content
        adopted_record = adoption_manager._records[adoptable["task_id"]]
        assert adopted_record["adopted_by_agent_id"] == context.agent_id
        assert adopted_record["sandboxed"] is True
        assert "Adopt sandboxed descendant" in approval_messages[-1]
        print("✅ Parent adoption preserves the sandbox and requires approval")

        not_adopted = await execute_tool({
            "id": "reject-unapproved-adoption",
            "name": "TaskAdopt",
            "input": {"task_id": child_record["task_id"]},
        }, context, approve)
        assert not_adopted.is_error
        assert "adoption" in not_adopted.result_message.content.lower()

        expiry_workspace = tempfile.TemporaryDirectory(prefix="expiry-child-task-")
        expires_unadopted = await adoption_manager.start(
            "sleep 10",
            timeout_ms=10_000,
            owner_agent_id="adoption-child",
            sandbox_root=expiry_workspace.name,
            sandbox_workspace=expiry_workspace,
            allow_adoption=True,
        )
        await close_owned_task_managers(child_context)
        expiry_record = adoption_manager._records[expires_unadopted["task_id"]]
        assert expiry_record["awaiting_adoption"]
        expiry_record["adoption_deadline"] = time.time() - 1
        await adoption_manager._expire_unadopted_handle(
            expires_unadopted["task_id"], expiry_record["adoption_deadline"],
        )
        assert expiry_record["status"] == "cancelled"
        assert expiry_record["terminal_cause"] == "owner_ended"
        print("✅ Unadopted child handles stop after the bounded grace period")

        await execute_tool({
            "id": "list-adopted-child",
            "name": "TaskList",
            "input": {"include_children": True, "include_completed": False},
        }, context, approve)
        adopted_stopped = await execute_tool({
            "id": "stop-adopted-child",
            "name": "TaskStop",
            "input": {"task_id": adoptable["task_id"]},
        }, context, approve)
        assert json.loads(adopted_stopped.result_message.content)["task"]["status"] == "cancelled", adopted_stopped.result_message.content
        assert not os.path.exists(sandbox_workspace.name)
        forgotten_adopted = await execute_tool({
            "id": "forget-adopted-child",
            "name": "TaskForget",
            "input": {"task_id": adoptable["task_id"]},
        }, context, approve)
        assert not forgotten_adopted.is_error, forgotten_adopted.result_message.content
        assert not os.path.exists(adoptable["output_file"])
        await adoption_manager.close()

        stopped = await execute_tool({
            "id": "stop-1",
            "name": "TaskStop",
            "input": {"task_id": task["task_id"]},
        }, context, approve)
        assert not stopped.is_error, stopped.result_message.content
        assert json.loads(stopped.result_message.content)["task"]["status"] == "cancelled"
        assert "Stop background task" in approval_messages[-1]
        print("✅ TaskStop requests approval and terminates the owned process")

        forgotten = await execute_tool({
            "id": "forget-1",
            "name": "TaskForget",
            "input": {"task_id": task["task_id"]},
        }, context, approve)
        assert not forgotten.is_error, forgotten.result_message.content
        assert json.loads(forgotten.result_message.content) == {
            "forgotten_task_id": task["task_id"],
            "output_deleted": True,
        }
        assert "permanently delete" in approval_messages[-1]
        assert not os.path.exists(task["output_file"])
        assert not context._background_task_manager.list_tasks()
        print("✅ TaskForget asks approval and deletes the completed task output")

        await context._background_task_manager.close()
        await child_manager.close()
        context._store.close()
    clear()


asyncio.run(main())
