import { useEffect, useRef } from 'react';
import { useTheme } from '../context/ThemeContext';
import type { HeroScenario } from '../data/heroScenarios';

export type CanvasBenchPhase = 'idle' | 'firing' | 'faulted' | 'fixing' | 'verified';

interface HeroFiberCanvasProps {
  scenario: HeroScenario;
  phase: CanvasBenchPhase;
  sweepProgress: number;
}

function cubicBezierPoint(
  t: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
) {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * x0 + 3 * mt2 * t * x1 + 3 * mt * t2 * x2 + t2 * t * x3,
    y: mt2 * mt * y0 + 3 * mt2 * t * y1 + 3 * mt * t2 * y2 + t2 * t * y3,
  };
}

export function HeroFiberCanvas({ scenario, phase, sweepProgress }: HeroFiberCanvasProps) {
  const { theme } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({ scenario, phase, sweepProgress, theme });
  stateRef.current = { scenario, phase, sweepProgress, theme };

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = container.clientWidth || 720;
    let height = container.clientHeight || 290;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let isVisible = true;
    let rafId = 0;
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = container.clientWidth || 720;
      height = container.clientHeight || 290;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const io = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 },
    );
    io.observe(container);

    const drawNode = (
      x: number,
      y: number,
      radius: number,
      color: string,
      coreBg: string,
      glowAlpha: number,
    ) => {
      const grad = ctx.createRadialGradient(x, y, 0, x, y, radius * 3.4);
      grad.addColorStop(
        0,
        `${color}${Math.round(glowAlpha * 255)
          .toString(16)
          .padStart(2, '0')}`,
      );
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, radius * 3.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = coreBg;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, radius * 0.42, 0, Math.PI * 2);
      ctx.fill();
    };

    const drawPacket = (x: number, y: number, color: string, isLight: boolean, size = 3) => {
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      ctx.fillStyle = isLight ? color : '#FFFFFF';
      ctx.beginPath();
      ctx.arc(x, y, size * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.globalAlpha = 0.48;
      ctx.fill();
      ctx.restore();
    };

    const renderFrame = (nowMs: number) => {
      if (isVisible) {
        const { scenario: sc, phase: ph, sweepProgress: sweep, theme: th } = stateRef.current;
        const isLight = th === 'light';
        const tSec = prefersReduced ? 0.4 : nowMs * 0.001;

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);

        const cy = height * 0.50;
        const x0 = width * 0.09;
        const x1 = width * 0.32;
        const x2 = width * 0.54;
        const x3 = width * 0.89;

        const faultHex =
          sc.faultTone === 'amber'
            ? isLight
              ? '#D97706'
              : '#F59E0B'
            : isLight
              ? '#C8162E'
              : '#D91E36';
        const emeraldHex = isLight ? '#059669' : '#10B981';
        const neutralTrunk = isLight ? '#52525E' : '#8E8E9E';
        const activeTrunk = isLight ? '#111114' : '#F4F4F0';
        const coreBg = isLight ? '#FFFFFF' : '#0C0C10';

        const isFaultLike = ph === 'firing' || ph === 'faulted';
        const sweepX = ph === 'fixing' ? sweep * width : ph === 'verified' ? width + 20 : -20;

        // Vertical drafting calibration lines
        ctx.strokeStyle = isLight ? 'rgba(17,17,20,0.05)' : 'rgba(255,255,255,0.04)';
        ctx.lineWidth = 1;
        for (let gx = 0.09; gx <= 0.92; gx += 0.16) {
          const px = width * gx;
          ctx.beginPath();
          ctx.moveTo(px, 20);
          ctx.lineTo(px, height - 20);
          ctx.stroke();
        }

        const drawTrunk = (
          ax: number,
          ay: number,
          bx: number,
          by: number,
          c1x: number,
          c1y: number,
          c2x: number,
          c2y: number,
          baseColor: string,
          resolvedColor: string,
          speed: number,
        ) => {
          const stroke =
            ph === 'verified'
              ? resolvedColor
              : ph === 'fixing' && bx <= sweepX
                ? resolvedColor
                : baseColor;
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 1.65;
          ctx.globalAlpha = ph === 'idle' ? 0.38 : 0.85;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.bezierCurveTo(c1x, c1y, c2x, c2y, bx, by);
          ctx.stroke();
          ctx.globalAlpha = 1;

          if (ph !== 'idle' && !prefersReduced) {
            const pT = (tSec * speed) % 1;
            const pt = cubicBezierPoint(pT, ax, ay, c1x, c1y, c2x, c2y, bx, by);
            drawPacket(pt.x, pt.y, stroke, isLight, 3);
          }
        };

        const trunkColor = ph === 'idle' ? neutralTrunk : ph === 'verified' ? emeraldHex : activeTrunk;
        drawTrunk(x0, cy, x1, cy, x0 + (x1 - x0) * 0.45, cy - 16, x0 + (x1 - x0) * 0.55, cy + 14, trunkColor, emeraldHex, 1.05);
        drawTrunk(x1, cy, x2, cy, x1 + (x2 - x1) * 0.45, cy + 14, x1 + (x2 - x1) * 0.55, cy - 16, trunkColor, emeraldHex, 1.2);

        const drawFaultSection = (clipped: boolean) => {
          ctx.save();
          if (clipped && ph === 'fixing') {
            ctx.beginPath();
            ctx.rect(sweepX, 0, width - sweepX, height);
            ctx.clip();
          }

          if (sc.id === 'n_plus_one' || sc.id === 'llm_storm') {
            const arcs = sc.id === 'llm_storm' ? 5 : 12;
            const spread = Math.min(height * 0.66, sc.id === 'llm_storm' ? 168 : 196);
            for (let i = 0; i < arcs; i += 1) {
              const norm = i / (arcs - 1) - 0.5;
              const ctrlY = cy + norm * spread * 1.42;
              const endY = cy + norm * spread * 0.52;
              const color = ph === 'idle' ? neutralTrunk : faultHex;

              ctx.strokeStyle = color;
              ctx.lineWidth = ph === 'idle' ? 1 : sc.id === 'llm_storm' ? 1.85 : 1.35;
              ctx.globalAlpha = ph === 'idle' ? 0.25 : 0.72;
              ctx.beginPath();
              ctx.moveTo(x2, cy);
              ctx.bezierCurveTo(x2 + (x3 - x2) * 0.34, ctrlY, x2 + (x3 - x2) * 0.68, ctrlY, x3, endY);
              ctx.stroke();

              if ((isFaultLike || ph === 'fixing') && !prefersReduced) {
                const speed = sc.id === 'llm_storm' ? 0.55 : 0.72;
                const cycle = (tSec * speed + (1 - i / arcs) * 0.85) % 1;
                const pt = cubicBezierPoint(cycle, x2, cy, x2 + (x3 - x2) * 0.34, ctrlY, x2 + (x3 - x2) * 0.68, ctrlY, x3, endY);
                drawPacket(pt.x, pt.y, faultHex, isLight, sc.id === 'llm_storm' ? 3.2 : 2.5);
              }
            }
          } else if (sc.id === 'waterfall') {
            const tracks = [-50, 0, 50];
            tracks.forEach((offset, idx) => {
              const ty = cy + offset;
              const segStart = x2 + (x3 - x2) * (idx / 3);
              const segEnd = x2 + (x3 - x2) * ((idx + 1) / 3);

              ctx.strokeStyle = isLight ? 'rgba(217,119,6,0.22)' : 'rgba(245,158,11,0.20)';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(x2, cy);
              ctx.bezierCurveTo(x2 + 28, ty, x2 + 40, ty, x3, ty);
              ctx.stroke();

              ctx.strokeStyle = ph === 'idle' ? neutralTrunk : faultHex;
              ctx.lineWidth = 3;
              ctx.globalAlpha = ph === 'idle' ? 0.35 : 0.9;
              ctx.beginPath();
              ctx.moveTo(segStart, ty);
              ctx.lineTo(segEnd, ty);
              ctx.stroke();

              if (idx < tracks.length - 1) {
                ctx.setLineDash([3, 3]);
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(segEnd, ty);
                ctx.lineTo(segEnd, cy + tracks[idx + 1]);
                ctx.stroke();
                ctx.setLineDash([]);
              }

              if ((isFaultLike || ph === 'fixing') && !prefersReduced) {
                const phaseT = ((tSec * 0.68) % 3) - idx;
                if (phaseT >= 0 && phaseT <= 1) {
                  drawPacket(segStart + (segEnd - segStart) * phaseT, ty, faultHex, isLight, 3.2);
                }
              }
            });
          } else if (sc.id === 'event_loop') {
            const samples = 60;
            const spanW = x3 - x2;
            ctx.strokeStyle = ph === 'idle' ? neutralTrunk : faultHex;
            ctx.lineWidth = 2;
            ctx.globalAlpha = ph === 'idle' ? 0.35 : 0.9;
            ctx.beginPath();
            for (let i = 0; i <= samples; i += 1) {
              const u = i / samples;
              const wx = x2 + spanW * u;
              const stall = u > 0.24 && u < 0.78;
              const spike =
                ph === 'idle'
                  ? Math.sin(u * 14 + tSec * 2) * 7
                  : stall
                    ? Math.sin(u * 85 + tSec * 14) * 46 + (i % 2 === 0 ? -15 : 15)
                    : Math.sin(u * 20 + tSec * 4) * 6;
              if (i === 0) ctx.moveTo(wx, cy + spike);
              else ctx.lineTo(wx, cy + spike);
            }
            ctx.stroke();
          } else {
            // Unhandled 500 Crash: interrupted fractured arc halting mid-flight
            const breakX = x2 + (x3 - x2) * 0.62;
            ctx.strokeStyle = ph === 'idle' ? neutralTrunk : faultHex;
            ctx.lineWidth = 2;
            ctx.globalAlpha = ph === 'idle' ? 0.35 : 0.92;
            ctx.beginPath();
            ctx.moveTo(x2, cy);
            ctx.quadraticCurveTo(x2 + (breakX - x2) * 0.5, cy - 26, breakX, cy - 8);
            ctx.stroke();

            // Fractured X mark at crash point
            if (ph !== 'idle') {
              ctx.beginPath();
              ctx.moveTo(breakX - 7, cy - 15);
              ctx.lineTo(breakX + 7, cy - 1);
              ctx.moveTo(breakX + 7, cy - 15);
              ctx.lineTo(breakX - 7, cy - 1);
              ctx.stroke();

              // Dashed dead wire to sink
              ctx.setLineDash([4, 5]);
              ctx.globalAlpha = 0.28;
              ctx.beginPath();
              ctx.moveTo(breakX + 12, cy - 4);
              ctx.lineTo(x3, cy);
              ctx.stroke();
              ctx.setLineDash([]);
            }
          }

          ctx.restore();
        };

        const drawVerifiedSection = (clipped: boolean) => {
          ctx.save();
          if (clipped && ph === 'fixing') {
            ctx.beginPath();
            ctx.rect(0, 0, sweepX, height);
            ctx.clip();
          }

          if (sc.id === 'waterfall') {
            [-32, 0, 32].forEach((offset, idx) => {
              const ty = cy + offset;
              ctx.strokeStyle = emeraldHex;
              ctx.lineWidth = 2;
              ctx.globalAlpha = 0.85;
              ctx.beginPath();
              ctx.moveTo(x2, cy);
              ctx.bezierCurveTo(x2 + 45, ty, x3 - 45, ty, x3, cy);
              ctx.stroke();

              if (!prefersReduced) {
                const pT = (tSec * 1.15 + idx * 0.08) % 1;
                const pt = cubicBezierPoint(pT, x2, cy, x2 + 45, ty, x3 - 45, ty, x3, cy);
                drawPacket(pt.x, pt.y, emeraldHex, isLight, 3);
              }
            });
          } else {
            ctx.save();
            ctx.shadowColor = emeraldHex;
            ctx.shadowBlur = isLight ? 4 : 12;
            ctx.strokeStyle = emeraldHex;
            ctx.lineWidth = 2.3;
            ctx.beginPath();
            ctx.moveTo(x2, cy);
            ctx.bezierCurveTo(x2 + (x3 - x2) * 0.35, cy - 10, x2 + (x3 - x2) * 0.65, cy + 10, x3, cy);
            ctx.stroke();
            ctx.restore();

            if (!prefersReduced) {
              const pT = (tSec * 1.25) % 1;
              const pt = cubicBezierPoint(pT, x2, cy, x2 + (x3 - x2) * 0.35, cy - 10, x2 + (x3 - x2) * 0.65, cy + 10, x3, cy);
              drawPacket(pt.x, pt.y, emeraldHex, isLight, 3.2);
            }
          }
          ctx.restore();
        };

        if (ph === 'verified') {
          drawVerifiedSection(false);
        } else if (ph === 'fixing') {
          drawFaultSection(true);
          drawVerifiedSection(true);
        } else {
          drawFaultSection(false);
        }

        if (ph === 'fixing') {
          const grad = ctx.createLinearGradient(sweepX - 32, 0, sweepX + 10, 0);
          grad.addColorStop(0, 'rgba(16,185,129,0)');
          grad.addColorStop(0.75, 'rgba(16,185,129,0.22)');
          grad.addColorStop(1, isLight ? 'rgba(17,17,20,0.75)' : 'rgba(255,255,255,0.85)');
          ctx.fillStyle = grad;
          ctx.fillRect(sweepX - 32, 0, 42, height);

          ctx.strokeStyle = isLight ? '#111114' : '#FFFFFF';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sweepX, 0);
          ctx.lineTo(sweepX, height);
          ctx.stroke();
        }

        const nodeColor = (nx: number) => {
          if (ph === 'idle') return neutralTrunk;
          if (ph === 'verified') return emeraldHex;
          if (ph === 'fixing' && nx <= sweepX) return emeraldHex;
          return nx >= x2 ? faultHex : activeTrunk;
        };

        drawNode(x0, cy, 6.5, nodeColor(x0), coreBg, 0.25);
        drawNode(x1, cy, 6, nodeColor(x1), coreBg, 0.2);
        drawNode(x2, cy, 7, nodeColor(x2), coreBg, isFaultLike ? 0.45 : 0.25);
        drawNode(x3, cy, 8, nodeColor(x3), coreBg, isFaultLike ? 0.55 : 0.28);

        ctx.restore();
      }
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  const labelTone =
    phase === 'verified'
      ? 'text-emerald'
      : phase === 'faulted' || phase === 'firing'
        ? scenario.faultTone === 'amber'
          ? 'text-amber'
          : 'text-crimson'
        : 'text-ink-muted';

  return (
    <div ref={containerRef} className="relative h-[260px] w-full overflow-hidden sm:h-[290px]">
      <canvas ref={canvasRef} className="block h-full w-full" />

      <div className="pointer-events-none absolute inset-0 font-mono text-[10.5px]">
        <div className="absolute -translate-x-1/2 text-center" style={{ left: '9%', top: '65%' }}>
          <div className="text-ink">{scenario.method}</div>
          <div className="hidden text-ink-subtle sm:block">{scenario.route}</div>
        </div>
        <div className="absolute -translate-x-1/2 text-center" style={{ left: '32%', top: '65%' }}>
          <div className="text-ink">Auth</div>
          <div className="text-ink-subtle tabular-nums">3.2ms</div>
        </div>
        <div className="absolute -translate-x-1/2 text-center" style={{ left: '54%', top: '65%' }}>
          <div className="text-ink">{scenario.controllerLabel}</div>
          <div className="hidden text-ink-subtle sm:block">{scenario.sourceFile}</div>
        </div>
        <div className="absolute -translate-x-1/2 text-center" style={{ left: '89%', top: '65%' }}>
          <div className={labelTone}>{scenario.sinkLabel}</div>
          <div className="text-ink-muted tabular-nums">
            {phase === 'verified'
              ? scenario.verifiedMetricLabel
              : phase === 'idle'
                ? 'Standby'
                : scenario.faultMetricLabel}
          </div>
        </div>
      </div>
    </div>
  );
}
