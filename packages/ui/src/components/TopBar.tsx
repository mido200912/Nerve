import { useRef, type ChangeEvent } from 'react';
import {
  Activity,
  BarChart3,
  Code2,
  Command,
  Cpu,
  Download,
  Flame,
  Pause,
  Play,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Trace } from '@nerve-xray/shared';
import { useTraceStore } from '../store/useTraceStore';
import { EDITORS, type EditorId } from '../utils/ideLink';
import { Logo } from './Logo';

export function TopBar() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const connection = useTraceStore((s) => s.connection);
  const traces = useTraceStore((s) => s.traces);
  const demoMode = useTraceStore((s) => s.demoEndpoints.length > 0);
  const runtimeHealth = useTraceStore((s) => s.runtimeHealth);
  const view = useTraceStore((s) => s.view);
  const paused = useTraceStore((s) => s.paused);
  const pendingCount = useTraceStore((s) => s.pending.length);
  const editor = useTraceStore((s) => s.editor);
  const setView = useTraceStore((s) => s.setView);
  const togglePaused = useTraceStore((s) => s.togglePaused);
  const clearTraces = useTraceStore((s) => s.clearTraces);
  const importTraces = useTraceStore((s) => s.importTraces);
  const setEditor = useTraceStore((s) => s.setEditor);
  const setConnectModalOpen = useTraceStore((s) => s.setConnectModalOpen);
  const setCommandPaletteOpen = useTraceStore((s) => s.setCommandPaletteOpen);

  const traceCount = traces.length;

  const statusConfig =
    connection === 'open'
      ? { dot: 'bg-emerald-500 animate-ping-soft', label: 'Live', text: 'text-emerald-400' }
      : connection === 'connecting'
        ? { dot: 'bg-amber-500 animate-pulse', label: 'Syncing', text: 'text-amber-400' }
        : { dot: 'bg-crimson', label: 'Offline', text: 'text-red-400' };

  const lagColor =
    runtimeHealth.eventLoopLagMs >= 150
      ? 'text-red-300 border-crimson/50 bg-crimson/10'
      : runtimeHealth.eventLoopLagMs >= 50
        ? 'text-amber-300 border-amber-500/40 bg-amber-500/10'
        : 'text-zinc-400 border-line bg-obsidian/70';

  const handleExport = () => {
    if (traces.length === 0) return;
    const blob = new Blob([JSON.stringify(traces, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nerve-traces-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const list = Array.isArray(parsed)
        ? (parsed as Trace[])
        : parsed && typeof parsed === 'object'
          ? [parsed as Trace]
          : [];
      importTraces(list);
    } catch {
      // Ignore malformed trace JSON files.
    }
  };

  return (
    <header className="h-12 shrink-0 border-b border-line bg-charcoal/95 panel-rim px-3.5 flex items-center justify-between gap-3 select-none">
      {/* Left: Brand + Connection + Compact Hardware Telemetry */}
      <div className="flex items-center gap-2.5 min-w-0 shrink-0">
        <div className="flex items-center gap-2">
          <Logo />
          <span className="font-semibold tracking-tight text-sm text-zinc-50">
            Nerve
          </span>
        </div>

        <div className="h-4 w-px bg-line" />

        <div className="flex items-center gap-1.5 text-xs">
          <span className={`w-1.5 h-1.5 rounded-full ${statusConfig.dot}`} />
          <span className={`font-medium ${statusConfig.text}`}>{statusConfig.label}</span>
        </div>

        <div
          title="Live Node.js event-loop lag, heap usage, and buffered traces"
          className={`hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-mono text-[10px] ${lagColor}`}
        >
          <Cpu className="w-3 h-3 shrink-0" strokeWidth={1.5} />
          <span>{runtimeHealth.eventLoopLagMs.toFixed(1)}ms lag</span>
          {runtimeHealth.heapUsedMb > 0 && (
            <>
              <span className="text-zinc-600">/</span>
              <span>{Math.round(runtimeHealth.heapUsedMb)}MB</span>
            </>
          )}
          <span className="text-zinc-600">/</span>
          <span>{traceCount} traces</span>
        </div>

        {demoMode && (
          <span className="hidden sm:inline-flex font-mono text-[10px] tracking-wider uppercase px-1.5 py-0.5 rounded bg-surface border border-line text-zinc-400">
            Demo
          </span>
        )}
      </div>

      {/* Center: Elevated Segmented Switcher */}
      <nav
        aria-label="Dashboard views"
        className="flex items-center bg-obsidian border border-line rounded-lg p-0.5 shrink-0 panel-rim"
      >
        <button
          type="button"
          onClick={() => setView('circuit')}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors duration-150 active:scale-[0.98] ${
            view === 'circuit'
              ? 'bg-surface text-zinc-50 panel-rim'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Activity className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Circuit</span>
          <kbd className="hidden md:inline font-mono text-[9px] text-zinc-500">C</kbd>
        </button>
        <button
          type="button"
          onClick={() => setView('waterfall')}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors duration-150 active:scale-[0.98] ${
            view === 'waterfall'
              ? 'bg-surface text-zinc-50 panel-rim'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Flame className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Waterfall</span>
          <kbd className="hidden md:inline font-mono text-[9px] text-zinc-500">W</kbd>
        </button>
        <button
          type="button"
          onClick={() => setView('stats')}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors duration-150 active:scale-[0.98] ${
            view === 'stats'
              ? 'bg-surface text-zinc-50 panel-rim'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>APIs</span>
          <kbd className="hidden md:inline font-mono text-[9px] text-zinc-500">A</kbd>
        </button>
      </nav>

      {/* Right: Command Palette + AI/MCP + Stream Controls + IDE */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          title="Open Command Palette (Ctrl/Cmd+K)"
          className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-line bg-obsidian/80 hover:border-zinc-600 text-[11px] font-mono text-zinc-400 hover:text-zinc-200 transition-colors"
        >
          <Command className="w-3 h-3" strokeWidth={1.5} />
          <span>K</span>
        </button>

        <button
          type="button"
          onClick={() => setConnectModalOpen(true)}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/15 text-xs font-medium text-emerald-200 transition-colors duration-150 active:scale-[0.97]"
        >
          <Sparkles className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.5} />
          <span className="hidden md:inline">AI / MCP</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => void handleImportChange(e)}
        />

        <div className="hidden sm:flex items-center rounded-lg border border-line bg-obsidian/70 overflow-hidden divide-x divide-line">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Import traces JSON"
            className="p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-surface transition-colors"
          >
            <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={traceCount === 0}
            title="Export traces JSON"
            className="p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-surface transition-colors disabled:opacity-35"
          >
            <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={() => void clearTraces()}
            disabled={traceCount === 0}
            title="Clear trace buffer"
            className="p-1.5 text-zinc-400 hover:text-red-300 hover:bg-surface transition-colors disabled:opacity-35"
          >
            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>

        <button
          type="button"
          onClick={togglePaused}
          title={paused ? 'Resume live stream (Space)' : 'Pause live stream (Space)'}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors duration-150 active:scale-[0.97] ${
            paused
              ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
              : 'border-line bg-obsidian/70 text-zinc-300 hover:text-zinc-50 hover:border-zinc-700'
          }`}
        >
          {paused ? (
            <>
              <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Resume{pendingCount > 0 ? ` (${pendingCount})` : ''}</span>
            </>
          ) : (
            <>
              <Pause className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span className="hidden lg:inline">Pause</span>
            </>
          )}
        </button>

        <div className="hidden md:flex items-center gap-1 pl-1.5 border-l border-line">
          <Code2 className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.5} />
          <select
            aria-label="Target IDE"
            value={editor}
            onChange={(e) => setEditor(e.target.value as EditorId)}
            className="bg-obsidian border border-line rounded-lg px-2 py-1 text-xs text-zinc-200 focus:outline-none focus:border-zinc-500"
          >
            {EDITORS.map((ed) => (
              <option key={ed.id} value={ed.id}>
                {ed.label}
              </option>
            ))}
          </select>
        </div>
      </div>
    </header>
  );
}
