import { ArrowUpRight } from 'lucide-react';
import { useXRay } from '../context/XRayContext';

const NAV_LINKS = [
  { href: '#xray-lens', label: 'X-Ray Lens' },
  { href: '#detectors', label: 'Detectors' },
  { href: '#mcp-loop', label: 'MCP Loop' },
  { href: '#specs', label: 'Specs' },
];

export function Navbar() {
  const { xrayEnabled, toggleXRay } = useXRay();

  return (
    <header className="sticky top-0 z-50 border-b border-white/[0.06] bg-[#050507]/70 backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-[1260px] items-center justify-between px-4 sm:px-6 lg:px-10">
        {/* Left: Official Nerve logo mark */}
        <a href="#hero" className="group flex items-center gap-2.5 focus:outline-none">
          <img
            src="/logo.jpg"
            alt="Nerve logo"
            className="h-7 w-7 rounded-lg object-cover ring-1 ring-white/[0.12] transition-all group-hover:ring-white/30"
          />
          <span className="font-display text-sm font-semibold tracking-tight text-ink">
            NERVE
          </span>
          <span className="hidden rounded-full bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] text-ink-muted tabular-nums sm:inline">
            v2.0
          </span>
        </a>

        {/* Center: 4 crisp navigation links */}
        <nav className="hidden items-center gap-7 md:flex" aria-label="Primary navigation">
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-xs font-medium tracking-wide text-ink-muted transition-colors duration-150 hover:text-ink"
            >
              {item.label}
            </a>
          ))}
        </nav>

        {/* Right: [X] Scan hardware toggle + GitHub star link */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggleXRay}
            aria-pressed={xrayEnabled}
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 font-mono text-[11px] transition-all duration-150 active:scale-[0.97] ${
              xrayEnabled
                ? 'bg-crimson/20 text-ink ring-1 ring-crimson/65'
                : 'bg-white/[0.05] text-ink-muted ring-1 ring-white/[0.09] hover:bg-white/[0.09] hover:text-ink'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                xrayEnabled ? 'bg-crimson shadow-[0_0_8px_#C41E3A]' : 'bg-emerald'
              }`}
            />
            <span>[X] Scan</span>
          </button>

          <a
            href="https://github.com/mido200912/Nerve"
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1 rounded-full bg-white/[0.04] px-3 py-1.5 font-mono text-[11px] text-ink-muted ring-1 ring-white/[0.08] transition-all duration-150 hover:bg-white/[0.09] hover:text-ink active:scale-[0.97] sm:inline-flex"
          >
            <span>GitHub</span>
            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
          </a>
        </div>
      </div>
    </header>
  );
}
