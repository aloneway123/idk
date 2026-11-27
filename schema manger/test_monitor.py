"""Offline tests for bounded Monitor command events and URL policy."""
import asyncio
import os
import tempfile
from unittest.mock import AsyncMock, patch

import chainlit_app
from execute import execute_tool
from registry import clear, register
from state import AppState, FileStateCache, ToolPermissionContext
from store import Store
from tool import ToolUseContext
from tools.monitor import MonitorInput, MonitorTool, _resolve_public_websocket_target
from websockets.asyncio.server import serve


async def approve(_decision):
    return True


async def main():
    clear()
    register(MonitorTool)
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
            session_id="monitor-test",
        )
        context._store = Store(os.path.join(root, "agent.db"))
        context.query_tracking = {"chainId": "monitor-test-turn"}
        events = []
        context.on_background_monitor_event = events.append

        result = await execute_tool({
            "id": "monitor-1",
            "name": "Monitor",
            "input": {
                "command": "printf 'ready\\n'; sleep 0.1; printf 'done\\n'",
                "timeout_ms": 2_000,
                "description": "monitor test",
            },
        }, context, approve)
        assert not result.is_error, result.result_message.content
        task = context._background_task_manager.list_tasks()[0]
        assert task["type"] == "monitor"
        finished = await context._background_task_manager.wait(task["task_id"])
        assert finished["status"] == "completed", finished
        assert [event["message"] for event in events] == ["ready", "done"]
        assert all(event["untrusted"] for event in events)
        with open(finished["output_file"], encoding="utf-8") as output:
            assert output.read() == "ready\ndone\n"
        print("✅ Monitor streams bounded untrusted line events and retains output")

        stop_event_ready = asyncio.Event()
        stop_events = []

        def capture_stop_event(event):
            stop_events.append(event)
            stop_event_ready.set()

        running_monitor = await context._background_task_manager.start(
            "printf 'queued before stop\\n'; exec sleep 10",
            timeout_ms=10_000,
            task_type="monitor",
            on_output=capture_stop_event,
        )
        await asyncio.wait_for(stop_event_ready.wait(), timeout=2)
        queued_wake = context._store.persist_process_wake(
            context.session_id,
            root,
            None,
            [stop_events[0]],
            lambda fresh: fresh[0]["message"],
        )
        assert queued_wake["state"] == "queued"
        await context._background_task_manager.stop(running_monitor["task_id"])
        assert not context._store.claim_process_wake(queued_wake["wake_id"])
        assert context._store.list_process_wake_turns(
            context.session_id, root, states=("suppressed",),
        )[0]["wake_id"] == queued_wake["wake_id"]
        print("✅ Stopping a Monitor suppresses its queued wake before turn start")

        launch_marker = os.path.join(root, "monitor-launch-count.txt")
        replay_command = f"printf x >> {launch_marker!r}; sleep 0.1"
        replay_input = {
            "command": replay_command,
            "timeout_ms": 2_000,
            "description": "idempotent monitor",
        }
        first_replay = await execute_tool({
            "id": "monitor-replay-call",
            "name": "Monitor",
            "input": replay_input,
        }, context, approve)
        second_replay = await execute_tool({
            "id": "monitor-replay-call",
            "name": "Monitor",
            "input": replay_input,
        }, context, approve)
        assert first_replay.result_message.content == second_replay.result_message.content
        replay_task = next(
            task for task in context._background_task_manager.list_tasks()
            if task["description"] == "idempotent monitor"
        )
        await context._background_task_manager.wait(replay_task["task_id"])
        assert open(launch_marker, encoding="utf-8").read() == "x"
        print("✅ Replayed Monitor calls reuse one handle and one launch")

        async def websocket_handler(connection):
            await connection.send("websocket ready")
            await connection.close()

        events.clear()
        async with serve(websocket_handler, "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            ws_task = await context._background_task_manager.start_websocket_monitor(
                f"ws://127.0.0.1:{port}/events",
                resolved_host="127.0.0.1",
                port=port,
                hostname="127.0.0.1",
                timeout_ms=2_000,
                on_output=events.append,
            )
            ws_result = await context._background_task_manager.wait(ws_task["task_id"])
            assert ws_result["status"] == "completed", ws_result
            assert context._background_task_manager._records[
                ws_task["task_id"]
            ]["terminal_cause"] == "natural_exit"
            assert events[-1]["message"] == "websocket ready"
        print("✅ WebSocket monitor emits frames and completes on clean close")

        delivered_messages = []

        class FakeMessage:
            def __init__(self, content):
                self.content = content

            async def send(self):
                delivered_messages.append(self.content)

        websocket_event = events[-1]
        context._pending_monitor_events = [websocket_event]
        context._monitor_flush_scheduled = True
        with patch.dict(os.environ, {"AGENT_MONITOR_AUTO_WAKE": "0"}), \
             patch.object(chainlit_app.cl, "Message", FakeMessage):
            await chainlit_app._flush_monitor_events(context)
        assert delivered_messages
        assert not context._store.has_pending_process_event(
            context.session_id, root, websocket_event["event_id"],
        )
        print("✅ Chainlit surfaces and acknowledges a persisted Monitor event")

        manager = context._background_task_manager
        completion_events = []
        for task_id in ("bcompletion01", "bcompletion02"):
            record = {
                "schema_version": "1.0",
                "task_id": task_id,
                "type": "local_bash",
                "status": "completed",
                "owner_agent_id": None,
                "completion_event_id": f"{task_id}:completion:1",
                "completion_acknowledged": False,
                "completion_suppressed": False,
                "notify_completion": True,
                "output_file": os.path.join(root, f"{task_id}.log"),
            }
            manager._save(record)
            completion_events.append({
                "event_id": record["completion_event_id"],
                "type": "process_completed",
                "task_id": task_id,
                "session_id": context.session_id,
                "owner_agent_id": None,
                "status": "completed",
                "exit_code": 0,
                "output_file": record["output_file"],
                "sequence": 1,
            })
        context._agent_turn_lock = asyncio.Lock()
        context._pending_background_events = completion_events
        context._background_flush_scheduled = True
        context._background_task_managers = {
            (context.session_id, os.path.realpath(root), None): manager,
        }
        delivered_messages.clear()
        with patch.object(chainlit_app.cl, "Message", FakeMessage), \
             patch.object(chainlit_app, "_run_agent_turn", new_callable=AsyncMock) as run_turn:
            await chainlit_app._flush_background_task_events(context)
        assert run_turn.await_count == 1
        assert all(task_id in run_turn.await_args.args[0] for task_id in (
            "bcompletion01", "bcompletion02",
        ))
        assert all(
            context._store.get_process_task(
                context.session_id, root, task_id,
            )["completion_acknowledged"]
            for task_id in ("bcompletion01", "bcompletion02")
        )
        assert len(delivered_messages) == 1
        print("✅ Chainlit coalesces simultaneous task completions into one turn")

        for unsafe in (
            "ws://public.example/socket",
            "wss://user:pass@example.com/socket",
            "wss://example.com/socket?token=x",
        ):
            try:
                MonitorInput(ws_url=unsafe)
                raise AssertionError(f"unsafe WebSocket URL accepted: {unsafe}")
            except ValueError:
                pass
        try:
            _resolve_public_websocket_target("wss://127.0.0.1/socket")
            raise AssertionError("loopback WebSocket target accepted")
        except ValueError as error:
            assert "non-public" in str(error)
        print("✅ Monitor rejects insecure and non-public WebSocket targets")

        await context._background_task_manager.close()
        context._store.close()
    clear()


asyncio.run(main())
