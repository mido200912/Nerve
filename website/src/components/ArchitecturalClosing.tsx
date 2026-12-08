import { useState } from 'react';
import { ArrowUpRight, Check, Copy } from 'lucide-react';
import { useXRay } from '../context/XRayContext';
import { ClosingPulseCanvas } from './ClosingPulseCanvas';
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

const NERVE_ZERO_CODE = `# 0 lines modified in your app. Hooks ESM & CJS automatically:
# http/https, fetch, pg, mysql2, ioredis & mongoose
npx nerve-xray run -- npm run dev`;

const SPEC_ROWS = [
  {
    label: 'Runtime Overhead',
    value: 'In-memory circular ring buffer (300 traces) · Zero external DBs',
    tag: '1 dep (ws)',
  },
  {
    label: 'Safety Guarantee',
    value: 'Defensive try/catch isolation · Never mutates responses',
    tag: 'Fail-safe',
  },
  {
    label: 'Secret Redaction',
    value: 'Auto-masks Auth, Cookies, API keys & tokens before UI/WS',
    tag: '127.0.0.1',
  },
  {
    label: 'Cross-Platform',
    value: 'Windows (pathToFileURL ESM preload), macOS & Linux',
    tag: 'Node >=18.18',
  },
  {
    label: 'Dual Views',
    value: 'Live Circuit Board X-Ray + Flamegraph Waterfall + 1-Click Replay Diff',
    tag: 'p50 / p95',
  },
];

const INSTALL_COMMANDS = [
  {
    id: 'demo',
    label: 'npx nerve-xray demo',
    cmd: 'npx nerve-xray demo',
    note: 'Boots seeded demo server + dashboard on http://localhost:4319',
  },
  {
    id: 'run',
    label: 'npx nerve-xray run -- npm run dev',
    cmd: 'npx nerve-xray run -- npm run dev',
    note: 'Attaches zero-code ESM/CJS preload hooks to your existing backend',
  },
  {
    id: 'install',
    label: 'npm i -D nerve-xray',
    cmd: 'npm i -D nerve-xray',
    note: 'Install locally when using app.use(nerve()) or npx nerve-xray doctor',
  },
] as const;

export function ArchitecturalClosing() {
  const [selectedCmdId, setSelectedCmdId] = useState<'demo' | 'run' | 'install'>('demo');
  const [copied, setCopied] = useState(false);
  const { toggleXRay, xrayEnabled } = useXRay();

  const activeCmd =
    INSTALL_COMMANDS.find((c) => c.id === selectedCmdId) ?? INSTALL_COMMANDS[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeCmd.cmd);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="mx-auto max-w-[1260px] px-4 pb-16 pt-20 sm:px-6 lg:px-10 lg:pt-28">
      {/* 1. Before vs. After Integration Strip (Clean, Zero Border Soup) */}
      <div>
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-muted">
          Zero-Code Architecture &amp; Spec Sheet
        </div>
        <h2 className="text-metallic mt-3 font-display text-3xl font-semibold tracking-tightest sm:text-5xl">
          Engineered like lab instrumentation. Zero external bloat.
        </h2>

        <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-6">
            <div className="mb-3 flex items-center justify-between font-mono text-xs text-ink-subtle">
              <span>Traditional APM (Docker + Jaeger + OTel Boilerplate)</span>
              <span>~38 lines + container</span>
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
              <span>Nerve Zero-Code Preload</span>
              <span className="text-emerald">0 lines modified</span>
            </div>
            <CodeBlock
              code={NERVE_ZERO_CODE}
              lang="bash"
              label="terminal"
              badge="Preload Active"
            />
          </div>
        </div>
      </div>

      {/* 2. Razor-Sharp Hairline Industrial Spec Table (No Boxes) */}
      <div className="mt-16 divide-y divide-white/[0.07] border-y border-white/[0.07]">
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

      {/* 3. Monumental Closing Stage with Quiet Watermark + Live Heartbeat Pulse */}
      <div className="relative mt-20 overflow-hidden rounded-3xl bg-[#0B0B0F] px-6 py-16 text-center sm:px-10 sm:py-24">
        <ClosingPulseCanvas />

        {/* Quiet Monumental Watermark */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex select-none items-center justify-center font-display font-bold tracking-[-0.06em] text-white/[0.025]"
          style={{ fontSize: 'clamp(6rem, 22vw, 17rem)' }}
        >
          NERVE
        </div>

        <div className="relative z-10 mx-auto max-w-[740px]">
          <h2 className="text-metallic font-display text-3xl font-semibold tracking-tightest sm:text-5xl">
            Attach Nerve in 10 seconds.
          </h2>
          <p className="mx-auto mt-4 max-w-[520px] text-base text-ink-muted">
            Zero cloud accounts. Zero telemetry exfiltration. Inspect port 4319 locally as
            your backend runs.
          </p>

          {/* Tabbed 1-Click Terminal Bar */}
          <div className="mx-auto mt-9 max-w-[640px]">
            <div
              role="tablist"
              aria-label="Closing quick start commands"
              className="flex flex-wrap justify-center gap-1.5"
            >
              {INSTALL_COMMANDS.map((item) => {
                const active = item.id === activeCmd.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedCmdId(item.id)}
                    className={`rounded-full px-3.5 py-1.5 font-mono text-[11px] transition-colors active:scale-[0.97] ${
                      active
                        ? 'bg-white/[0.12] text-ink ring-1 ring-white/[0.18]'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {item.id === 'demo'
                      ? 'Demo'
                      : item.id === 'run'
                        ? 'Zero-Code Wrap'
                        : 'Dev Dependency'}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="specular-rim group mt-4 flex w-full items-center justify-between gap-4 rounded-xl bg-[#050507]/90 px-5 py-4 text-left font-mono text-xs text-ink shadow-[0_20px_50px_-18px_rgba(0,0,0,0.95)] transition-colors hover:bg-[#08080D] active:scale-[0.99] sm:text-sm"
            >
              <span className="min-w-0 truncate">
                <span className="mr-2.5 text-emerald">$</span>
                {activeCmd.cmd}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-ink-muted group-hover:text-ink">
                {copied ? (
                  <>
                    <Check className="h-4 w-4 text-emerald" strokeWidth={1.5} />
                    <span className="text-emerald">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" strokeWidth={1.5} />
                    <span>Copy</span>
                  </>
                )}
              </span>
            </button>

            <p className="mt-3 font-mono text-[11.5px] text-ink-subtle">{activeCmd.note}</p>
          </div>
        </div>
      </div>

      {/* Minimal Footer */}
      <footer className="mt-14 flex flex-col items-start justify-between gap-4 border-t border-white/[0.06] pt-6 font-mono text-xs text-ink-muted sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-2 text-ink">
            <img
              src="/logo.jpg"
              alt="Nerve logo"
              className="h-5 w-5 rounded object-cover ring-1 ring-white/[0.12]"
            />
            <span>NERVE // nerve-xray v2.0.0</span>
          </span>
          <span className="text-ink-subtle">·</span>
          <span>MIT License</span>
          <span className="text-ink-subtle">·</span>
          <button
            type="button"
            onClick={toggleXRay}
            className="text-ink-muted transition-colors hover:text-crimson"
          >
            Press [X] anywhere to scan {xrayEnabled ? '(Active)' : ''}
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
