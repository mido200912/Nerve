import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useXRay } from '../context/XRayContext';

interface XRaySectionProps {
  id: string;
  spanId: string;
  children: ReactNode;
  className?: string;
}

interface SectionTelemetry {
  width: number;
  height: number;
  nodeCount: number;
  measureMs: number;
}

export function XRaySection({
  id,
  spanId,
  children,
  className = '',
}: XRaySectionProps) {
  const { xrayEnabled } = useXRay();
  const sectionRef = useRef<HTMLElement | null>(null);
  const [telemetry, setTelemetry] = useState<SectionTelemetry>({
    width: 0,
    height: 0,
    nodeCount: 0,
    measureMs: 0.1,
  });

  useLayoutEffect(() => {
    const el = sectionRef.current;
    if (!el || !xrayEnabled) return;

    const start = performance.now();
    const rect = el.getBoundingClientRect();
    const nodeCount = el.querySelectorAll('*').length;
    const elapsed = Math.max(0.04, performance.now() - start);

    setTelemetry({
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      nodeCount,
      measureMs: Number(elapsed.toFixed(2)),
    });
  }, [xrayEnabled]);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || !xrayEnabled || typeof ResizeObserver === 'undefined') return;

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const start = performance.now();
      const count = el.querySelectorAll('*').length;
      const elapsed = Math.max(0.04, performance.now() - start);
      setTelemetry({
        width: Math.round(entry.contentRect.width),
        height: Math.round(entry.contentRect.height),
        nodeCount: count,
        measureMs: Number(elapsed.toFixed(2)),
      });
    });

    ro.observe(el);
    return () => ro.disconnect();
  }, [xrayEnabled]);

  return (
    <section
      id={id}
      ref={sectionRef}
      data-span-id={spanId}
      className={`relative scroll-mt-24 ${className}`}
    >
      {children}

      {xrayEnabled && (
        <div
          aria-hidden="true"
          className="pointer-events-none mx-auto max-w-[1260px] px-4 sm:px-6 lg:px-10"
        >
          <div className="pointer-events-none absolute inset-x-4 inset-y-2 mx-auto max-w-[1240px]">
            {/* Minimal L-shaped corner optical reticles — zero full-box clutter */}
            <span className="absolute left-0 top-0 h-3 w-3 border-l border-t border-crimson/65" />
            <span className="absolute right-0 top-0 h-3 w-3 border-r border-t border-crimson/65" />
            <span className="absolute bottom-0 left-0 h-3 w-3 border-b border-l border-crimson/65" />
            <span className="absolute bottom-0 right-0 h-3 w-3 border-b border-r border-crimson/65" />

            {/* Single crisp telemetry whisper pill */}
            <div className="absolute right-4 top-2 flex items-center gap-2 rounded bg-[#050507]/85 px-2.5 py-1 font-mono text-[10px] text-ink-muted ring-1 ring-crimson/35 tabular-nums backdrop-blur-md">
              <span className="h-1.5 w-1.5 rounded-full bg-crimson" />
              <span className="text-ink">{spanId}</span>
              <span className="hidden sm:inline">
                · {telemetry.width}×{telemetry.height}px · {telemetry.nodeCount} nodes ·{' '}
                {telemetry.measureMs.toFixed(2)}ms
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
