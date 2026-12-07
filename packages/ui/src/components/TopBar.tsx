import { Activity, Code2, Flame, Pause, Play, Trash2 } from 'lucide-react';
import { useTraceStore } from '../store/useTraceStore';
import { EDITORS, type EditorId } from '../utils/ideLink';
import { Logo } from './Logo';

export function TopBar() {
  const connection = useTraceStore((s) => s.connection);
  const traceCount = useTraceStore((s) => s.traces.length);
  const demoMode = useTraceStore((s) => s.demoEndpoints.length > 0);
  const view = useTraceStore((s) => s.view);
  const paused = useTraceStore((s) => s.paused);
  const pendingCount = useTraceStore((s) => s.pending.length);
  const editor = useTraceStore((s) => s.editor);
  const setView = useTraceStore((s) => s.setView);
  const togglePaused = useTraceStore((s) => s.togglePaused);
  const clearTraces = useTraceStore((s) => s.clearTraces);
  const setEditor = useTraceStore((s) => s.setEditor);

  const statusConfig =
    connection === 'open'
      ? { dot: 'bg-emerald-500 animate-ping-soft', label: 'Live', text: 'text-emerald-400' }
      : connection === 'connecting'
        ? { dot: 'bg-amber-500 animate-pulse', label: 'Reconnecting', text: 'text-amber-400' }
        : { dot: 'bg-crimson', label: 'Offline', text: 'text-red-400' };

  return (
    <header className="h-12 shrink-0 border-b border-line bg-charcoal/95 px-4 flex items-center justify-between gap-4 select-none">
      {/* Left: Brand + Connection */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2">
          <Logo />
          <span className="font-semibold tracking-tight text-sm text-zinc-50">
            Nerve
          </span>
          <span className="font-mono text-[11px] text-zinc-500 bg-zinc-900 border border-line rounded px-1.5 py-0.5">
            x-ray
          </span>
        </div>

        <div className="h-4 w-px bg-line" />

        <div className="flex items-center gap-2 text-xs">
          <span className={`w-2 h-2 rounded-full ${statusConfig.dot}`} />
          <span className={`font-medium ${statusConfig.text}`}>{statusConfig.label}</span>
          <span className="font-mono text-[11px] text-zinc-500">
            {traceCount} {traceCount === 1 ? 'trace' : 'traces'}
          </span>
        </div>

        {demoMode && (
          <span className="font-mono text-[10px] tracking-wider uppercase px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-300">
            DEMO
          </span>
        )}
      </div>

      {/* Center: View Switcher */}
      <div className="flex items-center bg-obsidian border border-line rounded-lg p-0.5">
        <button
          type="button"
          onClick={() => setView('circuit')}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-all duration-150 active:scale-[0.97] ${
            view === 'circuit'
              ? 'bg-zinc-800 text-zinc-50 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Activity className="w-3.5 h-3.5" strokeWidth={1.5} />
          Circuit X-Ray
        </button>
        <button
          type="button"
          onClick={() => setView('waterfall')}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-all duration-150 active:scale-[0.97] ${
            view === 'waterfall'
              ? 'bg-zinc-800 text-zinc-50 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Flame className="w-3.5 h-3.5" strokeWidth={1.5} />
          Waterfall Timeline
        </button>
      </div>

      {/* Right: Controls + Editor selector */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={togglePaused}
          title={paused ? 'Resume live stream' : 'Pause live stream'}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-all duration-150 active:scale-[0.97] ${
            paused
              ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
              : 'border-line bg-zinc-900/70 text-zinc-300 hover:text-zinc-50 hover:border-zinc-700'
          }`}
        >
          {paused ? (
            <>
              <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Resume{pendingCount > 0 ? ` (${pendingCount} new)` : ''}</span>
            </>
          ) : (
            <>
              <Pause className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Pause</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => void clearTraces()}
          title="Clear trace buffer"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-line bg-zinc-900/70 text-xs font-medium text-zinc-400 hover:text-zinc-50 hover:border-zinc-700 transition-all duration-150 active:scale-[0.97]"
        >
          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span className="hidden sm:inline">Clear</span>
        </button>

        <div className="flex items-center gap-1.5 pl-2 border-l border-line">
          <Code2 className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.5} />
          <select
            aria-label="Target IDE"
            value={editor}
            onChange={(e) => setEditor(e.target.value as EditorId)}
            className="bg-zinc-900 border border-line rounded-lg px-2 py-1 text-xs text-zinc-200 focus:outline-none focus:border-zinc-500"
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
