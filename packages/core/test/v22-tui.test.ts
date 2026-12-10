import { describe, expect, it } from 'vitest';
import type { Anomaly, Trace } from '@nerve-xray/shared';
import { renderTopFrame } from '../src/tui.js';

const ANSI_ESCAPE_RE = /\x1b\[[0-9;]*m/g;

function stripAnsi(str: string): string {
  return str.replace(ANSI_ESCAPE_RE, '');
}

function makeTrace(
  id: string,
  method: string,
  route: string,
  durationMs: number,
  statusCode = 200,
  startedAt = 1_760_000_000_000,
  anomalies: Anomaly[] = [],
): Trace {
  return {
    id,
    method,
    route,
    statusCode,
    startedAt,
    durationMs,
    status: statusCode >= 500 ? 'error' : anomalies.length > 0 ? 'warning' : 'ok',
    spans: [],
    anomalies,
    metadata: { headers: {}, query: {} },
  };
}

describe('renderTopFrame', () => {
  it('renders a clean empty state without crashing and without ANSI when color is false', () => {
    const frame = renderTopFrame({
      traces: [],
      targetUrl: 'http://127.0.0.1:4319',
      width: 100,
      color: false,
    });

    expect(frame).toContain('NERVE TOP // LIVE RUNTIME MONITOR');
    expect(frame).toContain('http://127.0.0.1:4319');
    expect(frame).toContain('SLOWEST ROUTES');
    expect(frame).toContain('LATEST TRACES');
    expect(frame).toContain('No routes recorded yet');
    expect(frame).toContain('No traces captured yet');
    expect(/\x1b\[/.test(frame)).toBe(false);
  });

  it('orders slowest routes by p95Ms descending', () => {
    const frame = renderTopFrame({
      traces: [],
      stats: [
        {
          route: 'GET /api/fast',
          count: 40,
          avgMs: 5.2,
          p95Ms: 12.1,
          errorRatePct: 0,
          anomalyCount: 0,
        },
        {
          route: 'POST /api/checkout',
          count: 15,
          avgMs: 210.4,
          p95Ms: 640.8,
          errorRatePct: 6.7,
          anomalyCount: 4,
        },
        {
          route: 'GET /api/orders',
          count: 25,
          avgMs: 95.0,
          p95Ms: 280.5,
          errorRatePct: 0,
          anomalyCount: 2,
        },
      ],
      color: false,
      width: 100,
    });

    const checkoutIdx = frame.indexOf('POST /api/checkout');
    const ordersIdx = frame.indexOf('GET /api/orders');
    const fastIdx = frame.indexOf('GET /api/fast');

    expect(checkoutIdx).toBeGreaterThan(-1);
    expect(ordersIdx).toBeGreaterThan(checkoutIdx);
    expect(fastIdx).toBeGreaterThan(ordersIdx);
    expect(frame).toContain('640.8ms');
    expect(frame).toContain('6.7%');
  });

  it('displays top anomaly (preferring critical) and total anomaly count', () => {
    const warningAnomaly: Anomaly = {
      id: 'a-warn',
      type: 'SLOW_SPAN',
      severity: 'warning',
      title: 'Slow external fetch (180ms)',
      description: 'External request took 180ms',
      affectedSpanIds: [],
      estimatedSavingsMs: 120,
      suggestedFix: 'Cache response',
    };
    const criticalAnomaly: Anomaly = {
      id: 'a-crit',
      type: 'N_PLUS_ONE',
      severity: 'critical',
      title: 'N+1 Query Storm (14 queries)',
      description: 'Loop issuing individual SELECTs',
      affectedSpanIds: [],
      estimatedSavingsMs: 310,
      suggestedFix: 'Use WHERE id IN (...)',
    };

    const frame = renderTopFrame({
      traces: [
        makeTrace('t-1', 'GET', '/api/orders', 420.5, 200, 1_760_000_000_500, [
          warningAnomaly,
          criticalAnomaly,
        ]),
        makeTrace('t-2', 'GET', '/api/health', 2.4, 200, 1_760_000_000_100, []),
      ],
      color: false,
      width: 110,
    });

    expect(frame).toContain('Anomalies: 2');
    expect(frame).toContain('[N_PLUS_ONE] N+1 Query Storm (14 queries)');
    expect(frame).toContain('GET /api/orders');
    expect(frame).toContain('420.5ms');
  });

  it('renders runtime health metrics for event loop lag and V8 heap', () => {
    const frame = renderTopFrame({
      traces: [],
      health: { eventLoopLagMs: 18.7, heapUsedMb: 128.4 },
      color: false,
      width: 100,
    });

    expect(frame).toContain('EL Lag: 18.7ms');
    expect(frame).toContain('Heap: 128.4MB');
  });

  it('clamps every line to narrow terminal widths without breaking ANSI escapes', () => {
    const trace = makeTrace(
      't-long',
      'POST',
      '/api/v2/organizations/org_1234567890/memberships/bulk-sync-very-long-route-name',
      1523.4,
      500,
      1_760_000_001_000,
      [
        {
          id: 'anom-1',
          type: 'WATERFALL',
          severity: 'critical',
          title: 'Sequential waterfall across 9 downstream calls in bulk sync handler',
          description: 'Parallelize with Promise.all',
          affectedSpanIds: [],
          estimatedSavingsMs: 980,
          suggestedFix: 'Use Promise.all',
        },
      ],
    );

    for (const width of [40, 24]) {
      for (const color of [false, true]) {
        const frame = renderTopFrame({
          traces: [trace],
          health: { eventLoopLagMs: 65.2, heapUsedMb: 600.1 },
          targetUrl: 'http://127.0.0.1:4319/very/long/target/path',
          width,
          height: 16,
          color,
        });

        const lines = frame.split('\n');
        expect(lines.length).toBeLessThanOrEqual(16);
        for (const line of lines) {
          expect(stripAnsi(line).length).toBeLessThanOrEqual(width);
        }
      }
    }
  });
});
