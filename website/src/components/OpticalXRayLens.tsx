import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eye, Lock, MoveHorizontal, Scan } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { highlightCode } from '../utils/shiki';

const BEFORE_CODE = `import { Router } from 'express';
import { db } from '../lib/postgres';

const router = Router();

router.get('/api/orders', async (req, res) => {
  const orders = await db.query('SELECT * FROM orders WHERE user_id = $1', [req.user.id]);
  for (const order of orders) {
    order.items = await db.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
  }
  const recs = await fetchRecommendations(req.user.id);
  const promo = await fetchPromoBanner(req.user.tier);
  const rawReport = await db.queryBlob(req.user.id);
  const summary = JSON.parse(rawReport);

  res.json({ orders, recs, promo, summary });
});

export default router;`;

const AFTER_CODE = `import { Router } from 'express';
import { db } from '../lib/postgres';

const router = Router();

router.get('/api/orders', async (req, res) => {
  const orders = await db.query('SELECT * FROM orders WHERE user_id = $1', [req.user.id]);
  const ids = orders.map((o) => o.id);
  const items = await db.query('SELECT * FROM order_items WHERE order_id = ANY($1)', [ids]);
  attachItemsByOrderId(orders, items);
  const [recs, promo, rawReport] = await Promise.all([
    fetchRecommendations(req.user.id),
    fetchPromoBanner(req.user.tier),
    db.queryBlob(req.user.id),
  ]);
  const summary = await parseReportAsync(rawReport);

  res.json({ orders, recs, promo, summary });
});`;

type LensMode = 'lens' | 'curtain' | 'full';
type CodeVersion = 'before' | 'after';

