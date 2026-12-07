# Changelog

All notable changes to **Nerve (`nerve-xray`)** are documented in this file.

## [2.0.0] - 2026-12-08

### Added
- **Zero-Code Preload Runner (`nerve-xray run -- <command>`):** Auto-instruments Node HTTP servers, `fetch`, `node:http`/`https`, `pg`, `mysql2`, `ioredis`, and `mongoose` via `--import` preload without modifying user code.
- **Embedded MCP Server (`POST /mcp`, `GET /mcp/info`, `nerve-xray mcp`):** Full JSON-RPC 2.0 server over HTTP and stdio with 6 tools (`nerve_list_traces`, `nerve_get_latest_anomalies`, `nerve_inspect_trace`, `nerve_read_span_source`, `nerve_replay_and_verify`, `nerve_get_route_stats`).
- **1-Click Request Replay & Before/After Diff:** Captures server-only `ReplaySnapshot`s and computes `TraceDiff` (`POST /api/traces/:id/replay`) with live `ReplayDiffBanner` UI.
- **Event-Loop & Memory Spike Detection:** Uses `node:perf_hooks` `monitorEventLoopDelay` and V8 heap sampling to detect `EVENT_LOOP_BLOCK` and `MEMORY_SPIKE` anomalies plus live `RUNTIME_HEALTH` status pill.
- **Live Route Performance Analytics (`Route Stats` view):** Per-endpoint `p50` / `p95` / `max` latency, error rate, average DB queries, and click-to-inspect filtering.
- **Bulk "Copy All Issues" AI Fix Prompt:** Deduplicates and ranks all issues across buffered traces or within a single trace into one structured Markdown prompt.
- **Shareable Trace Export & Import JSON:** Export buffered traces as JSON and re-import them into any Nerve UI session.
- **Hybrid Cross-Platform 7-IDE Launcher (`POST /api/open-editor`):** Supports Antigravity, VS Code, Cursor, Windsurf, Zed, WebStorm, and custom command templates with `shell: false` CLI launch and protocol URI fallback.
- **Standalone Zero-Org Package:** Bundled CLI (`bin`), preload hooks, UI assets, and self-contained `.d.ts` types directly in `nerve-xray` with only `ws` as a runtime dependency.

## [0.1.0] - 2026-12-07

### Added
- Initial v1 release with `AsyncLocalStorage` context manager, Express/Next.js/generic adapters, N+1/Waterfall/Slow/Duplicate/Error anomaly engine, React Flow Circuit Board, Waterfall Timeline, and CLI `demo`/`doctor`.
