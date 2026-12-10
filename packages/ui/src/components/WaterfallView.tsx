import { useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { Anomaly, Span, SpanKind, Trace } from '@nerve-xray/shared';
import { useTraceStore } from '../store/useTraceStore';
import { formatMs } from '../utils/format';
import { anomalyBadge, anomalyTone, spanTone } from '../utils/tone';
import { KindIcon } from './KindIcon';

interface FlatRow {
  span: Span;
  depth: number;
}

type KindFilter = 'all' | 'db' | 'http' | 'llm' | 'fn' | 'error';

function matchesKindFilter(span: Span, filter: KindFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'db':
      return span.kind === 'db' || span.kind === 'cache';
    case 'http':
      return span.kind === 'http-out' || span.kind === 'http-in';
    case 'llm':
      return span.kind === 'llm';
    case 'fn':
      return span.kind === 'function' || span.kind === 'middleware';
    case 'error':
      return span.kind === 'error' || span.status === 'error';
  }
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
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [hoverPct, setHoverPct] = useState<number | null>(null);
  const rowsRef = useRef<HTMLDivElement | null>(null);

  const rows = useMemo(
    () => (trace ? buildDfsRows(trace.spans) : []),
    [trace],
  );

  const filteredRows = useMemo(
    () => rows.filter((r) => matchesKindFilter(r.span, kindFilter)),
    [rows, kindFilter],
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

  const kindCounts = useMemo(() => {
    const c: Record<KindFilter, number> = {
      all: rows.length,
      db: 0,
      http: 0,
      llm: 0,
      fn: 0,
      error: 0,
    };
    for (const { span } of rows) {
      if (span.kind === 'db' || span.kind === 'cache') c.db += 1;
      if (span.kind === 'http-out' || span.kind === 'http-in') c.http += 1;
      if (span.kind === 'llm') c.llm += 1;
      if (span.kind === 'function' || span.kind === 'middleware') c.fn += 1;
      if (span.kind === 'error' || span.status === 'error') c.error += 1;
    }
    return c;
  }, [rows]);

  if (!trace) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-obsidian text-xs text-zinc-500">
        Select or trigger a trace to inspect its waterfall timeline.
      </div>
    );
  }

  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const scale = Math.min(3000, Math.max(800, totalMs * 2)) / totalMs;

  const filterButtons: Array<{ id: KindFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'db', label: 'DB' },
    { id: 'http', label: 'HTTP' },
    ...(kindCounts.llm > 0 ? [{ id: 'llm' as const, label: 'LLM' }] : []),
    { id: 'fn', label: 'Fn' },
    ...(kindCounts.error > 0 ? [{ id: 'error' as const, label: 'Err' }] : []),
  ];

  const handleTimelineMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const timelineLeft = rect.left + 320;
    const timelineWidth = Math.max(1, rect.width - 320);
    const rel = e.clientX - timelineLeft;
    if (rel < 0 || rel > timelineWidth) {
      setHoverPct(null);
      return;
    }
    setHoverPct(Math.max(0, Math.min(100, (rel / timelineWidth) * 100)));
  };

  return (
    <div className="w-full h-full bg-obsidian flex flex-col overflow-hidden">
      {/* Kind filter strip */}
      <div className="border-b border-line bg-charcoal/95 panel-rim px-4 py-2 flex items-center justify-between gap-3 flex-wrap shrink-0">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-semibold text-zinc-100">
            {trace.method} {trace.route}
          </span>
          <span className="font-mono text-[11px] text-zinc-400">
            {formatMs(trace.durationMs)}
          </span>
          <span className="font-mono text-[10px] text-zinc-500">
            · {filteredRows.length}/{trace.spans.length} spans
          </span>
        </div>

        <div className="flex items-center gap-1 bg-obsidian border border-line rounded-lg p-0.5">
          {filterButtons.map((btn) => {
            const active = kindFilter === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setKindFilter(btn.id)}
                className={`px-2 py-0.5 rounded-md font-mono text-[10px] transition-colors ${
                  active
                    ? 'bg-surface text-zinc-100 panel-rim'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                {btn.label} ({kindCounts[btn.id]})
              </button>
            );
          })}
        </div>
      </div>

      {/* Timeline ruler header */}
      <div className="border-b border-line bg-charcoal/70 flex items-center shrink-0">
        <div className="w-[320px] shrink-0 px-4 py-2 border-r border-line text-[11px] font-mono uppercase tracking-wider text-zinc-500 flex items-center justify-between">
          <span>Span Operation</span>
          <span>Duration</span>
        </div>
        <div className="flex-1 relative h-8 px-3">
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
          {hoverPct !== null && (
            <div
              className="absolute top-1 z-10 pointer-events-none px-1.5 py-0.5 rounded bg-surface border border-line font-mono text-[10px] text-zinc-100 -translate-x-1/2"
              style={{ left: `${hoverPct}%` }}
            >
              +{formatMs((hoverPct / 100) * totalMs)}
            </div>
          )}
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
                    className={`absolute top-0 h-6 rounded border px-2 flex items-center gap-1.5 font-mono text-[10px] truncate transition-colors hover:brightness-110 ${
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

      {/* Span rows with hover crosshair */}
      <div
        ref={rowsRef}
        onMouseMove={handleTimelineMouseMove}
        onMouseLeave={() => setHoverPct(null)}
        className="flex-1 overflow-y-auto divide-y divide-line/50 relative"
      >
        {hoverPct !== null && (
          <div
            className="pointer-events-none absolute top-0 bottom-0 left-[320px] right-0 z-10"
          >
            <div
              className="absolute top-0 bottom-0 w-px bg-zinc-400/40"
              style={{ left: `${hoverPct}%` }}
            />
          </div>
        )}

        {filteredRows.map(({ span, depth }) => {
          const tone = spanTone(span, trace.anomalies);
          const isRoot = span.parentId === null;
          const isSelected = selection?.type === 'span' && selection.id === span.id;
          const spanAnomalies = affectedAnomalyMap.get(span.id) ?? [];

          const leftPct = Math.max(0, Math.min(99.6, (span.startTime / totalMs) * 100));
          const widthPct = Math.max(
            0.5,
            Math.min(100 - leftPct, (span.durationMs / totalMs) * 100),
          );

          const barClass = isRoot
            ? 'bg-zinc-600'
            : tone === 'critical'
              ? 'bg-crimson shadow-crimson'
              : tone === 'warning'
                ? 'bg-amber-500'
                : span.kind === ('llm' as SpanKind)
                  ? 'bg-violet-400/85'
                  : 'bg-emerald-500/85';

          return (
            <button
              key={`${span.id}-${replayToken}`}
              type="button"
              onClick={() => setSelection({ type: 'span', id: span.id })}
              className={`w-full text-left flex items-center hover:bg-surface/60 transition-colors ${
                isSelected ? 'bg-surface' : ''
              }`}
            >
              <div
                className="w-[320px] shrink-0 py-2 pr-3 border-r border-line flex items-center gap-2 relative min-w-0"
                style={{ paddingLeft: `${12 + Math.min(depth, 6) * 14}px` }}
              >
                {depth > 0 && (
                  <span
                    className="absolute top-0 bottom-0 w-px bg-line/70"
                    style={{ left: `${6 + Math.min(depth, 6) * 14}px` }}
                  />
                )}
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
                {ticks.slice(1, 4).map((t) => (
                  <span
                    key={t}
                    className="absolute top-0 bottom-0 w-px bg-grid pointer-events-none"
                    style={{ left: `${t * 100}%` }}
                  />
                ))}

                <div className="relative w-full h-3.5 flex items-center">
                  <div
                    className={`h-3.5 rounded-sm animate-bar-grow origin-left ${barClass}`}
                    style={{
                      marginLeft: `${leftPct}%`,
                      width: `${widthPct}%`,
                      animationDelay: `${Math.round(span.startTime * scale)}ms`,
                    }}
                  />
                  {leftPct + widthPct < 88 && (
                    <span className="ml-1.5 font-mono text-[9px] text-zinc-500 shrink-0">
                      {formatMs(span.durationMs)}
                    </span>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
