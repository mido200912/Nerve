import { useEffect, useRef } from 'react';
import type { HeroScenario } from '../data/heroScenarios';

export type CanvasBenchPhase = 'idle' | 'firing' | 'faulted' | 'fixing' | 'verified';

interface HeroFiberCanvasProps {
  scenario: HeroScenario;
  phase: CanvasBenchPhase;
  sweepProgress: number; // 0..1 when fixing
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({ scenario, phase, sweepProgress });
  stateRef.current = { scenario, phase, sweepProgress };

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = container.clientWidth || 960;
    let height = container.clientHeight || 340;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let isVisible = true;
    let rafId = 0;
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = container.clientWidth || 960;
      height = container.clientHeight || 340;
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
      glowAlpha: number,
    ) => {
      const grad = ctx.createRadialGradient(x, y, 0, x, y, radius * 3.6);
      grad.addColorStop(0, `${color}${Math.round(glowAlpha * 255).toString(16).padStart(2, '0')}`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, radius * 3.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0B0B0F';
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

    const drawPacket = (x: number, y: number, color: string, size = 3) => {
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(x, y, size * 0.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.globalAlpha = 0.55;
      ctx.fill();
      ctx.restore();
    };

    const renderFrame = (nowMs: number) => {
      if (isVisible) {
        const { scenario: sc, phase: ph, sweepProgress: sweep } = stateRef.current;
        const tSec = prefersReduced ? 0.4 : nowMs * 0.001;

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);

        // Anchor coordinates (responsive across desktop & mobile)
        const cy = height * 0.52;
        const x0 = width * 0.09; // Ingress
        const x1 = width * 0.31; // Auth
        const x2 = width * 0.53; // Controller
        const x3 = width * 0.90; // Sink (Postgres / Upstream / V8)

        const faultHex = sc.faultTone === 'amber' ? '#F59E0B' : '#C41E3A';
        const emeraldHex = '#10B981';
        const isFaultLike = ph === 'firing' || ph === 'faulted';
        const sweepX = ph === 'fixing' ? sweep * width : ph === 'verified' ? width + 20 : -20;

        // Subtle horizon reference grid ticks
        ctx.strokeStyle = 'rgba(255,255,255,0.035)';
        ctx.lineWidth = 1;
        for (let gx = 0.1; gx <= 0.95; gx += 0.15) {
          const px = width * gx;
          ctx.beginPath();
          ctx.moveTo(px, 24);
          ctx.lineTo(px, height - 24);
          ctx.stroke();
        }

        // Helper to draw clean optical wire with optional post-sweep split
        const drawTrunkSegment = (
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
          pulseSpeed: number,
          active: boolean,
        ) => {
          const strokeColor =
            ph === 'verified'
              ? resolvedColor
              : ph === 'fixing' && bx <= sweepX
                ? resolvedColor
                : baseColor;

          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = 1.65;
          ctx.globalAlpha = ph === 'idle' ? 0.35 : 0.78;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.bezierCurveTo(c1x, c1y, c2x, c2y, bx, by);
          ctx.stroke();
          ctx.globalAlpha = 1;

          if (active && !prefersReduced) {
            const pT = (tSec * pulseSpeed) % 1;
            const pt = cubicBezierPoint(pT, ax, ay, c1x, c1y, c2x, c2y, bx, by);
            drawPacket(pt.x, pt.y, strokeColor, 3.2);
          }
        };

        // Stage 1 & 2 trunk wires: Ingress -> Auth -> Controller
        const trunkColor =
          ph === 'idle' ? '#646472' : ph === 'verified' ? emeraldHex : '#E4E4E0';

        drawTrunkSegment(
          x0,
          cy,
          x1,
          cy,
          x0 + (x1 - x0) * 0.45,
          cy - 18,
          x0 + (x1 - x0) * 0.55,
          cy + 14,
          trunkColor,
          emeraldHex,
          1.05,
          ph !== 'idle',
        );

        drawTrunkSegment(
          x1,
          cy,
          x2,
          cy,
          x1 + (x2 - x1) * 0.45,
          cy + 16,
          x1 + (x2 - x1) * 0.55,
          cy - 16,
          trunkColor,
          emeraldHex,
          1.2,
          ph !== 'idle',
        );

        // Stage 3 Topology (x2 -> x3) clipped cleanly left/right of laser sweep!
        const drawStormTopology = (clippedToRightOfSweep: boolean) => {
          ctx.save();
          if (clippedToRightOfSweep && ph === 'fixing') {
            ctx.beginPath();
            ctx.rect(sweepX, 0, width - sweepX, height);
            ctx.clip();
          }

          if (sc.id === 'n_plus_one') {
            const arcCount = 12;
            const spread = Math.min(height * 0.68, 220);
            for (let i = 0; i < arcCount; i += 1) {
              const norm = i / (arcCount - 1) - 0.5;
              const ctrlY = cy + norm * spread * 1.45;
              const endY = cy + norm * spread * 0.55;
              const color = ph === 'idle' ? 'rgba(255,255,255,0.16)' : faultHex;

              ctx.strokeStyle = color;
              ctx.lineWidth = ph === 'idle' ? 1 : 1.35;
              ctx.globalAlpha = ph === 'idle' ? 0.35 : 0.62;
              ctx.beginPath();
              ctx.moveTo(x2, cy);
              ctx.bezierCurveTo(
                x2 + (x3 - x2) * 0.32,
                ctrlY,
                x2 + (x3 - x2) * 0.68,
                ctrlY,
                x3,
                endY,
              );
              ctx.stroke();

              if ((isFaultLike || ph === 'fixing') && !prefersReduced) {
                // Staggered N+1 packets racing sequentially
                const cycle = (tSec * 0.72 + (1 - i / arcCount) * 0.85) % 1;
                const pt = cubicBezierPoint(
                  cycle,
                  x2,
                  cy,
                  x2 + (x3 - x2) * 0.32,
                  ctrlY,
                  x2 + (x3 - x2) * 0.68,
                  ctrlY,
                  x3,
                  endY,
                );
                drawPacket(pt.x, pt.y, faultHex, 2.7);
              }
            }
          } else if (sc.id === 'waterfall') {
            const tracks = [-58, 0, 58];
            tracks.forEach((offset, idx) => {
              const ty = cy + offset;
              const segStart = x2 + (x3 - x2) * (idx / 3);
              const segEnd = x2 + (x3 - x2) * ((idx + 1) / 3);
              const color = ph === 'idle' ? 'rgba(255,255,255,0.18)' : faultHex;

              // Guide wire
              ctx.strokeStyle = 'rgba(245,158,11,0.18)';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(x2, cy);
              ctx.bezierCurveTo(x2 + 30, ty, x2 + 40, ty, x3, ty);
              ctx.stroke();

              // Active stepped domino beam
              ctx.strokeStyle = color;
              ctx.lineWidth = 3;
              ctx.globalAlpha = ph === 'idle' ? 0.35 : 0.88;
              ctx.beginPath();
              ctx.moveTo(segStart, ty);
              ctx.lineTo(segEnd, ty);
              ctx.stroke();

              // Vertical domino drop connector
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
                const phaseT = ((tSec * 0.65) % 3) - idx;
                if (phaseT >= 0 && phaseT <= 1) {
                  const px = segStart + (segEnd - segStart) * phaseT;
                  drawPacket(px, ty, faultHex, 3.2);
                }
              }
            });
          } else {
            // CPU Event-Loop Block: high-amplitude flatlined crimson spikes
            const waveSamples = 64;
            const spanW = x3 - x2;
            ctx.strokeStyle = ph === 'idle' ? 'rgba(255,255,255,0.2)' : faultHex;
            ctx.lineWidth = 2;
            ctx.globalAlpha = ph === 'idle' ? 0.4 : 0.9;
            ctx.beginPath();
            for (let i = 0; i <= waveSamples; i += 1) {
              const u = i / waveSamples;
              const wx = x2 + spanW * u;
              const stallZone = u > 0.24 && u < 0.78;
              const spike =
                ph === 'idle'
                  ? Math.sin(u * 14 + tSec * 2) * 8
                  : stallZone
                    ? Math.sin(u * 90 + tSec * 14) * 52 + (i % 2 === 0 ? -18 : 18)
                    : Math.sin(u * 22 + tSec * 4) * 7;
              const wy = cy + spike;
              if (i === 0) ctx.moveTo(wx, wy);
              else ctx.lineTo(wx, wy);
            }
            ctx.stroke();
          }

          ctx.restore();
        };

        const drawVerifiedTopology = (clippedToLeftOfSweep: boolean) => {
          ctx.save();
          if (clippedToLeftOfSweep && ph === 'fixing') {
            ctx.beginPath();
            ctx.rect(0, 0, sweepX, height);
            ctx.clip();
          }

          if (sc.id === 'waterfall') {
            // 3 concurrent parallel emerald beams
            [-36, 0, 36].forEach((offset, idx) => {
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
                const pt = cubicBezierPoint(
                  pT,
                  x2,
                  cy,
                  x2 + 45,
                  ty,
                  x3 - 45,
                  ty,
                  x3,
                  cy,
                );
                drawPacket(pt.x, pt.y, emeraldHex, 3);
              }
            });
          } else {
            // Single razor-sharp emerald optical beam
            ctx.save();
            ctx.shadowColor = emeraldHex;
            ctx.shadowBlur = 14;
            ctx.strokeStyle = emeraldHex;
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(x2, cy);
            ctx.bezierCurveTo(
              x2 + (x3 - x2) * 0.35,
              cy - 10,
              x2 + (x3 - x2) * 0.65,
              cy + 10,
              x3,
              cy,
            );
            ctx.stroke();
            ctx.restore();

            if (!prefersReduced) {
              const pT = (tSec * 1.25) % 1;
              const pt = cubicBezierPoint(
                pT,
                x2,
                cy,
                x2 + (x3 - x2) * 0.35,
                cy - 10,
                x2 + (x3 - x2) * 0.65,
                cy + 10,
                x3,
                cy,
              );
              drawPacket(pt.x, pt.y, emeraldHex, 3.4);
            }
          }

          ctx.restore();
        };

        if (ph === 'verified') {
          drawVerifiedTopology(false);
        } else if (ph === 'fixing') {
          drawStormTopology(true);
          drawVerifiedTopology(true);
        } else {
          drawStormTopology(false);
        }

        // Draw MCP Optical Laser Sweep Beam during 'fixing'
        if (ph === 'fixing') {
          const grad = ctx.createLinearGradient(sweepX - 36, 0, sweepX + 12, 0);
          grad.addColorStop(0, 'rgba(16,185,129,0)');
          grad.addColorStop(0.75, 'rgba(16,185,129,0.22)');
          grad.addColorStop(1, 'rgba(244,244,240,0.85)');
          ctx.fillStyle = grad;
          ctx.fillRect(sweepX - 36, 0, 48, height);

          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sweepX, 0);
          ctx.lineTo(sweepX, height);
          ctx.stroke();
        }

        // Draw Circuit Nodes
        const nodeColor = (nx: number) => {
          if (ph === 'idle') return '#8E8E98';
          if (ph === 'verified') return emeraldHex;
          if (ph === 'fixing' && nx <= sweepX) return emeraldHex;
          return nx >= x2 ? faultHex : '#F4F4F0';
        };

        drawNode(x0, cy, 7, nodeColor(x0), 0.35);
        drawNode(x1, cy, 6.5, nodeColor(x1), 0.25);
        drawNode(x2, cy, 7.5, nodeColor(x2), isFaultLike ? 0.55 : 0.3);
        drawNode(x3, cy, 8.5, nodeColor(x3), isFaultLike ? 0.65 : 0.35);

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
    <div ref={containerRef} className="relative h-[300px] w-full overflow-hidden sm:h-[340px]">
      <canvas ref={canvasRef} className="block h-full w-full" />

      {/* Crisp Floating Optical Labels (Zero heavy boxes) */}
      <div className="pointer-events-none absolute inset-0 font-mono text-[10.5px] sm:text-[11px]">
        <div
          className="absolute -translate-x-1/2 text-center"
          style={{ left: '9%', top: '66%' }}
        >
          <div className="text-ink">{scenario.method}</div>
          <div className="hidden text-ink-muted sm:block">{scenario.route}</div>
        </div>

        <div
          className="absolute -translate-x-1/2 text-center"
          style={{ left: '31%', top: '66%' }}
        >
          <div className="text-ink">Auth</div>
          <div className="text-ink-subtle tabular-nums">3.2ms</div>
        </div>

        <div
          className="absolute -translate-x-1/2 text-center"
          style={{ left: '53%', top: '66%' }}
        >
          <div className="text-ink">{scenario.controllerLabel}</div>
          <div className="hidden text-ink-subtle sm:block">{scenario.sourceFile}</div>
        </div>

        <div
          className="absolute -translate-x-1/2 text-center"
          style={{ left: '90%', top: '66%' }}
        >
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
