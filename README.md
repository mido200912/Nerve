# Nerve (`nerve-xray`)

[![npm version](https://img.shields.io/badge/npm-nerve--xray-09090B?style=flat-square&logo=npm)](https://www.npmjs.com/package/nerve-xray)
[![license](https://img.shields.io/badge/license-MIT-10B981?style=flat-square)](./LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D18.18-FAFAFA?style=flat-square)](https://nodejs.org/)
[![typescript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square)](./tsconfig.base.json)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-27272A?style=flat-square)](#contributing)

> **Live Runtime X-Ray for Node.js & TypeScript.** Watch your backend's nervous system fire in real time, catch N+1 queries and async waterfalls automatically, and jump straight to the offending line in your IDE.

---

## Why Nerve?

Traditional APM tools require cloud accounts, Docker sidecars, OpenTelemetry collectors, and heavy instrumentation boilerplate just to see why one local endpoint feels sluggish.

**Nerve** is a zero-dependency-bloat, local-first runtime X-Ray you drop into Express or Next.js in two lines. As requests hit your server, Nerve streams a live circuit-board execution graph to `http://localhost:4319`, highlights N+1 storms and sequential async waterfalls automatically, opens the exact offending line in VS Code / Cursor / Windsurf / WebStorm, and generates a surgical AI fix prompt with one click.

---

## 2-Line Quickstart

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

Try every anomaly detection mode locally without writing a single line of app code:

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

The demo bar at the bottom of the dashboard lets you trigger five live scenarios with one click (or keys `1`–`5`):

1. **Fast Request** (`/api/fast`) — Clean green circuit (`~18ms`)
2. **N+1 Storm** (`/api/n-plus-one`) — 12 sequential `order_items` queries lighting up Crimson Red (`~420ms`)
3. **Async Waterfall** (`/api/waterfall`) — 3 sequential independent external fetches lighting up Amber (`~540ms`)
4. **Slow External API** (`/api/slow-external`) — Parallel fetches triggering both `SLOW_SPAN` (`650ms`) and `DUPLICATE_FETCH`
5. **Unhandled Crash** (`/api/crash`) — `500` error tracing straight to the throwing line in `examples/demo-app/src/server.ts`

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

---

## Integrations

### Express (Middleware + Error Origin)

```ts
import express from 'express';
import { nerve } from 'nerve-xray';

const app = express();
app.use(nerve({ port: 4319 }));

// Optional: wrap individual middlewares to see middleware -> handler topology
app.use('/api', nerve.middleware('authenticate', authMiddleware));

app.get('/api/orders', async (req, res) => {
  const result = await nerve.span('computeTotals', () => calculateTotals());
  res.json(result);
});

// Optional: captures deepest stack frame on unhandled route errors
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

### Manual Spans & Background Tasks

```ts
import { nerve, span, trace } from 'nerve-xray';

// Inside an active request
const cached = nerve.span('cache.get user:42', () => cache.get('42'), {
  kind: 'cache',
});

// Standalone script or queue worker
await trace('sync-billing-job', async () => {
  await span('fetch-invoices', async () => syncInvoices());
});
```

### Database Instrumentation (`pg`, Prisma, SQLite, Drizzle)

```ts
import {
  instrumentPg,
  instrumentPrisma,
  instrumentSqlite,
  instrumentDrizzle,
  traceQuery,
} from 'nerve-xray';

// PostgreSQL (node-postgres Pool or Client)
const pool = instrumentPg(new Pool({ connectionString: process.env.DATABASE_URL }));

// Prisma Client
const prisma = instrumentPrisma(new PrismaClient());

// better-sqlite3 / node:sqlite
const sqlite = instrumentSqlite(new Database('app.db'));

// Drizzle (instrument the driver passed to drizzle())
const db = drizzle(instrumentDrizzle(pool));

// Custom async query wrapper
const rows = await traceQuery('SELECT * FROM users WHERE id = 42', () => rawQuery(), {
  system: 'postgres',
});
```

---

## Configuration

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `port` | `number` | `4319` | Dashboard & WebSocket port (auto-increments up to 20 times on `EADDRINUSE`) |
| `host` | `string` | `'127.0.0.1'` | Bind host (keep loopback for local security) |
| `autoOpen` | `boolean` | `false` | Automatically open dashboard in default browser on startup |
| `enabled` | `boolean` | `NODE_ENV !== 'production' && NERVE_DISABLED !== '1'` | Master enable switch |
| `server` | `boolean` | `true` | Start embedded HTTP + WebSocket dashboard server |
| `maxTraces` | `number` | `300` | In-memory circular ring buffer capacity |
| `slowThresholdMs` | `number` | `200` | Duration threshold in ms for `SLOW_SPAN` detection |
| `projectRoot` | `string` | `process.cwd()` | Root directory used to compute relative `displayPath` values |
| `demoMode` | `boolean` | `false` | Enables demo scenario metadata |
| `demoEndpoints` | `string[]` | `undefined` | URLs rendered in the floating Demo Control Bar |
| `captureFetch` | `boolean` | `true` | Idempotently intercept `globalThis.fetch` inside active traces |
| `captureHttp` | `boolean` | `true` | Idempotently intercept `node:http` / `node:https` inside active traces |
| `captureSource` | `boolean` | `true` | Capture user-code `SourceLocation` frames on span creation |
| `ignorePaths` | `Array<string \| RegExp>` | `['/favicon.ico']` | Request pathnames skipped from tracing |
| `stackIgnore` | `Array<string \| RegExp>` | `[]` | Additional stack frame paths to exclude when resolving user code |
| `silent` | `boolean` | `false` | Suppress terminal startup banner |

---

## Architecture

```mermaid
flowchart LR
  Req["Incoming HTTP / Next / Task"] --> ALS["AsyncLocalStorage Context"]
  ALS --> Fetch["fetch / http-out Collector"]
  ALS --> DB["DB Collectors (pg / Prisma / SQLite / traceQuery)"]
  ALS --> Stack["Cross-Platform Stack Extractor"]
  ALS --> Redact["Secret & PII Redactor"]
  Redact --> Bus["nerveBus Event Stream"]
  ALS --> Analyzer["Anomaly Analyzer (N+1 / Waterfall / Slow / Dup / Error)"]
  Analyzer --> Ring["In-Memory Ring Buffer (max 300)"]
  Bus --> WS["Embedded HTTP + WS Server (:4319)"]
  Ring --> WS
  WS --> UI["React Flow Circuit Board & Waterfall UI"]
```

### How It Works Under the Hood

1. **Async Context Propagation (`context.ts`):** Every incoming request starts a trace in Node's `AsyncLocalStorage`, propagating parent-child relationships cleanly across `async`/`await`, `Promise.all`, and timers without leaking across concurrent requests.
2. **Synchronous Source Capture (`stack.ts`):** `startSpan` captures V8 stack frames synchronously before yielding to `await`, normalizes Windows (`C:\...`, `file:///C:/...`) and POSIX paths, and strips `node:internal`, `node_modules`, and Nerve's own frames so every span points directly to your application code.
3. **Zero-Allocation Ring Buffer (`store.ts`):** Completed traces live in a fixed-capacity circular buffer in memory—no database or disk I/O required.
4. **Live Circuit Board UI (`packages/ui`):** Connects over WebSocket (`/__nerve/ws`), lays out spans left-to-right with Dagre + `@xyflow/react`, animates traveling signal particles via a single `requestAnimationFrame` SVG path loop, and offers an instant Waterfall Timeline toggle.
5. **IDE Deep Links & AI Fix Prompts:** Clicking **Open in Editor** launches `vscode://`, `cursor://`, `windsurf://`, or `webstorm://` directly to `file:line:col`. Clicking **Copy AI Fix Prompt** puts a structured Markdown debugging brief—complete with route, file/line, SQL/URLs, stack excerpt, and savings estimate—onto your clipboard.

---

## Security & Privacy

- **Automatic Redaction (`redactor.ts`):** Headers, query parameters, URLs, and deep DB argument keys matching `/authorization|cookie|set-cookie|token|secret|password|passwd|api[-_]?key|credit/i` are replaced with `[REDACTED]` before storage or streaming.
- **Localhost-Only Surface:** Dashboard server binds to `127.0.0.1` by default, enforces `Host` and `Origin` checks against local loopback hostnames on WebSocket upgrades and `DELETE /__nerve/api/traces`, guards static serving against path traversal, and sets `X-Content-Type-Options: nosniff` + `Referrer-Policy: no-referrer`.
- **Disabled in Production:** Defaults to `enabled: false` when `NODE_ENV === 'production'` or `NERVE_DISABLED=1`.
- **Fail-Safe Isolation:** All instrumentation hooks are wrapped in defensive `try/catch` blocks and never mutate host response bodies or headers.

---

## CLI

```bash
npx nerve-xray demo [--port 4319] [--open]
npx nerve-xray doctor [--port 4319]
```

- `demo` launches the self-contained Express playground and Nerve X-Ray dashboard.
- `doctor` verifies Node.js `>=18.18`, `AsyncLocalStorage` propagation across `await`/`setTimeout`/`Promise.all`, `globalThis.fetch`, UI bundle presence, port availability, `ws`, and V8 stack normalization.

---

## Monorepo Layout

```text
Nerve/
├── package.json
├── tsconfig.base.json
├── packages/
│   ├── shared/          # @nerve-xray/shared — TypeScript contracts
│   ├── core/            # nerve-xray — ALS context, collectors, analyzer, WS server
│   ├── ui/              # @nerve-xray/ui — Vite + React + Tailwind + React Flow dashboard
│   └── cli/             # @nerve-xray/cli — nerve-xray CLI (demo, doctor)
└── examples/
    └── demo-app/        # Realistic instrumented Express + mock DB/API playground
```

### Development Workflow

```bash
npm install
npm run dev       # Vite HMR UI on :5173 + demo API on :3030 + Nerve server on :4319
npm run build     # Builds shared -> ui (into core/dist/ui) -> core -> cli
npm run typecheck # Strict TypeScript verification across all workspaces
npm test          # Runs Vitest unit & integration suites
npm run smoke     # End-to-end verification against live demo server
```

---

## Recording the Hero GIF

1. Run `npm run demo` and open `http://localhost:4319` at `1440x900`.
2. Trigger **`1` Fast Request** to show a clean green circuit pulse.
3. Trigger **`2` N+1 Storm** — watch 12 queries collapse into a pulsing Crimson `N+1 ×12` node, toggle **Group N+1: Off** to reveal the storm chain, then click **Waterfall Timeline** to show sequential blocking bars.
4. Click the anomaly banner's **Inspect** button, highlight **Estimated Savings**, and click **Copy AI Fix Prompt**.
5. Capture at 30fps and export as a looping GIF or MP4.

---

## Contributing

Contributions are welcome! Please run `npm run typecheck`, `npm test`, and `npm run smoke` before opening a pull request.

## License

[MIT](./LICENSE) © Nerve contributors
