# Contributing to Nerve (`nerve-xray`)

Thank you for helping make **Nerve** better!

## Monorepo Setup

```bash
git clone https://github.com/mido200912/Nerve.git
cd Nerve
npm install
npm run build
```

## Development Workflow

- `npm run dev` — Starts concurrent watch builds for `shared` + `core`, the demo server on `:3030`/`:4319`, and Vite HMR UI on `:5173`.
- `npm run typecheck` — Runs strict TypeScript checks across all 5 workspaces.
- `npm test` — Runs Vitest unit & integration suites across `nerve-xray` and `@nerve-xray/ui`.
- `npm run smoke` — End-to-end verification against a live server (all 6 demo scenarios, replay diff, MCP endpoints, and zero-code preload runner).

## Engineering Standards

1. **Strict TypeScript:** Keep `"strict": true` clean with zero `any` outside explicitly commented structural boundary adapters.
2. **Fail-Safe Instrumentation:** All runtime hooks must wrap instrumentation logic in `try/catch`, never mutate host response bodies or headers, and rethrow user errors unchanged.
3. **Cross-Platform:** Ensure Windows (`C:\...`), macOS, and Linux compatibility (`pathToFileURL`, `spawn(..., { shell: false })`, no Unix-only shell commands).
4. **Localhost Security:** Keep server bindings on `127.0.0.1`, enforce `Host`/`Origin` validation on mutating/MCP/WS routes, and redact secrets before buffering or streaming.
