import { useEffect, useRef } from 'react';
import { useTheme } from '../context/ThemeContext';

export function ClosingPulseCanvas() {
  const { theme } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const themeRef = useRef(theme);
  themeRef.current = theme;

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = container.clientWidth || 1000;
    let height = container.clientHeight || 260;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let isVisible = true;
    let rafId = 0;
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = container.clientWidth || 1000;
      height = container.clientHeight || 260;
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
        const isLight = themeRef.current === 'light';
        const t = prefersReduced ? 0.35 : nowMs * 0.001;
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);

        const midY = height * 0.56;
        const pulseCenter = ((t * 0.24) % 1.25) - 0.125;

        ctx.strokeStyle = isLight ? 'rgba(200, 22, 46, 0.32)' : 'rgba(217, 30, 54, 0.42)';
        ctx.lineWidth = 1.65;
        ctx.beginPath();

        const points = 180;
        for (let i = 0; i <= points; i += 1) {
          const u = i / points;
          const x = u * width;
          const d = u - pulseCenter;
          const impulse =
            Math.exp(-Math.pow(d * 34, 2)) * -52 +
            Math.exp(-Math.pow((d - 0.025) * 44, 2)) * 28 +
            Math.exp(-Math.pow((d + 0.025) * 48, 2)) * 12;
          const y = midY + impulse;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        if (!prefersReduced && pulseCenter >= 0 && pulseCenter <= 1) {
          const gx = pulseCenter * width;
          const grad = ctx.createRadialGradient(gx, midY, 0, gx, midY, 85);
          grad.addColorStop(
            0,
            isLight ? 'rgba(200, 22, 46, 0.16)' : 'rgba(217, 30, 54, 0.22)',
          );
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = grad;
          ctx.fillRect(gx - 85, midY - 85, 170, 170);
        }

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
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
