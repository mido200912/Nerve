# Nerve (`nerve-xray`)

[![npm version](https://img.shields.io/badge/npm-nerve--xray%20v2.2.0-09090B?style=flat-square&logo=npm)](https://www.npmjs.com/package/nerve-xray)
[![website](https://img.shields.io/badge/website-nerve--v1.vercel.app-D91E36?style=flat-square)](https://nerve-v1.vercel.app)
[![license](https://img.shields.io/badge/license-MIT-10B981?style=flat-square)](./LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D18.18-FAFAFA?style=flat-square)](https://nodejs.org/)
[![typescript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square)](./tsconfig.base.json)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-27272A?style=flat-square)](./CONTRIBUTING.md)

> **Live Runtime X-Ray & AI-Native Performance Instrument for Node.js, TypeScript, and Any OTLP/HTTP Backend.** Watch your backend's nervous system fire in real time, catch N+1 queries, async waterfalls, and event-loop stalls automatically, let your AI coding agent fix and verify them over MCP, and jump straight to the offending line in your IDE.
>
> Live site & interactive showcase: **[nerve-v1.vercel.app](https://nerve-v1.vercel.app)**

---

## Table of Contents

- [Why Nerve?](#why-nerve)
- [Core Capabilities](#core-capabilities)
- [Quickstart (Zero-Code or 2-Line Middleware)](#quickstart-zero-code-or-2-line-middleware)
- [Universal Multi-Language Support (v2.1)](#universal-multi-language-support-v21)
- [CI Performance Gate & Trace Snapshots](#ci-performance-gate--trace-snapshots)
- [Automated Anomaly Detection (10 Detectors)](#automated-anomaly-detection-10-detectors)
- [Dashboard Views & Developer Workflows](#dashboard-views--developer-workflows)
- [v2.2 Workflow Tools (LLM, Stress, SQL Explain, TUI, DB Proxy & IDE Extension)](#v22-workflow-tools-llm-stress-sql-explain-tui-db-proxy--ide-extension)
- [Embedded MCP Server (AI Self-Healing Loop)](#embedded-mcp-server-ai-self-healing-loop)
- [Integrations (Express, Next.js, Manual Spans, Databases)](#integrations)
- [Configuration Reference](#configuration-reference)
- [CLI Reference](#cli-reference)
- [Architecture & Security Model](#architecture--security-model)
- [Playground Demo & Development](#playground-demo--development)
- [Contributing & License](#contributing--license)

---

## Why Nerve?

Traditional APM tools require cloud accounts, Docker sidecars, OpenTelemetry collectors, and heavy instrumentation boilerplate just to see why one local endpoint feels sluggish.

**Nerve (`nerve-xray`)** is a lightweight, local-first runtime X-Ray with **only one runtime dependency (`ws`)**. Drop it into Express or Next.js in two lines—or run any Node.js backend with **zero code changes** via `nerve-xray run`—and open `http://localhost:4319` to inspect live execution circuits, pinpoint N+1 storms, waterfalls, and main-thread stalls, replay requests to verify fixes, and hand surgical context straight to your IDE or AI coding agent.

---

## Core Capabilities

- **Zero-Code Preload Runner (`npx nerve-xray run [--watch] -- <command>`):** Auto-instruments Express, Fastify, Koa, Hono, Next.js, raw `node:http`/`https`, `globalThis.fetch`, `pg`, `mysql2`, `ioredis`, and `mongoose` via an ESM/CJS preload hook without modifying application code, with `--watch` auto-replay on save.
- **LLM Cost, Token & TTFT X-Ray (`v2.2`):** Automatically detects OpenAI, Anthropic, Google Gemini, Mistral, Cohere, and Ollama `fetch` calls, extracts prompt/completion tokens, TTFT, and estimated USD cost, and flags `LLM_STORM` and `EXPENSIVE_LLM`.
- **Concurrent Stress Replay (`Stress ×25` / `nerve_stress_replay`):** Load-tests any captured trace with `25×`–`100×` concurrent workers (`POST /api/traces/:id/stress`) and reports `p50`/`p95`/`p99`, req/s throughput, and breaking-point concurrency.
- **SQL `EXPLAIN` & Index Generator (`nerve_explain_query`):** Safely validates read-only `SELECT` queries (`POST /api/explain`), detects full table scans, and generates exact `CREATE INDEX` DDL directly inside the dashboard and over MCP.
- **Zero-Code DB Wire-Protocol Proxy (`nerve-xray db-proxy`):** Lightweight TCP proxy for PostgreSQL, Redis, and MySQL wire protocols capturing raw queries and response timing without ORM wrappers (with `AUTH` redaction).
- **Git Commit Performance Comparison (`nerve-xray compare`):** Benchmarks route latency, DB query counts, and anomalies across two Git commits/branches via temporary `git worktree` runs.
- **Live Terminal Monitor (`nerve-xray top`) & VS Code / Cursor / Antigravity Extension (`packages/vscode-extension`):** Real-time ANSI terminal TUI dashboard plus inline CodeLens & diagnostic squiggles right above offending source lines.
- **W3C `traceparent` Distributed Mesh:** Propagates standard `traceparent` headers across outgoing `fetch` / `node:http` calls and correlates upstream-to-downstream microservice traces automatically.
- **Universal OTLP/HTTP Receiver (`npx nerve-xray listen`):** Embedded `POST /v1/traces` ingest endpoint on port `4319` for **Python, Go, Rust, Java, .NET, PHP, and Ruby** OpenTelemetry SDKs — full N+1, Waterfall, Slow Span, and MCP triage with zero Docker or Jaeger sidecars.
- **Transparent Zero-SDK HTTP Proxy (`npx nerve-xray proxy`):** Reverse-proxies any local HTTP server (`--target http://127.0.0.1:8000`) to capture live requests and enable 1-click Replay & Diff with zero libraries installed.
- **CI / Pre-Push Performance Gate (`npx nerve-xray check`):** Runs any test or verification script under Nerve instrumentation and exits with code `1` if `critical` (or `warning`) runtime anomalies are detected.
- **Live Circuit Board, Waterfall & Route Stats UI:** Real-time WebSocket-streamed execution DAG (`@xyflow/react` + Dagre) with animated SVG signal pulses, sequential vs. parallel Waterfall Timeline, and per-endpoint `p50` / `p95` / error-rate analytics (`Route Stats`).
- **10 Automated Anomaly Detectors:** Catches `N_PLUS_ONE`, `WATERFALL`, `SLOW_SPAN`, `DUPLICATE_FETCH`, `UNHANDLED_ERROR`, `EVENT_LOOP_BLOCK`, `MEMORY_SPIKE`, `LLM_STORM`, `EXPENSIVE_LLM`, and `OVERFETCH_PAYLOAD` on every completed request.
- **Embedded MCP Server (8 Tools):** Speaks JSON-RPC 2.0 over both HTTP (`POST /mcp`) and `stdio` (`nerve-xray mcp`) with ready-to-copy configs for **Google Antigravity**, **OpenCode**, **Claude Code**, **Gemini CLI**, **Cursor**, and **Windsurf**.
- **1-Click Request Replay & Before/After Diff:** Re-fires captured local requests (`POST /api/traces/:id/replay`) and displays exact latency deltas, DB query count deltas, and resolved anomalies.
- **Bulk & Single AI Fix Prompts:** Copy a surgical debugging prompt for a single anomaly—or click **Copy All Issues** to deduplicate, rank, and export every detected error/bottleneck across all buffered traces in one Markdown brief.
- **Hybrid 7-IDE Deep Opener:** Jumps directly to `file:line:col` in **Antigravity**, **VS Code**, **Cursor**, **Windsurf**, **Zed**, **WebStorm**, or a **Custom Command** via safe `spawn(..., { shell: false })` with automatic protocol URI fallback.
- **Shareable `.nerve.json` Trace Snapshots:** Export redacted traces (`GET /api/export`) and import them into any Nerve instance (`POST /api/import`) for PR reviews and reproducible issue reports.

---

## Quickstart (Zero-Code or 2-Line Middleware)

### Option A: Zero-Code Preload Runner (Works on Any Node.js App)

```bash
npm install -g nerve-xray
# Run inside any Node.js / Express / Fastify / Next.js project:
nerve-xray run -- npm run dev
# or
nerve-xray run -- node server.js
```

Or without global install:

```bash
npx nerve-xray run -- npm run dev
```

### Option B: 2-Line Express Integration

```bash
npm install -D nerve-xray
```

```ts
import express from 'express';
import { nerve } from 'nerve-xray';

const app = express();
app.use(nerve({ port: 4319, autoOpen: false }));
```

Start your server and open **`http://localhost:4319`**.

---

## Automated Anomaly Detection (10 Detectors)

Nerve runs its analyzer (`packages/core/src/analyzer.ts` and `packages/core/src/analyzers/v22.ts`) automatically whenever a trace finishes:

| Anomaly | Severity | Trigger Threshold | Concrete Savings & Fix |
| --- | --- | --- | --- |
| `N_PLUS_ONE` | `critical` | Same normalized `db` query executes `>= 3` times in one trace (strings, numbers, UUIDs, and `IN (...)` lists normalized to `?`) | `sum - avg`; batch with `WHERE id IN (...)`, `JOIN`, or DataLoader |
| `WATERFALL` | `warning` / `critical` | `>= 2` non-N+1 sibling `db`/`http-out` spans execute sequentially (`next.start >= prev.end - 2ms`) totaling `> 120ms` (`critical` if `> 400ms`) | `sum - max`; parallelize with `Promise.all([...])` |
| `SLOW_SPAN` | `warning` / `critical` | Non-root leaf span `> 200ms` (`slowThresholdMs`) or `> 60%` of trace when trace `> 100ms` (`critical` if `> 1000ms` or `> 80%`) | `duration - slowThresholdMs`; cache, tighten timeouts, or move off path |
| `DUPLICATE_FETCH` | `warning` | Identical normalized `http-out` method + URL called `>= 2` times in one request | `sum - avg`; memoize / deduplicate in-flight promise per request |
| `UNHANDLED_ERROR` | `critical` | Any span with `status === 'error'` or `statusCode >= 500` (pinpoints deepest error span) | Guards & structured error handling at exact root-cause line |
| `EVENT_LOOP_BLOCK` | `warning` / `critical` | Max event-loop delay `>= 50ms` (`critical` if `>= 150ms`) via `perf_hooks.monitorEventLoopDelay` | Offload CPU work to `worker_threads`, stream, or chunk async |
| `MEMORY_SPIKE` | `warning` / `critical` | Single-request V8 heap delta `>= 25 MB` (`critical` if `>= 80 MB`) | Stream payloads instead of buffering and bound caches |
| `LLM_STORM` | `warning` / `critical` | `>= 3` `llm` spans in one trace (`critical` if `>= 5` calls or `>= 2000ms` total LLM latency) | Batch prompts, deduplicate calls, or parallelize independent chain steps |
| `EXPENSIVE_LLM` | `warning` / `critical` | Trace LLM cost `>= $0.02` (`critical` if `>= $0.10`) or `>= 8,000` total tokens | Trim context windows, cap `max_tokens`, cache responses, or route to smaller models |
| `OVERFETCH_PAYLOAD` | `warning` / `critical` | HTTP response body `>= 512 KB` (`critical` if `>= 2 MB`) or `SELECT *` `db` span taking `>= 40ms` / returning `>= 100` rows | Replace `SELECT *` with explicit column projection and add pagination |

---

## Dashboard Views & Developer Workflows

The local dashboard (`packages/ui`) is built as a keyboard-first observability workbench:

1. **Command Palette (`⌘K` / `Ctrl+K`) & Single-Key Navigation:** Instant searchable command bar to switch views (`C` Circuit, `W` Waterfall, `A` APIs), step through traces (`j` / `k` / `↑` / `↓`), pause/resume streaming (`Space`), replay active traces, trigger `Stress ×25`, or copy all issues.
2. **Trace Feed & Live Latency Pulse:** Left sidebar with a real-time 32-request SVG latency sparkline strip, 4-tab filters (`All`, `Issues`, `5xx`, `Slow`), relative duration heat hairlines, payload `KB`, and per-trace LLM cost badges.
3. **Circuit X-Ray Canvas:** Left-to-right execution DAG (`Client -> Route -> Middlewares -> DB / HTTP / LLM / Cache / Function -> Response`) with state-reactive ambient lighting, colored span-kind rails, floating Time Composition bar (`DB / HTTP / LLM / App`), N+1 grouping toggle, and animated SVG pulses.
4. **Waterfall Timeline with Hover Crosshair:** Exact horizontal timing bars with span-kind filters (`All`, `DB`, `HTTP`, `LLM`, `Fn`, `Err`), anomaly callout lane, parent-child depth guides, and a live `+XXXms` hover scrub crosshair.
5. **APIs Intelligence View (`p50` / `p95` / `p99`):** Cohesive 6-metric telemetry strip paired with searchable/filterable endpoints, per-endpoint trend sparklines, shared-scale `p50 · p95 · Max` visual range bars, and inline `Replay` / `×25` quick actions.
6. **Tabbed Inspector (`Overview`, `Issues`, `Headers`):** One-click **Replay & Compare**, **Stress ×25** burst metrics, **Copy cURL**, **Explain SQL** (with copyable `CREATE INDEX` DDL), **Open in IDE**, and **Copy AI Fix Prompt**.

---

## v2.2 Workflow Tools (LLM, Stress, SQL Explain, TUI, DB Proxy & IDE Extension)

- **Watch & Auto-Replay on Save (`--watch`):** Watch source files (`fs.watch`) and automatically re-fire the latest replayable trace on save, streaming live `AUTO_REPLAY` diffs to the dashboard:
  ```bash
  npx nerve-xray run --watch -- npm run dev
  ```
- **Concurrent Stress Replay (`Stress ×25` / `POST /api/traces/:id/stress`):** Fires bounded `1..100` concurrent bursts against any captured request and computes `p50`, `p95`, `p99`, req/s throughput, errors, and concurrency breaking points (`nerve_stress_replay` over MCP).
- **LLM Cost, Token & TTFT X-Ray:** Automatically detects **OpenAI**, **Anthropic**, **Google Gemini**, **Mistral**, **Cohere**, and **Ollama** `fetch` calls, parses token usage & TTFT from JSON/SSE/NDJSON responses, and computes per-request USD cost.
- **SQL `EXPLAIN` & Index Generator (`POST /api/explain`):** Validates single read-only `SELECT` / `WITH ... SELECT` queries (blocking chained `;`, comments, and mutating keywords), flags sequential scans and `LIKE '%...'` patterns, and outputs ready-to-run `CREATE INDEX CONCURRENTLY ...` DDL.
- **Zero-Code TCP DB Wire Proxy (`nerve-xray db-proxy`):** Intercepts raw **PostgreSQL v3**, **Redis RESP** (auto-redacting `AUTH [REDACTED]`), and **MySQL** wire traffic with response timing without touching ORMs:
  ```bash
  npx nerve-xray db-proxy --target 127.0.0.1:5432 --listen 6432
  ```
- **Git Commit Performance Diff (`nerve-xray compare`):** Spawns isolated temporary `git worktree` sandboxes to benchmark endpoint latency, SQL counts, and anomalies between any two commits/branches:
  ```bash
  npx nerve-xray compare --base main --head HEAD --cmd "node server.js" --routes /api/orders,/api/checkout
  ```
- **Live Terminal Monitor (`nerve-xray top`):** Full-screen ANSI terminal dashboard polling live traces, route `p95` stats, V8 heap, and event-loop lag over `GET /api/stats` and WebSockets.
- **W3C `traceparent` Distributed Mesh:** Automatically injects standard W3C `traceparent` headers on outbound `fetch` / `node:http` calls, extracts incoming headers on server ingress, and links cross-service traces (`linkDistributedTraces`, exposed in `GET /api/stats`).
- **VS Code / Cursor / Antigravity Extension (`packages/vscode-extension`):** Zero-dependency TypeScript extension rendering inline CodeLens diagnostics (`Nerve: N_PLUS_ONE (-396ms) · Open X-Ray · Copy AI Fix`), Problem squiggles, and a live status bar lag readout.

---

## Embedded MCP Server (AI Self-Healing Loop)

Nerve includes a built-in Model Context Protocol JSON-RPC 2.0 server on both HTTP (`POST http://127.0.0.1:4319/mcp`, `GET /mcp/info`) and `stdio` (`npx nerve-xray mcp --port 4319`). Click **Connect AI / MCP** in the dashboard top bar for ready-to-copy configurations and a live endpoint verifier.

### Available MCP Tools (8)

| Tool | Arguments | Description |
| --- | --- | --- |
| `nerve_list_traces` | `{ limit?, anomaliesOnly?, routeFilter? }` | List recent traced requests with latency, status, anomaly summary, and event-loop lag |
| `nerve_get_latest_anomalies` | `{ severity?: 'warning' \| 'critical' \| 'all' }` | Return active anomalies grouped with route, savings estimate, file/line, and fix |
| `nerve_inspect_trace` | `{ traceId }` | Return full span tree, SQL/HTTP attributes, runtime metrics, and error stacks |
| `nerve_read_span_source` | `{ traceId, spanId, contextLines? }` | Read numbered source lines around the span's location (sandboxed inside `projectRoot`) |
| `nerve_replay_and_verify` | `{ traceId }` | Re-fire the captured request and return the before/after `TraceDiff` |
| `nerve_get_route_stats` | `{ sortBy?: 'p95' \| 'errors' \| 'anomalies' \| 'count' }` | Aggregate `p50`, `p95`, error rate, and DB query averages per endpoint |
| `nerve_stress_replay` | `{ traceId, concurrency?, requests? }` | Run concurrent load bursts (`1..100`) and return `p50`/`p95`/`p99`, RPS, errors, and breaking point |
| `nerve_explain_query` | `{ sql }` | Validate a single read-only `SELECT` query, detect full scans, and output `CREATE INDEX` DDL |

### Quick MCP Client Snippets

**Google Antigravity / Claude Code / Gemini CLI / Cursor / Windsurf:**
```json
{
  "mcpServers": {
    "nerve": {
      "command": "npx",
      "args": ["-y", "nerve-xray", "mcp", "--port", "4319"]
    }
  }
}
```

**OpenCode (`opencode.json`):**
```json
{
  "mcp": {
    "nerve": {
      "type": "local",
      "command": ["npx", "-y", "nerve-xray", "mcp", "--port", "4319"]
    }
  }
}
```

---

## Integrations

### Express (Middleware + Wrapped Middlewares + Error Origin)

```ts
import express from 'express';
import { nerve } from 'nerve-xray';

const app = express();
app.use(nerve({ port: 4319 }));

app.use('/api', nerve.middleware('authenticate', authMiddleware));

app.get('/api/orders', async (req, res) => {
  const result = await nerve.span('computeTotals', () => calculateTotals());
  res.json(result);
});

app.use(nerve.errorHandler());
```

### Next.js App Router (`withNerve`)

```ts
import { withNerve } from 'nerve-xray';

export const GET = withNerve(
  async (req) => {
    const data = await fetch('https://api.example.com/items').then((r) => r.json());
    return Response.json(data);
  },
  { route: '/api/items' },
);
```

### Manual Spans & Database Instrumentation

```ts
import {
  nerve,
  span,
  trace,
  instrumentPg,
  instrumentPrisma,
  instrumentSqlite,
  instrumentDrizzle,
  traceQuery,
} from 'nerve-xray';

// PostgreSQL (node-postgres Pool / Client)
const pool = instrumentPg(new Pool({ connectionString: process.env.DATABASE_URL }));

// Prisma Client
const prisma = instrumentPrisma(new PrismaClient());

// better-sqlite3 / node:sqlite
const sqlite = instrumentSqlite(new Database('app.db'));

// Drizzle (instrument the driver passed to drizzle())
const db = drizzle(instrumentDrizzle(pool));

// Standalone background job or custom query
await trace('sync-billing-job', async () => {
  await traceQuery('SELECT * FROM invoices WHERE pending = 1', () => fetchPending());
});
```

---

## Configuration Reference

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `port` | `number` | `4319` | Dashboard, Replay, Editor, and MCP port (auto-increments up to 20 times on `EADDRINUSE`) |
| `host` | `string` | `'127.0.0.1'` | Bind host (loopback by default) |
| `autoOpen` | `boolean` | `false` | Open dashboard automatically in default browser on startup |
| `enabled` | `boolean` | `NODE_ENV !== 'production' && NERVE_DISABLED !== '1'` | Master instrumentation switch |
| `server` | `boolean` | `true` | Start embedded HTTP + WebSocket dashboard server |
| `maxTraces` | `number` | `300` | In-memory circular ring buffer capacity |
| `slowThresholdMs` | `number` | `200` | Threshold in ms for `SLOW_SPAN` detection |
| `projectRoot` | `string` | `process.cwd()` | Project root for relative paths and file-read/editor sandboxing |
| `captureFetch` | `boolean` | `true` | Intercept `globalThis.fetch` inside active traces |
| `captureHttp` | `boolean` | `true` | Intercept `node:http` / `node:https` inside active traces |
| `captureSource` | `boolean` | `true` | Capture user-code `SourceLocation` frames synchronously on span start |
| `ignorePaths` | `Array<string \| RegExp>` | `['/favicon.ico']` | Request pathnames excluded from tracing |
| `stackIgnore` | `Array<string \| RegExp>` | `[]` | Extra stack patterns ignored when resolving user source lines |
| `silent` | `boolean` | `false` | Suppress terminal startup banner |
| `watchAutoReplay` | `boolean` | `false` (or `NERVE_WATCH=1`) | Watch source files and automatically replay the latest trace on save |

---

## CLI Reference

```bash
nerve-xray run [--port 4319] [--open] [--watch] -- <command>  # Zero-code Node/TS preload runner (+ auto-replay on save)
nerve-xray top [--port 4319] [--host 127.0.0.1]                  # Live ANSI terminal monitor (TUI)
nerve-xray db-proxy --target 127.0.0.1:5432 [--listen 6432]      # Zero-code TCP DB wire sniffer (Postgres/Redis/MySQL)
nerve-xray compare --base main --cmd "node server.js" --routes /api/orders  # Git ref latency & query comparison
nerve-xray listen [--port 4319]                                  # Standalone OTLP/HTTP (:4319/v1/traces) + MCP + UI for Python, Go, Rust, Java, PHP, .NET
nerve-xray proxy --target <url> [--listen 4320] [--port 4319]    # Zero-SDK transparent HTTP proxy for any language
nerve-xray check [--fail-on critical|warning] -- <command>       # CI / pre-push performance gate
nerve-xray mcp [--port 4319]                                     # Stdio MCP JSON-RPC bridge
nerve-xray demo [--port 4319] [--open]                           # Run 6-scenario playground (monorepo)
nerve-xray doctor [--port 4319]                                  # Verify Node, ALS, UI, preload & ports
nerve-xray --version                                             # Print version
```

### Universal Multi-Language Support (v2.1)

Nerve works across **Python, Go, Rust, Java, .NET, PHP, Ruby, and Node.js** via two zero-Docker paths:

#### 1. Built-In OTLP/HTTP Receiver (`nerve-xray listen`)

Start Nerve as a standalone local receiver (`POST http://127.0.0.1:4319/v1/traces`) + Dashboard + MCP server, then point any OpenTelemetry SDK at port `4319`:

```bash
npx nerve-xray listen --port 4319
```

```bash
# Python (FastAPI / Django / Flask)
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4319 OTEL_EXPORTER_OTLP_PROTOCOL=http/json opentelemetry-instrument uvicorn main:app

# Go / Rust / Java / .NET / PHP / Ruby
export OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4319
export OTEL_EXPORTER_OTLP_PROTOCOL=http/json
```

Incoming OTLP resource spans (`db.statement` / `db.query.text`, `http.request.method` / `url.full`, `code.filepath` / `code.lineno`, exception events) are normalized with secrets redacted and passed straight through `analyzeTrace(...)` for **N+1**, **Waterfall**, **Slow Span**, and **Unhandled Error** detection + IDE / MCP jump.

#### 2. Transparent Zero-SDK HTTP Proxy (`nerve-xray proxy`)

If your backend uses no tracing SDKs at all (compiled Go/Rust binary, legacy PHP, etc.), place Nerve in front of it:

```bash
npx nerve-xray proxy --target http://127.0.0.1:8000 --listen 4320 --port 4319
# Send traffic to http://127.0.0.1:4320 and open http://localhost:4319
```

Every proxied request captures latency, status, redacted headers/queries, and a live `ReplaySnapshot` so 1-click **Replay & Verify** (`TraceDiff`) works out of the box.

---

## CI Performance Gate & Trace Snapshots

### Fail CI on Regressions (`nerve-xray check`)

Wrap integration tests or smoke scripts in CI / pre-push hooks to fail automatically when a new `critical` (or `warning`) runtime anomaly appears:

```bash
npx nerve-xray check --fail-on critical -- npm test
# Also supports --fail-on warning for stricter checks
```

When anomalies fire, `nerve-xray check` prints the route, latency, severity, and exact `file:line` origin, then exits `1`.

### Export & Import `.nerve.json` Snapshots

Export redacted traces (`nerve-snapshot/v1`) for PR reviews or GitHub issues, and import them into any running Nerve dashboard:

```bash
# Export snapshot
curl -s http://127.0.0.1:4319/api/export -o session.nerve.json

# Import snapshot into another Nerve instance
curl -s -X POST http://127.0.0.1:4319/api/import -H "Content-Type: application/json" --data-binary @session.nerve.json
```

---

## Architecture & Security Model

```mermaid
flowchart LR
  Req["HTTP / Preload (--watch) / Next.js / Task"] --> ALS["AsyncLocalStorage + perf_hooks Monitor"]
  OTLP["OTLP/HTTP (POST /v1/traces) — Python / Go / Rust / Java"] --> Analyzer["Anomaly Analyzer (10 Detectors) + Route Stats"]
  Proxy["HTTP Proxy (:4320) & DB Wire Proxy"] --> Analyzer
  ALS --> Fetch["fetch / http-out / LLM / W3C traceparent"]
  ALS --> DB["DB Collectors (pg / Prisma / SQLite / mysql2 / ioredis / mongoose)"]
  ALS --> Stack["Cross-Platform V8 Stack Extractor"]
  ALS --> Redact["Secret & PII Redactor"]
  Redact --> Bus["nerveBus Event Stream"]
  ALS --> Analyzer
  Analyzer --> Ring["In-Memory Ring Buffer + Server-Only Replay Snapshots"]
  Bus --> WS["Embedded HTTP + WS + Replay + Stress + Explain + OTLP + MCP (8 Tools) (:4319)"]
  Ring --> WS
  WS --> UI["Dashboard UI, nerve-xray top TUI & VS Code CodeLens Extension"]
```

- **Sensitive Data Redaction:** Keys matching `/authorization|cookie|set-cookie|token|secret|password|passwd|api[-_]?key|credit/i` are masked with `[REDACTED]` across headers, query parameters, URLs, span attributes, OTLP attributes, and deep DB args before buffering or WebSocket broadcast.
- **Server-Only Replay Snapshots:** Raw local replay headers remain strictly in server memory (`TraceStore`) and are never transmitted to the browser UI.
- **Loopback & Path Sandboxing:** Server binds to `127.0.0.1`, validates `Host` and `Origin` against local loopback hostnames on `WS`, `DELETE`, `POST /api/*`, `POST /v1/traces`, and `POST /mcp`, blocks static path traversal, restricts editor launch and `nerve_read_span_source` inside `projectRoot`, launches editors with `spawn(..., { shell: false })`, and disables itself automatically when `NODE_ENV === 'production'`.

---

## Playground Demo & Development

```bash
git clone https://github.com/mido200912/Nerve.git
cd Nerve
npm install
npm run demo      # Runs 6-scenario playground API (:3030) + Dashboard (:4319)
```

Workspace commands:

```bash
npm run dev       # Vite HMR UI (:5173) + Demo API (:3030) + Nerve server (:4319)
npm run web:dev   # Run flagship landing page locally (website/)
npm run web:build # Typecheck & build landing page into website/dist/
npm run build     # Builds shared -> ui (into core/dist/ui) -> core -> cli
npm run typecheck # Strict TypeScript check across all workspaces
npm test          # Runs Vitest suites (core + ui)
npm run smoke     # End-to-end verification (6 demo scenarios, replay, MCP, preload)
npm run doctor    # Runtime diagnostics
```

Monorepo layout:

```text
Nerve/
├── .github/                  # CI workflow + issue templates
├── packages/
│   ├── shared/               # @nerve-xray/shared — TypeScript contracts
│   ├── core/                 # nerve-xray — Standalone npm package, CLI, preload, OTLP, proxy, DB wire proxy, stress, explain, TUI, MCP
│   ├── ui/                   # @nerve-xray/ui — Keyboard-first Circuit, Waterfall, APIs Intelligence, and Tabbed Inspector UI
│   ├── cli/                  # @nerve-xray/cli — Monorepo CLI wrapper
│   └── vscode-extension/     # Zero-dependency VS Code / Cursor / Antigravity inline CodeLens & diagnostics extension
├── website/                  # Interactive v2.2 landing page (Hero + LLM Storm + Stress ×25, CLI workbench, SQL EXPLAIN lab, CodeLens preview, Light/Dark mode)
└── examples/
    └── demo-app/             # 6-scenario Express + mock DB/API playground
```

---

## Contributing & License

Contributions are welcome — see [CONTRIBUTING.md](./CONTRIBUTING.md) and [CHANGELOG.md](./CHANGELOG.md).

[MIT](./LICENSE) © Nerve contributors
