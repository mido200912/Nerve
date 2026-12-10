# Nerve Runtime X-Ray (`nerve-xray-vscode`)

Live runtime X-Ray diagnostics, inline CodeLens performance hints, trace replay, and one-click AI fix prompts directly inside your editor.

Zero external runtime dependencies.

## Supported Editors

Works in any VS Code-compatible editor (`engines.vscode: ^1.85.0`):

- **VS Code**: Build the extension (`npm run build`), then load `packages/vscode-extension` via **Run Extension** (`F5`) or package with `npx @vscode/vsce package` and run `code --install-extension nerve-xray-vscode-2.2.0.vsix`.
- **Cursor**: Install the packaged `.vsix` via **Extensions → `...` → Install from VSIX...** or `cursor --install-extension nerve-xray-vscode-2.2.0.vsix`.
- **Antigravity**: Install via **Extensions → `...` → Install from VSIX...** (or `antigravity --install-extension nerve-xray-vscode-2.2.0.vsix`).
- **Windsurf**: Install via **Extensions → `...` → Install from VSIX...** (or `windsurf --install-extension nerve-xray-vscode-2.2.0.vsix`).

## Prerequisites

Start your app instrumented with `nerve-xray` (default server at `http://127.0.0.1:4319`).

## CodeLens Actions

Whenever Nerve detects a runtime anomaly (`N_PLUS_ONE`, `WATERFALL`, `SLOW_SPAN`, `EVENT_LOOP_BLOCK`, etc.) mapped to a file in your workspace, inline CodeLens actions appear directly above the offending line:

- `⚡ Nerve: <TYPE> (-<ms>)` — Replays the captured trace via `nerveXray.replayTrace` to verify fixes.
- `Open X-Ray` — Opens the live Nerve X-Ray web dashboard focused on the trace.
- `Copy AI Fix` — Copies a structured Markdown prompt (route, line, affected spans, estimated savings, suggested fix) to your clipboard.

Inline editor diagnostics (`Error` for `critical`, `Warning` for `warning`) and a live Status Bar indicator (`Nerve: <N> traces · <M> anomalies`) stay synchronized automatically.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `nerveXray.serverUrl` | `"http://127.0.0.1:4319"` | Base URL of the running Nerve X-Ray server. |
| `nerveXray.pollIntervalMs` | `2500` | Polling interval in milliseconds (`>= 500`). |

## Commands

- `Nerve X-Ray: Refresh Traces` (`nerveXray.refresh`)
- `Nerve X-Ray: Open Dashboard` (`nerveXray.openDashboard`)
- `Nerve X-Ray: Copy AI Fix Prompt` (`nerveXray.copyAiFix`)
- `Nerve X-Ray: Replay Trace` (`nerveXray.replayTrace`)

## Build & Typecheck

```bash
cd packages/vscode-extension
npx tsc --noEmit -p tsconfig.json
npx tsc -p tsconfig.json
```
