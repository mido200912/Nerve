import { ArrowUpRight } from 'lucide-react';
import { useXRay } from '../context/XRayContext';

const NAV_LINKS = [
  { href: '#zero-code', label: 'Zero-Code' },
  { href: '#detectors', label: 'Detectors' },
  { href: '#mcp', label: 'MCP' },
  { href: '#specs', label: 'Specs' },
];

export function Navbar() {
  const { xrayEnabled, setXRayEnabled } = useXRay();

  return (
    <header className="sticky top-0 z-50 border-b border-hairline bg-[#08080A]/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1320px] items-center justify-between px-4 sm:px-6 lg:px-10">
        {/* Brand Wordmark */}
        <a href="#hero" className="group flex items-center gap-2.5 focus:outline-none">
          <span className="flex h-7 w-7 items-center justify-center border border-hairline bg-surface">
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4 text-ink"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M2 12h4l2.5-6 3.5 12 3.5-8.5L18 12h4" />
            </svg>
          </span>
          <span className="font-display text-sm font-semibold tracking-tight text-ink">
            NERVE
          </span>
          <span className="hidden font-mono text-[11px] text-ink-muted sm:inline">
            // nerve-xray
          </span>
          <span className="border border-hairline bg-tray px-1.5 py-0.5 font-mono text-[10px] text-ink-muted tabular-nums">
            v2.0.0
          </span>
        </a>

        {/* Section Anchors */}
        <nav className="hidden items-center gap-6 md:flex">
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="font-mono text-xs text-ink-muted transition-colors duration-150 hover:text-ink"
            >
              {item.label}
            </a>
          ))}
        </nav>

        {/* Right Controls: Hardware Surface | X-Ray Toggle + GitHub */}
        <div className="flex items-center gap-2.5">
          <div
            role="group"
            aria-label="Render inspection mode"
            className="flex items-center border border-hairline bg-surface p-0.5 font-mono text-[11px]"
          >
            <button
              type="button"
              onClick={() => setXRayEnabled(false)}
              className={`px-2 py-1 transition-colors duration-150 active:scale-[0.97] ${
                !xrayEnabled
                  ? 'bg-tray text-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              SURFACE
            </button>
            <button
              type="button"
              onClick={() => setXRayEnabled(true)}
              aria-pressed={xrayEnabled}
              className={`flex items-center gap-1.5 px-2 py-1 transition-colors duration-150 active:scale-[0.97] ${
                xrayEnabled
                  ? 'bg-emerald/15 text-emerald'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  xrayEnabled ? 'bg-emerald' : 'bg-crimson'
                }`}
              />
              <span>X-RAY</span>
              <span className="hidden text-[10px] text-ink-subtle sm:inline">[X]</span>
            </button>
          </div>

          <a
            href="https://github.com/mido200912/Nerve"
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1 border border-hairline bg-surface px-2.5 py-1.5 font-mono text-[11px] text-ink transition-colors duration-150 hover:border-ink-muted hover:bg-tray active:scale-[0.97] sm:inline-flex"
          >
            <span>GitHub</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.5} />
          </a>
        </div>
      </div>
    </header>
  );
}
