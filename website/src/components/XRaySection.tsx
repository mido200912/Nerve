import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useXRay } from '../context/XRayContext';

interface XRaySectionProps {
  id: string;
  spanId: string;
  timestampTag: string;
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
  timestampTag,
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
    if (!el) return;

    const start = performance.now();
    const rect = el.getBoundingClientRect();
    const nodeCount = el.querySelectorAll('*').length;
    const elapsed = Math.max(0.05, performance.now() - start);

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
      className={`relative scroll-mt-20 ${className}`}
    >
      {children}

      {xrayEnabled && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-2 inset-y-1 z-30 border border-emerald/45 bg-emerald/[0.015]"
        >
          {/* Architectural PCB corner crosshairs */}
          <span className="absolute -left-[5px] -top-[7px] font-mono text-[10px] leading-none text-emerald">
            +
          </span>
          <span className="absolute -right-[5px] -top-[7px] font-mono text-[10px] leading-none text-emerald">
            +
          </span>
          <span className="absolute -bottom-[6px] -left-[5px] font-mono text-[10px] leading-none text-emerald">
            +
          </span>
          <span className="absolute -bottom-[6px] -right-[5px] font-mono text-[10px] leading-none text-emerald">
            +
          </span>

          {/* Top-left Span ID badge */}
          <div className="absolute -top-3 left-3 flex items-center gap-2 border border-emerald/50 bg-[#08080A] px-2 py-0.5 font-mono text-[10px] tracking-wider text-emerald tabular-nums">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald" />
            <span>{spanId}</span>
            <span className="text-ink-subtle">·</span>
            <span className="text-ink-muted">t+{timestampTag}</span>
          </div>

          {/* Top-right real DOM measurements */}
          <div className="absolute -top-3 right-3 hidden items-center gap-2.5 border border-hairline bg-[#08080A] px-2 py-0.5 font-mono text-[10px] text-ink-muted tabular-nums sm:flex">
            <span>
              {telemetry.width}x{telemetry.height}px
            </span>
            <span className="text-ink-subtle">|</span>
            <span>{telemetry.nodeCount} nodes</span>
            <span className="text-ink-subtle">|</span>
            <span className="text-emerald">{telemetry.measureMs.toFixed(2)}ms</span>
          </div>
        </div>
      )}
    </section>
  );
}
