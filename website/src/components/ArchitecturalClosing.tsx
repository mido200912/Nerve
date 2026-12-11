import { ArrowUpRight } from 'lucide-react';
import { useXRay } from '../context/XRayContext';
import { CodeBlock } from './CodeBlock';

const TRADITIONAL_APM_CODE = `// OpenTelemetry + Collector + Jaeger (~38 lines + Docker)
import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';

const sdk = new NodeSDK({
  serviceName: 'orders-api',
  traceExporter: new OTLPTraceExporter({
    url: 'http://localhost:4318/v1/traces',
  }),
  instrumentations: [getNodeAutoInstrumentations()],
});

sdk.start();`;

const NERVE_ZERO_CODE = `# Zero lines modified. Hooks ESM & CJS automatically:
# http/https, fetch, pg, mysql2, ioredis, mongoose, OpenAI, Anthropic, Gemini
npx nerve-xray run --watch -- npm run dev`;

const SPEC_ROWS = [
  {
    label: 'Runtime footprint',
    value: 'In-memory circular ring buffer (300 traces), no external database',
    tag: '1 dep (ws)',
  },
  {
    label: 'Fail-safe isolation',
    value: 'Defensive try/catch boundaries, response streams never mutated',
    tag: 'Read-safe',
  },
  {
    label: 'Secret redaction',
    value: 'Masks Authorization headers, cookies, API keys, and Redis AUTH in-flight',
    tag: '127.0.0.1',
  },
  {
    label: 'Cross-platform',
    value: 'Windows (pathToFileURL ESM preload), macOS, and Linux',
    tag: 'Node >=18.18',
  },
  {
    label: 'Distributed mesh',
    value: 'Injects and correlates W3C traceparent headers across Node services',
    tag: 'W3C Trace',
  },
];

interface ArchitecturalClosingProps {
  onOpenPalette: () => void;
}

export function ArchitecturalClosing({ onOpenPalette }: ArchitecturalClosingProps) {
  const { toggleXRay, xrayEnabled } = useXRay();

  return (
    <div className="mx-auto max-w-[1280px] border-t border-hairline px-4 pb-14 pt-20 sm:px-6 lg:px-10 lg:pt-24">
      <div>
        <h2 className="font-display text-3xl font-semibold tracking-tightest text-ink sm:text-5xl">
          One dependency. Local by default.
        </h2>

        <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-6">
            <div className="mb-3 flex items-center justify-between font-mono text-xs text-ink-subtle">
              <span>Traditional APM (Docker + Jaeger + OTel boilerplate)</span>
              <span>~38 lines + sidecar</span>
            </div>
            <CodeBlock
              code={TRADITIONAL_APM_CODE}
              lang="typescript"
              label="instrumentation.ts"
              copyable={false}
              dimmed
            />
          </div>

          <div className="min-w-0 lg:col-span-6">
            <div className="mb-3 flex items-center justify-between font-mono text-xs text-ink">
              <span>Nerve zero-code preload</span>
              <span className="text-emerald">0 lines modified</span>
            </div>
            <CodeBlock
              code={NERVE_ZERO_CODE}
              lang="bash"
              label="terminal"
              badge="Watch + Auto-Replay"
            />
          </div>
        </div>
      </div>

      {/* Open Industrial Spec Table */}
      <div className="mt-16 divide-y divide-hairline border-y border-hairline">
        {SPEC_ROWS.map((row) => (
          <div
            key={row.label}
            className="grid grid-cols-1 gap-2 py-4 sm:grid-cols-12 sm:items-center sm:gap-6"
          >
            <div className="font-display text-sm font-medium text-ink sm:col-span-3">
              {row.label}
            </div>
            <div className="text-sm text-ink-muted sm:col-span-7">{row.value}</div>
            <div className="font-mono text-xs text-emerald tabular-nums sm:col-span-2 sm:text-right">
              {row.tag}
            </div>
          </div>
        ))}
      </div>

      {/* Minimal Footer */}
      <footer className="mt-14 flex flex-col items-start justify-between gap-4 border-t border-hairline pt-6 font-mono text-xs text-ink-muted sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-5">
          <span className="inline-flex items-center gap-2 text-ink">
            <img
              src="/logo.jpg"
              alt="Nerve logo"
              className="h-5 w-5 rounded object-cover ring-1 ring-hairline-strong"
            />
            <span>nerve-xray v2.2.0</span>
          </span>
          <span>MIT License</span>
          <button
            type="button"
            onClick={toggleXRay}
            className="text-ink-muted transition-colors hover:text-crimson"
          >
            [X] Scan {xrayEnabled ? '(Active)' : ''}
          </button>
          <button
            type="button"
            onClick={onOpenPalette}
            className="text-ink-muted transition-colors hover:text-ink"
          >
            ⌘K Command Bar
          </button>
        </div>

        <div className="flex items-center gap-5">
          <a
            href="https://github.com/mido200912/Nerve"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 transition-colors hover:text-ink"
          >
            <span>GitHub</span>
            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
          </a>
          <a
            href="https://www.npmjs.com/package/nerve-xray"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 transition-colors hover:text-ink"
          >
            <span>npm</span>
            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
          </a>
        </div>
      </footer>
    </div>
  );
}
