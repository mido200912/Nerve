import type { StressReplayResult } from '@nerve-xray/shared';
import { emitNerve } from './events.js';
import type { TraceStore } from './store.js';

const ORIG_FETCH_KEY = Symbol.for('nerve-xray.origFetch');

const STRIPPED_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
]);

export interface StressReplayOptions {
  concurrency?: number;
  requests?: number;
  timeoutMs?: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Computes the nearest-rank percentile from a sorted ascending numeric array.
 * Accepts percentile values in [0, 100] (also normalizes fractional (0, 1) inputs).
 */
export function computePercentile(sorted: number[], percentile: number): number {
  if (sorted.length === 0 || !Number.isFinite(percentile)) {
    return 0;
  }
  const normalized = percentile > 0 && percentile < 1 ? percentile * 100 : percentile;
  const clamped = Math.min(100, Math.max(0, normalized));
  if (clamped === 0) {
    return sorted[0]!;
  }
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((clamped / 100) * sorted.length) - 1),
  );
  return sorted[idx]!;
}

/**
 * Executes a bounded concurrent HTTP stress replay against a captured trace snapshot.
 */
export async function runStressReplay(
  traceId: string,
  store: TraceStore,
  opts?: StressReplayOptions,
): Promise<StressReplayResult> {
  const baseline = store.get(traceId);
  if (!baseline) {
    throw new Error(`Trace not found: ${traceId}`);
  }

  const snapshot = store.getReplaySnapshot(traceId);
  if (!snapshot) {
    throw new Error(`Trace ${traceId} is not replayable (no replay snapshot)`);
  }

  const g = globalThis as Record<symbol, typeof globalThis.fetch | undefined>;
  const rawFetch = g[ORIG_FETCH_KEY] ?? globalThis.fetch;
  if (typeof rawFetch !== 'function') {
    throw new Error('fetch is not available in this runtime');
  }

  const rawConcurrency = opts?.concurrency ?? 25;
  const concurrency = Number.isFinite(rawConcurrency)
    ? Math.min(100, Math.max(1, Math.floor(rawConcurrency)))
    : 25;

  const rawRequests = opts?.requests ?? concurrency;
  const totalRequests = Number.isFinite(rawRequests)
    ? Math.max(1, Math.floor(rawRequests))
    : concurrency;

  const timeoutMs =
    opts?.timeoutMs !== undefined &&
    Number.isFinite(opts.timeoutMs) &&
    opts.timeoutMs > 0
      ? Math.floor(opts.timeoutMs)
      : 15_000;

  const targetHost =
    snapshot.host === '0.0.0.0' || snapshot.host === '::'
      ? '127.0.0.1'
      : snapshot.host;
  const targetUrl = `${snapshot.protocol}://${targetHost}:${snapshot.port}${snapshot.url}`;

  const headers: Record<string, string> = {};
  for (const [rawKey, rawVal] of Object.entries(snapshot.headers)) {
    const key = rawKey.toLowerCase();
    if (STRIPPED_HEADERS.has(key)) continue;
    headers[key] = rawVal;
  }
  headers['x-nerve-replay-of'] = traceId;
  headers['x-nerve-stress'] = '1';

  const hasBody =
    snapshot.body !== undefined &&
    snapshot.method !== 'GET' &&
    snapshot.method !== 'HEAD';

  const records: Array<{ traceId: string; statusCode: number; durationMs: number }> =
    new Array(totalRequests);
  let successCount = 0;
  let errorCount = 0;
  let nextIndex = 0;

  const runSingleRequest = async (reqIndex: number): Promise<void> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const reqStart = performance.now();

    let statusCode = 0;
    let returnedTraceId = '';

    try {
      const init: RequestInit = {
        method: snapshot.method,
        headers,
        signal: controller.signal,
        ...(hasBody ? { body: snapshot.body } : {}),
      };
      const res = await rawFetch(targetUrl, init);
      statusCode = res.status;
      returnedTraceId = res.headers.get('x-nerve-trace-id') ?? '';
      await res.arrayBuffer().catch(() => undefined);

      if (statusCode >= 200 && statusCode < 400) {
        successCount += 1;
      } else {
        errorCount += 1;
      }
    } catch {
      errorCount += 1;
    } finally {
      clearTimeout(timer);
    }

    const durationMs = round2(Math.max(0, performance.now() - reqStart));
    records[reqIndex] = {
      traceId: returnedTraceId || `stress-${traceId}-${reqIndex + 1}`,
      statusCode,
      durationMs,
    };
  };

  const suiteStart = performance.now();
  const workerCount = Math.min(concurrency, totalRequests);
  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      const current = nextIndex;
      if (current >= totalRequests) break;
      nextIndex += 1;
      await runSingleRequest(current);
    }
  });

  await Promise.all(workers);

  const elapsedMs = Math.max(1, performance.now() - suiteStart);
  const durations = records.map((r) => r.durationMs).sort((a, b) => a - b);
  const sumDurationMs = durations.reduce((acc, d) => acc + d, 0);

  const minMs = round2(durations[0] ?? 0);
  const maxMs = round2(durations[durations.length - 1] ?? 0);
  const avgMs = round2(durations.length > 0 ? sumDurationMs / durations.length : 0);
  const p50Ms = round2(computePercentile(durations, 50));
  const p95Ms = round2(computePercentile(durations, 95));
  const p99Ms = round2(computePercentile(durations, 99));
  const throughputRps = round2((totalRequests / elapsedMs) * 1000);

  const errorRate = totalRequests > 0 ? errorCount / totalRequests : 0;
  const hitErrorThreshold = errorRate > 0.1;
  const hitLatencyThreshold =
    baseline.durationMs > 0 && p95Ms > baseline.durationMs * 3;
  const breakingPointConcurrency =
    hitErrorThreshold || hitLatencyThreshold ? concurrency : undefined;

  const result: StressReplayResult = {
    baselineTraceId: traceId,
    concurrency,
    totalRequests,
    successCount,
    errorCount,
    minMs,
    avgMs,
    p50Ms,
    p95Ms,
    p99Ms,
    maxMs,
    throughputRps,
    ...(breakingPointConcurrency !== undefined ? { breakingPointConcurrency } : {}),
    sampleTraces: records.slice(0, 20),
  };

  emitNerve({ type: 'STRESS_RESULT', result });
  return result;
}
