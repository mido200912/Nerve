import { describe, expect, it } from 'vitest';
import type { Trace } from '@nerve-xray/shared';
import { computeRouteStats } from '../src/stats';

function makeTrace(
  id: string,
  route: string,
  durationMs: number,
  statusCode = 200,
  dbCount = 1,
  hasAnomaly = false,
): Trace {
  return {
    id,
    method: 'GET',
    route,
    statusCode,
    startedAt: Date.now(),
    durationMs,
    status: statusCode >= 500 ? 'error' : hasAnomaly ? 'warning' : 'ok',
    spans: Array.from({ length: dbCount }, (_, i) => ({
      id: `${id}-db-${i}`,
      traceId: id,
      parentId: 'root',
      name: 'SELECT 1',
      kind: 'db' as const,
      startTime: 0,
      endTime: 10,
      durationMs: 10,
      status: 'ok' as const,
      attributes: {},
    })),
    anomalies: hasAnomaly
      ? [
          {
            id: `${id}:N_PLUS_ONE:1`,
            type: 'N_PLUS_ONE',
            severity: 'critical',
            title: 'N+1',
            description: 'N+1',
            affectedSpanIds: [],
            estimatedSavingsMs: 100,
            suggestedFix: 'batch',
          },
        ]
      : [],
    metadata: { headers: {}, query: {} },
  };
}

describe('computeRouteStats', () => {
  it('aggregates p50, p95, error rate, avg DB queries, and sorts by p95', () => {
    const traces = [
      makeTrace('1', '/api/fast', 10, 200, 1),
      makeTrace('2', '/api/fast', 20, 200, 1),
      makeTrace('3', '/api/orders', 100, 200, 12, true),
      makeTrace('4', '/api/orders', 400, 500, 14, true),
    ];

    const stats = computeRouteStats(traces, 'p95');
    expect(stats).toHaveLength(2);
    expect(stats[0]?.route).toBe('/api/orders');
    expect(stats[0]?.p50Ms).toBe(100);
    expect(stats[0]?.p95Ms).toBe(400);
    expect(stats[0]?.errorRatePct).toBe(50);
    expect(stats[0]?.avgDbQueries).toBe(13);
    expect(stats[0]?.topAnomalyTypes).toEqual(['N_PLUS_ONE']);

    expect(stats[1]?.route).toBe('/api/fast');
    expect(stats[1]?.p95Ms).toBe(20);
  });
});
