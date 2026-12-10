import { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  BarChart3,
  Gauge,
  Loader2,
  RotateCcw,
  Search,
} from 'lucide-react';
import type { AnomalyType, Trace } from '@nerve-xray/shared';
import { useTraceStore } from '../store/useTraceStore';
import { formatMs } from '../utils/format';
import { anomalyTone, traceTone } from '../utils/tone';

type SortKey = 'p95' | 'anomalies' | 'errors' | 'count' | 'avgDb';
type RouteFilter = 'all' | 'anomalies' | 'slow' | 'errors';

interface RouteRow {
  method: string;
  route: string;
  count: number;
  errorCount: number;
  errorRatePct: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  avgDbQueries: number;
  avgPayloadKb: number;
  anomalyCount: number;
  topAnomalyTypes: AnomalyType[];
  latestTraceId: string;
  latestReplayable: boolean;
  recentDurations: number[];
  latestTone: 'ok' | 'warning' | 'critical';
}

const METHOD_STYLE: Record<string, string> = {
  GET: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25',
  POST: 'text-sky-400 bg-sky-500/10 border-sky-500/25',
  PUT: 'text-amber-400 bg-amber-500/10 border-amber-500/25',
  PATCH: 'text-amber-400 bg-amber-500/10 border-amber-500/25',
  DELETE: 'text-red-400 bg-red-500/10 border-red-500/25',
};

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(p * sorted.length) - 1),
  );
  return sorted[idx]!;
}

function EndpointSparkline({
  durations,
  tone,
}: {
  durations: number[];
  tone: 'ok' | 'warning' | 'critical';
}) {
  if (durations.length < 2) {
    return (
      <div className="w-16 h-5 flex items-center">
        <span className="w-full h-px bg-line" />
      </div>
    );
  }
  const w = 64;
  const h = 20;
  const pad = 2.5;
  const max = Math.max(...durations, 1);
  const pts = durations.map((v, idx) => {
    const x = (idx / Math.max(1, durations.length - 1)) * w;
    const y = h - pad - Math.min(1, v / max) * (h - pad * 2);
    return { x, y };
  });
  const polyline = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1]!;
  const stroke =
    tone === 'critical' ? '#C41E3A' : tone === 'warning' ? '#F59E0B' : '#10B981';

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-16 h-5 overflow-visible" aria-hidden="true">
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.4"
        strokeOpacity="0.85"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={polyline}
      />
      <circle cx={last.x} cy={last.y} r="2" fill={stroke} />
    </svg>
  );
}

