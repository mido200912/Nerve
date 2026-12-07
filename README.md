# Nerve (`nerve-xray`) v2.0

[![npm version](https://img.shields.io/badge/npm-nerve--xray-09090B?style=flat-square&logo=npm)](https://www.npmjs.com/package/nerve-xray)
[![license](https://img.shields.io/badge/license-MIT-10B981?style=flat-square)](./LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D18.18-FAFAFA?style=flat-square)](https://nodejs.org/)
[![typescript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square)](./tsconfig.base.json)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-27272A?style=flat-square)](#contributing)

> **Live Runtime X-Ray & AI-Native Performance Instrument for Node.js & TypeScript.** Watch your backend's nervous system fire in real time, catch N+1 queries, async waterfalls, and event-loop stalls automatically, let your AI coding agent fix and verify them over MCP, and jump straight to the offending line in your IDE.

---

## What's New in v2.0

- **Zero-Code Mode (`npx nerve-xray run -- npm run dev`):** Auto-instruments Express, Fastify, Koa, Hono, Next.js, raw `node:http`, `fetch`, `pg`, `mysql2`, `ioredis`, and `mongoose` using an ESM/CJS preload hook without changing a single line of application code.
- **MCP Self-Healing Loop (`nerve-xray mcp` + `/mcp`):** Embedded Model Context Protocol JSON-RPC 2.0 server (both `stdio` and HTTP) for **Google Antigravity**, **OpenCode**, **Claude Code**, **Gemini CLI**, **Cursor**, and **Windsurf** — AI agents can list traces, read the exact offending code lines, and replay requests to verify their own fixes.
- **1-Click Replay & Before/After Diff:** Re-fire captured HTTP requests against your running server (`POST /api/traces/:id/replay`) and inspect exact latency deltas, DB query counts, and resolved anomalies side-by-side.
- **Event-Loop & Memory Spike Detection:** Uses Node `perf_hooks.monitorEventLoopDelay` and V8 heap sampling to catch synchronous main-thread stalls (`EVENT_LOOP_BLOCK`) and single-request memory spikes (`MEMORY_SPIKE`).
- **Universal Hybrid IDE Opener:** One-click jump to `file:line:col` across **Antigravity**, **VS Code**, **Cursor**, **Windsurf**, **Zed**, **WebStorm**, or a **Custom Command** via safe backend CLI spawn with automatic protocol URI fallback.

---

## Why Nerve?

Traditional APM tools require cloud accounts, Docker sidecars, OpenTelemetry collectors, and heavy instrumentation boilerplate just to see why one local endpoint feels sluggish.

**Nerve** is a zero-bloat, local-first runtime X-Ray. Drop it in with two lines—or zero lines via `nerve-xray run`—and open `http://localhost:4319` to watch live requests illuminate a real-time circuit board, pinpoint N+1 storms, waterfalls, and main-thread stalls, and hand surgical context straight to your IDE or AI agent.

---

## Quickstart (Zero-Code or 2-Line Middleware)

### Option A: Zero-Code Preload Runner

```bash
npx nerve-xray run -- npm run dev
# or
npx nerve-xray run -- node server.js
```

### Option B: 2-Line Express Middleware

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

## Instant Playground Demo

Try all 6 live anomaly scenarios and Before/After Replay locally:

```bash
git clone https://github.com/your-org/nerve-xray.git
cd nerve-xray
npm install
npm run demo
```

Or via the CLI:

```bash
npx nerve-xray demo --open
```

The floating demo bar triggers six live scenarios with one click (or keys `1`–`6`):

1. **Fast Request** (`/api/fast`) — Clean green circuit (`~18ms`)
2. **N+1 Storm** (`/api/n-plus-one`) — 12 sequential `order_items` queries lighting up Crimson Red (`~420ms`)
3. **Async Waterfall** (`/api/waterfall`) — 3 sequential independent external fetches lighting up Amber (`~540ms`)
4. **Slow External API** (`/api/slow-external`) — Parallel fetches triggering both `SLOW_SPAN` (`650ms`) and `DUPLICATE_FETCH`
5. **Unhandled Crash** (`/api/crash`) — `500` error tracing straight to the throwing line in `examples/demo-app/src/server.ts`
6. **CPU / Loop Block** (`/api/cpu-block`) — ~180ms synchronous CPU loop caught by `EVENT_LOOP_BLOCK`

---

## Automated Anomaly Detection

Nerve runs its analyzer (`packages/core/src/analyzer.ts`) automatically whenever a trace completes:

| Anomaly | Severity | Trigger Threshold | Suggested Fix |
| --- | --- | --- | --- |
| `N_PLUS_ONE` | `critical` | Same normalized `db` query executes `>= 3` times in one trace | Batch with `WHERE id IN (...)`, `JOIN`, or DataLoader |
| `WATERFALL` | `warning` / `critical` | `>= 2` non-N+1 sibling `db`/`http-out` spans run sequentially (`next.start >= prev.end - 2ms`) with total `> 120ms` (`critical` if `> 400ms`) | Run concurrently with `Promise.all([...])` |
| `SLOW_SPAN` | `warning` / `critical` | Non-root leaf span `> 200ms` (`slowThresholdMs`) or `> 60%` of trace when trace `> 100ms` (`critical` if `> 1000ms` or `> 80%`) | Cache, tighten timeouts, or move off critical path |
| `DUPLICATE_FETCH` | `warning` | Identical normalized `http-out` method + URL called `>= 2` times in one trace | Memoize / deduplicate in-flight promise per request |
| `UNHANDLED_ERROR` | `critical` | Any span with `status === 'error'` or `statusCode >= 500` (pinpoints deepest error span) | Guard nullable results and handle errors explicitly |
| `EVENT_LOOP_BLOCK` | `warning` / `critical` | Max event-loop lag `>= 50ms` (`critical` if `>= 150ms`) | Offload to `worker_threads`, stream, or chunk async |
| `MEMORY_SPIKE` | `warning` / `critical` | Single-request heap delta `>= 25 MB` (`critical` if `>= 80 MB`) | Stream payloads and bound in-memory caches |

---

## Embedded MCP Server (AI Self-Healing Loop)

Nerve exposes a built-in Model Context Protocol server over both HTTP (`POST http://127.0.0.1:4319/mcp`) and `stdio` (`npx nerve-xray mcp --port 4319`). Click **Connect AI / MCP** in the dashboard top bar for ready-to-copy configs for **Google Antigravity**, **OpenCode**, **Claude Code**, **Gemini CLI**, **Cursor**, and **Windsurf**.

| MCP Tool | Purpose |
| --- | --- |
| `nerve_list_traces` | List recent traces with latency, status, anomaly summary, and event-loop lag |
| `nerve_get_latest_anomalies` | Fetch active anomalies across recent traces with savings & file/line hints |
| `nerve_inspect_trace` | Return full span tree, SQL/HTTP attributes, runtime metrics, and error stacks |
| `nerve_read_span_source` | Safely read numbered source lines around the offending span inside `projectRoot` |
| `nerve_replay_and_verify` | Re-fire the captured HTTP request and return the before/after `TraceDiff` |

---

## Integrations

### Express (Middleware + Error Origin)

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

### Manual Spans & Database Helpers (`pg`, Prisma, SQLite, Drizzle)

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

const pool = instrumentPg(new Pool({ connectionString: process.env.DATABASE_URL }));
const prisma = instrumentPrisma(new PrismaClient());
const sqlite = instrumentSqlite(new Database('app.db'));
const db = drizzle(instrumentDrizzle(pool));
```

---

## Configuration

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `port` | `number` | `4319` | Dashboard, Replay, and MCP port (auto-increments up to 20 times on `EADDRINUSE`) |
| `host` | `string` | `'127.0.0.1'` | Bind host (loopback only for security) |
| `autoOpen` | `boolean` | `false` | Open dashboard in default browser on startup |
| `enabled` | `boolean` | `NODE_ENV !== 'production' && NERVE_DISABLED !== '1'` | Master enable switch |
| `server` | `boolean` | `true` | Start embedded HTTP + WebSocket dashboard server |
| `maxTraces` | `number` | `300` | In-memory circular ring buffer capacity |
| `slowThresholdMs` | `number` | `200` | Duration threshold in ms for `SLOW_SPAN` detection |
| `projectRoot` | `string` | `process.cwd()` | Root directory used for relative paths and file security sandboxing |
| `captureFetch` | `boolean` | `true` | Intercept `globalThis.fetch` inside active traces |
| `captureHttp` | `boolean` | `true` | Intercept `node:http` / `node:https` inside active traces |
| `captureSource` | `boolean` | `true` | Capture user-code `SourceLocation` frames on span creation |
| `ignorePaths` | `Array<string \| RegExp>` | `['/favicon.ico']` | Request pathnames skipped from tracing |
| `silent` | `boolean` | `false` | Suppress terminal startup banner |

---

## Architecture

```mermaid
flowchart LR
  Req["Incoming HTTP / Preload / Next / Task"] --> ALS["AsyncLocalStorage + perf_hooks Monitor"]
  ALS --> Fetch["fetch / http-out Collector"]
  ALS --> DB["DB Collectors (pg / Prisma / SQLite / mysql2 / ioredis / mongoose)"]
  ALS --> Stack["Cross-Platform Stack Extractor"]
  ALS --> Redact["Secret & PII Redactor"]
  Redact --> Bus["nerveBus Event Stream"]
  ALS --> Analyzer["Anomaly Analyzer (N+1 / Waterfall / Slow / Dup / Error / Loop / Mem)"]
  Analyzer --> Ring["In-Memory Ring Buffer + Server-Only Replay Snapshots"]
  Bus --> WS["Embedded HTTP + WS + Replay + MCP Server (:4319)"]
  Ring --> WS
  WS --> UI["React Flow Circuit Board, Replay Diff & AI Hub UI"]
```

---

## Security & Privacy

- **Automatic Redaction (`redactor.ts`):** Headers, query params, URLs, and deep DB args matching `/authorization|cookie|set-cookie|token|secret|password|passwd|api[-_]?key|credit/i` are masked with `[REDACTED]` before storage or WebSocket streaming.
- **Server-Side Replay Snapshots:** Raw local replay headers stay strictly in server memory (`TraceStore`) and are never broadcast to browser clients.
- **Localhost-Only & Path-Sandboxed:** Binds `127.0.0.1`, enforces `Host` & `Origin` loopback checks on `WS`, `DELETE`, `POST /api/*`, and `POST /mcp`, restricts editor launching and `nerve_read_span_source` strictly inside `projectRoot`, uses `spawn(..., { shell: false })`, and disables itself when `NODE_ENV === 'production'`.

---

## CLI

```bash
npx nerve-xray run [--port 4319] [--open] -- <command>
npx nerve-xray mcp [--port 4319]
npx nerve-xray demo [--port 4319] [--open]
npx nerve-xray doctor [--port 4319]
```

---

## Monorepo Layout & Development

```text
Nerve/
├── package.json
├── tsconfig.base.json
├── packages/
│   ├── shared/          # @nerve-xray/shared — TypeScript contracts
│   ├── core/            # nerve-xray — ALS, preload, monitors, replay, MCP, analyzer, server
│   ├── ui/              # @nerve-xray/ui — Vite + React + Tailwind + React Flow dashboard
│   └── cli/             # @nerve-xray/cli — nerve-xray CLI (run, mcp, demo, doctor)
└── examples/
    └── demo-app/        # Instrumented Express + mock DB/API playground (6 scenarios)
```

```bash
npm install
npm run dev       # Vite HMR UI on :5173 + demo API on :3030 + Nerve server on :4319
npm run build     # Builds shared -> ui (into core/dist/ui) -> core -> cli
npm run typecheck # Strict TypeScript check across all 5 workspaces
npm test          # Runs Vitest unit & integration suites
npm run smoke     # End-to-end verification (6 scenarios, replay, MCP, preload runner)
```

---

## Contributing & License

Contributions are welcome. Please run `npm run typecheck`, `npm test`, and `npm run smoke` before opening a pull request.

[MIT](./LICENSE) © Nerve contributors
