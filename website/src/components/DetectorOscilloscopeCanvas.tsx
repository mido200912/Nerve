import { useEffect, useRef } from 'react';
import { useTheme } from '../context/ThemeContext';
import type { DetectorId } from '../data/detectors';

interface DetectorOscilloscopeCanvasProps {
  detectorId: DetectorId;
}

export function DetectorOscilloscopeCanvas({ detectorId }: DetectorOscilloscopeCanvasProps) {
  const { theme } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({ detectorId, theme });
  stateRef.current = { detectorId, theme };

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
        const { detectorId: activeId, theme: th } = stateRef.current;
        const isLight = th === 'light';
        const t = prefersReduced ? 0.5 : nowMs * 0.001;

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);

        // Calibration grid (adapts cleanly to Light drafting paper vs Dark obsidian)
        ctx.strokeStyle = isLight ? 'rgba(17,17,20,0.06)' : 'rgba(255,255,255,0.045)';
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

        const baseY = height * 0.78;
        ctx.strokeStyle = isLight ? 'rgba(5,150,105,0.3)' : 'rgba(16,185,129,0.24)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, baseY);
        ctx.lineTo(width, baseY);
        ctx.stroke();

        const isWarn =
          activeId === 'WATERFALL' ||
          activeId === 'MEMORY_SPIKE' ||
          activeId === 'OVERFETCH_PAYLOAD' ||
          activeId === 'DUPLICATE_FETCH' ||
          activeId === 'EXPENSIVE_LLM';
        const strokeColor = isWarn
          ? isLight
            ? '#D97706'
            : '#F59E0B'
          : isLight
            ? '#C8162E'
            : '#D91E36';

        const samples = 160;
        ctx.save();
        ctx.shadowColor = strokeColor;
        ctx.shadowBlur = isLight ? 4 : 12;
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2;
        ctx.beginPath();

        for (let i = 0; i <= samples; i += 1) {
          const u = i / samples;
          const x = u * width;
          let amplitude = 0;

          if (activeId === 'N_PLUS_ONE' || activeId === 'LLM_STORM') {
            const freq = activeId === 'LLM_STORM' ? 5 : 12;
            const wavePhase = ((u + t * 0.14) % 1) * freq;
            const local = wavePhase - Math.floor(wavePhase);
            amplitude = local < 0.42 ? Math.sin((local / 0.42) * Math.PI) * 0.8 : 0.05;
          } else if (activeId === 'WATERFALL') {
            const shifted = (u + t * 0.1) % 1;
            if (shifted < 0.22) amplitude = 0.22;
            else if (shifted < 0.48) amplitude = 0.48;
            else if (shifted < 0.76) amplitude = 0.76;
            else amplitude = 0.08;
          } else if (activeId === 'EVENT_LOOP_BLOCK') {
            const pulse = (u + t * 0.12) % 1;
            const blocked = pulse > 0.25 && pulse < 0.72;
            amplitude = blocked ? 0.84 + Math.sin(u * 90 + t * 18) * 0.06 : 0.05;
          } else if (activeId === 'MEMORY_SPIKE' || activeId === 'EXPENSIVE_LLM') {
            const ramp = (u + t * 0.1) % 1;
            amplitude = ramp < 0.85 ? ramp * 0.9 : (1 - (ramp - 0.85) / 0.15) * 0.74;
          } else if (activeId === 'SLOW_SPAN' || activeId === 'OVERFETCH_PAYLOAD') {
            const zone = (u + t * 0.08) % 1;
            amplitude = zone > 0.14 && zone < 0.82 ? 0.78 : 0.06;
          } else if (activeId === 'DUPLICATE_FETCH') {
            const p = (u + t * 0.11) % 1;
            amplitude =
              Math.exp(-Math.pow((p - 0.25) * 18, 2)) * 0.72 +
              Math.exp(-Math.pow((p - 0.52) * 18, 2)) * 0.72 +
              0.04;
          } else {
            const p = (u + t * 0.12) % 1;
            const crash = Math.exp(-Math.pow((p - 0.72) * 28, 2)) * 0.92;
            amplitude = Math.max(0.05, crash);
          }

          const y = baseY - amplitude * (height * 0.64);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        ctx.lineTo(width, baseY);
        ctx.lineTo(0, baseY);
        ctx.closePath();
        const fillGrad = ctx.createLinearGradient(0, 12, 0, baseY);
        fillGrad.addColorStop(
          0,
          isWarn
            ? isLight
              ? 'rgba(217,119,6,0.14)'
              : 'rgba(245,158,11,0.18)'
            : isLight
              ? 'rgba(200,22,46,0.14)'
              : 'rgba(217,30,54,0.22)',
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
    <div ref={containerRef} className="relative h-[200px] w-full overflow-hidden rounded-xl bg-codebg sm:h-[220px]">
      <canvas ref={canvasRef} className="block h-full w-full" />
      <div className="pointer-events-none absolute left-4 top-3 font-mono text-[10px] text-ink-subtle">
        Waveform · 10ms sampling
      </div>
      <div className="pointer-events-none absolute bottom-3 right-4 font-mono text-[10px] text-emerald">
        nominal baseline
      </div>
    </div>
  );
}
