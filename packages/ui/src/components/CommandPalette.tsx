import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Copy,
  Flame,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useTraceStore } from '../store/useTraceStore';
import { buildBulkAiFixPrompt, collectUniqueIssues } from '../utils/aiPromptGen';
import { copyToClipboard } from '../utils/clipboard';
import { formatMs } from '../utils/format';
import { traceTone } from '../utils/tone';

interface PaletteAction {
  id: string;
  group: 'Views' | 'Actions' | 'Traces';
  label: string;
  hint?: string;
  tone?: 'ok' | 'warning' | 'critical';
  icon: 'circuit' | 'waterfall' | 'stats' | 'replay' | 'stress' | 'copy' | 'pause' | 'ai' | 'clear' | 'trace';
  run: () => void | Promise<void>;
}

function ActionIcon({ kind }: { kind: PaletteAction['icon'] }) {
  const cls = 'w-3.5 h-3.5 shrink-0 text-zinc-400';
  switch (kind) {
    case 'circuit':
      return <Activity className={cls} strokeWidth={1.5} />;
    case 'waterfall':
      return <Flame className={cls} strokeWidth={1.5} />;
    case 'stats':
      return <BarChart3 className={cls} strokeWidth={1.5} />;
    case 'replay':
      return <RotateCcw className="w-3.5 h-3.5 shrink-0 text-emerald-400" strokeWidth={1.5} />;
    case 'stress':
      return <Gauge className="w-3.5 h-3.5 shrink-0 text-amber-400" strokeWidth={1.5} />;
    case 'copy':
      return <Copy className={cls} strokeWidth={1.5} />;
    case 'pause':
      return <Pause className={cls} strokeWidth={1.5} />;
    case 'ai':
      return <Sparkles className="w-3.5 h-3.5 shrink-0 text-emerald-400" strokeWidth={1.5} />;
    case 'clear':
      return <Trash2 className="w-3.5 h-3.5 shrink-0 text-red-400" strokeWidth={1.5} />;
    case 'trace':
      return <Play className={cls} strokeWidth={1.5} />;
  }
}

