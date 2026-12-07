import http from 'node:http';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Trace } from '@nerve-xray/shared';
import {
  nerve,
  onNerveEvent,
  span,
  stopNerve,
  traceQuery,
} from '../src/index';

function waitForNextTrace(routePrefix: string): Promise<Trace> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error(`Timed out waiting for trace ${routePrefix}`));
    }, 5000);
    const off = onNerveEvent((msg) => {
      if (msg.type === 'TRACE_COMPLETE' && msg.trace.route === routePrefix) {
        clearTimeout(timer);
        off();
        resolve(msg.trace);
      }
    });
  });
}

describe('express integration', () => {
  let upstreamServer: http.Server;
  let upstreamPort: number;
  let appServer: http.Server;
  let appPort: number;

  beforeAll(async () => {
    upstreamServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => {
      upstreamServer.listen(0, '127.0.0.1', () => resolve());
    });
    const uAddr = upstreamServer.address();
    upstreamPort = typeof uAddr === 'object' && uAddr ? uAddr.port : 0;

    const app = express();
    app.use(nerve({ server: false, silent: true }));

    app.get('/work', async (_req, res) => {
      const value = await nerve.span('compute', async () => 42);
      const rows = await traceQuery('SELECT * FROM users WHERE id = 1', async () => [
        { id: 1, value },
      ]);
      const extRes = await fetch(`http://127.0.0.1:${upstreamPort}/ping`);
      const body = await extRes.json();
      res.json({ rows, ext: body });
    });

    app.get('/boom', () => {
      throw new Error('Kaboom in route');
    });

    app.use(nerve.errorHandler());
    app.use(
      (
        err: unknown,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
      ) => {
        res.status(500).json({
          error: err instanceof Error ? err.message : String(err),
        });
      },
    );

    await new Promise<void>((resolve) => {
      appServer = app.listen(0, '127.0.0.1', () => resolve());
    });
    const aAddr = appServer.address();
    appPort = typeof aAddr === 'object' && aAddr ? aAddr.port : 0;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => appServer.close(() => resolve()));
    await new Promise<void>((resolve) => upstreamServer.close(() => resolve()));
    await stopNerve();
  });

  it('captures db, fetch, span hierarchy, redaction, and source locations on /work', async () => {
    const tracePromise = waitForNextTrace('/work');
    const res = await fetch(`http://127.0.0.1:${appPort}/work`, {
      headers: { Authorization: 'Bearer top-secret-token' },
    });
    expect(res.status).toBe(200);

    const trace = await tracePromise;
    expect(trace.metadata.headers.authorization).toBe('[REDACTED]');

    const root = trace.spans.find((s) => s.parentId === null);
    expect(root).toBeDefined();

    const dbSpan = trace.spans.find((s) => s.kind === 'db');
    expect(dbSpan).toBeDefined();
    expect(dbSpan?.parentId).toBe(root?.id);
    expect(dbSpan?.source?.filePath).toMatch(/express\.integration\.test\.ts$/);

    const httpSpan = trace.spans.find((s) => s.kind === 'http-out');
    expect(httpSpan).toBeDefined();
    expect(httpSpan?.attributes['http.status_code']).toBe(200);
  });

  it('captures unhandled error origin on /boom', async () => {
    const tracePromise = waitForNextTrace('/boom');
    const res = await fetch(`http://127.0.0.1:${appPort}/boom`);
    expect(res.status).toBe(500);

    const trace = await tracePromise;
    expect(trace.statusCode).toBe(500);
    const errAnomaly = trace.anomalies.find((a) => a.type === 'UNHANDLED_ERROR');
    expect(errAnomaly).toBeDefined();
    expect(errAnomaly?.source?.filePath).toMatch(/express\.integration\.test\.ts$/);
  });

  it('executes span and traceQuery safely outside an active trace context', async () => {
    expect(span('x', () => 5)).toBe(5);
    await expect(traceQuery('SELECT 1', async () => 'ok')).resolves.toBe('ok');
  });
});
