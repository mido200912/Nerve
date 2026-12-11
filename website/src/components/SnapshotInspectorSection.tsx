import { useMemo, useState } from 'react';
import { Check, Copy, FileJson, Gauge, RotateCcw, Upload } from 'lucide-react';

interface ParsedSpan {
  id: string;
  name: string;
  kind: string;
  startTime: number;
  durationMs: number;
  status: string;
  source?: { displayPath?: string; line?: number };
}

interface ParsedAnomaly {
  id: string;
  type: string;
  severity: string;
  title: string;
  description: string;
  estimatedSavingsMs: number;
  suggestedFix: string;
  source?: { displayPath?: string; line?: number };
}

interface ParsedTrace {
  id: string;
  method: string;
  route: string;
  statusCode: number;
  durationMs: number;
  spans: ParsedSpan[];
  anomalies: ParsedAnomaly[];
  runtime?: { eventLoopMaxLagMs?: number; heapDeltaMb?: number };
  metadata?: { headers?: Record<string, string> };
}

const SAMPLE_TRACES: ParsedTrace[] = [
  {
    id: 'tr_ecom_orders_01',
    method: 'GET',
    route: '/api/orders',
    statusCode: 200,
    durationMs: 419.4,
    spans: [
      {
        id: 'sp_root',
        name: 'GET /api/orders',
        kind: 'http-in',
        startTime: 0,
        durationMs: 419.4,
        status: 'ok',
        source: { displayPath: 'server.mjs', line: 44 },
      },
      {
        id: 'sp_inv',
        name: 'GET http://127.0.0.1:5051/inventory?sku=sku-01',
        kind: 'http-out',
        startTime: 4,
        durationMs: 92.1,
        status: 'ok',
        source: { displayPath: 'server.mjs', line: 45 },
      },
      {
        id: 'sp_promo_1',
        name: 'GET http://127.0.0.1:5051/promo?tier=gold',
        kind: 'http-out',
        startTime: 98,
        durationMs: 105.4,
        status: 'ok',
        source: { displayPath: 'server.mjs', line: 46 },
      },
      {
        id: 'sp_ship',
        name: 'GET http://127.0.0.1:5051/shipping?zip=11511',
        kind: 'http-out',
        startTime: 205,
        durationMs: 101.2,
        status: 'ok',
        source: { displayPath: 'server.mjs', line: 47 },
      },
      {
        id: 'sp_promo_2',
        name: 'GET http://127.0.0.1:5051/promo?tier=gold',
        kind: 'http-out',
        startTime: 308,
        durationMs: 104.8,
        status: 'warning',
        source: { displayPath: 'server.mjs', line: 48 },
      },
    ],
    anomalies: [
      {
        id: 'an_wf',
        type: 'WATERFALL',
        severity: 'critical',
        title: 'Async Waterfall: 4 sequential I/O calls (404ms)',
        description:
          'Four independent HTTP calls executed strictly one after another instead of concurrently.',
        estimatedSavingsMs: 298,
        suggestedFix: 'Run independent fetch() calls concurrently with Promise.all([...]).',
        source: { displayPath: 'server.mjs', line: 45 },
      },
      {
        id: 'an_dup',
        type: 'DUPLICATE_FETCH',
        severity: 'warning',
        title: 'Duplicate Outbound Request (2x promo?tier=gold)',
        description: 'Identical promo endpoint fetched twice inside the same request window.',
        estimatedSavingsMs: 105,
        suggestedFix: 'Reuse the first resolved promo response within the request scope.',
        source: { displayPath: 'server.mjs', line: 48 },
      },
    ],
    runtime: { eventLoopMaxLagMs: 4.2, heapDeltaMb: 1.4 },
    metadata: { headers: { authorization: '[REDACTED]' } },
  },
  {
    id: 'tr_ecom_export_02',
    method: 'POST',
    route: '/api/checkout/export',
    statusCode: 200,
    durationMs: 178.2,
    spans: [
      {
        id: 'sp_exp_root',
        name: 'POST /api/checkout/export',
        kind: 'http-in',
        startTime: 0,
        durationMs: 178.2,
        status: 'warning',
        source: { displayPath: 'server.mjs', line: 64 },
      },
    ],
    anomalies: [
      {
        id: 'an_el',
        type: 'EVENT_LOOP_BLOCK',
        severity: 'critical',
        title: 'Event Loop Blocked (161.1ms main-thread stall)',
        description:
          'Synchronous JavaScript execution blocked Node.js main thread for 161.1ms.',
        estimatedSavingsMs: 161,
        suggestedFix: 'Move synchronous serialization to worker_threads or chunked streams.',
        source: { displayPath: 'server.mjs', line: 66 },
      },
    ],
    runtime: { eventLoopMaxLagMs: 161.1, heapDeltaMb: 3.1 },
    metadata: { headers: {} },
  },
];