export function CommandPalette() {
  const open = useTraceStore((s) => s.commandPaletteOpen);
  const setOpen = useTraceStore((s) => s.setCommandPaletteOpen);
  const traces = useTraceStore((s) => s.traces);
  const selectedTraceId = useTraceStore((s) => s.selectedTraceId);
  const paused = useTraceStore((s) => s.paused);
  const projectRoot = useTraceStore((s) => s.projectRoot);
  const setView = useTraceStore((s) => s.setView);
  const selectTrace = useTraceStore((s) => s.selectTrace);
  const replayTrace = useTraceStore((s) => s.replayTrace);
  const runStressReplay = useTraceStore((s) => s.runStressReplay);
  const togglePaused = useTraceStore((s) => s.togglePaused);
  const setConnectModalOpen = useTraceStore((s) => s.setConnectModalOpen);
  const clearTraces = useTraceStore((s) => s.clearTraces);

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const selectedTrace = useMemo(
    () => traces.find((t) => t.id === selectedTraceId) ?? traces[0] ?? null,
    [traces, selectedTraceId],
  );

  const issueCount = useMemo(() => collectUniqueIssues(traces).length, [traces]);

  const items = useMemo<PaletteAction[]>(() => {
    const base: PaletteAction[] = [
      {
        id: 'view-circuit',
        group: 'Views',
        label: 'Switch to Circuit X-Ray',
        hint: 'C',
        icon: 'circuit',
        run: () => setView('circuit'),
      },
      {
        id: 'view-waterfall',
        group: 'Views',
        label: 'Switch to Waterfall Timeline',
        hint: 'W',
        icon: 'waterfall',
        run: () => setView('waterfall'),
      },
      {
        id: 'view-stats',
        group: 'Views',
        label: 'Switch to APIs & Route Stats',
        hint: 'A',
        icon: 'stats',
        run: () => setView('stats'),
      },
      {
        id: 'action-mcp',
        group: 'Actions',
        label: 'Connect AI / MCP Server Setup',
        hint: '8 tools',
        icon: 'ai',
        run: () => setConnectModalOpen(true),
      },
      {
        id: 'action-pause',
        group: 'Actions',
        label: paused ? 'Resume Live Trace Stream' : 'Pause Live Trace Stream',
        hint: 'Space',
        icon: 'pause',
        run: () => togglePaused(),
      },
    ];

    if (selectedTrace?.replayable) {
      base.push(
        {
          id: 'action-replay',
          group: 'Actions',
          label: `Replay & Compare ${selectedTrace.method} ${selectedTrace.route}`,
          hint: formatMs(selectedTrace.durationMs),
          icon: 'replay',
          run: () => replayTrace(selectedTrace.id),
        },
        {
          id: 'action-stress',
          group: 'Actions',
          label: `Stress Replay ×25 ${selectedTrace.method} ${selectedTrace.route}`,
          hint: 'POST /stress',
          icon: 'stress',
          run: () => runStressReplay(selectedTrace.id, 25),
        },
      );
    }

    if (issueCount > 0) {
      base.push({
        id: 'action-copy-all',
        group: 'Actions',
        label: `Copy AI Fix Prompt for All ${issueCount} Issues`,
        hint: 'Markdown',
        icon: 'copy',
        run: async () => {
          const prompt = buildBulkAiFixPrompt(traces, {
            projectRoot,
            scopeLabel: 'All Buffered Traces',
          });
          await copyToClipboard(prompt);
        },
      });
    }

    if (traces.length > 0) {
      base.push({
        id: 'action-clear',
        group: 'Actions',
        label: 'Clear Trace Buffer',
        hint: `${traces.length} traces`,
        icon: 'clear',
        run: () => clearTraces(),
      });
    }

    for (const t of traces.slice(0, 15)) {
      const tone = traceTone(t);
      base.push({
        id: `trace-${t.id}`,
        group: 'Traces',
        label: `${t.method} ${t.route}`,
        hint: `${t.statusCode} · ${formatMs(t.durationMs)}${
          t.anomalies.length > 0 ? ` · ${t.anomalies.length} issue` : ''
        }`,
        tone: tone === 'idle' ? undefined : tone,
        icon: 'trace',
        run: () => selectTrace(t.id),
      });
    }

    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        (item.hint?.toLowerCase().includes(q) ?? false),
    );
  }, [
    clearTraces,
    issueCount,
    paused,
    projectRoot,
    query,
    replayTrace,
    runStressReplay,
    selectTrace,
    selectedTrace,
    setConnectModalOpen,
    setView,
    togglePaused,
    traces,
  ]);

  useEffect(() => {
    if (activeIndex >= items.length) {
      setActiveIndex(Math.max(0, items.length - 1));
    }
  }, [activeIndex, items.length]);

  if (!open) return null;

  const execute = (item: PaletteAction | undefined) => {
    if (!item) return;
    setOpen(false);
    void item.run();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4 bg-black/70 backdrop-blur-sm"
      onClick={() => setOpen(false)}
    >
      <div
        role="dialog"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-xl bg-charcoal border border-line panel-rim shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-line bg-obsidian/60">
          <Search className="w-4 h-4 text-zinc-500 shrink-0" strokeWidth={1.5} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => (items.length === 0 ? 0 : (i + 1) % items.length));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) =>
                  items.length === 0 ? 0 : (i - 1 + items.length) % items.length,
                );
              } else if (e.key === 'Enter') {
                e.preventDefault();
                execute(items[activeIndex]);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
              }
            }}
            placeholder="Jump to endpoint, switch view, replay, or run command..."
            className="flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <kbd className="font-mono text-[10px] text-zinc-500 border border-line rounded px-1.5 py-0.5 bg-charcoal">
            ESC
          </kbd>
        </div>

        <div className="max-h-[380px] overflow-y-auto py-1.5">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">
              No matching commands or routes.
            </div>
          ) : (
            items.map((item, idx) => {
              const prevGroup = idx > 0 ? items[idx - 1]?.group : null;
              const isSelected = idx === activeIndex;
              return (
                <div key={item.id}>
                  {item.group !== prevGroup && (
                    <div className="px-4 pt-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => execute(item)}
                    className={`w-full px-4 py-2 flex items-center justify-between gap-3 text-left text-xs transition-colors ${
                      isSelected ? 'bg-surface text-zinc-50' : 'text-zinc-300 hover:bg-surface/60'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <ActionIcon kind={item.icon} />
                      <span className="truncate font-medium">{item.label}</span>
                    </span>
                    {item.hint && (
                      <span
                        className={`font-mono text-[10px] shrink-0 ${
                          item.tone === 'critical'
                            ? 'text-red-400'
                            : item.tone === 'warning'
                              ? 'text-amber-400'
                              : 'text-zinc-500'
                        }`}
                      >
                        {item.hint}
                      </span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
