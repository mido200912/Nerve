import { useRef, type ChangeEvent } from 'react';
import {
  Activity,
  BarChart3,
  Code2,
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
  const customEditorCommand = useTraceStore((s) => s.customEditorCommand);
  const setView = useTraceStore((s) => s.setView);
  const togglePaused = useTraceStore((s) => s.togglePaused);
  const clearTraces = useTraceStore((s) => s.clearTraces);
  const importTraces = useTraceStore((s) => s.importTraces);
  const setEditor = useTraceStore((s) => s.setEditor);
  const setCustomEditorCommand = useTraceStore((s) => s.setCustomEditorCommand);
  const setConnectModalOpen = useTraceStore((s) => s.setConnectModalOpen);

  const traceCount = traces.length;

  const statusConfig =
    connection === 'open'
      ? { dot: 'bg-emerald-500 animate-ping-soft', label: 'Live', text: 'text-emerald-400' }
      : connection === 'connecting'
        ? { dot: 'bg-amber-500 animate-pulse', label: 'Reconnecting', text: 'text-amber-400' }
        : { dot: 'bg-crimson', label: 'Offline', text: 'text-red-400' };

  const lagColor =
    runtimeHealth.eventLoopLagMs >= 150
      ? 'text-red-300 border-crimson/50 bg-crimson/10'
      : runtimeHealth.eventLoopLagMs >= 50
        ? 'text-amber-300 border-amber-500/40 bg-amber-500/10'
        : 'text-zinc-300 border-line bg-zinc-900/70';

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
    <header className="h-12 shrink-0 border-b border-line bg-charcoal/95 px-4 flex items-center justify-between gap-3 select-none overflow-x-auto">
      {/* Left: Brand + Connection + Runtime Health Pill */}
      <div className="flex items-center gap-2.5 min-w-0 shrink-0">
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
        </div>

        <div
          title="Live Node.js event-loop lag & trace count"
          className={`hidden md:flex items-center gap-1.5 px-2 py-0.5 rounded-full border font-mono text-[10px] ${lagColor}`}
        >
          <Cpu className="w-3 h-3 shrink-0" strokeWidth={1.5} />
          <span>{runtimeHealth.eventLoopLagMs.toFixed(1)}ms lag</span>
          <span className="text-zinc-600">·</span>
          <span>{traceCount} traces</span>
        </div>

        {demoMode && (
          <span className="font-mono text-[10px] tracking-wider uppercase px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-300">
            DEMO
          </span>
        )}
      </div>

      {/* Center: View Switcher */}
      <div className="flex items-center bg-obsidian border border-line rounded-lg p-0.5 shrink-0">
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
        <button
          type="button"
          onClick={() => setView('stats')}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-all duration-150 active:scale-[0.97] ${
            view === 'stats'
              ? 'bg-zinc-800 text-zinc-50 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" strokeWidth={1.5} />
          Route Stats
        </button>
      </div>

      {/* Right: Connect AI/MCP + Export/Import + Pause/Clear + IDE Selector */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setConnectModalOpen(true)}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/15 text-xs font-medium text-emerald-200 transition-all duration-150 active:scale-[0.97]"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              connection === 'open' ? 'bg-emerald-400' : 'bg-zinc-500'
            }`}
          />
          <Sparkles className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.5} />
          <span>Connect AI / MCP</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => void handleImportChange(e)}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="Import traces JSON"
          className="p-1.5 rounded-lg border border-line bg-zinc-900/70 text-zinc-400 hover:text-zinc-50 hover:border-zinc-700 transition-all duration-150 active:scale-[0.97]"
        >
          <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={handleExport}
          disabled={traceCount === 0}
          title="Export traces JSON"
          className="p-1.5 rounded-lg border border-line bg-zinc-900/70 text-zinc-400 hover:text-zinc-50 hover:border-zinc-700 transition-all duration-150 active:scale-[0.97] disabled:opacity-40"
        >
          <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>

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
          <span className="hidden lg:inline">Clear</span>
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

          {editor === 'custom' && (
            <input
              type="text"
              aria-label="Custom editor command template"
              value={customEditorCommand}
              onChange={(e) => setCustomEditorCommand(e.target.value)}
              placeholder="cmd --goto {file}:{line}:{col}"
              className="w-44 bg-obsidian border border-line rounded-lg px-2 py-1 font-mono text-[11px] text-zinc-200 focus:outline-none focus:border-zinc-500"
            />
          )}
        </div>
      </div>
    </header>
  );
}
