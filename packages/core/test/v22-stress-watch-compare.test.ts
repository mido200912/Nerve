import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ReplaySnapshot,
  Trace,
  TraceDiff,
  WatchReplayEvent,
  WSMessage,
} from '@nerve-xray/shared';
import { diffTraceSets, formatCompareTable } from '../src/compare';
import { onNerveEvent } from '../src/events';
import { computePercentile, runStressReplay } from '../src/stress';
import { TraceStore } from '../src/store';
import { startAutoReplayWatcher } from '../src/watcher';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

function makeTrace(
  id: string,
  opts?: {
    method?: string;
    route?: string;
    durationMs?: number;
    dbCount?: number;
    anomalies?: Trace['anomalies'][number]['type'][];
    replayable?: boolean;
  },
): Trace {
  const durationMs = opts?.durationMs ?? 20;
  const dbCount = opts?.dbCount ?? 0;
  const anomalyTypes = opts?.anomalies ?? [];

  const spans = Array.from({ length: dbCount }, (_, idx) => ({
    id: `${id}-db-${idx}`,
    traceId: id,
    parentId: 'root',
    name: 'SELECT 1',
    kind: 'db' as const,
    startTime: idx * 2,
    endTime: idx * 2 + 2,
    durationMs: 2,
    status: 'ok' as const,
    attributes: {},
  }));

  return {
    id,
    method: opts?.method ?? 'GET',
    route: opts?.route ?? '/api/items',
    statusCode: 200,
    startedAt: Date.now(),
    durationMs,
    status: anomalyTypes.length > 0 ? 'warning' : 'ok',
    spans,
    anomalies: anomalyTypes.map((type, idx) => ({
      id: `${id}:${type}:${idx}`,
      type,
      severity: 'critical' as const,
      title: type,
      description: type,
      affectedSpanIds: [],
      estimatedSavingsMs: 10,
      suggestedFix: 'fix',
    })),
    ...(opts?.replayable !== undefined ? { replayable: opts.replayable } : {}),
    metadata: { headers: {}, query: {} },
  };
}

function makeSnapshot(port: number, url = '/api/items'): ReplaySnapshot {
  return {
    protocol: 'http',
    host: '127.0.0.1',
    port,
    method: 'GET',
    url,
    headers: {
      host: 'stale-host:9999',
      'content-length': '999',
      connection: 'close',
      'x-custom': 'preserved',
    },
  };
}

async function startTestServer(
  handler: http.RequestListener,
): Promise<{ port: number; close: () => Promise<void> }> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const close = () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  cleanups.push(close);
  return { port, close };
}

