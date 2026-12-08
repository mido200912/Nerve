import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { ingestOtlpTraces } from '../src/otlp';
import { startNerveProxy } from '../src/proxy';
import { replayTrace } from '../src/replay';
import { startNerveServer } from '../src/server';
import { TraceStore } from '../src/store';
import { NERVE_VERSION } from '../src/version';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

function buildPythonNPlusOneOtlpPayload(projectRoot: string) {
  const baseNs = BigInt(1_760_000_000_000) * 1_000_000n;
  const ns = (ms: number) => (baseNs + BigInt(ms) * 1_000_000n).toString();

  const dbSpans = [1, 2, 3, 4, 5].map((id, idx) => ({
    traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
    spanId: `00f067aa0ba902b${idx + 2}`,
    parentSpanId: '00f067aa0ba902b1',
    name: 'SELECT order_items',
    kind: 3,
    startTimeUnixNano: ns(20 + idx * 40),
    endTimeUnixNano: ns(55 + idx * 40),
    attributes: [
      { key: 'db.system', value: { stringValue: 'postgresql' } },
      {
        key: 'db.query.text',
        value: { stringValue: `SELECT * FROM order_items WHERE order_id = ${id}` },
      },
      {
        key: 'code.filepath',
        value: { stringValue: `${projectRoot}/app/routes/orders.py` },
      },
      { key: 'code.lineno', value: { intValue: 42 } },
      { key: 'code.function', value: { stringValue: 'get_orders' } },
    ],
  }));

  return {
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'orders-fastapi' } },
            { key: 'telemetry.sdk.language', value: { stringValue: 'python' } },
          ],
        },
        scopeSpans: [
          {
            scope: { name: 'opentelemetry.instrumentation.fastapi' },
            spans: [
              {
                traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
                spanId: '00f067aa0ba902b1',
                name: 'GET /api/orders',
                kind: 2,
                startTimeUnixNano: ns(0),
                endTimeUnixNano: ns(260),
                attributes: [
                  { key: 'http.request.method', value: { stringValue: 'GET' } },
                  { key: 'http.route', value: { stringValue: '/api/orders' } },
                  { key: 'http.response.status_code', value: { intValue: 200 } },
                  {
                    key: 'http.request.header.authorization',
                    value: { stringValue: 'Bearer super-secret-jwt' },
                  },
                ],
              },
              ...dbSpans,
            ],
          },
        ],
      },
    ],
  };
}

describe('nerve-xray v2.1 universal OTLP, proxy, and snapshot APIs', () => {
  it('ingests OTLP/HTTP JSON traces from Python/Go backends, detects N+1, extracts source, and redacts secrets', () => {
    const projectRoot = 'D:/Code/python-api';
    const payload = buildPythonNPlusOneOtlpPayload(projectRoot);
    const traces = ingestOtlpTraces(payload, projectRoot);

    expect(traces).toHaveLength(1);
    const trace = traces[0]!;
    expect(trace.method).toBe('GET');
    expect(trace.route).toBe('/api/orders');
    expect(trace.statusCode).toBe(200);
    expect(trace.durationMs).toBe(260);
    expect(trace.metadata.headers.authorization).toBe('[REDACTED]');
    expect(trace.metadata.headers['x-nerve-language']).toBe('python');
    expect(trace.metadata.headers['x-nerve-service']).toBe('orders-fastapi');

    const nPlusOne = trace.anomalies.find((a) => a.type === 'N_PLUS_ONE');
    expect(nPlusOne).toBeDefined();
    expect(nPlusOne?.severity).toBe('critical');
    expect(nPlusOne?.source?.displayPath).toBe('app/routes/orders.py');
    expect(nPlusOne?.source?.line).toBe(42);
  });

  it('serves POST /v1/traces, GET /api/export, and POST /api/import cleanly over loopback', async () => {
    const storeA = new TraceStore(50);
    const serverA = await startNerveServer({
      port: 4470,
      host: '127.0.0.1',
      store: storeA,
      getInit: () => ({ traces: storeA.list(), projectRoot: process.cwd() }),
    });
    expect(serverA).not.toBeNull();
    cleanups.push(() => serverA!.close());

    const otlpPayload = buildPythonNPlusOneOtlpPayload(process.cwd());
    const ingestRes = await fetch(`${serverA!.url}/v1/traces`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(otlpPayload),
    });
    expect(ingestRes.status).toBe(200);
    const ingestBody = (await ingestRes.json()) as { ingestedTraces: number };
    expect(ingestBody.ingestedTraces).toBe(1);
    expect(storeA.size).toBe(1);

    const healthRes = await fetch(`${serverA!.url}/api/health`);
    const health = (await healthRes.json()) as {
      version: string;
      otlpEndpoint: string;
    };
    expect(health.version).toBe(NERVE_VERSION);
    expect(health.otlpEndpoint).toContain('/v1/traces');

    const exportRes = await fetch(`${serverA!.url}/api/export`);
    expect(exportRes.status).toBe(200);
    const snapshot = (await exportRes.json()) as {
      schema: string;
      traces: unknown[];
    };
    expect(snapshot.schema).toBe('nerve-snapshot/v1');
    expect(snapshot.traces).toHaveLength(1);

    // Import into a second fresh dashboard instance
    const storeB = new TraceStore(50);
    const serverB = await startNerveServer({
      port: 4495,
      host: '127.0.0.1',
      store: storeB,
      getInit: () => ({ traces: storeB.list(), projectRoot: process.cwd() }),
    });
    expect(serverB).not.toBeNull();
    cleanups.push(() => serverB!.close());

    const importRes = await fetch(`${serverB!.url}/api/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot),
    });
    expect(importRes.status).toBe(200);
    const importBody = (await importRes.json()) as { ok: boolean; imported: number };
    expect(importBody.ok).toBe(true);
    expect(importBody.imported).toBe(1);
    expect(storeB.size).toBe(1);
  });

  it('captures traces and supports 1-click replay through transparent HTTP proxy for any backend', async () => {
    let hitCount = 0;
    const mockTarget = http.createServer((req, res) => {
      hitCount += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, url: req.url, hits: hitCount }));
    });

    await new Promise<void>((resolve) => mockTarget.listen(0, '127.0.0.1', resolve));
    const targetAddr = mockTarget.address() as { port: number };
    cleanups.push(
      () => new Promise<void>((resolve) => mockTarget.close(() => resolve())),
    );

    const proxy = await startNerveProxy({
      targetUrl: `http://127.0.0.1:${targetAddr.port}`,
      listenPort: 0,
      dashboardPort: 4520,
    });
    cleanups.push(() => proxy.close());

    const res = await fetch(`${proxy.proxyUrl}/items?token=secret123`, {
      headers: { Authorization: 'Bearer top-secret' },
    });
    expect(res.status).toBe(200);

    // Allow finish listener to persist trace cleanly
    await new Promise((r) => setTimeout(r, 40));
    const traces = proxy.store.list();
    expect(traces).toHaveLength(1);
    const captured = traces[0]!;
    expect(captured.route).toBe('/items');
    expect(captured.metadata.query.token).toBe('[REDACTED]');
    expect(captured.metadata.headers.authorization).toBe('[REDACTED]');
    expect(captured.replayable).toBe(true);

    const replayResult = await replayTrace(captured.id, proxy.store);
    expect(replayResult.diff.baselineTraceId).toBe(captured.id);
    expect(hitCount).toBe(2);
  });
});
