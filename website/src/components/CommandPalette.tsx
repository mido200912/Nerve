import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Copy,
  Moon,
  Play,
  Scan,
  Search,
  Sun,
  Terminal,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useXRay } from '../context/XRayContext';
import type { ScenarioId } from '../data/heroScenarios';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onFireScenario: (id: ScenarioId) => void;
}

interface PaletteItem {
  id: string;
  group: 'Live Lab' | 'Actions' | 'Navigate';
  label: string;
  hint: string;
  keywords: string;
  icon: 'play' | 'copy' | 'theme' | 'scan' | 'nav' | 'mcp';
  run: () => void;
}

export function CommandPalette({ open, onClose, onFireScenario }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const { theme, toggleTheme } = useTheme();
  const { xrayEnabled, toggleXRay } = useXRay();

  const items = useMemo<PaletteItem[]>(() => {
    const jump = (hash: string) => {
      onClose();
      document.querySelector(hash)?.scrollIntoView({ behavior: 'smooth' });
    };

    const copyText = (text: string, label: string) => {
      navigator.clipboard?.writeText(text).catch(() => {});
      setToast(`Copied ${label}`);
      window.setTimeout(() => {
        setToast(null);
        onClose();
      }, 650);
    };

    return [
      {
        id: 'fire-n1',
        group: 'Live Lab',
        label: 'Fire N+1 Storm (GET /api/orders)',
        hint: '428.4ms -> 24.1ms',
        keywords: 'n+1 sql postgres loop orders fault',
        icon: 'play',
        run: () => {
          onFireScenario('n_plus_one');
          jump('#hero');
        },
      },
      {
        id: 'fire-waterfall',
        group: 'Live Lab',
        label: 'Fire Async Waterfall (GET /api/checkout)',
        hint: '542.0ms -> 156.2ms',
        keywords: 'waterfall promise all await async checkout',
        icon: 'play',
        run: () => {
          onFireScenario('waterfall');
          jump('#hero');
        },
      },
      {
        id: 'fire-llm',
        group: 'Live Lab',
        label: 'Fire LLM Token Storm (POST /api/chat)',
        hint: '2840ms -> 410ms',
        keywords: 'llm openai anthropic gemini tokens cost storm chat',
        icon: 'play',
        run: () => {
          onFireScenario('llm_storm');
          jump('#hero');
        },
      },
      {
        id: 'fire-cpu',
        group: 'Live Lab',
        label: 'Fire CPU Event-Loop Block (POST /api/reports/export)',
        hint: '218.6ms lag -> 1.8ms',
        keywords: 'cpu block event loop stall export',
        icon: 'play',
        run: () => {
          onFireScenario('event_loop');
          jump('#hero');
        },
      },
      {
        id: 'fire-500',
        group: 'Live Lab',
        label: 'Fire Unhandled 500 Crash (GET /api/payments/webhook)',
        hint: 'TypeError stack frame',
        keywords: 'crash 500 error unhandled webhook',
        icon: 'play',
        run: () => {
          onFireScenario('unhandled_error');
          jump('#hero');
        },
      },
      {
        id: 'toggle-theme',
        group: 'Actions',
        label: theme === 'dark' ? 'Switch to Light Mode (Braun Lab)' : 'Switch to Dark Mode (Swiss Obsidian)',
        hint: theme === 'dark' ? 'Light' : 'Dark',
        keywords: 'theme light dark mode appearance color',
        icon: 'theme',
        run: () => {
          toggleTheme();
          onClose();
        },
      },
      {
        id: 'toggle-xray',
        group: 'Actions',
        label: xrayEnabled ? 'Disable Global [X] Scan Overlay' : 'Enable Global [X] Scan Overlay',
        hint: 'Key [X]',
        keywords: 'xray scan dom telemetry laser',
        icon: 'scan',
        run: () => {
          toggleXRay();
          onClose();
        },
      },
      {
        id: 'copy-run',
        group: 'Actions',
        label: 'Copy CLI Wrap: npx nerve-xray run -- npm run dev',
        hint: '0 lines edited',
        keywords: 'cli run preload install npm',
        icon: 'copy',
        run: () => copyText('npx nerve-xray run -- npm run dev', 'CLI command'),
      },
      {
        id: 'copy-demo',
        group: 'Actions',
        label: 'Copy Demo Command: npx nerve-xray demo',
        hint: 'Port 4319',
        keywords: 'demo quickstart try',
        icon: 'copy',
        run: () => copyText('npx nerve-xray demo', 'demo command'),
      },
      {
        id: 'copy-antigravity',
        group: 'Actions',
        label: 'Copy Antigravity MCP Config JSON',
        hint: 'stdio bridge',
        keywords: 'mcp antigravity json config agent',
        icon: 'mcp',
        run: () =>
          copyText(
            JSON.stringify(
              {
                mcpServers: {
                  nerve: {
                    command: 'npx',
                    args: ['-y', 'nerve-xray', 'mcp', '--port', '4319'],
                  },
                },
              },
              null,
              2,
            ),
            'Antigravity MCP JSON',
          ),
      },
      {
        id: 'nav-lens',
        group: 'Navigate',
        label: 'Jump to Route X-Ray Lens (Before / After)',
        hint: 'Route X-Ray',
        keywords: 'lens xray code route orders',
        icon: 'nav',
        run: () => jump('#xray-lens'),
      },
      {
        id: 'nav-terminal',
        group: 'Navigate',
        label: 'Jump to CLI Workbench (top, db-proxy, compare)',
        hint: 'Terminal',
        keywords: 'cli tui top db-proxy postgres redis compare git',
        icon: 'nav',
        run: () => jump('#terminal'),
      },
      {
        id: 'nav-sql-ide',
        group: 'Navigate',
        label: 'Jump to SQL EXPLAIN & IDE CodeLens Preview',
        hint: 'SQL & IDE',
        keywords: 'sql explain index vscode codelens cursor',
        icon: 'nav',
        run: () => jump('#sql-ide'),
      },
      {
        id: 'nav-detectors',
        group: 'Navigate',
        label: 'Jump to Ten Detectors & Oscilloscope',
        hint: 'Detectors',
        keywords: 'oscilloscope detectors analyzer llm overfetch',
        icon: 'nav',
        run: () => jump('#detectors'),
      },
      {
        id: 'nav-setup',
        group: 'Navigate',
        label: 'Jump to Multi-Language Setup Generator',
        hint: 'Setup',
        keywords: 'python go rust java php proxy port setup otlp',
        icon: 'nav',
        run: () => jump('#setup'),
      },
      {
        id: 'nav-inspector',
        group: 'Navigate',
        label: 'Jump to .nerve.json Snapshot Inspector',
        hint: 'Inspector',
        keywords: 'snapshot json export waterfall blast radius prompt',
        icon: 'nav',
        run: () => jump('#inspector'),
      },
      {
        id: 'nav-mcp',
        group: 'Navigate',
        label: 'Jump to MCP Clients & IDEs',
        hint: 'MCP',
        keywords: 'mcp tools ide cursor claude gemini opencode',
        icon: 'nav',
        run: () => jump('#mcp-loop'),
      },
      {
        id: 'nav-specs',
        group: 'Navigate',
        label: 'Jump to Spec Sheet & Quick Start',
        hint: 'Specs',
        keywords: 'specs architecture security privacy footer',
        icon: 'nav',
        run: () => jump('#specs'),
      },
    ];
  }, [onClose, onFireScenario, theme, toggleTheme, toggleXRay, xrayEnabled]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q),
    );
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const id = window.setTimeout(() => inputRef.current?.focus(), 10);
    return () => window.clearTimeout(id);
  }, [open]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0,
      );
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      filtered[activeIndex].run();
    }
  };

  const renderIcon = (icon: PaletteItem['icon']) => {
    switch (icon) {
      case 'play':
        return <Play className="h-3.5 w-3.5 text-crimson" strokeWidth={1.5} />;
      case 'copy':
        return <Copy className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.5} />;
      case 'mcp':
        return <Terminal className="h-3.5 w-3.5 text-emerald" strokeWidth={1.5} />;
      case 'theme':
        return theme === 'dark' ? (
          <Sun className="h-3.5 w-3.5 text-amber" strokeWidth={1.5} />
        ) : (
          <Moon className="h-3.5 w-3.5 text-ink" strokeWidth={1.5} />
        );
      case 'scan':
        return <Scan className="h-3.5 w-3.5 text-crimson" strokeWidth={1.5} />;
      default:
        return <ArrowRight className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.5} />;
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Nerve command palette"
      onClick={onClose}
      onKeyDown={handleKeyDown}
      className="fixed inset-0 z-[70] flex items-start justify-center bg-black/60 px-4 pt-[14vh] backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="specular-rim w-full max-w-[620px] overflow-hidden rounded-2xl bg-stage shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-hairline px-4 py-3.5">
          <Search className="h-4 w-4 text-ink-muted" strokeWidth={1.5} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command, fire a trace, or switch theme..."
            className="flex-1 bg-transparent font-mono text-xs text-ink placeholder:text-ink-subtle focus:outline-none sm:text-sm"
          />
          <kbd className="rounded bg-elevated px-2 py-0.5 font-mono text-[10px] text-ink-muted ring-1 ring-hairline">
            ESC
          </kbd>
        </div>

        <div className="max-h-[360px] overflow-y-auto py-2">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center font-mono text-xs text-ink-subtle">
              No matching commands for "{query}"
            </div>
          ) : (
            filtered.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.run}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${
                    selected ? 'bg-elevated' : 'hover:bg-elevated/60'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {renderIcon(item.icon)}
                    <span className="truncate font-mono text-xs text-ink">
                      {item.label}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 font-mono text-[10px] text-ink-subtle">
                    <span>{item.hint}</span>
                    <span className="hidden rounded bg-void px-1.5 py-0.5 text-[9px] ring-1 ring-hairline sm:inline">
                      {item.group}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-hairline bg-void/60 px-4 py-2.5 font-mono text-[10.5px] text-ink-subtle">
          <span className="flex items-center gap-1.5">
            <Activity className="h-3 w-3 text-crimson" strokeWidth={1.5} />
            <span>Nerve actions</span>
          </span>
          {toast ? (
            <span className="text-emerald">{toast}</span>
          ) : (
            <span>↑↓ select / enter run / esc close</span>
          )}
        </div>
      </div>
    </div>
  );
}