export function OpticalXRayLens() {
  const { theme } = useTheme();
  const [version, setVersion] = useState<CodeVersion>('before');
  const [shikiHtml, setShikiHtml] = useState<string | null>(null);
  const [dailyRequests, setDailyRequests] = useState(100_000);
  const [calcMode, setCalcMode] = useState<'n1' | 'llm'>('n1');
  const [mode, setMode] = useState<LensMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'curtain' : 'lens',
  );
  const [curtainPct, setCurtainPct] = useState(52);
  const [coords, setCoords] = useState({ x: 340, y: 238 });
  const [isDraggingCurtain, setIsDraggingCurtain] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const revealLayerRef = useRef<HTMLDivElement | null>(null);
  const lensRingRef = useRef<HTMLDivElement | null>(null);
  const targetPosRef = useRef({ x: 340, y: 238 });
  const currentPosRef = useRef({ x: 340, y: 238 });

  const activeCode = version === 'before' ? BEFORE_CODE : AFTER_CODE;
  const codeLines = activeCode.split('\n');

  useEffect(() => {
    let cancelled = false;
    highlightCode(activeCode, 'typescript', theme)
      .then((html) => {
        if (!cancelled) setShikiHtml(html);
      })
      .catch(() => {
        if (!cancelled) setShikiHtml(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeCode, theme]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const initX = Math.round(rect.width * 0.44);
    const initY = 238;
    targetPosRef.current = { x: initX, y: initY };
    currentPosRef.current = { x: initX, y: initY };
    setCoords({ x: initX, y: initY });
  }, []);

  useEffect(() => {
    if (mode !== 'lens') return;
    let rafId = 0;
    let lastLabelSync = 0;
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const tick = (now: number) => {
      const curr = currentPosRef.current;
      const target = targetPosRef.current;
      const factor = prefersReduced ? 1 : 0.22;
      curr.x += (target.x - curr.x) * factor;
      curr.y += (target.y - curr.y) * factor;

      const rx = Math.round(curr.x);
      const ry = Math.round(curr.y);

      if (revealLayerRef.current) {
        revealLayerRef.current.style.clipPath = `circle(122px at ${rx}px ${ry}px)`;
      }
      if (lensRingRef.current) {
        lensRingRef.current.style.transform = `translate3d(${rx - 122}px, ${ry - 122}px, 0)`;
      }
      if (now - lastLabelSync > 50) {
        lastLabelSync = now;
        setCoords({ x: rx, y: ry });
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [mode]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));

    if (mode === 'lens') {
      targetPosRef.current = { x, y };
    } else if (mode === 'curtain' && (isDraggingCurtain || e.buttons === 1)) {
      const pct = Math.max(6, Math.min(94, (x / rect.width) * 100));
      setCurtainPct(Number(pct.toFixed(1)));
    }
  };

  const renderDiagnosticBackdrop = () => {
    if (version === 'after') {
      return (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 pt-5">
          <div
            className="absolute left-0 right-0 flex items-center justify-end border-l-2 border-emerald bg-emerald/[0.08] pr-5"
            style={{ top: `${20 + 7 * 28}px`, height: `${3 * 28}px` }}
          >
            <div className="hidden items-center gap-3 font-mono text-[11px] sm:flex">
              <span className="rounded bg-emerald/15 px-2 py-0.5 text-emerald ring-1 ring-emerald/45">
                Batched query (1 round-trip)
              </span>
              <span className="text-ink tabular-nums">8.4ms (-387ms saved)</span>
            </div>
          </div>

          <div
            className="absolute left-0 right-0 flex items-center justify-end border-l-2 border-emerald bg-emerald/[0.06] pr-5"
            style={{ top: `${20 + 10 * 28}px`, height: `${5 * 28}px` }}
          >
            <div className="hidden items-center gap-3 font-mono text-[11px] sm:flex">
              <span className="rounded bg-emerald/15 px-2 py-0.5 text-emerald ring-1 ring-emerald/45">
                Promise.all concurrent
              </span>
              <span className="text-ink tabular-nums">11.2ms total</span>
            </div>
          </div>

          <div
            className="absolute left-0 right-0 flex items-center justify-end border-l-2 border-emerald bg-emerald/[0.07] pr-5"
            style={{ top: `${20 + 15 * 28}px`, height: '28px' }}
          >
            <div className="hidden items-center gap-2 font-mono text-[11px] text-emerald tabular-nums sm:flex">
              <span>Event loop nominal (1.4ms lag)</span>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 pt-5">
        <div
          className="absolute left-0 right-0 flex items-center justify-end border-l-2 border-amber bg-amber/[0.07] pr-5"
          style={{ top: `${20 + 6 * 28}px`, height: '28px' }}
        >
          <div className="hidden items-center gap-2 font-mono text-[11px] sm:flex">
            <span className="rounded bg-amber/15 px-2 py-0.5 text-amber ring-1 ring-amber/40">
              OVERFETCH_PAYLOAD: SELECT * (640 KB)
            </span>
          </div>
        </div>

        <div
          className="absolute left-0 right-0 flex items-center justify-end border-l-2 border-crimson bg-crimson/[0.11] pr-5"
          style={{ top: `${20 + 7 * 28}px`, height: `${3 * 28}px` }}
        >
          <div className="hidden items-center gap-3 font-mono text-[11px] sm:flex">
            <span className="rounded bg-crimson/20 px-2 py-0.5 text-crimson ring-1 ring-crimson/55">
              N_PLUS_ONE (critical)
            </span>
            <span className="text-ink tabular-nums">12x executions, 396ms wasted</span>
          </div>
        </div>

        <div
          className="absolute left-0 right-0 flex items-center justify-end border-l-2 border-amber bg-amber/[0.09] pr-5"
          style={{ top: `${20 + 10 * 28}px`, height: `${2 * 28}px` }}
        >
          <div className="hidden items-center gap-3 font-mono text-[11px] sm:flex">
            <span className="rounded bg-amber/20 px-2 py-0.5 text-amber ring-1 ring-amber/50">
              WATERFALL (+180ms serial stall)
            </span>
          </div>
        </div>

        <div
          className="absolute left-0 right-0 flex items-center justify-end border-l-2 border-crimson bg-crimson/[0.09] pr-5"
          style={{ top: `${20 + 13 * 28}px`, height: '28px' }}
        >
          <div className="hidden items-center gap-2.5 font-mono text-[11px] sm:flex">
            <svg viewBox="0 0 64 18" className="h-4 w-16">
              <polyline
                fill="none"
                stroke="#D91E36"
                strokeWidth="1.5"
                points="0,9 12,9 16,2 20,16 26,2 32,16 38,9 64,9"
              />
            </svg>
            <span className="text-crimson tabular-nums">EVENT_LOOP_BLOCK (68ms freeze)</span>
          </div>
        </div>
      </div>
    );
  };

  const revealClipStyle =
    mode === 'full'
      ? undefined
      : mode === 'curtain'
        ? { clipPath: `inset(0 ${100 - curtainPct}% 0 0)` }
        : { clipPath: `circle(122px at ${coords.x}px ${coords.y}px)` };

  const accentBorder = version === 'after' ? 'border-emerald' : 'border-crimson';
  const ringAccent =
    version === 'after'
      ? 'shadow-[0_0_0_1px_rgba(16,185,129,0.65),0_0_36px_-8px_rgba(16,185,129,0.45)]'
      : 'shadow-[0_0_0_1px_rgba(217,30,54,0.65),0_0_36px_-8px_rgba(217,30,54,0.5)]';
  const gridColor =
    version === 'after' ? 'rgba(16,185,129,0.14)' : 'rgba(217,30,54,0.14)';

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-20 sm:px-6 lg:px-10 lg:py-28">
      <div className="grid grid-cols-1 items-end gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <h2 className="font-display text-3xl font-semibold tracking-tightest text-ink sm:text-5xl">
            Inspect what runs inside a single route.
          </h2>
        </div>
        <p className="text-base leading-relaxed text-ink-muted lg:col-span-5">
          Move the lens across <code className="font-mono text-xs text-ink">src/routes/orders.ts</code>{' '}
          before and after applying an MCP patch to compare database queries, async spans, and loop lag.
        </p>
      </div>

      <div className="mt-10 overflow-hidden rounded-xl border border-hairline-strong bg-stage">
        {/* Top Toolbar with Before / After + Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-3.5 sm:px-6">
          {/* Before / After Patch Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-full bg-elevated p-0.5 font-mono text-[11px] ring-1 ring-hairline">
              <button
                type="button"
                onClick={() => setVersion('before')}
                className={`rounded-full px-3 py-1 transition-colors active:scale-[0.97] ${
                  version === 'before'
                    ? 'bg-crimson/20 text-crimson'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Before Patch (3 Anomalies)
              </button>
              <button
                type="button"
                onClick={() => setVersion('after')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 transition-colors active:scale-[0.97] ${
                  version === 'after'
                    ? 'bg-emerald/20 text-emerald'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <CheckCircle2 className="h-3 w-3" strokeWidth={1.5} />
                <span>Simulate MCP Patch</span>
              </button>
            </div>
          </div>

          {/* Optical Mode Selector */}
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
            <button
              type="button"
              onClick={() => setMode('lens')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 transition-colors active:scale-[0.97] ${
                mode === 'lens'
                  ? 'bg-elevated text-ink ring-1 ring-hairline-strong'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Scan className="h-3 w-3" strokeWidth={1.5} />
              <span>Optical Lens</span>
            </button>

            <button
              type="button"
              onClick={() => setMode('curtain')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 transition-colors active:scale-[0.97] ${
                mode === 'curtain'
                  ? 'bg-elevated text-ink ring-1 ring-hairline-strong'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <MoveHorizontal className="h-3 w-3" strokeWidth={1.5} />
              <span>Scan Curtain</span>
            </button>

            <button
              type="button"
              onClick={() => setMode(mode === 'full' ? 'lens' : 'full')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 transition-colors active:scale-[0.97] ${
                mode === 'full'
                  ? 'bg-emerald/15 text-emerald ring-1 ring-emerald/50'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {mode === 'full' ? (
                <Lock className="h-3 w-3" strokeWidth={1.5} />
              ) : (
                <Eye className="h-3 w-3" strokeWidth={1.5} />
              )}
              <span>Full X-Ray</span>
            </button>
          </div>
        </div>

        {/* 1:1 Pixel-Aligned Code Inspection Stage */}
        <div
          ref={stageRef}
          onPointerMove={handlePointerMove}
          onPointerDown={(e) => {
            if (mode === 'curtain') {
              setIsDraggingCurtain(true);
              handlePointerMove(e);
            }
          }}
          onPointerUp={() => setIsDraggingCurtain(false)}
          onPointerLeave={() => setIsDraggingCurtain(false)}
          className={`relative select-none overflow-x-auto bg-codebg ${
            mode === 'lens' ? 'cursor-crosshair' : mode === 'curtain' ? 'cursor-ew-resize' : ''
          }`}
        >
          <div className="relative min-w-[760px]">
            {/* Layer A: Normal IDE Surface */}
            <div className="relative flex py-5 font-mono text-[13px]">
              <div
                aria-hidden="true"
                className="w-12 shrink-0 select-none pr-4 text-right text-ink-subtle tabular-nums"
              >
                {codeLines.map((_, idx) => (
                  <div key={idx} className="h-7 leading-7">
                    {idx + 1}
                  </div>
                ))}
              </div>

              <div className="flex-1 overflow-visible pr-6">
                {shikiHtml ? (
                  <div
                    className="[&_code]:block [&_pre]:!m-0 [&_pre]:!bg-transparent [&_pre]:!p-0 [&_span.line]:block [&_span.line]:h-7 [&_span.line]:leading-7"
                    dangerouslySetInnerHTML={{ __html: shikiHtml }}
                  />
                ) : (
                  <div>
                    {codeLines.map((line, i) => (
                      <div key={i} className="h-7 whitespace-pre leading-7 text-ink">
                        {line}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Layer B: Diagnostic Blueprint Revealed Inside Lens / Curtain */}
            <div
              ref={revealLayerRef}
              style={revealClipStyle}
              className="pointer-events-none absolute inset-0 bg-stage"
            >
              <div
                className="absolute inset-0 opacity-35"
                style={{
                  backgroundImage: `linear-gradient(to right, ${gridColor} 1px, transparent 1px), linear-gradient(to bottom, ${gridColor} 1px, transparent 1px)`,
                  backgroundSize: '28px 28px',
                }}
              />

              {renderDiagnosticBackdrop()}

              <div className="relative flex py-5 font-mono text-[13px]">
                <div
                  className={`w-12 shrink-0 pr-4 text-right tabular-nums ${
                    version === 'after' ? 'text-emerald' : 'text-crimson'
                  }`}
                >
                  {codeLines.map((_, idx) => (
                    <div key={idx} className="h-7 leading-7">
                      {idx + 1}
                    </div>
                  ))}
                </div>

                <div className="flex-1 pr-6">
                  {shikiHtml ? (
                    <div
                      className="[&_code]:block [&_pre]:!m-0 [&_pre]:!bg-transparent [&_pre]:!p-0 [&_span.line]:block [&_span.line]:h-7 [&_span.line]:leading-7"
                      dangerouslySetInnerHTML={{ __html: shikiHtml }}
                    />
                  ) : (
                    <div>
                      {codeLines.map((line, i) => (
                        <div key={i} className="h-7 whitespace-pre leading-7 text-ink">
                          {line}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {mode === 'lens' && (
              <div
                ref={lensRingRef}
                aria-hidden="true"
                style={{
                  transform: `translate3d(${coords.x - 122}px, ${coords.y - 122}px, 0)`,
                }}
                className={`pointer-events-none absolute left-0 top-0 z-20 h-[244px] w-[244px] rounded-full border border-ink/35 ${ringAccent}`}
              >
                <span
                  className={`absolute left-1/2 top-0 h-3 w-px -translate-x-1/2 ${
                    version === 'after' ? 'bg-emerald' : 'bg-crimson'
                  }`}
                />
                <span
                  className={`absolute bottom-0 left-1/2 h-3 w-px -translate-x-1/2 ${
                    version === 'after' ? 'bg-emerald' : 'bg-crimson'
                  }`}
                />
                <span
                  className={`absolute left-0 top-1/2 h-px w-3 -translate-y-1/2 ${
                    version === 'after' ? 'bg-emerald' : 'bg-crimson'
                  }`}
                />
                <span
                  className={`absolute right-0 top-1/2 h-px w-3 -translate-y-1/2 ${
                    version === 'after' ? 'bg-emerald' : 'bg-crimson'
                  }`}
                />

                <div className="absolute -bottom-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-stage/95 px-2.5 py-0.5 font-mono text-[10px] text-ink ring-1 ring-hairline-strong tabular-nums">
                  {version === 'after' ? 'Patched' : 'X-Ray'} ({coords.x}, {coords.y})
                </div>
              </div>
            )}

            {mode === 'curtain' && (
              <div
                aria-hidden="true"
                style={{ left: `${curtainPct}%` }}
                className={`pointer-events-none absolute bottom-0 top-0 z-20 w-[2px] -translate-x-1/2 ${
                  version === 'after' ? 'bg-emerald' : 'bg-crimson'
                }`}
              >
                <div
                  className={`absolute left-1/2 top-1/2 flex h-10 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-stage ring-1 ${accentBorder} ${
                    version === 'after' ? 'text-emerald' : 'text-crimson'
                  }`}
                >
                  <MoveHorizontal className="h-3.5 w-3.5" strokeWidth={1.5} />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-void/60 px-5 py-3 font-mono text-[11px] text-ink-muted">
          {version === 'after' ? (
            <span className="text-emerald">
              Patched: 1 batched SQL query, concurrent Promise.all, 1.4ms loop lag
            </span>
          ) : (
            <span>
              <span className="text-amber">L7</span> Overfetch SELECT *{' '}
              <span className="text-crimson ml-2">L8-10</span> N+1 Storm (12x){' '}
              <span className="text-amber ml-2">L11-12</span> Waterfall (+180ms){' '}
              <span className="text-crimson ml-2">L14</span> Loop Stall (68ms)
            </span>
          )}
          <span className="text-ink-subtle">src/routes/orders.ts</span>
        </div>
      </div>

      {/* Production Cost Calculator (clean hairline strip, zero card clutter) */}
      {(() => {
        const monthlyReqs = dailyRequests * 30;
        const wastedHours =
          calcMode === 'n1'
            ? Math.round((monthlyReqs * 0.396) / 3600)
            : Math.round((monthlyReqs * 2.43) / 3600);
        const extraQueriesM = Math.round((monthlyReqs * 11) / 1_000_000);
        const monthlyLlmWasteUsd = Math.round(monthlyReqs * 0.124);
        return (
          <div className="mt-8 flex flex-col gap-5 border-y border-hairline py-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-2 lg:max-w-md">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm font-medium text-ink">
                  Monthly cost of one unpatched route
                </span>
                <div className="inline-flex rounded-full bg-elevated p-0.5 font-mono text-[11px] ring-1 ring-hairline">
                  <button
                    type="button"
                    onClick={() => setCalcMode('n1')}
                    className={`rounded-full px-2.5 py-0.5 transition-colors ${
                      calcMode === 'n1' ? 'bg-stage text-ink ring-1 ring-hairline-strong' : 'text-ink-muted'
                    }`}
                  >
                    N+1 SQL
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalcMode('llm')}
                    className={`rounded-full px-2.5 py-0.5 transition-colors ${
                      calcMode === 'llm' ? 'bg-stage text-ink ring-1 ring-hairline-strong' : 'text-ink-muted'
                    }`}
                  >
                    LLM Storm
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-3 font-mono text-xs text-ink-muted tabular-nums">
                <input
                  type="range"
                  min={10000}
                  max={1000000}
                  step={10000}
                  value={dailyRequests}
                  onChange={(e) => setDailyRequests(Number(e.target.value))}
                  aria-label="Daily requests volume"
                  className="w-48 accent-[#D91E36]"
                />
                <span>{(dailyRequests / 1000).toFixed(0)}k req / day</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-6 font-mono sm:grid-cols-3 sm:gap-10 tabular-nums">
              <div>
                <div className="text-[11px] text-ink-subtle">Monthly volume</div>
                <div className="mt-0.5 text-lg font-semibold text-ink">
                  {(monthlyReqs / 1_000_000).toFixed(2)}M req
                </div>
              </div>
              <div>
                <div className="text-[11px] text-ink-subtle">Wasted wait time</div>
                <div className="mt-0.5 text-lg font-semibold text-amber">
                  {wastedHours.toLocaleString()} hrs / mo
                </div>
              </div>
              <div>
                <div className="text-[11px] text-ink-subtle">
                  {calcMode === 'n1' ? 'Extra DB round-trips' : 'Excess API spend'}
                </div>
                <div className="mt-0.5 text-lg font-semibold text-crimson">
                  {calcMode === 'n1'
                    ? `+${extraQueriesM.toLocaleString()}M queries`
                    : `$${monthlyLlmWasteUsd.toLocaleString()} / mo`}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
