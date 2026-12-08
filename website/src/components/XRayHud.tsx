import { useXRay } from '../context/XRayContext';

export function XRayHud() {
  const { xrayEnabled, toggleXRay, cursorPos, metrics } = useXRay();

  if (!xrayEnabled) return null;

  return (
    <>
      {/* Cursor crosshair guides — strictly pointer-events-none */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-40 overflow-hidden">
        {cursorPos.x > 0 && cursorPos.y > 0 && (
          <>
            <div
              className="absolute left-0 right-0 h-px bg-emerald/20"
              style={{ transform: `translateY(${cursorPos.y}px)` }}
            />
            <div
              className="absolute bottom-0 top-0 w-px bg-emerald/20"
              style={{ transform: `translateX(${cursorPos.x}px)` }}
            />
            <div
              className="absolute left-0 top-0 border border-emerald/45 bg-[#08080A]/95 px-1.5 py-0.5 font-mono text-[10px] text-emerald tabular-nums"
              style={{
                transform: `translate(${Math.min(
                  cursorPos.x + 14,
                  Math.max(12, metrics.viewportWidth - 130),
                )}px, ${Math.min(
                  cursorPos.y + 14,
                  Math.max(12, metrics.viewportHeight - 40),
                )}px)`,
              }}
            >
              X:{String(cursorPos.x).padStart(4, '0')} Y:{String(cursorPos.y).padStart(4, '0')}
            </div>
          </>
        )}
      </div>

      {/* Bottom-right Self-X-Ray status ticker */}
      <div className="fixed bottom-4 right-4 z-50 flex items-center gap-3 border border-emerald/55 bg-[#08080A]/95 px-3 py-2 font-mono text-[11px] shadow-2xl">
        <span className="flex items-center gap-2 text-emerald">
          <span className="h-2 w-2 animate-pulse rounded-full bg-emerald" />
          <span className="tracking-wide">NERVE SELF-XRAY ACTIVE — INSPECTING LIVE DOM</span>
        </span>
        <span className="hidden text-ink-muted tabular-nums md:inline">
          · {metrics.totalNodes} DOM NODES
          {metrics.paintMs !== null ? ` · FCP ${metrics.paintMs}ms` : ''}
        </span>
        <button
          type="button"
          onClick={toggleXRay}
          className="border border-hairline bg-tray px-1.5 py-0.5 text-[10px] text-ink transition-transform duration-150 hover:border-emerald/60 active:scale-[0.97]"
        >
          [X] EXIT
        </button>
      </div>
    </>
  );
}