describe('stress replay (computePercentile & runStressReplay)', () => {
  it('computes nearest-rank percentiles accurately including empty and boundary inputs', () => {
    expect(computePercentile([], 95)).toBe(0);
    expect(computePercentile([10, 20, 30, 40, 50], 0)).toBe(10);
    expect(computePercentile([10, 20, 30, 40, 50], 50)).toBe(30);
    expect(computePercentile([10, 20, 30, 40, 50], 95)).toBe(50);
    expect(computePercentile([10, 20, 30, 40, 50], 100)).toBe(50);

    const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(computePercentile(hundred, 50)).toBe(50);
    expect(computePercentile(hundred, 95)).toBe(95);
    expect(computePercentile(hundred, 99)).toBe(99);
  });

  it('throws descriptive errors for missing or non-replayable traces', async () => {
    const store = new TraceStore(10);
    await expect(runStressReplay('missing-id', store)).rejects.toThrow(
      /Trace not found/i,
    );

    store.add(makeTrace('no-snap'));
    await expect(runStressReplay('no-snap', store)).rejects.toThrow(
      /not replayable/i,
    );
  });

  it('replays concurrently against a real HTTP server, computes metrics, and emits STRESS_RESULT', async () => {
    let inFlight = 0;
    let peakInFlight = 0;
    let counter = 0;
    const seenHeaders: Array<Record<string, string | string[] | undefined>> = [];

    const srv = await startTestServer((req, res) => {
      inFlight += 1;
      if (inFlight > peakInFlight) peakInFlight = inFlight;
      seenHeaders.push(req.headers);

      const id = `srv-trace-${++counter}`;
      setTimeout(() => {
        inFlight -= 1;
        res.writeHead(200, {
          'content-type': 'application/json',
          'x-nerve-trace-id': id,
        });
        res.end(JSON.stringify({ ok: true }));
      }, 15);
    });

    const store = new TraceStore(10);
    store.add(makeTrace('base-1', { durationMs: 500 }), makeSnapshot(srv.port));

    const emitted: WSMessage[] = [];
    const off = onNerveEvent((msg) => emitted.push(msg));
    cleanups.push(off);

    const result = await runStressReplay('base-1', store, {
      concurrency: 6,
      requests: 18,
    });

    expect(result.baselineTraceId).toBe('base-1');
    expect(result.concurrency).toBe(6);
    expect(result.totalRequests).toBe(18);
    expect(result.successCount).toBe(18);
    expect(result.errorCount).toBe(0);
    expect(peakInFlight).toBeGreaterThan(1);

    expect(result.minMs).toBeGreaterThan(0);
    expect(result.minMs).toBeLessThanOrEqual(result.p50Ms);
    expect(result.p50Ms).toBeLessThanOrEqual(result.p95Ms);
    expect(result.p95Ms).toBeLessThanOrEqual(result.p99Ms);
    expect(result.p99Ms).toBeLessThanOrEqual(result.maxMs);
    expect(result.avgMs).toBeGreaterThan(0);
    expect(result.throughputRps).toBeGreaterThan(0);
    expect(result.breakingPointConcurrency).toBeUndefined();

    expect(result.sampleTraces.length).toBe(18);
    expect(result.sampleTraces[0]?.traceId).toMatch(/^srv-trace-\d+$/);
    expect(result.sampleTraces[0]?.statusCode).toBe(200);

    expect(seenHeaders[0]?.['x-nerve-replay-of']).toBe('base-1');
    expect(seenHeaders[0]?.['x-nerve-stress']).toBe('1');
    expect(seenHeaders[0]?.['x-custom']).toBe('preserved');
    expect(seenHeaders[0]?.host).toBe(`127.0.0.1:${srv.port}`);

    expect(emitted.some((m) => m.type === 'STRESS_RESULT')).toBe(true);
  });

  it('clamps concurrency to 1..100 and flags breakingPointConcurrency on high error rate or 3x latency', async () => {
    let reqNum = 0;
    const srv = await startTestServer((_req, res) => {
      reqNum += 1;
      const status = reqNum % 2 === 0 ? 500 : 200;
      res.writeHead(status);
      res.end('resp');
    });

    const store = new TraceStore(10);
    store.add(makeTrace('err-base', { durationMs: 100 }), makeSnapshot(srv.port));

    const clampedHigh = await runStressReplay('err-base', store, {
      concurrency: 250,
      requests: 10,
    });
    expect(clampedHigh.concurrency).toBe(100);
    expect(clampedHigh.errorCount).toBe(5);
    expect(clampedHigh.successCount).toBe(5);
    expect(clampedHigh.breakingPointConcurrency).toBe(100);

    const clampedLow = await runStressReplay('err-base', store, {
      concurrency: 0,
      requests: 1,
    });
    expect(clampedLow.concurrency).toBe(1);

    const slowSrv = await startTestServer((_req, res) => {
      setTimeout(() => {
        res.writeHead(200);
        res.end('slow');
      }, 25);
    });
    store.add(makeTrace('slow-base', { durationMs: 2 }), makeSnapshot(slowSrv.port));
    const slowRes = await runStressReplay('slow-base', store, {
      concurrency: 3,
      requests: 3,
    });
    expect(slowRes.errorCount).toBe(0);
    expect(slowRes.p95Ms).toBeGreaterThan(6);
    expect(slowRes.breakingPointConcurrency).toBe(3);
  });
});

