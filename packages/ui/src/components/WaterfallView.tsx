import { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { Anomaly, Span, Trace } from '@nerve-xray/shared';
import { useTraceStore } from '../store/useTraceStore';
import { formatMs } from '../utils/format';
import { anomalyBadge, anomalyTone, spanTone } from '../utils/tone';
import { KindIcon } from './KindIcon';

interface FlatRow {
  span: Span;
  depth: number;
}

function buildDfsRows(spans: Span[]): FlatRow[] {
  const byId = new Map<string, Span>();
  for (const s of spans) byId.set(s.id, s);

  const children = new Map<string, Span[]>();
  const roots: Span[] = [];

  const sorted = [...spans].sort(
    (a, b) => a.startTime - b.startTime || a.endTime - b.endTime,
  );

  for (const s of sorted) {
    if (!s.parentId || !byId.has(s.parentId)) {
      roots.push(s);
    } else {
      const list = children.get(s.parentId);
      if (list) list.push(s);
      else children.set(s.parentId, [s]);
    }
  }

  const out: FlatRow[] = [];
  const visit = (span: Span, depth: number) => {
    out.push({ span, depth });
    const kids = children.get(span.id) ?? [];
    for (const k of kids) {
      visit(k, depth + 1);
    }
  };

  for (const r of roots) {
    visit(r, 0);
  }
  return out;
}

export function WaterfallView({ trace }: { trace: Trace | null }) {
  const selection = useTraceStore((s) => s.selection);
  const replayToken = useTraceStore((s) => s.replayToken);
  const setSelection = useTraceStore((s) => s.setSelection);

  const rows = useMemo(
    () => (trace ? buildDfsRows(trace.spans) : []),
    [trace],
  );

  const totalMs = useMemo(() => {
    if (!trace) return 1;
    return Math.max(
      trace.durationMs,
      ...trace.spans.map((s) => s.endTime),
      1,
    );
  }, [trace]);

  const affectedAnomalyMap = useMemo(() => {
    const map = new Map<string, Anomaly[]>();
    if (!trace) return map;
    for (const a of trace.anomalies) {
      for (const sid of a.affectedSpanIds) {
        const list = map.get(sid);
        if (list) list.push(a);
        else map.set(sid, [a]);
      }
    }
    return map;
  }, [trace]);

  if (!trace) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-obsidian text-xs text-zinc-500">
        Select or trigger a trace to inspect its waterfall timeline.
      </div>
    );
  }

  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const scale = Math.min(3000, Math.max(800, totalMs * 2)) / totalMs;

  return (
    <div className="w-full h-full bg-obsidian flex flex-col overflow-hidden">
      {/* Timeline header */}
      <div className="border-b border-line bg-charcoal/80 flex items-center shrink-0">
        <div className="w-[320px] shrink-0 px-4 py-2.5 border-r border-line text-xs font-medium text-zinc-400 flex items-center justify-between">
          <span>Span Operation</span>
          <span className="font-mono text-[11px] text-zinc-500">
            {trace.spans.length} spans
          </span>
        </div>
        <div className="flex-1 relative h-9 px-3">
          {ticks.map((t) => (
            <div
              key={t}
              className="absolute top-0 bottom-0 flex items-center"
              style={{
                left: `${t * 100}%`,
                transform: t === 1 ? 'translateX(-100%)' : t === 0 ? 'none' : 'translateX(-50%)',
              }}
            >
              <span className="font-mono text-[10px] text-zinc-500 px-1.5">
                {formatMs(totalMs * t)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Anomaly Callout Lane */}
      {trace.anomalies.length > 0 && (
        <div className="border-b border-line bg-charcoal/40 flex items-stretch shrink-0">
          <div className="w-[320px] shrink-0 px-4 py-2 border-r border-line flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" strokeWidth={1.5} />
            <span>Anomalies ({trace.anomalies.length})</span>
          </div>
          <div className="flex-1 relative py-1.5 px-3 min-h-[34px] flex flex-col gap-1">
            {trace.anomalies.map((a) => {
              const spans = a.affectedSpanIds
                .map((id) => trace.spans.find((s) => s.id === id))
                .filter((s): s is Span => Boolean(s));
              const minStart = spans.length > 0 ? Math.min(...spans.map((s) => s.startTime)) : 0;
              const maxEnd = spans.length > 0 ? Math.max(...spans.map((s) => s.endTime)) : totalMs;
              const leftPct = Math.max(0, (minStart / totalMs) * 100);
              const widthPct = Math.max(2, ((maxEnd - minStart) / totalMs) * 100);
              const tone = anomalyTone(a);

              return (
                <div key={a.id} className="relative h-6 w-full">
                  <button
                    type="button"
                    onClick={() => setSelection({ type: 'anomaly', id: a.id })}
                    style={{
                      left: `${leftPct}%`,
                      width: `${Math.min(100 - leftPct, widthPct)}%`,
                    }}
                    className={`absolute top-0 h-6 rounded border px-2 flex items-center gap-1.5 font-mono text-[10px] truncate transition-all duration-150 hover:brightness-110 ${
                      tone === 'critical'
                        ? 'bg-crimson/20 border-crimson/60 text-red-200'
                        : 'bg-amber-500/15 border-amber-500/50 text-amber-200'
                    }`}
                  >
                    <span className="font-semibold shrink-0">{anomalyBadge(a, trace)}</span>
                    {a.estimatedSavingsMs > 0 && (
                      <span className="text-zinc-300 shrink-0">
                        · save {formatMs(a.estimatedSavingsMs)}
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Span rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-line/50">
        {rows.map(({ span, depth }) => {
          const tone = spanTone(span, trace.anomalies);
          const isRoot = span.parentId === null;
          const isSelected = selection?.type === 'span' && selection.id === span.id;
          const spanAnomalies = affectedAnomalyMap.get(span.id) ?? [];

          const leftPct = Math.max(0, Math.min(99.6, (span.startTime / totalMs) * 100));
          const widthPct = Math.max(0.4, Math.min(100 - leftPct, (span.durationMs / totalMs) * 100));

          const barClass = isRoot
            ? 'bg-zinc-700'
            : tone === 'critical'
              ? 'bg-crimson shadow-crimson'
              : tone === 'warning'
                ? 'bg-amber-500'
                : 'bg-emerald-500/80';

          return (
            <button
              key={`${span.id}-${replayToken}`}
              type="button"
              onClick={() => setSelection({ type: 'span', id: span.id })}
              className={`w-full text-left flex items-center hover:bg-zinc-900/70 transition-colors ${
                isSelected ? 'bg-zinc-900' : ''
              }`}
            >
              <div
                className="w-[320px] shrink-0 py-2 pr-3 border-r border-line flex items-center gap-2 relative min-w-0"
                style={{ paddingLeft: `${12 + Math.min(depth, 6) * 14}px` }}
              >
                {spanAnomalies.length > 0 && (
                  <span
                    className={`absolute left-0 top-1 bottom-1 w-0.5 ${
                      spanAnomalies.some((a) => anomalyTone(a) === 'critical')
                        ? 'bg-crimson'
                        : 'bg-amber-500'
                    }`}
                  />
                )}
                <KindIcon kind={span.kind} className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span className="font-mono text-xs text-zinc-200 truncate flex-1">
                  {span.name}
                </span>
                <span className="font-mono text-[10px] text-zinc-500 shrink-0">
                  {formatMs(span.durationMs)}
                </span>
              </div>

              <div className="flex-1 relative h-8 px-3 flex items-center">
                {/* Gridlines */}
                {ticks.slice(1, 4).map((t) => (
                  <span
                    key={t}
                    className="absolute top-0 bottom-0 w-px bg-grid pointer-events-none"
                    style={{ left: `${t * 100}%` }}
                  />
                ))}

                <div
                  className="relative w-full h-3.5 flex items-center"
                >
                  <div
                    className={`h-3.5 rounded-sm transition-transform duration-300 origin-left ${barClass}`}
                    style={{
                      marginLeft: `${leftPct}%`,
                      width: `${widthPct}%`,
                      transitionDelay: `${Math.round(span.startTime * scale)}ms`,
                    }}
                  />
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
