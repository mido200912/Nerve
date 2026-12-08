import { useMemo, useState } from 'react';
import { CodeBlock } from './CodeBlock';

type StackId =
  | 'node'
  | 'nextjs'
  | 'python'
  | 'go'
  | 'rust'
  | 'java'
  | 'php'
  | 'proxy';

type AgentId =
  | 'antigravity'
  | 'opencode'
  | 'claudeCode'
  | 'geminiCli'
  | 'cursor'
  | 'windsurf';

const STACKS: { id: StackId; label: string; mode: string }[] = [
  { id: 'node', label: 'Node.js / Express', mode: 'Preload' },
  { id: 'nextjs', label: 'Next.js', mode: 'Preload' },
  { id: 'python', label: 'Python (FastAPI)', mode: 'OTLP/HTTP' },
  { id: 'go', label: 'Go (Gin / Fiber)', mode: 'OTLP/HTTP' },
  { id: 'rust', label: 'Rust (Axum)', mode: 'OTLP/HTTP' },
  { id: 'java', label: 'Java (Spring Boot)', mode: 'OTLP/HTTP' },
  { id: 'php', label: 'PHP (Laravel)', mode: 'OTLP/HTTP' },
  { id: 'proxy', label: 'Zero-SDK Proxy', mode: 'Reverse Proxy' },
];

const AGENTS: { id: AgentId; label: string; fileHint: string }[] = [
  { id: 'antigravity', label: 'Antigravity', fileHint: 'mcp_config.json' },
  { id: 'opencode', label: 'OpenCode', fileHint: 'opencode.json' },
  { id: 'claudeCode', label: 'Claude Code', fileHint: 'terminal' },
  { id: 'geminiCli', label: 'Gemini CLI', fileHint: '~/.gemini/settings.json' },
  { id: 'cursor', label: 'Cursor', fileHint: '.cursor/mcp.json' },
  { id: 'windsurf', label: 'Windsurf', fileHint: '~/.codeium/windsurf/mcp_config.json' },
];

function sanitizePort(raw: string, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(1024, Math.min(65535, Math.floor(num)));
}

