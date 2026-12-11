import { ArrowUpRight, Command, Moon, Sun } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useXRay } from '../context/XRayContext';

const NAV_LINKS = [
  { href: '#xray-lens', label: 'Route X-Ray' },
  { href: '#terminal', label: 'Terminal' },
  { href: '#sql-ide', label: 'SQL & IDE' },
  { href: '#detectors', label: 'Detectors' },
  { href: '#mcp-loop', label: 'MCP' },
];

interface NavbarProps {
  onOpenPalette: () => void;
}

export function Navbar({ onOpenPalette }: NavbarProps) {
  const { theme, toggleTheme } = useTheme();
  const { xrayEnabled, toggleXRay } = useXRay();

  return (
    <header className="sticky top-0 z-50 border-b border-hairline bg-void/80 backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-10">
        {/* Left: Official Nerve Logo */}
        <a href="#hero" className="group flex items-center gap-2.5 focus:outline-none">
          <img
            src="/logo.jpg"
            alt="Nerve logo"
            className="h-7 w-7 rounded-lg object-cover ring-1 ring-hairline-strong transition-transform duration-150 group-hover:scale-105"
          />
          <span className="font-display text-sm font-semibold tracking-tight text-ink">
            NERVE
          </span>
          <span className="hidden rounded-full bg-elevated px-2 py-0.5 font-mono text-[10px] text-ink-muted ring-1 ring-hairline tabular-nums sm:inline">
            v2.2
          </span>
        </a>

        {/* Center: 4 Clean Anchors */}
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

        {/* Right: Cmd+K + Light/Dark + [X] Scan + GitHub */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label="Open command palette"
            className="hidden items-center gap-1.5 rounded-full bg-elevated px-2.5 py-1.5 font-mono text-[11px] text-ink-muted ring-1 ring-hairline transition-colors hover:text-ink active:scale-[0.97] sm:inline-flex"
          >
            <Command className="h-3 w-3" strokeWidth={1.5} />
            <span>K</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-elevated text-ink-muted ring-1 ring-hairline transition-colors hover:text-ink active:scale-[0.97]"
          >
            {theme === 'dark' ? (
              <Sun className="h-3.5 w-3.5" strokeWidth={1.5} />
            ) : (
              <Moon className="h-3.5 w-3.5" strokeWidth={1.5} />
            )}
          </button>

          <button
            type="button"
            onClick={toggleXRay}
            aria-pressed={xrayEnabled}
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 font-mono text-[11px] transition-all duration-150 active:scale-[0.97] ${
              xrayEnabled
                ? 'bg-crimson/15 text-crimson ring-1 ring-crimson/60'
                : 'bg-elevated text-ink-muted ring-1 ring-hairline hover:text-ink'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                xrayEnabled ? 'bg-crimson' : 'bg-emerald'
              }`}
            />
            <span>[X] Scan</span>
          </button>

          <a
            href="https://github.com/mido200912/Nerve"
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1 rounded-full bg-elevated px-3 py-1.5 font-mono text-[11px] text-ink-muted ring-1 ring-hairline transition-colors hover:text-ink active:scale-[0.97] lg:inline-flex"
          >
            <span>GitHub</span>
            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
          </a>
        </div>
      </div>
    </header>
  );
}
