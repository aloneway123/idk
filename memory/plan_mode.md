# Session Log: 2026-12-03

## Scope

Work resumed from the post-Nov 25 Schema Manager plan and the prior Nov 28 agent session. The prior session had completed MCP discovery/resource work and stopped while adding legacy `notifications/tools/list_changed` refresh coverage. No pre-Nov 25 roadmap work was intentionally resumed.

## Completed And Verified

- Located the prior Nov 28 session in local session history. Its direction was to implement the MCP discovery gaps, then run tests and repair ripple effects.
- Fixed a stale assertion in `schema manger/test_mcp_runtime.py`: after a successful retry refresh, the active descriptor hash must match the newly refreshed descriptor, not the older one captured before refresh.
- Added project-scoped durable MCP catalog snapshots to `schema manger/store.py`. Snapshots are bounded and validated, have a content hash and stale/error fields, reject extra credential-bearing fields and mismatched server identity, and are ignored if their payload hash is corrupted.
- Wired the Store into the MCP manager from query context. Successful initial discovery and refresh persist snapshots; failed refreshes mark the last good snapshot stale without replacing it. Restarted managers show stale cached tool names without connecting or making tools callable.
- Fixed exact ToolSearch resolution after restart for collision-hashed tool names by resolving the cached descriptor-to-server mapping.
- Updated `schema manger/test_store.py`, `schema manger/test_mcp_runtime.py`, and `schema manger/query.py` for persistence, restart, collision, stale-refresh, and query binding coverage.
- Updated `memory/plan_mode.md` and `memory/schema-manager-overview.md` with the verified catalog status and the modern-protocol boundary.
- Added an in-progress MCP 2 worker path in `schema manger/mcp_modern_worker.py`, an explicit per-server protocol-generation setting, modern UI controls, an isolated dependency manifest, and a local modern stdio fixture. The worker negotiates with `server/discover`, supports modern tools/resources/prompts, capability-gated `subscriptions/listen`, sends change events to the manager refresh path, and surfaces `InputRequiredResult` without replay.
- Added a host-mediated modern OAuth callback path with worker-side keyring storage. Actual modern OAuth interoperability has not yet been verified.

## Tests And Evidence

- Passed at the time of execution: `test_mcp_runtime.py`, `test_store.py`, `test_query.py`, `test_ui.py`, `test_imports.py`, `test_background_tasks.py`, `test_task_control.py`, and `test_agent_tasks.py`.
- The full offline script sweep stopped at the known `test_code_index.py` fixture issue (zero fixture files indexed). Remaining scripts passed when the two known code-intelligence fixture scripts were skipped.
- The modern MCP 2.3 local stdio wire test passed discovery, tool calls, resource/prompt operations, `subscriptions/listen` and catalog refresh, and no-replay handling for input-required results.
- The modern Tasks lifecycle test is **not passing yet**. The latest investigation shows `execution.taskSupport` is lost at the modern worker/`ClientSession.list_tools()` serialization boundary, so the parent correctly keeps the call foreground and the test cannot find the expected persisted task handle. The modern Task implementation must not be called complete until that is fixed and create/get/result/cancel are verified end to end.
- No live provider calls or configured remote MCP servers were contacted. Windows process-tree termination remains unverified in this Linux environment.

## Mistakes And Corrections

- Initially inspected root-level connector modules while auditing MCP dependencies, despite the user's request to work within `schema manger/`. After correction, implementation edits stayed within `schema manger/`; the dated record was created in the explicitly requested `memory/` folder.
- Initially chose an isolated MCP 2 worker because Chainlit and the LangChain MCP adapter declared MCP 1.x constraints. The user explicitly authorized installing newer dependencies and ignoring Chainlit compatibility; implementation direction changed accordingly. Do not treat the earlier dependency caution as the final architectural decision.
- An early modern Tasks attempt used the obsolete MCP 1 `capabilities.tasks` and task request models. Investigation of MCP 2.3 and SEP-2663 showed modern Tasks are the `io.modelcontextprotocol/tasks` extension with flat task results and extension opt-in metadata. The implementation and fixture were revised, but the remaining `taskSupport` serialization issue is still open.
- One patch was misapplied into legacy connection methods, producing an `IndentationError`; the legacy methods were restored and `test_mcp_runtime.py` passed afterward.
- FastMCP's stock fixture advertised list-change capability but did not answer `subscriptions/listen`. The worker now treats it as a long-lived stream, waits for an acknowledgement with a short bound, and has a test fixture that acknowledges and publishes a real change event.
- The initial modern resource/prompt calls used legacy `cursor=` arguments. MCP 2.3 requires `PaginatedRequestParams`; this was corrected and the modern wire tests passed.

## Next Action

Fix preservation of per-tool `execution.taskSupport` from the MCP 2 worker response through `ClientSession.list_tools()` and the manager descriptor adapter. Then rerun `test_mcp_modern_runtime.py`, confirm durable Task creation/completion/cancellation, and only then update the handoffs to mark modern Tasks complete. Do not claim live interoperability from local wire fixtures.