describe('auto-replay watcher (startAutoReplayWatcher)', () => {
  it('debounces file edits, invokes replayFn, emits AUTO_REPLAY, and ignores excluded directories', async () => {
    const tmpBase = fs.realpathSync.native(os.tmpdir());
    const tmpDir = fs.mkdtempSync(path.join(tmpBase, 'nerve-watch-test-'));
    cleanups.push(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    const srcDir = path.join(tmpDir, 'src');
    const nmDir = path.join(tmpDir, 'node_modules', 'dep');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.mkdirSync(nmDir, { recursive: true });
    const watchedFile = path.join(srcDir, 'orders.ts');
    const ignoredFile = path.join(nmDir, 'index.ts');
    const ignoredExtFile = path.join(srcDir, 'notes.txt');
    fs.writeFileSync(watchedFile, 'export const v = 0;\n', 'utf8');

    const store = new TraceStore(10);
    const baseline = makeTrace('watch-base', { durationMs: 120, replayable: true });
    store.add(baseline, makeSnapshot(3000));

    const replayedTrace = makeTrace('watch-replay-1', { durationMs: 30 });
    const mockDiff: TraceDiff = {
      baselineTraceId: 'watch-base',
      replayedTraceId: 'watch-replay-1',
      durationBeforeMs: 120,
      durationAfterMs: 30,
      durationDeltaMs: -90,
      durationDeltaPct: -75,
      spanCountBefore: 1,
      spanCountAfter: 1,
      dbQueriesBefore: 5,
      dbQueriesAfter: 1,
      anomaliesBefore: 1,
      anomaliesAfter: 0,
      resolvedAnomalyTypes: ['N_PLUS_ONE'],
    };

    const replayFn = vi.fn(async () => ({ diff: mockDiff, replayedTrace }));
    const onReplayEvents: WatchReplayEvent[] = [];
    const busEvents: WSMessage[] = [];
    const off = onNerveEvent((msg) => {
      if (msg.type === 'AUTO_REPLAY') busEvents.push(msg);
    });
    cleanups.push(off);

    const handle = startAutoReplayWatcher({
      projectRoot: tmpDir,
      store,
      debounceMs: 60,
      extensions: ['.ts'],
      replayFn,
      onReplay: (ev) => onReplayEvents.push(ev),
    });
    cleanups.push(() => handle.close());

    // Give fs.watch a brief moment to attach on Windows/macOS/Linux
    await new Promise((r) => setTimeout(r, 40));

    // Ignored path and extension should not trigger replay
    fs.writeFileSync(ignoredFile, 'export const ignored = 1;\n', 'utf8');
    fs.writeFileSync(ignoredExtFile, 'plain text change\n', 'utf8');
    await new Promise((r) => setTimeout(r, 140));
    expect(replayFn).not.toHaveBeenCalled();

    // Multiple rapid edits should debounce to a single replay invocation
    fs.writeFileSync(watchedFile, 'export const v = 1;\n', 'utf8');
    await new Promise((r) => setTimeout(r, 15));
    fs.writeFileSync(watchedFile, 'export const v = 2;\n', 'utf8');

    await vi.waitFor(
      () => {
        expect(replayFn).toHaveBeenCalledTimes(1);
        expect(onReplayEvents).toHaveLength(1);
        expect(busEvents).toHaveLength(1);
      },
      { timeout: 2000, interval: 25 },
    );

    expect(replayFn).toHaveBeenCalledWith('watch-base', store);
    expect(onReplayEvents[0]?.replayedTraceId).toBe('watch-replay-1');
    expect(onReplayEvents[0]?.changedFile).toContain('orders.ts');
    expect(onReplayEvents[0]?.diff.durationDeltaPct).toBe(-75);
  });
});

describe('git compare diffing & formatting (diffTraceSets & formatCompareTable)', () => {
  it('aggregates by METHOD ROUTE and detects regressions and improvements', () => {
    const before: Trace[] = [
      makeTrace('b-orders-1', {
        method: 'GET',
        route: '/api/orders',
        durationMs: 200,
        dbCount: 10,
        anomalies: ['N_PLUS_ONE'],
      }),
      makeTrace('b-orders-2', {
        method: 'GET',
        route: '/api/orders',
        durationMs: 220,
        dbCount: 12,
        anomalies: ['N_PLUS_ONE'],
      }),
      makeTrace('b-users-1', {
        method: 'POST',
        route: '/api/users',
        durationMs: 50,
        dbCount: 2,
        anomalies: [],
      }),
      makeTrace('b-health-1', {
        method: 'GET',
        route: '/health',
        durationMs: 10,
        dbCount: 0,
        anomalies: [],
      }),
    ];

    const after: Trace[] = [
      makeTrace('a-orders-1', {
        method: 'GET',
        route: '/api/orders',
        durationMs: 40,
        dbCount: 2,
        anomalies: [],
      }),
      makeTrace('a-orders-2', {
        method: 'GET',
        route: '/api/orders',
        durationMs: 44,
        dbCount: 2,
        anomalies: [],
      }),
      makeTrace('a-users-1', {
        method: 'POST',
        route: '/api/users',
        durationMs: 90,
        dbCount: 4,
        anomalies: ['SLOW_SPAN'],
      }),
      makeTrace('a-health-1', {
        method: 'GET',
        route: '/health',
        durationMs: 10,
        dbCount: 0,
        anomalies: [],
      }),
    ];

    const report = diffTraceSets('main', 'feat/opt', before, after);
    expect(report.baseRef).toBe('main');
    expect(report.headRef).toBe('feat/opt');
    expect(report.routes).toHaveLength(3);

    const orders = report.routes.find((r) => r.route === 'GET /api/orders')!;
    expect(orders.beforeAvgMs).toBe(210);
    expect(orders.afterAvgMs).toBe(42);
    expect(orders.deltaMs).toBe(-168);
    expect(orders.deltaPct).toBe(-80);
    expect(orders.beforeQueries).toBe(11);
    expect(orders.afterQueries).toBe(2);
    expect(orders.anomaliesBefore).toBe(1);
    expect(orders.anomaliesAfter).toBe(0);

    const users = report.routes.find((r) => r.route === 'POST /api/users')!;
    expect(users.beforeAvgMs).toBe(50);
    expect(users.afterAvgMs).toBe(90);
    expect(users.deltaPct).toBe(80);
    expect(users.anomaliesBefore).toBe(0);
    expect(users.anomaliesAfter).toBe(1);

    expect(report.improvements).toEqual(['GET /api/orders']);
    expect(report.regressions).toEqual(['POST /api/users']);
    expect(report.overallDeltaPct).toBeLessThan(0);

    const table = formatCompareTable(report);
    expect(table).toContain('main -> feat/opt');
    expect(table).toContain('GET /api/orders');
    expect(table).toContain('POST /api/users');
    expect(table).toContain('Regressions (1): POST /api/users');
    expect(table).toContain('Improvements (1): GET /api/orders');
    expect(table).not.toContain('\x1b');
  });
});
