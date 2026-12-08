import { useState } from 'react';
import { Terminal } from 'lucide-react';
import { CodeBlock } from './CodeBlock';

const OLD_WAY_SNIPPET = `// instrumentation.ts + docker-compose.yml (Legacy OTel Stack)
import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { Resource } from '@opentelemetry/resources';
import { SEMRESATTRS_SERVICE_NAME } from '@opentelemetry/semantic-conventions';

// 1. Spin up Docker + Jaeger/Collector sidecar containers
// 2. Wire exporter endpoints & sampling environment flags
const sdk = new NodeSDK({
  resource: new Resource({
    [SEMRESATTRS_SERVICE_NAME]: 'orders-api',
  }),
  traceExporter: new OTLPTraceExporter({
    url: 'http://localhost:4318/v1/traces',
  }),
  instrumentations: [getNodeAutoInstrumentations()],
});

sdk.start();
process.on('SIGTERM', () => sdk.shutdown().finally(() => process.exit(0)));`;

const NERVE_CLI_SNIPPET = `# Zero code changes. Preload hooks Node.js ESM & CJS before app boot.
npx nerve-xray run -- npm run dev`;

const NERVE_MIDDLEWARE_SNIPPET = `// Optional explicit Express / Node HTTP mount when embedding inside an app
import express from 'express';
import { nerve } from 'nerve-xray';

const app = express();
app.use(nerve({ slowThresholdMs: 200 })); // UI + MCP live on :4319`;

const PRELOAD_TERMINAL_LINES = [
  { prefix: '$', text: 'npx nerve-xray run -- npm run dev', tone: 'text-ink' },
  {
    prefix: '[nerve]',
    text: 'ESM preload injected via url.pathToFileURL() · Windows/macOS/Linux safe',
    tone: 'text-ink-muted',
  },
  {
    prefix: '[hook]',
    text: 'http.Server / https.Server (Express, Fastify, Koa, Hono, Next.js)',
    tone: 'text-emerald',
  },
  {
    prefix: '[hook]',
    text: 'globalThis.fetch + node:http/https + pg + mysql2 + ioredis + mongoose',
    tone: 'text-emerald',
  },
  {
    prefix: '[ready]',
    text: 'Dashboard http://localhost:4319 · HTTP MCP http://127.0.0.1:4319/mcp',
    tone: 'text-ink',
  },
];

export function ZeroCodeSection() {
  const [nerveMode, setNerveMode] = useState<'cli' | 'middleware'>('cli');
  const [mobileCompare, setMobileCompare] = useState<'nerve' | 'old'>('nerve');

  return (
    <div className="mx-auto max-w-[1320px] border-t border-hairline px-4 py-16 sm:px-6 lg:px-10 lg:py-24">
      {/* Section Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
            <span className="text-emerald">[000ms]</span> · SECTION 01 / ZERO-CODE INJECTION
          </div>
          <h2 className="mt-2 font-display text-3xl font-semibold tracking-tightest text-ink sm:text-4xl">
            Attach to any Node backend without touching a line.
          </h2>
        </div>

        {/* Mobile View Switcher */}
        <div className="flex border border-hairline bg-surface p-0.5 font-mono text-[11px] lg:hidden">
          <button
            type="button"
            onClick={() => setMobileCompare('nerve')}
            className={`px-3 py-1 transition-colors ${
              mobileCompare === 'nerve' ? 'bg-tray text-emerald' : 'text-ink-muted'
            }`}
          >
            Nerve Way (0 lines)
          </button>
          <button
            type="button"
            onClick={() => setMobileCompare('old')}
            className={`px-3 py-1 transition-colors ${
              mobileCompare === 'old' ? 'bg-tray text-ink' : 'text-ink-muted'
            }`}
          >
            Legacy OTel Stack
          </button>
        </div>
      </div>

      {/* Side-by-Side Architectural Comparator */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Old Way */}
        <div
          className={`lg:col-span-5 ${
            mobileCompare === 'old' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="mb-2.5 flex items-center justify-between font-mono text-xs">
            <span className="text-ink-muted">OLD WAY · OpenTelemetry + Docker + Jaeger</span>
            <span className="border border-hairline px-1.5 py-0.5 text-[10px] text-ink-subtle">
              ~35 LINES + SIDECAR
            </span>
          </div>
          <CodeBlock
            code={OLD_WAY_SNIPPET}
            lang="typescript"
            label="instrumentation.ts"
            badge="Boilerplate"
            dimmed
          />
        </div>

        {/* Nerve Way */}
        <div
          className={`lg:col-span-7 ${
            mobileCompare === 'nerve' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
            <span className="text-ink">NERVE WAY · Instant Preload Attach</span>
            <div className="flex border border-hairline bg-surface p-0.5 text-[10px]">
              <button
                type="button"
                onClick={() => setNerveMode('cli')}
                className={`px-2 py-0.5 transition-colors active:scale-[0.97] ${
                  nerveMode === 'cli' ? 'bg-tray text-emerald' : 'text-ink-muted hover:text-ink'
                }`}
              >
                0-Line CLI Wrap
              </button>
              <button
                type="button"
                onClick={() => setNerveMode('middleware')}
                className={`px-2 py-0.5 transition-colors active:scale-[0.97] ${
                  nerveMode === 'middleware'
                    ? 'bg-tray text-emerald'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Optional 1-Line Middleware
              </button>
            </div>
          </div>

          <CodeBlock
            code={nerveMode === 'cli' ? NERVE_CLI_SNIPPET : NERVE_MIDDLEWARE_SNIPPET}
            lang={nerveMode === 'cli' ? 'bash' : 'typescript'}
            label={nerveMode === 'cli' ? 'terminal' : 'src/server.ts'}
            badge={nerveMode === 'cli' ? '0 lines edited' : '1 line'}
          />

          {/* Preload Attachment Readout Terminal */}
          <div className="mt-4 border border-hairline bg-[#0B0B0E]">
            <div className="flex items-center justify-between border-b border-hairline bg-surface px-3 py-2 font-mono text-[11px] text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5 text-emerald" strokeWidth={1.5} />
                <span>PRELOAD ATTACHMENT LOG</span>
              </span>
              <span className="text-[10px] text-emerald">NODE_OPTIONS=--import</span>
            </div>
            <div className="space-y-1.5 p-3.5 font-mono text-[11.5px] leading-relaxed">
              {PRELOAD_TERMINAL_LINES.map((line, i) => (
                <div key={i} className="flex flex-wrap gap-2">
                  <span className="shrink-0 text-ink-subtle">{line.prefix}</span>
                  <span className={line.tone}>{line.text}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
