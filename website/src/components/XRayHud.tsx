import { useXRay } from '../context/XRayContext';

export function XRayHud() {
  const { xrayEnabled, sweepNonce, toggleXRay, cursorPos, metrics } = useXRay();

  if (!xrayEnabled) return null;

  return (
    <>
      {/* 460ms Horizontal Crimson Laser Scanline Sweep */}
      <div
        key={sweepNonce}
        aria-hidden="true"
        className="animate-laser-sweep pointer-events-none fixed left-0 right-0 top-0 z-50 h-[2px] bg-gradient-to-r from-transparent via-crimson to-transparent shadow-[0_0_24px_4px_rgba(196,30,58,0.65)]"
      />

      {/* Restrained Viewport Coordinate HUD */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-40 overflow-hidden">
        {cursorPos.x > 0 && cursorPos.y > 0 && (
          <div
            className="absolute left-0 top-0 rounded bg-[#050507]/90 px-2 py-0.5 font-mono text-[10px] text-crimson/90 ring-1 ring-crimson/35 tabular-nums backdrop-blur-md"
            style={{
              transform: `translate(${Math.min(
                cursorPos.x + 16,
                Math.max(12, metrics.viewportWidth - 132),
              )}px, ${Math.min(
                cursorPos.y + 16,
                Math.max(12, metrics.viewportHeight - 40),
              )}px)`,
            }}
          >
            {String(cursorPos.x).padStart(4, '0')} × {String(cursorPos.y).padStart(4, '0')}
          </div>
        )}
      </div>

      {/* Bottom-right Optical Telemetry Pill */}
      <div className="specular-rim fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-full bg-[#0B0B0F]/92 px-4 py-2 font-mono text-[11px] shadow-[0_20px_50px_-15px_rgba(0,0,0,0.95)] backdrop-blur-xl">
        <span className="flex items-center gap-2 text-ink">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-crimson" />
          <span className="tracking-wide">SCAN ACTIVE</span>
        </span>
        <span className="hidden text-ink-muted tabular-nums sm:inline">
          {metrics.totalNodes} DOM nodes
          {metrics.paintMs !== null ? ` · FCP ${metrics.paintMs}ms` : ''}
        </span>
        <button
          type="button"
          onClick={toggleXRay}
          className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[10px] text-ink-muted transition-colors hover:bg-white/[0.12] hover:text-ink active:scale-[0.97]"
        >
          [X] Exit
        </button>
      </div>
    </>
  );
}
