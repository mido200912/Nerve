import { useEffect, useRef, useState } from 'react';
import { Eye, Lock, MoveHorizontal, Scan } from 'lucide-react';
import { highlightCode } from '../utils/shiki';

const ROUTE_CODE = `import { Router } from 'express';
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

const CODE_LINES = ROUTE_CODE.split('\n');

type LensMode = 'lens' | 'curtain' | 'full';

export function OpticalXRayLens() {
  const [shikiHtml, setShikiHtml] = useState<string | null>(null);
  const [mode, setMode] = useState<LensMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'curtain' : 'lens',
  );
  const [curtainPct, setCurtainPct] = useState(52);
  const [coords, setCoords] = useState({ x: 340, y: 235 });
  const [isDraggingCurtain, setIsDraggingCurtain] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const revealLayerRef = useRef<HTMLDivElement | null>(null);
  const lensRingRef = useRef<HTMLDivElement | null>(null);
  const targetPosRef = useRef({ x: 340, y: 235 });
  const currentPosRef = useRef({ x: 340, y: 235 });

  useEffect(() => {
    let cancelled = false;
    highlightCode(ROUTE_CODE, 'typescript')
      .then((html) => {
        if (!cancelled) setShikiHtml(html);
      })
      .catch(() => {
        if (!cancelled) setShikiHtml(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Center spotlight smoothly when resized on first render
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const initX = Math.round(rect.width * 0.42);
    const initY = 238; // centers on line 8-9 N+1 loop
    targetPosRef.current = { x: initX, y: initY };
    currentPosRef.current = { x: initX, y: initY };
    setCoords({ x: initX, y: initY });
  }, []);

  // 60fps smooth lens interpolation directly via DOM transforms/clip-path (zero render stutter)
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

  const renderDiagnosticBackdrop = () => (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 pt-5">
      {/* Line 8-10 (0-indexed 7, 8, 9): N+1 Query Storm */}
      <div
        className="absolute left-0 right-0 flex items-center justify-end border-l-2 border-crimson bg-crimson/[0.11] pr-5"
        style={{ top: `${20 + 7 * 28}px`, height: `${3 * 28}px` }}
      >
        <div className="hidden items-center gap-3 font-mono text-[11px] sm:flex">
          <span className="rounded bg-crimson/25 px-2 py-0.5 text-crimson ring-1 ring-crimson/55">
            N_PLUS_ONE · CRITICAL
          </span>
          <span className="text-ink tabular-nums">×12 executions · 396ms wasted</span>
        </div>
      </div>

      {/* Line 11-12 (0-indexed 10, 11): Async Waterfall */}
      <div
        className="absolute left-0 right-0 flex items-center justify-end border-l-2 border-amber bg-amber/[0.08] pr-5"
        style={{ top: `${20 + 10 * 28}px`, height: `${2 * 28}px` }}
      >
        <div className="hidden items-center gap-3 font-mono text-[11px] sm:flex">
          <span className="rounded bg-amber/20 px-2 py-0.5 text-amber ring-1 ring-amber/50">
            WATERFALL · +180ms serial stall
          </span>
        </div>
      </div>

      {/* Line 14 (0-indexed 13): Event Loop Block */}
      <div
        className="absolute left-0 right-0 flex items-center justify-end border-l-2 border-crimson bg-crimson/[0.08] pr-5"
        style={{ top: `${20 + 13 * 28}px`, height: '28px' }}
      >
        <div className="hidden items-center gap-2.5 font-mono text-[11px] sm:flex">
          <svg viewBox="0 0 64 18" className="h-4 w-16">
            <polyline
              fill="none"
              stroke="#C41E3A"
              strokeWidth="1.5"
              points="0,9 12,9 16,2 20,16 26,2 32,16 38,9 64,9"
            />
          </svg>
          <span className="text-crimson tabular-nums">EVENT_LOOP_BLOCK · 68ms freeze</span>
        </div>
      </div>

      {/* Curved SVG optical axon linking loop query to Postgres indicator */}
      <svg
        viewBox="0 0 1140 540"
        className="absolute inset-0 h-full w-full opacity-75"
        preserveAspectRatio="none"
      >
        <path
          d="M 520 258 C 660 258, 690 218, 795 258"
          fill="none"
          stroke="#C41E3A"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
        <circle cx="795" cy="258" r="3.5" fill="#C41E3A" />
      </svg>
    </div>
  );

  const revealClipStyle =
    mode === 'full'
      ? undefined
      : mode === 'curtain'
        ? { clipPath: `inset(0 ${100 - curtainPct}% 0 0)` }
        : { clipPath: `circle(122px at ${coords.x}px ${coords.y}px)` };

  return (
    <div className="mx-auto max-w-[1260px] px-4 py-20 sm:px-6 lg:px-10 lg:py-28">
      {/* Section Header */}
      <div className="mx-auto max-w-[780px] text-center">
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-crimson">
          Optical X-Ray Lens · Peel Back The Surface
        </div>
        <h2 className="text-metallic mt-3 font-display text-3xl font-semibold tracking-tightest sm:text-5xl">
          Normal code hides lethal bottlenecks.
        </h2>
        <p className="mx-auto mt-4 max-w-[600px] text-base text-ink-muted">
          Move the optical X-Ray lens across this route—or drag the laser scan curtain—to see
          what Nerve captures beneath innocent TypeScript.
        </p>
      </div>

      {/* Widescreen Interactive Optical Lens Instrument */}
      <div className="mx-auto mt-10 max-w-[1140px]">
        <div className="specular-rim overflow-hidden rounded-2xl bg-[#0B0B0F] shadow-[0_32px_90px_-24px_rgba(0,0,0,0.95)]">
          {/* Instrument Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3.5 sm:px-6">
            <div className="flex items-center gap-3 font-mono text-xs">
              <span className="h-2 w-2 rounded-full bg-crimson" />
              <span className="text-ink">src/routes/orders.ts</span>
              <span className="hidden text-ink-subtle sm:inline">
                · 18 lines · 3 hidden runtime anomalies
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              <button
                type="button"
                onClick={() => setMode('lens')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 transition-colors active:scale-[0.97] ${
                  mode === 'lens'
                    ? 'bg-crimson/20 text-ink ring-1 ring-crimson/55'
                    : 'text-ink-muted hover:bg-white/[0.05] hover:text-ink'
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
                    ? 'bg-crimson/20 text-ink ring-1 ring-crimson/55'
                    : 'text-ink-muted hover:bg-white/[0.05] hover:text-ink'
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
                    ? 'bg-emerald/15 text-emerald ring-1 ring-emerald/55'
                    : 'text-ink-muted hover:bg-white/[0.05] hover:text-ink'
                }`}
              >
                {mode === 'full' ? (
                  <Lock className="h-3 w-3" strokeWidth={1.5} />
                ) : (
                  <Eye className="h-3 w-3" strokeWidth={1.5} />
                )}
                <span>Lock Full X-Ray</span>
              </button>
            </div>
          </div>

          {/* 1:1 Pixel-Aligned Dual-Layer Optical Stage */}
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
            className={`relative select-none overflow-x-auto bg-[#08080C] ${
              mode === 'lens' ? 'cursor-crosshair' : mode === 'curtain' ? 'cursor-ew-resize' : ''
            }`}
          >
            <div className="relative min-w-[740px]">
              {/* LAYER A: Calm Normal IDE View */}
              <div className="relative flex py-5 font-mono text-[13px]">
                {/* Gutter line numbers */}
                <div
                  aria-hidden="true"
                  className="w-12 shrink-0 select-none text-right pr-4 text-ink-subtle tabular-nums"
                >
                  {CODE_LINES.map((_, idx) => (
                    <div key={idx} className="h-7 leading-7">
                      {idx + 1}
                    </div>
                  ))}
                </div>

                {/* Shiki Highlighted Normal Code */}
                <div className="flex-1 overflow-visible pr-6">
                  {shikiHtml ? (
                    <div
                      className="[&_code]:block [&_pre]:!m-0 [&_pre]:!bg-transparent [&_pre]:!p-0 [&_span.line]:block [&_span.line]:h-7 [&_span.line]:leading-7"
                      dangerouslySetInnerHTML={{ __html: shikiHtml }}
                    />
                  ) : (
                    <div>
                      {CODE_LINES.map((line, i) => (
                        <div key={i} className="h-7 whitespace-pre leading-7 text-ink">
                          {line}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* LAYER B: Pixel-Aligned Radiology Blueprint Layer Revealed Inside Lens / Curtain */}
              <div
                ref={revealLayerRef}
                style={revealClipStyle}
                className="pointer-events-none absolute inset-0 bg-[#0B0B11]"
              >
                {/* Faint blueprint grid inside revealed X-Ray optic */}
                <div
                  className="absolute inset-0 opacity-30"
                  style={{
                    backgroundImage:
                      'linear-gradient(to right, rgba(196,30,58,0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(196,30,58,0.12) 1px, transparent 1px)',
                    backgroundSize: '28px 28px',
                  }}
                />

                {renderDiagnosticBackdrop()}

                <div className="relative flex py-5 font-mono text-[13px]">
                  <div className="w-12 shrink-0 pr-4 text-right text-crimson/85 tabular-nums">
                    {CODE_LINES.map((_, idx) => (
                      <div key={idx} className="h-7 leading-7">
                        {idx + 1}
                      </div>
                    ))}
                  </div>

                  <div className="flex-1 pr-6">
                    {shikiHtml ? (
                      <div
                        className="brightness-110 contrast-110 [&_code]:block [&_pre]:!m-0 [&_pre]:!bg-transparent [&_pre]:!p-0 [&_span.line]:block [&_span.line]:h-7 [&_span.line]:leading-7"
                        dangerouslySetInnerHTML={{ __html: shikiHtml }}
                      />
                    ) : (
                      <div>
                        {CODE_LINES.map((line, i) => (
                          <div key={i} className="h-7 whitespace-pre leading-7 text-ink">
                            {line}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Circular 244px Optical Lens Ring & Crosshair Reticle */}
              {mode === 'lens' && (
                <div
                  ref={lensRingRef}
                  aria-hidden="true"
                  style={{
                    transform: `translate3d(${coords.x - 122}px, ${coords.y - 122}px, 0)`,
                  }}
                  className="pointer-events-none absolute left-0 top-0 z-20 h-[244px] w-[244px] rounded-full border border-white/40 shadow-[0_0_0_1px_rgba(196,30,58,0.65),0_0_40px_-8px_rgba(196,30,58,0.55)]"
                >
                  {/* Crosshair Ticks */}
                  <span className="absolute left-1/2 top-0 h-3 w-px -translate-x-1/2 bg-crimson" />
                  <span className="absolute bottom-0 left-1/2 h-3 w-px -translate-x-1/2 bg-crimson" />
                  <span className="absolute left-0 top-1/2 h-px w-3 -translate-y-1/2 bg-crimson" />
                  <span className="absolute right-0 top-1/2 h-px w-3 -translate-y-1/2 bg-crimson" />

                  <div className="absolute -bottom-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#050507]/95 px-2.5 py-0.5 font-mono text-[10px] text-ink ring-1 ring-crimson/55 tabular-nums">
                    X-RAY LENS · ({coords.x}, {coords.y})
                  </div>
                </div>
              )}

              {/* Draggable Vertical Laser Scan Curtain Bar */}
              {mode === 'curtain' && (
                <div
                  aria-hidden="true"
                  style={{ left: `${curtainPct}%` }}
                  className="pointer-events-none absolute bottom-0 top-0 z-20 w-[2px] -translate-x-1/2 bg-crimson shadow-[0_0_20px_3px_rgba(196,30,58,0.7)]"
                >
                  <div className="absolute left-1/2 top-1/2 flex h-10 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[#050507] text-crimson ring-1 ring-crimson">
                    <MoveHorizontal className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Mobile Summary Strip for Diagnostic Findings */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] bg-[#09090D] px-5 py-3 font-mono text-[11px] text-ink-muted">
            <span>
              <span className="text-crimson">L8–10</span> N+1 Storm (12x) ·{' '}
              <span className="text-amber">L11–12</span> Waterfall (+180ms) ·{' '}
              <span className="text-crimson">L14</span> Loop Stall (68ms)
            </span>
            <span className="text-ink-subtle">1:1 AST Span Alignment</span>
          </div>
        </div>
      </div>
    </div>
  );
}