export function SetupGeneratorSection() {
  const [stackId, setStackId] = useState<StackId>('node');
  const [agentId, setAgentId] = useState<AgentId>('antigravity');
  const [nervePortStr, setNervePortStr] = useState('4319');
  const [targetPortStr, setTargetPortStr] = useState('8000');

  const nervePort = sanitizePort(nervePortStr, 4319);
  const targetPort = sanitizePort(targetPortStr, 8000);
  const proxyPort = nervePort === 4320 ? 4321 : 4320;

  const activeStack = STACKS.find((s) => s.id === stackId) ?? STACKS[0];
  const activeAgent = AGENTS.find((a) => a.id === agentId) ?? AGENTS[0];

  const commandsSnippet = useMemo(() => {
    switch (stackId) {
      case 'node':
        return `# 1. Start your Node/Express backend with zero code edits
npx nerve-xray run --port ${nervePort} -- npm run dev

# 2. Fail CI / pre-push automatically on critical regressions
npx nerve-xray check --fail-on critical -- npm test`;
      case 'nextjs':
        return `# 1. Wrap Next.js dev server with ESM/CJS preload hooks
npx nerve-xray run --port ${nervePort} -- npx next dev

# 2. Gate your test suite in CI
npx nerve-xray check --fail-on critical -- npm test`;
      case 'python':
        return `# Terminal 1: Start standalone OTLP receiver + MCP + UI
npx nerve-xray listen --port ${nervePort}

# Terminal 2: Run FastAPI / Django pointed at Nerve (:v1/traces)
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:${nervePort} OTEL_EXPORTER_OTLP_PROTOCOL=http/json opentelemetry-instrument uvicorn main:app

# CI Gate:
npx nerve-xray check --port ${nervePort} -- pytest`;
      case 'go':
        return `# Terminal 1: Start standalone OTLP receiver + MCP + UI
npx nerve-xray listen --port ${nervePort}

# Terminal 2: Run Go service pointed at Nerve
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:${nervePort} OTEL_EXPORTER_OTLP_PROTOCOL=http/json go run .

# CI Gate:
npx nerve-xray check --port ${nervePort} -- go test ./...`;
      case 'rust':
        return `# Terminal 1: Start standalone OTLP receiver + MCP + UI
npx nerve-xray listen --port ${nervePort}

# Terminal 2: Run Rust / Axum pointed at Nerve
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:${nervePort} OTEL_EXPORTER_OTLP_PROTOCOL=http/json cargo run

# CI Gate:
npx nerve-xray check --port ${nervePort} -- cargo test`;
      case 'java':
        return `# Terminal 1: Start standalone OTLP receiver + MCP + UI
npx nerve-xray listen --port ${nervePort}

# Terminal 2: Run Spring Boot with OpenTelemetry Java agent
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:${nervePort} OTEL_EXPORTER_OTLP_PROTOCOL=http/json java -javaagent:opentelemetry-javaagent.jar -jar app.jar

# CI Gate:
npx nerve-xray check --port ${nervePort} -- ./mvnw test`;
      case 'php':
        return `# Terminal 1: Start standalone OTLP receiver + MCP + UI
npx nerve-xray listen --port ${nervePort}

# Terminal 2: Run Laravel pointed at Nerve
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:${nervePort} OTEL_EXPORTER_OTLP_PROTOCOL=http/json php artisan serve

# CI Gate:
npx nerve-xray check --port ${nervePort} -- php artisan test`;
      case 'proxy':
        return `# Zero-SDK Reverse Proxy for any compiled binary or legacy server
npx nerve-xray proxy --target http://127.0.0.1:${targetPort} --listen ${proxyPort} --port ${nervePort}

# Send traffic to http://127.0.0.1:${proxyPort}
# Inspect traces & trigger 1-click Replay at http://localhost:${nervePort}`;
    }
  }, [nervePort, proxyPort, stackId, targetPort]);

  const mcpConfig = useMemo<{ lang: 'json' | 'bash'; code: string }>(() => {
    if (agentId === 'opencode') {
      return {
        lang: 'json',
        code: `{
  "mcp": {
    "nerve": {
      "type": "local",
      "command": ["npx", "-y", "nerve-xray", "mcp", "--port", "${nervePort}"]
    }
  }
}`,
      };
    }
    if (agentId === 'claudeCode') {
      return {
        lang: 'bash',
        code: `claude mcp add nerve -- npx -y nerve-xray mcp --port ${nervePort}

# Direct HTTP JSON-RPC endpoint:
# POST http://127.0.0.1:${nervePort}/mcp`,
      };
    }
    return {
      lang: 'json',
      code: `{
  "mcpServers": {
    "nerve": {
      "command": "npx",
      "args": ["-y", "nerve-xray", "mcp", "--port", "${nervePort}"]
    }
  }
}`,
    };
  }, [agentId, nervePort]);

  return (
    <div className="mx-auto max-w-[1280px] border-t border-hairline px-4 py-20 sm:px-6 lg:px-10 lg:py-28">
      <div className="grid grid-cols-1 items-end gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <h2 className="font-display text-3xl font-semibold tracking-tightest text-ink sm:text-5xl">
            Configure Nerve for your stack.
          </h2>
        </div>
        <p className="text-base leading-relaxed text-ink-muted lg:col-span-5">
          Pick your runtime, port, and coding agent to generate exact startup, CI gate, and MCP commands synced to v2.1.0.
        </p>
      </div>

      {/* Controls Bar */}
      <div className="mt-10 specular-rim rounded-2xl bg-stage p-5 sm:p-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Stack Pills */}
          <div className="lg:col-span-8">
            <div className="mb-2.5 font-mono text-[11px] uppercase tracking-wider text-ink-subtle">
              1. Backend Runtime ({activeStack.mode})
            </div>
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Target backend stack">
              {STACKS.map((stack) => {
                const active = stack.id === stackId;
                return (
                  <button
                    key={stack.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStackId(stack.id)}
                    className={`rounded-full px-3.5 py-1.5 font-mono text-xs transition-colors active:scale-[0.97] ${
                      active
                        ? 'bg-crimson/15 text-crimson ring-1 ring-crimson/55'
                        : 'bg-elevated text-ink-muted ring-1 ring-hairline hover:text-ink'
                    }`}
                  >
                    {stack.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dynamic Port Inputs */}
          <div className="flex flex-wrap gap-4 lg:col-span-4 lg:justify-end">
            <div>
              <label
                htmlFor="nerve-port-input"
                className="mb-2 block font-mono text-[11px] uppercase tracking-wider text-ink-subtle"
              >
                Nerve Port
              </label>
              <input
                id="nerve-port-input"
                type="number"
                min={1024}
                max={65535}
                value={nervePortStr}
                onChange={(e) => setNervePortStr(e.target.value)}
                className="w-28 rounded-lg bg-codebg px-3 py-2 font-mono text-xs text-ink ring-1 ring-hairline focus:outline-none focus:ring-crimson tabular-nums"
              />
            </div>

            {stackId === 'proxy' && (
              <div>
                <label
                  htmlFor="target-port-input"
                  className="mb-2 block font-mono text-[11px] uppercase tracking-wider text-ink-subtle"
                >
                  App Port
                </label>
                <input
                  id="target-port-input"
                  type="number"
                  min={1024}
                  max={65535}
                  value={targetPortStr}
                  onChange={(e) => setTargetPortStr(e.target.value)}
                  className="w-28 rounded-lg bg-codebg px-3 py-2 font-mono text-xs text-ink ring-1 ring-hairline focus:outline-none focus:ring-crimson tabular-nums"
                />
              </div>
            )}
          </div>
        </div>

        {/* Agent Selector */}
        <div className="mt-6 border-t border-hairline pt-5">
          <div className="mb-2.5 font-mono text-[11px] uppercase tracking-wider text-ink-subtle">
            2. AI Coding Agent
          </div>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Target MCP agent">
            {AGENTS.map((agent) => {
              const active = agent.id === agentId;
              return (
                <button
                  key={agent.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setAgentId(agent.id)}
                  className={`rounded-full px-3.5 py-1.5 font-mono text-xs transition-colors active:scale-[0.97] ${
                    active
                      ? 'bg-emerald/15 text-emerald ring-1 ring-emerald/55'
                      : 'bg-elevated text-ink-muted ring-1 ring-hairline hover:text-ink'
                  }`}
                >
                  {agent.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Generated Ready-to-Run Outputs */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <CodeBlock
              code={commandsSnippet}
              lang="bash"
              label={`${activeStack.label} · Run & CI Gate`}
              badge={activeStack.mode}
            />
          </div>
          <div className="min-w-0 lg:col-span-5">
            <CodeBlock
              code={mcpConfig.code}
              lang={mcpConfig.lang}
              label={activeAgent.fileHint}
              badge={`${activeAgent.label} · :${nervePort}`}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
