"""Offline tests for TaskList and approval-gated TaskStop."""
import asyncio
import json
import os
import tempfile

from execute import execute_tool
from background_tasks import BackgroundTaskManager
from registry import clear, register
from state import AppState, FileStateCache, ToolPermissionContext
from store import Store
from tool import ToolUseContext
from tools.bash import BashTool
from tools.task_control import TaskForgetTool, TaskListTool, TaskStopTool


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
            "input": {"command": "sleep 10", "run_in_background": True},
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