export function RouteStatsView() {
  const traces = useTraceStore((s) => s.traces);
  const replayTrace = useTraceStore((s) => s.replayTrace);
  const replayingTraceId = useTraceStore((s) => s.replayingTraceId);
  const runStressReplay = useTraceStore((s) => s.runStressReplay);
  const stressRunningTraceId = useTraceStore((s) => s.stressRunningTraceId);
  const setSearch = useTraceStore((s) => s.setSearch);
  const setView = useTraceStore((s) => s.setView);
  const selectTrace = useTraceStore((s) => s.selectTrace);

  const [sortBy, setSortBy] = useState<SortKey>('p95');
  const [routeFilter, setRouteFilter] = useState<RouteFilter>('all');
  const [routeQuery, setRouteQuery] = useState('');

  const summary = useMemo(() => {
    const total = traces.length;
    const durations = traces.map((t) => t.durationMs).sort((a, b) => a - b);
    const errors = traces.filter((t) => t.statusCode >= 500 || t.status === 'error').length;
    const anomalies = traces.reduce((acc, t) => acc + t.anomalies.length, 0);
    const totalDb = traces.reduce(
      (acc, t) => acc + t.spans.filter((s) => s.kind === 'db').length,
      0,
    );
    const totalLlmCost = traces.reduce((acc, t) => acc + (t.llmCostUsd ?? 0), 0);
    const totalLlmTokens = traces.reduce((acc, t) => acc + (t.llmTokens ?? 0), 0);
    return {
      total,
      overallP50: percentile(durations, 0.5),
      overallP95: percentile(durations, 0.95),
      overallP99: percentile(durations, 0.99),
      errorRatePct: total > 0 ? Math.round((errors / total) * 1000) / 10 : 0,
      avgDb: total > 0 ? Math.round((totalDb / total) * 10) / 10 : 0,
      anomalies,
      totalLlmCost,
      totalLlmTokens,
    };
  }, [traces]);

  const rows = useMemo(() => {
    const groups = new Map<string, Trace[]>();
    for (const t of traces) {
      const key = `${t.method.toUpperCase()} ${t.route}`;
      const list = groups.get(key);
      if (list) list.push(t);
      else groups.set(key, [t]);
    }

    const out: RouteRow[] = [];
    for (const group of groups.values()) {
      const chronological = [...group].sort((a, b) => a.startedAt - b.startedAt);
      const latest = chronological[chronological.length - 1]!;
      const durations = group.map((t) => t.durationMs).sort((a, b) => a - b);
      const errorCount = group.filter(
        (t) => t.statusCode >= 500 || t.status === 'error',
      ).length;
      const totalDb = group.reduce(
        (acc, t) => acc + t.spans.filter((s) => s.kind === 'db').length,
        0,
      );
      const totalBytes = group.reduce((acc, t) => acc + (t.responseBytes ?? 0), 0);
      const counts = new Map<AnomalyType, number>();
      let anomalyCount = 0;
      let hasCrit = false;
      for (const t of group) {
        anomalyCount += t.anomalies.length;
        for (const a of t.anomalies) {
          counts.set(a.type, (counts.get(a.type) ?? 0) + 1);
          if (anomalyTone(a) === 'critical') hasCrit = true;
        }
      }
      const topAnomalyTypes = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([type]) => type);

      const tTone = traceTone(latest);
      const rowTone: 'ok' | 'warning' | 'critical' =
        errorCount > 0 || hasCrit || tTone === 'critical'
          ? 'critical'
          : anomalyCount > 0 || tTone === 'warning'
            ? 'warning'
            : 'ok';

      out.push({
        method: latest.method.toUpperCase(),
        route: latest.route,
        count: group.length,
        errorCount,
        errorRatePct: Math.round((errorCount / group.length) * 1000) / 10,
        p50Ms: percentile(durations, 0.5),
        p95Ms: percentile(durations, 0.95),
        maxMs: durations[durations.length - 1] ?? 0,
        avgDbQueries: Math.round((totalDb / group.length) * 10) / 10,
        avgPayloadKb: Math.round((totalBytes / group.length / 1024) * 10) / 10,
        anomalyCount,
        topAnomalyTypes,
        latestTraceId: latest.id,
        latestReplayable: Boolean(latest.replayable),
        recentDurations: chronological.slice(-14).map((t) => t.durationMs),
        latestTone: rowTone,
      });
    }

    return out.sort((a, b) => {
      switch (sortBy) {
        case 'errors':
          return b.errorCount - a.errorCount || b.p95Ms - a.p95Ms;
        case 'anomalies':
          return b.anomalyCount - a.anomalyCount || b.p95Ms - a.p95Ms;
        case 'count':
          return b.count - a.count || b.p95Ms - a.p95Ms;
        case 'avgDb':
          return b.avgDbQueries - a.avgDbQueries || b.p95Ms - a.p95Ms;
        case 'p95':
        default:
          return b.p95Ms - a.p95Ms || b.count - a.count;
      }
    });
  }, [traces, sortBy]);

  const filteredRows = useMemo(() => {
    const q = routeQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (routeFilter === 'anomalies' && row.anomalyCount === 0) return false;
      if (routeFilter === 'slow' && row.p95Ms < 200) return false;
      if (routeFilter === 'errors' && row.errorCount === 0) return false;
      if (!q) return true;
      return (
        row.route.toLowerCase().includes(q) ||
        row.method.toLowerCase().includes(q) ||
        row.topAnomalyTypes.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [rows, routeFilter, routeQuery]);

  const scaleMaxMs = useMemo(
    () => Math.max(...rows.map((r) => Math.max(r.maxMs, r.p95Ms)), 1),
    [rows],
  );

  if (traces.length === 0) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-obsidian">
        <div className="text-center space-y-2.5 max-w-sm px-6">
          <div className="w-10 h-10 rounded-xl bg-charcoal border border-line panel-rim mx-auto flex items-center justify-center text-zinc-400">
            <BarChart3 className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <p className="text-sm font-medium text-zinc-200">No API telemetry yet</p>
          <p className="text-xs text-zinc-500 leading-relaxed">
            Send requests to your instrumented server to build live per-endpoint p50/p95/p99 latency profiles, DB query averages, sparklines, and quick replay actions.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-obsidian overflow-y-auto p-5 space-y-4">
      {/* Cohesive Hardware Telemetry Strip (Zero card clutter) */}
      <div className="rounded-xl bg-charcoal border border-line panel-rim grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-line">
        <div className="px-4 py-3">
          <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
            Buffered Hits
          </div>
          <div className="mt-1 font-mono text-lg font-semibold text-zinc-100">
            {summary.total}
            <span className="text-xs font-normal text-zinc-500 ml-1.5">
              / {rows.length} APIs
            </span>
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
            Global p50 / p95
          </div>
          <div className="mt-1 font-mono text-lg font-semibold text-zinc-100">
            {formatMs(summary.overallP50)}
            <span className="text-zinc-500 mx-1">/</span>
            <span className={summary.overallP95 > 400 ? 'text-amber-300' : 'text-emerald-300'}>
              {formatMs(summary.overallP95)}
            </span>
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
            Tail p99
          </div>
          <div className="mt-1 font-mono text-lg font-semibold text-zinc-100">
            {formatMs(summary.overallP99)}
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
            5xx Error Rate
          </div>
          <div
            className={`mt-1 font-mono text-lg font-semibold ${
              summary.errorRatePct > 0 ? 'text-red-300' : 'text-emerald-300'
            }`}
          >
            {summary.errorRatePct}%
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
            Avg DB / Req
          </div>
          <div className="mt-1 font-mono text-lg font-semibold text-zinc-100">
            {summary.avgDb}
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
            {summary.totalLlmCost > 0 ? 'Anomalies · LLM' : 'Active Anomalies'}
          </div>
          <div className="mt-1 font-mono text-lg font-semibold flex items-baseline gap-2">
            <span className={summary.anomalies > 0 ? 'text-amber-300' : 'text-emerald-300'}>
              {summary.anomalies}
            </span>
            {summary.totalLlmCost > 0 && (
              <span className="text-xs text-violet-300 font-normal">
                ${summary.totalLlmCost.toFixed(4)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* API Endpoint Intelligence Matrix */}
      <div className="rounded-xl bg-charcoal border border-line panel-rim overflow-hidden">
        <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={routeQuery}
                onChange={(e) => setRouteQuery(e.target.value)}
                placeholder="Search API path or anomaly..."
                className="w-56 bg-obsidian border border-line rounded-lg pl-8 pr-3 py-1 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors"
              />
            </div>

            <div className="flex items-center bg-obsidian border border-line rounded-lg p-0.5 text-[11px]">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'anomalies', label: 'Issues' },
                  { id: 'slow', label: 'Slow >200ms' },
                  { id: 'errors', label: '5xx' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRouteFilter(f.id)}
                  className={`px-2 py-0.5 rounded-md transition-colors ${
                    routeFilter === f.id
                      ? 'bg-surface text-zinc-100 panel-rim'
                      : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1 text-xs">
            <ArrowUpDown className="w-3.5 h-3.5 text-zinc-500 mr-1" strokeWidth={1.5} />
            {(
              [
                { id: 'p95', label: 'p95' },
                { id: 'anomalies', label: 'Issues' },
                { id: 'errors', label: 'Errors' },
                { id: 'avgDb', label: 'DB' },
                { id: 'count', label: 'Hits' },
              ] as const
            ).map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => setSortBy(k.id)}
                className={`px-2 py-1 rounded-md font-mono text-[11px] transition-colors ${
                  sortBy === k.id
                    ? 'bg-surface text-zinc-100 panel-rim'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                {k.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-line text-[10px] font-mono uppercase tracking-wider text-zinc-500 bg-obsidian/50">
                <th className="py-2.5 px-4">Endpoint</th>
                <th className="py-2.5 px-3">Trend</th>
                <th className="py-2.5 px-3 text-right">Hits</th>
                <th className="py-2.5 px-3 text-right">p50 / p95</th>
                <th className="py-2.5 px-3 w-44">p50 · p95 · Max Range</th>
                <th className="py-2.5 px-3 text-right">Avg DB</th>
                <th className="py-2.5 px-3 text-right">5xx</th>
                <th className="py-2.5 px-3">Health</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60 text-xs">
              {filteredRows.map((row) => {
                const p50Pct = Math.max(2, Math.round((row.p50Ms / scaleMaxMs) * 100));
                const p95Pct = Math.max(4, Math.round((row.p95Ms / scaleMaxMs) * 100));
                const maxPct = Math.max(p95Pct, Math.round((row.maxMs / scaleMaxMs) * 100));
                const p95Tone =
                  row.latestTone === 'critical'
                    ? 'bg-crimson'
                    : row.latestTone === 'warning'
                      ? 'bg-amber-500'
                      : 'bg-emerald-500/85';

                return (
                  <tr
                    key={`${row.method} ${row.route}`}
                    onClick={() => {
                      setSearch(row.route);
                      selectTrace(row.latestTraceId);
                      setView('circuit');
                    }}
                    className="hover:bg-surface/65 cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 ${
                            METHOD_STYLE[row.method] ??
                            'text-zinc-300 bg-obsidian border-line'
                          }`}
                        >
                          {row.method}
                        </span>
                        <span className="text-zinc-100 truncate">{row.route}</span>
                        {row.avgPayloadKb >= 64 && (
                          <span className="text-[10px] text-zinc-500 shrink-0">
                            {row.avgPayloadKb}KB
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-2.5 px-3">
                      <EndpointSparkline
                        durations={row.recentDurations}
                        tone={row.latestTone}
                      />
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono text-zinc-300">
                      {row.count}
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                      <span className="text-zinc-500">{formatMs(row.p50Ms)}</span>
                      <span className="text-zinc-600 mx-1">/</span>
                      <span className="font-semibold text-zinc-100">
                        {formatMs(row.p95Ms)}
                      </span>
                    </td>

                    <td
                      className="py-2.5 px-3"
                      title={`p50: ${formatMs(row.p50Ms)} · p95: ${formatMs(row.p95Ms)} · max: ${formatMs(row.maxMs)}`}
                    >
                      <div className="relative h-2 w-full rounded-full bg-obsidian border border-line/80 overflow-hidden">
                        <div
                          className="absolute top-0 bottom-0 left-0 bg-zinc-700/50 rounded-full"
                          style={{ width: `${maxPct}%` }}
                        />
                        <div
                          className={`absolute top-0 bottom-0 left-0 rounded-full ${p95Tone}`}
                          style={{ width: `${p95Pct}%` }}
                        />
                        <div
                          className="absolute top-0 bottom-0 w-[2px] bg-white/85"
                          style={{ left: `${Math.min(98, p50Pct)}%` }}
                        />
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono text-zinc-300">
                      {row.avgDbQueries}
                    </td>

                    <td
                      className={`py-2.5 px-3 text-right font-mono ${
                        row.errorCount > 0 ? 'text-red-300' : 'text-zinc-500'
                      }`}
                    >
                      {row.errorCount > 0 ? `${row.errorRatePct}%` : '0%'}
                    </td>

                    <td className="py-2.5 px-3">
                      {row.topAnomalyTypes.length > 0 ? (
                        <div className="flex items-center gap-1 flex-wrap">
                          {row.topAnomalyTypes.slice(0, 2).map((t) => (
                            <span
                              key={t}
                              className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-crimson/40 bg-crimson/10 text-red-200"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="font-mono text-[10px] text-emerald-400">
                          healthy
                        </span>
                      )}
                    </td>

                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {row.latestReplayable && (
                        <div
                          className="inline-flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={
                              Boolean(replayingTraceId) || Boolean(stressRunningTraceId)
                            }
                            onClick={() => {
                              selectTrace(row.latestTraceId);
                              setView('circuit');
                              void replayTrace(row.latestTraceId);
                            }}
                            title="Replay latest request"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-line bg-obsidian hover:border-emerald-500/45 text-[10px] font-mono text-zinc-300 hover:text-emerald-300 transition-colors disabled:opacity-50"
                          >
                            {replayingTraceId === row.latestTraceId ? (
                              <Loader2 className="w-3 h-3 animate-spin" strokeWidth={1.5} />
                            ) : (
                              <RotateCcw className="w-3 h-3" strokeWidth={1.5} />
                            )}
                            <span>Replay</span>
                          </button>
                          <button
                            type="button"
                            disabled={
                              Boolean(replayingTraceId) || Boolean(stressRunningTraceId)
                            }
                            onClick={() => {
                              selectTrace(row.latestTraceId);
                              setView('circuit');
                              void runStressReplay(row.latestTraceId, 25);
                            }}
                            title="Run 25x concurrent stress replay"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-line bg-obsidian hover:border-amber-500/45 text-[10px] font-mono text-zinc-300 hover:text-amber-300 transition-colors disabled:opacity-50"
                          >
                            {stressRunningTraceId === row.latestTraceId ? (
                              <Loader2 className="w-3 h-3 animate-spin" strokeWidth={1.5} />
                            ) : (
                              <Gauge className="w-3 h-3" strokeWidth={1.5} />
                            )}
                            <span>&times;25</span>
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}

              {filteredRows.length === 0 && (
                <tr>
                  <td
                    colSpan={9}
                    className="py-10 text-center text-xs text-zinc-500 font-mono"
                  >
                    No API endpoints match current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