function parseSnapshotPayload(rawText: string): ParsedTrace[] {
  const parsed: unknown = JSON.parse(rawText);
  const candidateList = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { traces?: unknown[] }).traces)
      ? (parsed as { traces: unknown[] }).traces
      : [];

  return candidateList
    .filter((item): item is ParsedTrace => {
      if (!item || typeof item !== 'object') return false;
      const t = item as Partial<ParsedTrace>;
      return (
        typeof t.id === 'string' &&
        typeof t.method === 'string' &&
        typeof t.route === 'string' &&
        Array.isArray(t.spans)
      );
    })
    .map((t) => ({
      ...t,
      anomalies: Array.isArray(t.anomalies) ? t.anomalies : [],
    }));
}

function buildFixPrompt(trace: ParsedTrace): string {
  const anomalyLines =
    trace.anomalies.length === 0
      ? '- No anomalies detected in this trace.'
      : trace.anomalies
          .map((a, idx) => {
            const loc = a.source?.displayPath
              ? `${a.source.displayPath}:${a.source.line ?? 1}`
              : 'unknown';
            return `${idx + 1}. [${a.severity.toUpperCase()}] ${a.type} @ ${loc}\n   - Diagnosis: ${a.description}\n   - Suggested Fix: ${a.suggestedFix} (est. -${a.estimatedSavingsMs}ms)`;
          })
          .join('\n');

  return `# Fix Runtime Issues in ${trace.method} ${trace.route}

- Trace ID: \`${trace.id}\` (HTTP ${trace.statusCode}, ${trace.durationMs}ms)
- Event Loop Max Lag: ${trace.runtime?.eventLoopMaxLagMs ?? 0}ms

## Detected Anomalies
${anomalyLines}

## Verification
Preserve the existing response contract and verify with \`npx nerve-xray check\` or \`nerve_replay_and_verify("${trace.id}")\`.`;
}

