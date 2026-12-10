# Changelog

All notable changes to **Nerve (`nerve-xray`)** are documented in this file.

## [2.2.0] - 2026-12-10

### Added
- **LLM Cost, Token & TTFT X-Ray (`packages/core/src/collectors/llm.ts`):** Auto-detects OpenAI, Anthropic, Google Gemini, Mistral, Cohere, and Ollama `fetch` requests, captures tokens, TTFT, and estimated USD cost on `'llm'` spans, and flags `LLM_STORM` and `EXPENSIVE_LLM` anomalies.
- **Watch & Auto-Replay on Save (`nerve-xray run --watch`, `packages/core/src/watcher.ts`):** Watches source files safely across platforms and automatically re-fires the latest replayable trace on save, emitting live `AUTO_REPLAY` updates.
- **Concurrent Stress Replay (`POST /api/traces/:id/stress`, `nerve_stress_replay`, Dashboard `Stress ×25`):** Executes bounded concurrent load bursts (`1..100`) and computes `p50`/`p95`/`p99`, req/s throughput, error counts, and breaking-point concurrency.
- **SQL `EXPLAIN` & Index Generator (`POST /api/explain`, `nerve_explain_query`, Dashboard `Explain SQL`):** Validates strictly single-statement read-only `SELECT` queries, detects full table scans, and generates copyable `CREATE INDEX` DDL.
- **Zero-Code DB Wire-Protocol Proxy (`nerve-xray db-proxy`, `packages/core/src/db-proxy.ts`):** TCP proxy sniffing PostgreSQL v3, Redis RESP (with `AUTH` redaction), and MySQL queries with first-response timing.
- **Git Commit Performance Comparison (`nerve-xray compare`, `packages/core/src/compare.ts`):** Compares route average/p95 latency, DB query counts, and anomalies across Git refs using temporary `git worktree` sandboxes.
- **VS Code / Cursor / Antigravity Inline CodeLens Extension (`packages/vscode-extension`):** Zero-dependency TypeScript extension displaying inline anomaly CodeLens actions, Problem diagnostics, and live runtime lag status bar.
- **W3C `traceparent` Distributed Mesh (`packages/core/src/traceparent.ts`):** Injects and correlates standard W3C `traceparent` headers across outgoing HTTP/fetch calls and incoming traces, plus `GET /api/stats` route + link summaries.
- **Live Terminal Monitor (`nerve-xray top`, `packages/core/src/tui.ts`):** Full-screen ANSI terminal monitor displaying event-loop lag, V8 heap usage, slowest routes, and incoming traces.
- **Payload Overfetch & `SELECT *` Detector (`OVERFETCH_PAYLOAD`):** Flags oversized JSON payloads (`>= 512 KB`) and unprojected slow/large `SELECT *` queries.

## [2.1.0] - 2026-12-09

### Added
- **Universal OTLP/HTTP Receiver (`POST /v1/traces`, `nerve-xray listen`):** Ingests OpenTelemetry JSON traces from Python, Go, Rust, Java, .NET, PHP, and Ruby backends with zero Docker/Collector dependencies, mapping SQL/HTTP conventions, exception events, and `code.filepath:code.lineno` into Nerve's analyzer and MCP tools.
- **Transparent Zero-SDK HTTP Proxy (`nerve-xray proxy --target <url>`):** Local reverse proxy capturing latency, status codes, redacted headers/queries, and proxy-routed `ReplaySnapshot`s for 1-click Replay & Diff on any backend stack.
- **CI / Pre-Push Performance Gate (`nerve-xray check --fail-on critical|warning -- <cmd>`):** Runs any test or verification suite under Nerve instrumentation and fails CI with route/file diagnostics when critical/warning anomalies occur.
- **Snapshot Export & Import Endpoints (`GET /api/export`, `POST /api/import`):** Shareable redacted `.nerve.json` (`nerve-snapshot/v1`) trace exports across Nerve dashboard instances.
- **Interactive Landing Page (`website/`):** Built with React, Vite, Shiki, HTML5 Canvas topologies, Optical Route X-Ray Lens, Dark/Light themes, and `⌘K` command bar (`https://nerve-v1.vercel.app`).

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
