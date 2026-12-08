import { useEffect, useRef } from 'react';
import type { DetectorId } from '../data/detectors';

interface DetectorOscilloscopeCanvasProps {
  detectorId: DetectorId;
}

export function DetectorOscilloscopeCanvas({ detectorId }: DetectorOscilloscopeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const idRef = useRef<DetectorId>(detectorId);
  idRef.current = detectorId;

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = container.clientWidth || 640;
    let height = container.clientHeight || 220;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let isVisible = true;
    let rafId = 0;
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = container.clientWidth || 640;
      height = container.clientHeight || 220;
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

    const renderFrame = (nowMs: number) => {
      if (isVisible) {
        const activeId = idRef.current;
        const t = prefersReduced ? 0.5 : nowMs * 0.001;

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);

        // Subtle phosphor calibration grid
        ctx.strokeStyle = 'rgba(255,255,255,0.04)';
        ctx.lineWidth = 1;
        const cols = 10;
        const rows = 4;
        for (let c = 1; c < cols; c += 1) {
          const x = (width / cols) * c;
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, height);
          ctx.stroke();
        }
        for (let r = 1; r < rows; r += 1) {
          const y = (height / rows) * r;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
          ctx.stroke();
        }

        // Calm baseline Emerald reference trace
        const baseY = height * 0.78;
        ctx.strokeStyle = 'rgba(16,185,129,0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, baseY);
        ctx.lineTo(width, baseY);
        ctx.stroke();

        // Determine active signal stroke color
        const strokeColor =
          activeId === 'WATERFALL' || activeId === 'MEMORY_SPIKE' ? '#F59E0B' : '#C41E3A';

        const samples = 160;
        ctx.save();
        ctx.shadowColor = strokeColor;
        ctx.shadowBlur = 12;
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2;
        ctx.beginPath();

        for (let i = 0; i <= samples; i += 1) {
          const u = i / samples;
          const x = u * width;
          let amplitude = 0; // 0..1 upward

          if (activeId === 'N_PLUS_ONE') {
            // 12 crisp periodic DB spikes across the trace window
            const wavePhase = ((u + t * 0.14) % 1) * 12;
            const local = wavePhase - Math.floor(wavePhase);
            amplitude = local < 0.38 ? Math.sin((local / 0.38) * Math.PI) * 0.78 : 0.04;
          } else if (activeId === 'WATERFALL') {
            // Stepped cascading staircase plateaus
            const shifted = (u + t * 0.1) % 1;
            if (shifted < 0.22) amplitude = 0.22;
            else if (shifted < 0.48) amplitude = 0.48;
            else if (shifted < 0.76) amplitude = 0.76;
            else amplitude = 0.08;
          } else if (activeId === 'EVENT_LOOP_BLOCK') {
            // Square-wave CPU freeze ceiling
            const pulse = (u + t * 0.12) % 1;
            const blocked = pulse > 0.25 && pulse < 0.72;
            amplitude = blocked ? 0.84 + Math.sin(u * 90 + t * 18) * 0.06 : 0.05;
          } else if (activeId === 'MEMORY_SPIKE') {
            // Steady climbing V8 heap delta ramp
            const ramp = (u + t * 0.1) % 1;
            amplitude = ramp < 0.85 ? ramp * 0.92 : (1 - (ramp - 0.85) / 0.15) * 0.78;
          } else if (activeId === 'SLOW_SPAN') {
            // Single massive plateau consuming > 65% trace window
            const zone = (u + t * 0.08) % 1;
            amplitude = zone > 0.14 && zone < 0.82 ? 0.8 : 0.06;
          } else {
            // DUPLICATE_AND_ERROR: Twin identical fetch humps + sharp fault spike
            const p = (u + t * 0.12) % 1;
            const echo1 = Math.exp(-Math.pow((p - 0.25) * 16, 2)) * 0.56;
            const echo2 = Math.exp(-Math.pow((p - 0.50) * 16, 2)) * 0.56;
            const crash = Math.exp(-Math.pow((p - 0.78) * 28, 2)) * 0.92;
            amplitude = Math.max(0.04, echo1 + echo2 + crash);
          }

          const y = baseY - amplitude * (height * 0.64);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        // Subtle fill gradient beneath waveform
        ctx.lineTo(width, baseY);
        ctx.lineTo(0, baseY);
        ctx.closePath();
        const fillGrad = ctx.createLinearGradient(0, 12, 0, baseY);
        fillGrad.addColorStop(
          0,
          strokeColor === '#F59E0B'
            ? 'rgba(245, 158, 11, 0.18)'
            : 'rgba(196, 30, 58, 0.22)',
        );
        fillGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.shadowBlur = 0;
        ctx.fillStyle = fillGrad;
        ctx.fill();
        ctx.restore();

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

  return (
    <div ref={containerRef} className="relative h-[200px] w-full overflow-hidden rounded-xl bg-[#07070A] sm:h-[220px]">
      <canvas ref={canvasRef} className="block h-full w-full" />
      <div className="pointer-events-none absolute left-4 top-3 font-mono text-[10px] uppercase tracking-wider text-ink-subtle">
        Live Waveform · resolution 10ms
      </div>
      <div className="pointer-events-none absolute bottom-3 right-4 font-mono text-[10px] text-emerald/75">
        emerald baseline = nominal
      </div>
    </div>
  );
}
