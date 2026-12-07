import { useMemo, useState } from 'react';
import { Activity, AlertTriangle, ArrowUpDown, BarChart3, Clock, Database } from 'lucide-react';
import type { AnomalyType, Trace } from '@nerve-xray/shared';
import { useTraceStore } from '../store/useTraceStore';
import { formatMs } from '../utils/format';

type SortKey = 'p95' | 'errors' | 'anomalies' | 'count';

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
  anomalyCount: number;
  topAnomalyTypes: AnomalyType[];
  latestTraceId: string;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(p * sorted.length) - 1),
  );
  return sorted[idx]!;
}

export function RouteStatsView() {
  const traces = useTraceStore((s) => s.traces);
  const setSearch = useTraceStore((s) => s.setSearch);
  const setView = useTraceStore((s) => s.setView);
  const selectTrace = useTraceStore((s) => s.selectTrace);
  const [sortBy, setSortBy] = useState<SortKey>('p95');

  const summary = useMemo(() => {
    const total = traces.length;
    const durations = traces.map((t) => t.durationMs).sort((a, b) => a - b);
    const errors = traces.filter((t) => t.statusCode >= 500 || t.status === 'error').length;
    const anomalies = traces.reduce((acc, t) => acc + t.anomalies.length, 0);
    return {
      total,
      overallP95: percentile(durations, 0.95),
      errorRatePct: total > 0 ? Math.round((errors / total) * 1000) / 10 : 0,
      anomalies,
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
      const latest = [...group].sort((a, b) => b.startedAt - a.startedAt)[0]!;
      const durations = group.map((t) => t.durationMs).sort((a, b) => a - b);
      const errorCount = group.filter(
        (t) => t.statusCode >= 500 || t.status === 'error',
      ).length;
      const totalDb = group.reduce(
        (acc, t) => acc + t.spans.filter((s) => s.kind === 'db').length,
        0,
      );
      const counts = new Map<AnomalyType, number>();
      let anomalyCount = 0;
      for (const t of group) {
        anomalyCount += t.anomalies.length;
        for (const a of t.anomalies) {
          counts.set(a.type, (counts.get(a.type) ?? 0) + 1);
        }
      }
      const topAnomalyTypes = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([type]) => type);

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
        anomalyCount,
        topAnomalyTypes,
        latestTraceId: latest.id,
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
        case 'p95':
        default:
          return b.p95Ms - a.p95Ms || b.count - a.count;
      }
    });
  }, [traces, sortBy]);

  const maxP95 = useMemo(
    () => Math.max(...rows.map((r) => r.p95Ms), 1),
    [rows],
  );

  if (traces.length === 0) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-obsidian">
        <div className="text-center space-y-2 max-w-sm px-6">
          <div className="w-10 h-10 rounded-xl bg-charcoal border border-line mx-auto flex items-center justify-center text-zinc-400">
            <BarChart3 className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <p className="text-sm font-medium text-zinc-200">No route statistics yet</p>
          <p className="text-xs text-zinc-500">
            Send requests to your instrumented server to compute live p50/p95 latency, DB query averages, and error rates per endpoint.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-obsidian overflow-y-auto p-5 space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-charcoal border border-line p-3.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Total Requests</span>
            <Activity className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.5} />
          </div>
          <div className="mt-1.5 font-mono text-xl font-semibold text-zinc-100">
            {summary.total}
          </div>
        </div>

        <div className="rounded-xl bg-charcoal border border-line p-3.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Overall p95</span>
            <Clock className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
          </div>
          <div className="mt-1.5 font-mono text-xl font-semibold text-zinc-100">
            {formatMs(summary.overallP95)}
          </div>
        </div>

        <div className="rounded-xl bg-charcoal border border-line p-3.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>5xx Error Rate</span>
            <AlertTriangle
              className={`w-3.5 h-3.5 ${
                summary.errorRatePct > 0 ? 'text-red-400' : 'text-zinc-500'
              }`}
              strokeWidth={1.5}
            />
          </div>
          <div
            className={`mt-1.5 font-mono text-xl font-semibold ${
              summary.errorRatePct > 0 ? 'text-red-300' : 'text-emerald-300'
            }`}
          >
            {summary.errorRatePct}%
          </div>
        </div>

        <div className="rounded-xl bg-charcoal border border-line p-3.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Detected Anomalies</span>
            <Database className="w-3.5 h-3.5 text-amber-400" strokeWidth={1.5} />
          </div>
          <div className="mt-1.5 font-mono text-xl font-semibold text-amber-300">
            {summary.anomalies}
          </div>
        </div>
      </div>

      {/* Sortable Route Table */}
      <div className="rounded-xl bg-charcoal border border-line overflow-hidden">
        <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-zinc-400" strokeWidth={1.5} />
            <h2 className="text-xs font-semibold text-zinc-100">
              Endpoint Performance ({rows.length} routes)
            </h2>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <ArrowUpDown className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.5} />
            <span className="text-zinc-500">Sort:</span>
            {(['p95', 'anomalies', 'errors', 'count'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setSortBy(k)}
                className={`px-2 py-1 rounded-md font-mono text-[11px] transition-colors ${
                  sortBy === k
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {k}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-line text-[10px] font-mono uppercase tracking-wider text-zinc-500 bg-obsidian/40">
                <th className="py-2.5 px-4">Endpoint</th>
                <th className="py-2.5 px-3 text-right">Hits</th>
                <th className="py-2.5 px-3 text-right">p50</th>
                <th className="py-2.5 px-3 text-right">p95</th>
                <th className="py-2.5 px-3 w-40">p95 Profile</th>
                <th className="py-2.5 px-3 text-right">Avg DB</th>
                <th className="py-2.5 px-3 text-right">Errors</th>
                <th className="py-2.5 px-4">Anomalies</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60 text-xs">
              {rows.map((row) => {
                const barPct = Math.max(4, Math.round((row.p95Ms / maxP95) * 100));
                const p95Tone =
                  row.errorCount > 0 || row.p95Ms > 500
                    ? 'bg-crimson'
                    : row.p95Ms > 200 || row.anomalyCount > 0
                      ? 'bg-amber-500'
                      : 'bg-emerald-500/80';

                return (
                  <tr
                    key={`${row.method} ${row.route}`}
                    onClick={() => {
                      setSearch(row.route);
                      selectTrace(row.latestTraceId);
                      setView('circuit');
                    }}
                    className="hover:bg-zinc-900/70 cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono">
                      <span className="text-[10px] px-1.5 py-0.5 rounded border border-line bg-obsidian text-zinc-300 mr-2">
                        {row.method}
                      </span>
                      <span className="text-zinc-100">{row.route}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-zinc-300">
                      {row.count}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-zinc-400">
                      {formatMs(row.p50Ms)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-zinc-100">
                      {formatMs(row.p95Ms)}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="h-2 w-full rounded-full bg-obsidian border border-line/70 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${p95Tone}`}
                          style={{ width: `${barPct}%` }}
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
                    <td className="py-2.5 px-4">
                      {row.topAnomalyTypes.length > 0 ? (
                        <div className="flex items-center gap-1 flex-wrap">
                          {row.topAnomalyTypes.map((t) => (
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
                          clean
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