export function SnapshotInspectorSection() {
  const [traces, setTraces] = useState<ParsedTrace[]>(SAMPLE_TRACES);
  const [sourceLabel, setSourceLabel] = useState('Sample E-Commerce Snapshot (2 traces)');
  const [selectedId, setSelectedId] = useState<string>(SAMPLE_TRACES[0].id);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [rps, setRps] = useState(120);
  const [poolSize, setPoolSize] = useState(25);

  const selectedTrace = traces.find((t) => t.id === selectedId) ?? traces[0];

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      const loaded = parseSnapshotPayload(text);
      if (loaded.length === 0) {
        setErrorMsg('No valid Nerve traces found in JSON file.');
        return;
      }
      setTraces(loaded);
      setSelectedId(loaded[0].id);
      setSourceLabel(`${file.name} (${loaded.length} traces · parsed locally)`);
    } catch {
      setErrorMsg('Could not parse JSON snapshot file.');
    }
  };

  const blastMetrics = useMemo(() => {
    if (!selectedTrace) {
      return { savingsMs: 0, beforeConc: 0, afterConc: 0, beforePct: 0, afterPct: 0 };
    }
    const rawSavings = selectedTrace.anomalies.reduce(
      (sum, a) => sum + (a.estimatedSavingsMs || 0),
      0,
    );
    const clampedSavings = Math.min(Math.max(0, selectedTrace.durationMs - 8), rawSavings);
    const afterMs = Math.max(8, selectedTrace.durationMs - clampedSavings);
    const beforeConc = rps * (selectedTrace.durationMs / 1000);
    const afterConc = rps * (afterMs / 1000);
    return {
      savingsMs: Math.round(clampedSavings),
      beforeConc: Number(beforeConc.toFixed(1)),
      afterConc: Number(afterConc.toFixed(1)),
      beforePct: Math.round((beforeConc / poolSize) * 100),
      afterPct: Math.round((afterConc / poolSize) * 100),
    };
  }, [poolSize, rps, selectedTrace]);

  const handleCopyPrompt = async () => {
    if (!selectedTrace) return;
    try {
      await navigator.clipboard.writeText(buildFixPrompt(selectedTrace));
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="mx-auto max-w-[1280px] border-t border-hairline px-4 py-20 sm:px-6 lg:px-10 lg:py-28">
      <div className="grid grid-cols-1 items-end gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <h2 className="font-display text-3xl font-semibold tracking-tightest text-ink sm:text-5xl">
            Inspect any `.nerve.json` trace locally.
          </h2>
        </div>
        <p className="text-base leading-relaxed text-ink-muted lg:col-span-5">
          Drop an exported snapshot from <code className="font-mono text-xs text-ink">GET /api/export</code>{' '}
          to inspect waterfalls, pool saturation at scale, and copy a ready-to-paste fix prompt. Zero data leaves your browser.
        </p>
      </div>

      {/* File Dropzone + Reset Bar */}
      <div className="mt-10 overflow-hidden rounded-xl border border-hairline-strong bg-stage">
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void handleFile(e.dataTransfer.files?.[0]);
          }}
          className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline bg-void/40 px-5 py-4 sm:px-6"
        >
          <div className="flex items-center gap-3 font-mono text-xs">
            <FileJson className="h-4 w-4 text-crimson" strokeWidth={1.5} />
            <span className="text-ink">{sourceLabel}</span>
            {errorMsg && <span className="text-crimson">{errorMsg}</span>}
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-elevated px-3.5 py-1.5 text-ink ring-1 ring-hairline-strong transition-colors hover:bg-void active:scale-[0.97]">
              <Upload className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Open .nerve.json</span>
              <input
                type="file"
                accept=".json,.nerve.json,application/json"
                className="sr-only"
                onChange={(e) => void handleFile(e.target.files?.[0])}
              />
            </label>

            <button
              type="button"
              onClick={() => {
                setTraces(SAMPLE_TRACES);
                setSelectedId(SAMPLE_TRACES[0].id);
                setSourceLabel('Sample E-Commerce Snapshot (2 traces)');
                setErrorMsg(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-ink-muted transition-colors hover:text-ink active:scale-[0.97]"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Sample Data</span>
            </button>
          </div>
        </div>

        {selectedTrace && (
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Trace Selector List */}
            <div className="divide-y divide-hairline border-b border-hairline lg:col-span-4 lg:border-b-0 lg:border-r">
              {traces.map((t) => {
                const active = t.id === selectedTrace.id;
                const hasCrit = t.anomalies.some((a) => a.severity === 'critical');
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedId(t.id)}
                    className={`flex w-full items-start justify-between gap-3 px-5 py-4 text-left transition-colors ${
                      active ? 'bg-elevated/90' : 'hover:bg-elevated/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 font-mono text-xs">
                        <span className={t.statusCode >= 500 ? 'text-crimson' : 'text-emerald'}>
                          {t.statusCode}
                        </span>
                        <span className="truncate font-medium text-ink">
                          {t.method} {t.route}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-ink-subtle">
                        {t.spans.length} spans, {t.anomalies.length} anomalies
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                      <div className={hasCrit ? 'text-crimson' : 'text-ink'}>
                        {t.durationMs.toFixed(1)}ms
                      </div>
                    </div>
                  </button>
                );
              })}

              {/* Interactive Blast Radius / Pool Saturation Calculator */}
              <div className="space-y-4 p-5 font-mono text-xs">
                <div className="text-[11px] text-ink-subtle">
                  Pool saturation at scale
                </div>

                <div>
                  <div className="flex justify-between text-ink-muted tabular-nums">
                    <span>Traffic</span>
                    <span className="text-ink">{rps} req/s</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={500}
                    step={10}
                    value={rps}
                    onChange={(e) => setRps(Number(e.target.value))}
                    className="mt-1.5 w-full accent-crimson"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-ink-muted tabular-nums">
                    <span>Worker / DB Pool</span>
                    <span className="text-ink">{poolSize} slots</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={poolSize}
                    onChange={(e) => setPoolSize(Number(e.target.value))}
                    className="mt-1.5 w-full accent-emerald"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 rounded-xl bg-codebg p-3 ring-1 ring-hairline tabular-nums">
                  <div>
                    <div className="text-[10px] text-ink-subtle">Current Slots</div>
                    <div
                      className={`mt-0.5 text-sm font-semibold ${
                        blastMetrics.beforePct >= 100 ? 'text-crimson' : 'text-amber'
                      }`}
                    >
                      {blastMetrics.beforeConc} ({blastMetrics.beforePct}%)
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-ink-subtle">After Fix</div>
                    <div className="mt-0.5 text-sm font-semibold text-emerald">
                      {blastMetrics.afterConc} ({blastMetrics.afterPct}%)
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Inspector: Span Waterfall + Anomalies + Copy AI Fix Prompt */}
            <div className="space-y-6 p-5 sm:p-6 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-mono text-xs text-ink-muted">
                    {selectedTrace.id} ({selectedTrace.spans.length} spans)
                  </div>
                  <h3 className="font-display text-lg font-semibold text-ink">
                    {selectedTrace.method} {selectedTrace.route}
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="inline-flex items-center gap-2 rounded-full bg-elevated px-4 py-2 font-mono text-xs text-ink ring-1 ring-hairline-strong transition-colors hover:bg-void active:scale-[0.97]"
                >
                  {copiedPrompt ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald" strokeWidth={1.5} />
                      <span className="text-emerald">Copied Fix Prompt</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                      <span>Copy AI Fix Prompt</span>
                    </>
                  )}
                </button>
              </div>

              {/* Span Waterfall */}
              <div className="space-y-2 rounded-xl bg-codebg p-4 ring-1 ring-hairline">
                {selectedTrace.spans.slice(0, 10).map((sp) => {
                  const total = Math.max(1, selectedTrace.durationMs);
                  const leftPct = Math.min(95, (sp.startTime / total) * 100);
                  const widthPct = Math.max(2, Math.min(100 - leftPct, (sp.durationMs / total) * 100));
                  const barTone =
                    sp.status === 'error' || sp.status === 'warning'
                      ? 'bg-crimson/65'
                      : sp.kind === 'http-out' || sp.kind === 'db'
                        ? 'bg-amber/65'
                        : 'bg-emerald/55';
                  const isSqlSelect =
                    sp.kind === 'db' && /\bselect\b/i.test(sp.name);

                  return (
                    <div
                      key={sp.id}
                      className="grid grid-cols-12 items-center gap-2 font-mono text-[11px]"
                    >
                      <div className="col-span-5 flex items-center gap-1.5 min-w-0">
                        <span className="truncate text-ink-muted" title={sp.name}>
                          {sp.name}
                        </span>
                        {isSqlSelect && (
                          <a
                            href="#sql-ide"
                            title="Jump to SQL EXPLAIN analyzer"
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-hairline px-1.5 py-0.5 text-[9.5px] text-amber hover:border-amber/60"
                          >
                            <Gauge className="h-2.5 w-2.5" strokeWidth={1.5} />
                            <span>EXPLAIN</span>
                          </a>
                        )}
                      </div>
                      <div className="col-span-5 relative h-4 rounded bg-elevated">
                        <div
                          className={`absolute bottom-0.5 top-0.5 rounded-sm ${barTone}`}
                          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        />
                      </div>
                      <div className="col-span-2 text-right text-ink tabular-nums">
                        {sp.durationMs.toFixed(1)}ms
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Detected Anomalies */}
              <div className="space-y-3">
                {selectedTrace.anomalies.length === 0 ? (
                  <div className="rounded-xl bg-emerald/10 p-4 font-mono text-xs text-emerald ring-1 ring-emerald/35">
                    No runtime anomalies recorded in this trace.
                  </div>
                ) : (
                  selectedTrace.anomalies.map((a) => (
                    <div
                      key={a.id}
                      className="rounded-xl bg-void/50 p-4 ring-1 ring-hairline"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                        <span
                          className={
                            a.severity === 'critical' ? 'text-crimson' : 'text-amber'
                          }
                        >
                          [{a.severity.toUpperCase()}] {a.type} — {a.title}
                        </span>
                        <span className="text-ink-subtle tabular-nums">
                          {a.source?.displayPath ? `${a.source.displayPath}:${a.source.line ?? 1}` : ''}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-ink-muted">{a.suggestedFix}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
