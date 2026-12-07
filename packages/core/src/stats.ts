import type { AnomalyType, Trace } from '@nerve-xray/shared';

export type RouteStatsSort = 'p95' | 'errors' | 'anomalies' | 'count';

export interface RouteStat {
  method: string;
  route: string;
  count: number;
  errorCount: number;
  errorRatePct: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  avgMs: number;
  avgDbQueries: number;
  anomalyCount: number;
  topAnomalyTypes: AnomalyType[];
  maxEventLoopLagMs: number;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(p * sorted.length) - 1),
  );
  return sorted[idx]!;
}

export function computeRouteStats(
  traces: Trace[],
  sortBy: RouteStatsSort = 'p95',
): RouteStat[] {
  const groups = new Map<string, Trace[]>();
  for (const t of traces) {
    const key = `${t.method.toUpperCase()} ${t.route}`;
    const list = groups.get(key);
    if (list) list.push(t);
    else groups.set(key, [t]);
  }

  const stats: RouteStat[] = [];
  for (const group of groups.values()) {
    const first = group[0]!;
    const durations = group.map((t) => t.durationMs).sort((a, b) => a - b);
    const sumDur = durations.reduce((acc, d) => acc + d, 0);
    const errorCount = group.filter(
      (t) => t.statusCode >= 500 || t.status === 'error',
    ).length;
    const totalDb = group.reduce(
      (acc, t) => acc + t.spans.filter((s) => s.kind === 'db').length,
      0,
    );

    const anomalyCounts = new Map<AnomalyType, number>();
    let totalAnomalies = 0;
    let maxLag = 0;
    for (const t of group) {
      totalAnomalies += t.anomalies.length;
      for (const a of t.anomalies) {
        anomalyCounts.set(a.type, (anomalyCounts.get(a.type) ?? 0) + 1);
      }
      const lag = t.runtime?.eventLoopMaxLagMs ?? 0;
      if (lag > maxLag) maxLag = lag;
    }

    const topAnomalyTypes = Array.from(anomalyCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([type]) => type);

    stats.push({
      method: first.method.toUpperCase(),
      route: first.route,
      count: group.length,
      errorCount,
      errorRatePct: round1((errorCount / group.length) * 100),
      p50Ms: round1(percentile(durations, 0.5)),
      p95Ms: round1(percentile(durations, 0.95)),
      maxMs: round1(durations[durations.length - 1] ?? 0),
      avgMs: round1(sumDur / group.length),
      avgDbQueries: round1(totalDb / group.length),
      anomalyCount: totalAnomalies,
      topAnomalyTypes,
      maxEventLoopLagMs: round1(maxLag),
    });
  }

  return stats.sort((a, b) => {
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
}
