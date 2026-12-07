import type { IncomingMessage } from 'node:http';
import type { ReplaySnapshot, Trace, TraceDiff } from '@nerve-xray/shared';
import { emitNerve, onNerveEvent } from './events';
import type { TraceStore } from './store';

const ORIG_FETCH_KEY = Symbol.for('nerve-xray.origFetch');
const MAX_REPLAY_BODY_BYTES = 64 * 1024;
const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'content-length',
  'host',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'x-nerve-replay-of',
]);

export function serializeReplayBody(rawBody: unknown): string | undefined {
  if (rawBody === undefined || rawBody === null) return undefined;
  let str: string;
  if (typeof rawBody === 'string') {
    str = rawBody;
  } else if (Buffer.isBuffer(rawBody)) {
    str = rawBody.toString('utf8');
  } else {
    try {
      str = JSON.stringify(rawBody);
    } catch {
      return undefined;
    }
  }
  if (Buffer.byteLength(str, 'utf8') > MAX_REPLAY_BODY_BYTES) {
    return str.slice(0, MAX_REPLAY_BODY_BYTES);
  }
  return str;
}

export function captureReplaySnapshot(
  req: IncomingMessage & {
    originalUrl?: string;
    body?: unknown;
    socket?: IncomingMessage['socket'] & { encrypted?: boolean; localPort?: number };
  },
): ReplaySnapshot {
  const encrypted = Boolean(req.socket?.encrypted);
  const protocol: 'http' | 'https' = encrypted ? 'https' : 'http';
  const rawHostHeader = req.headers.host;

  let host = '127.0.0.1';
  let port = req.socket?.localPort ?? (encrypted ? 443 : 80);

  if (typeof rawHostHeader === 'string' && rawHostHeader.length > 0) {
    try {
      const parsed = new URL(`${protocol}://${rawHostHeader}`);
      host = parsed.hostname || host;
      if (parsed.port) {
        const parsedPort = Number(parsed.port);
        if (Number.isFinite(parsedPort) && parsedPort > 0) {
          port = parsedPort;
        }
      }
    } catch {
      // Keep socket fallback.
    }
  }

  const headers: Record<string, string> = {};
  for (const [rawKey, rawVal] of Object.entries(req.headers)) {
    if (rawVal === undefined) continue;
    const key = rawKey.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(key)) continue;
    headers[key] = Array.isArray(rawVal) ? rawVal.join(', ') : String(rawVal);
  }

  const method = (req.method ?? 'GET').toUpperCase();
  const url = req.originalUrl ?? req.url ?? '/';
  const body =
    method !== 'GET' && method !== 'HEAD'
      ? serializeReplayBody(req.body)
      : undefined;

  return {
    protocol,
    host,
    port,
    method,
    url,
    headers,
    ...(body !== undefined ? { body } : {}),
  };
}

export function computeTraceDiff(baseline: Trace, replayed: Trace): TraceDiff {
  const durationBeforeMs = baseline.durationMs;
  const durationAfterMs = replayed.durationMs;
  const durationDeltaMs =
    Math.round((durationAfterMs - durationBeforeMs) * 100) / 100;
  const durationDeltaPct =
    durationBeforeMs > 0
      ? Math.round(((durationAfterMs - durationBeforeMs) / durationBeforeMs) * 1000) / 10
      : 0;

  const dbQueriesBefore = baseline.spans.filter((s) => s.kind === 'db').length;
  const dbQueriesAfter = replayed.spans.filter((s) => s.kind === 'db').length;

  const afterTypes = new Set(replayed.anomalies.map((a) => a.type));
  const resolvedSet = new Set(
    baseline.anomalies
      .map((a) => a.type)
      .filter((type) => !afterTypes.has(type)),
  );

  return {
    baselineTraceId: baseline.id,
    replayedTraceId: replayed.id,
    durationBeforeMs,
    durationAfterMs,
    durationDeltaMs,
    durationDeltaPct,
    spanCountBefore: baseline.spans.length,
    spanCountAfter: replayed.spans.length,
    dbQueriesBefore,
    dbQueriesAfter,
    anomaliesBefore: baseline.anomalies.length,
    anomaliesAfter: replayed.anomalies.length,
    resolvedAnomalyTypes: Array.from(resolvedSet),
  };
}

export async function replayTrace(
  traceId: string,
  store: TraceStore,
  timeoutMs = 15_000,
): Promise<{ diff: TraceDiff; replayedTrace: Trace }> {
  const baseline = store.get(traceId);
  if (!baseline) {
    throw new Error(`Trace not found: ${traceId}`);
  }
  const snapshot = store.getReplaySnapshot(traceId);
  if (!snapshot) {
    throw new Error(`Trace ${traceId} does not have a replay snapshot`);
  }

  const g = globalThis as Record<symbol, typeof globalThis.fetch | undefined>;
  const rawFetch = g[ORIG_FETCH_KEY] ?? globalThis.fetch;
  if (typeof rawFetch !== 'function') {
    throw new Error('fetch is not available in this runtime');
  }

  const targetHost =
    snapshot.host === '0.0.0.0' || snapshot.host === '::'
      ? '127.0.0.1'
      : snapshot.host;
  const targetUrl = `${snapshot.protocol}://${targetHost}:${snapshot.port}${snapshot.url}`;

  let off = () => {};
  const replayedTracePromise = new Promise<Trace>((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error(`Timed out waiting for replayed trace after ${timeoutMs}ms`));
    }, timeoutMs);

    off = onNerveEvent((msg) => {
      if (msg.type === 'TRACE_COMPLETE' && msg.trace.replayOf === traceId) {
        clearTimeout(timer);
        off();
        resolve(msg.trace);
      }
    });
  });

  try {
    const headers: Record<string, string> = {
      ...snapshot.headers,
      'x-nerve-replay-of': traceId,
    };
    const init: RequestInit = {
      method: snapshot.method,
      headers,
    };
    if (
      snapshot.body !== undefined &&
      snapshot.method !== 'GET' &&
      snapshot.method !== 'HEAD'
    ) {
      init.body = snapshot.body;
    }

    const res = await rawFetch(targetUrl, init);
    await res.arrayBuffer().catch(() => undefined);

    const replayedTrace = await replayedTracePromise;
    const diff = computeTraceDiff(baseline, replayedTrace);
    emitNerve({ type: 'REPLAY_RESULT', diff, replayedTrace });
    return { diff, replayedTrace };
  } catch (err) {
    off();
    throw err;
  }
}
