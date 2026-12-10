import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Cpu, HardDrive } from 'lucide-react';
import { useReplay } from '../context/ReplayContext';
import type { CircuitFlowNode } from '../utils/graphBuilder';
import { formatMs } from '../utils/format';
import { KindIcon } from './KindIcon';

const KIND_RAIL: Record<string, string> = {
  db: 'bg-sky-400/75',
  'http-out': 'bg-indigo-400/75',
  llm: 'bg-violet-400/85',
  error: 'bg-crimson',
  middleware: 'bg-zinc-500',
  function: 'bg-zinc-400/60',
  cache: 'bg-teal-400/75',
  'http-in': 'bg-emerald-400/80',
  client: 'bg-emerald-400/80',
  response: 'bg-emerald-400/80',
};

export function CircuitNode({ data, selected }: NodeProps<CircuitFlowNode>) {
  const replay = useReplay();
  const delayMs = Math.max(0, Math.min(4500, Math.round(data.startTime * replay.scale)));

  const borderGlow =
    data.tone === 'critical'
      ? 'border-crimson/70 shadow-crimson'
      : data.tone === 'warning'
        ? 'border-amber-500/60 shadow-amber'
        : 'border-line hover:border-zinc-600';

  const selectedRing = selected ? 'ring-2 ring-zinc-200/80 border-zinc-400' : '';

  const iconColors =
    data.tone === 'critical'
      ? 'bg-crimson/15 text-red-400 border-crimson/40'
      : data.tone === 'warning'
        ? 'bg-amber-500/15 text-amber-400 border-amber-500/40'
        : data.role === 'client' || data.role === 'response'
          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
          : 'bg-obsidian text-zinc-300 border-line';

  const durColors =
    data.tone === 'critical'
      ? 'text-red-300 bg-crimson/15 border-crimson/40'
      : data.tone === 'warning'
        ? 'text-amber-300 bg-amber-500/10 border-amber-500/30'
        : 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25';

  const barColors =
    data.tone === 'critical'
      ? 'bg-crimson'
      : data.tone === 'warning'
        ? 'bg-amber-500'
        : 'bg-emerald-500/85';

  const railColor = KIND_RAIL[data.kind] ?? 'bg-zinc-600';

  return (
    <div
      key={replay.token}
      style={{ animationDelay: `${delayMs}ms` }}
      className={`relative w-[236px] h-[96px] rounded-xl bg-surface/95 panel-rim backdrop-blur-md border px-3 py-2.5 flex flex-col justify-between transition-colors duration-150 cursor-pointer animate-ignite overflow-hidden ${borderGlow} ${selectedRing}`}
    >
      <span
        className={`absolute left-0 top-2.5 bottom-2.5 w-[2px] rounded-r ${railColor}`}
      />
      <Handle
        type="target"
        position={Position.Left}
        className="!opacity-0 !w-2 !h-2 !border-0 !bg-transparent"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="!opacity-0 !w-2 !h-2 !border-0 !bg-transparent"
      />

      {/* Top row: Icon + Title + Duration */}
      <div className="flex items-start justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 ${iconColors}`}
          >
            {data.badges.some((b) => b.label === 'LOOP LAG') ? (
              <Cpu className="w-3.5 h-3.5" strokeWidth={1.5} />
            ) : data.badges.some((b) => b.label === 'MEM SPIKE') ? (
              <HardDrive className="w-3.5 h-3.5" strokeWidth={1.5} />
            ) : (
              <KindIcon kind={data.kind} className="w-3.5 h-3.5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="font-mono text-[11px] font-medium text-zinc-100 truncate">
              {data.title}
            </div>
            {data.subtitle && (
              <div className="font-mono text-[10px] text-zinc-500 truncate">
                {data.subtitle}
              </div>
            )}
          </div>
        </div>

        {data.durationMs !== null ? (
          <span
            className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${durColors}`}
          >
            {formatMs(data.durationMs)}
          </span>
        ) : (
          <span className="font-mono text-[10px] text-zinc-500 px-1.5 py-0.5 rounded border border-line bg-obsidian shrink-0">
            IN
          </span>
        )}
      </div>

      {/* Bottom row: Anomaly badges + % progress bar */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-1 min-h-[18px]">
          <div className="flex items-center gap-1 overflow-hidden">
            {data.badges.slice(0, 2).map((b, i) => (
              <span
                key={`${b.label}-${i}`}
                className={`font-mono text-[9px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded border shrink-0 ${
                  b.tone === 'critical'
                    ? 'bg-crimson/20 text-red-300 border-crimson/50 animate-pulse'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                }`}
              >
                {b.label}
              </span>
            ))}
          </div>
          {data.durationMs !== null && data.role !== 'response' && (
            <span className="font-mono text-[10px] text-zinc-500 shrink-0">
              {data.percent}%
            </span>
          )}
        </div>

        <div className="h-[2px] w-full rounded-full bg-zinc-800/80 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${barColors}`}
            style={{ width: `${Math.max(data.role === 'client' ? 100 : 4, data.percent)}%` }}
          />
        </div>
      </div>
    </div>
  );
}
