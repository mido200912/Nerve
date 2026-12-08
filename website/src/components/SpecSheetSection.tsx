const SPEC_ROWS = [
  {
    code: 'SPEC-01',
    title: 'Runtime Footprint',
    metric: '1 DEP (ws)',
    details:
      'Zero Docker, zero Collector sidecars, zero Postgres/Redis dependencies. Runs on Node.js >=18.18 inside an in-memory 300-trace circular ring buffer.',
  },
  {
    code: 'SPEC-02',
    title: 'Fail-Safe Isolation',
    metric: 'TRY / CATCH',
    details:
      'All AsyncLocalStorage, HTTP/fetch, DB, and timing hooks are isolated in defensive try/catch blocks. Nerve never crashes or mutates host HTTP responses.',
  },
  {
    code: 'SPEC-03',
    title: 'Local-First Security & Redaction',
    metric: '127.0.0.1',
    details:
      'Binds strictly to loopback by default. Redacts headers, query params, and URLs matching authorization, cookie, token, secret, password, api_key, or credit.',
  },
  {
    code: 'SPEC-04',
    title: 'Cross-Platform Native',
    metric: 'WIN / MAC / LINUX',
    details:
      'Normalizes Windows drive letters and stack paths cleanly. Injects ESM preload paths via url.pathToFileURL() and launches IDEs with child_process.spawn shell: false.',
  },
  {
    code: 'SPEC-05',
    title: 'Dual Views + Route Stats + Replay Diff',
    metric: 'P50 / P95 / DIFF',
    details:
      'Switch between live React Flow Circuit Board and Waterfall Timeline, inspect per-route p50/p95 error metrics, and replay requests to compare before/after deltas.',
  },
];

export function SpecSheetSection() {
  return (
    <div className="mx-auto max-w-[1320px] border-t border-hairline px-4 py-16 sm:px-6 lg:px-10 lg:py-24">
      <div className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
        <span className="text-emerald">[024ms]</span> · SECTION 04 / ARCHITECTURE &amp; PRIVACY SPEC SHEET
      </div>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <h2 className="font-display text-3xl font-semibold tracking-tightest text-ink sm:text-4xl">
          Engineered like test equipment. Safe in any local backend.
        </h2>
        <span className="font-mono text-xs text-ink-muted tabular-nums">
          nerve-xray@2.0.0 · MIT License
        </span>
      </div>

      {/* Hardware Datasheet Grid */}
      <div className="relative mt-8 border border-hairline bg-surface">
        <span className="pointer-events-none absolute -left-[5px] -top-[9px] font-mono text-xs text-ink-subtle">
          +
        </span>
        <span className="pointer-events-none absolute -right-[5px] -top-[9px] font-mono text-xs text-ink-subtle">
          +
        </span>
        <span className="pointer-events-none absolute -bottom-[8px] -left-[5px] font-mono text-xs text-ink-subtle">
          +
        </span>
        <span className="pointer-events-none absolute -bottom-[8px] -right-[5px] font-mono text-xs text-ink-subtle">
          +
        </span>

        <div className="divide-y divide-hairline">
          {SPEC_ROWS.map((row) => (
            <div
              key={row.code}
              className="grid grid-cols-1 gap-3 px-5 py-4 md:grid-cols-12 md:items-center md:gap-6"
            >
              <div className="flex items-center gap-3 md:col-span-4">
                <span className="font-mono text-[11px] text-ink-subtle tabular-nums">
                  {row.code}
                </span>
                <span className="font-display text-base font-medium text-ink">
                  {row.title}
                </span>
              </div>

              <div className="md:col-span-6">
                <p className="text-sm leading-relaxed text-ink-muted">{row.details}</p>
              </div>

              <div className="md:col-span-2 md:text-right">
                <span className="inline-block border border-hairline bg-[#09090C] px-2.5 py-1 font-mono text-[11px] text-emerald tabular-nums">
                  {row.metric}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
