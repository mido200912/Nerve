# Nerve (`nerve-xray`) Implementation Plan

> **Goal:** Build `nerve-xray`, a live runtime X-Ray devtool for Node.js & TypeScript with real `AsyncLocalStorage` instrumentation, automated anomaly detection, a React Flow Circuit Board & Waterfall dashboard, an instrumented demo app, and a CLI.

## Global Constraints
- Node runtime packages (`shared`/`core`/`cli`/`demo`) support Node ≥18.18 (no `Array.prototype.toSorted` / `findLast`). Build tooling (Vite 7) uses Node ≥20.19.
- TypeScript `strict: true` everywhere. No `any` except at structural boundary adapters (`pg`/`prisma`/`sqlite` wrappers), marked with `// boundary: ...`. No `// TODO`, stubs, or hardcoded fake graph data.
- Instrumentation never throws into host app, never mutates responses/headers, and calls `next()` exactly once. Errors thrown by user code inside `span()`/`traceQuery()`/fetch are rethrown unchanged after recording the span.
- Cross-platform scripts in `node scripts/*.mjs` (no Unix-only shell commands).
- No emojis anywhere in UI, banner, or CLI. Icons only from `lucide-react`.

## Phases
1. **Phase 1: Workspace foundation & shared contracts** (`package.json`, `tsconfig.base.json`, `.gitignore`, `.editorconfig`, `LICENSE`, `scripts/clean.mjs`, `scripts/ensure-built.mjs`, `packages/shared`).
2. **Phase 2: Core engine (`packages/core`)** (`context.ts`, `stack.ts`, `redactor.ts`, `analyzer.ts`, `store.ts`, `events.ts`, `ids.ts`, `version.ts`, `runtime.ts`, `server.ts`, `collectors/*`, `adapters/*`, `index.ts`, plus Vitest unit & integration tests).
3. **Phase 3: Live Circuit Board Dashboard UI (`packages/ui`)** (`@xyflow/react` v12, `@dagrejs/dagre` v1, Tailwind v3, Zustand v5, custom `CircuitNode`, animated `PulseEdge`, `WaterfallView`, `InspectorDrawer`, `DemoControlBar`, `AnomalyBanner`, IDE deep links, AI Fix Prompt generator, plus Vitest unit tests).
4. **Phase 4: Demo app, CLI, smoke & README** (`examples/demo-app`, `packages/cli`, `scripts/smoke.mjs`, `README.md`, end-to-end verification, browser verification, security self-review).
