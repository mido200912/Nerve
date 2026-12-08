import http from 'node:http';
import https from 'node:https';
import type { ReplaySnapshot, Span, SpanStatus, Trace } from '@nerve-xray/shared';
import { analyzeTrace } from './analyzer';
import { emitNerve } from './events';
import { newSpanId, newTraceId } from './ids';
import { redactHeaders, redactQuery } from './redactor';
import { startNerveServer, type NerveServerHandle } from './server';
import { TraceStore } from './store';
import { NERVE_VERSION } from './version';

const MAX_REPLAY_BODY_BYTES = 64 * 1024;

export interface StartNerveProxyOptions {
  targetUrl: string;
  listenPort?: number;
  dashboardPort?: number;
  host?: string;
  projectRoot?: string;
  maxTraces?: number;
  slowThresholdMs?: number;
}

export interface NerveProxyHandle {
  proxyPort: number;
  proxyUrl: string;
  targetUrl: string;
  dashboardUrl: string | null;
  dashboardPort: number | null;
  store: TraceStore;
  close(): Promise<void>;
}

function flattenHeaders(
  raw: http.IncomingHttpHeaders,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined) continue;
    const lower = k.toLowerCase();
    if (
      lower === 'host' ||
      lower === 'content-length' ||
      lower === 'connection' ||
      lower === 'x-nerve-replay-of'
    ) {
      continue;
    }
    out[k] = Array.isArray(v) ? v.join(', ') : String(v);
  }
  return out;
}

/**
 * Starts a language-agnostic transparent HTTP reverse proxy + Nerve Dashboard/MCP server.
 * Any backend (Python, Go, Rust, Java, PHP, Ruby, Node) behind `--target` gains live request
 * waterfall tracing, anomaly checks, and 1-click Replay & Verify without installing any SDK.
 */
export async function startNerveProxy(
  opts: StartNerveProxyOptions,
): Promise<NerveProxyHandle> {
  const target = new URL(opts.targetUrl);
  const host = opts.host ?? '127.0.0.1';
  const listenPort = opts.listenPort ?? 4320;
  const dashboardPort = opts.dashboardPort ?? 4319;
  const projectRoot = opts.projectRoot ?? process.cwd();
  const store = new TraceStore(opts.maxTraces ?? 300);

  let serverHandle: NerveServerHandle | null = null;
  serverHandle = await startNerveServer({
    port: dashboardPort,
    host,
    store,
    getInit: () => ({
      traces: store.list(),
      projectRoot,
    }),
  });

  const targetProtocol: 'http' | 'https' =
    target.protocol === 'https:' ? 'https' : 'http';
  const targetPort = target.port
    ? Number(target.port)
    : targetProtocol === 'https'
      ? 443
      : 80;

  const proxyServer = http.createServer((req, res) => {
    const startHr = process.hrtime.bigint();
    const startedAt = Date.now();
    const traceId = newTraceId();
    const rootSpanId = newSpanId();
    const method = (req.method ?? 'GET').toUpperCase();
    const reqUrl = req.url || '/';

    let route = reqUrl;
    let queryObj: Record<string, string> = {};
    try {
      const parsed = new URL(reqUrl, 'http://127.0.0.1');
      route = parsed.pathname;
      queryObj = redactQuery(parsed.searchParams);
    } catch {
      // keep raw reqUrl
    }

    const bodyChunks: Buffer[] = [];
    let bodyBytes = 0;
    let bodyTruncated = false;

    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      if (bodyBytes + buf.length <= MAX_REPLAY_BODY_BYTES) {
        bodyChunks.push(buf);
      } else {
        bodyTruncated = true;
      }
      bodyBytes += buf.length;
    });

    req.on('end', () => {
      const requestBody = Buffer.concat(bodyChunks);
      const client = targetProtocol === 'https' ? https : http;
      const basePath = target.pathname === '/' ? '' : target.pathname.replace(/\/+$/, '');
      const forwardPath = `${basePath}${reqUrl.startsWith('/') ? reqUrl : `/${reqUrl}`}`;

      const forwardHeaders: http.OutgoingHttpHeaders = { ...req.headers };
      delete forwardHeaders.host;
      delete forwardHeaders['x-nerve-replay-of'];
      if (req.headers.host) {
        forwardHeaders['x-forwarded-host'] = req.headers.host;
      }

      const upstreamReq = client.request(
        {
          protocol: `${targetProtocol}:`,
          hostname: target.hostname,
          port: targetPort,
          method,
          path: forwardPath,
          headers: forwardHeaders,
        },
        (upstreamRes) => {
          const statusCode = upstreamRes.statusCode ?? 200;
          if (!res.headersSent) {
            res.writeHead(statusCode, upstreamRes.headers);
          }
          upstreamRes.pipe(res);

          res.on('finish', () => {
            try {
              const durationMs = Number(
                (Number(process.hrtime.bigint() - startHr) / 1e6).toFixed(2),
              );

              const rootSpan: Span = {
                id: rootSpanId,
                traceId,
                parentId: null,
                name: `${method} ${route}`,
                kind: 'http-in',
                startTime: 0,
                endTime: durationMs,
                durationMs,
                status: statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warning' : 'ok',
                attributes: {
                  'http.method': method,
                  'http.route': route,
                  'http.status_code': statusCode,
                  'nerve.proxy_target': target.origin,
                  'nerve.version': NERVE_VERSION,
                },
              };

              const spans = [rootSpan];
              const anomalies = analyzeTrace(
                { id: traceId, statusCode, durationMs, spans },
                { slowThresholdMs: opts.slowThresholdMs },
              );

              const status: SpanStatus =
                statusCode >= 500 || anomalies.some((a) => a.severity === 'critical')
                  ? 'error'
                  : anomalies.length > 0 || statusCode >= 400
                    ? 'warning'
                    : 'ok';

              const boundAddr = proxyServer.address();
              const proxyListenPort =
                typeof boundAddr === 'object' && boundAddr
                  ? boundAddr.port
                  : listenPort;
              const canReplay =
                !bodyTruncated && req.headers['x-nerve-replay'] !== '1';
              const replaySnapshot: ReplaySnapshot | undefined = canReplay
                ? {
                    protocol: 'http',
                    host: host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host,
                    port: proxyListenPort,
                    method,
                    url: reqUrl,
                    headers: flattenHeaders(req.headers),
                    ...(requestBody.length > 0
                      ? { body: requestBody.toString('utf8') }
                      : {}),
                  }
                : undefined;

              const trace: Trace = {
                id: traceId,
                method,
                route,
                statusCode,
                startedAt,
                durationMs,
                status,
                spans,
                anomalies,
                replayable: Boolean(replaySnapshot),
                ...(typeof req.headers['x-nerve-replay-of'] === 'string'
                  ? { replayOf: req.headers['x-nerve-replay-of'] }
                  : {}),
                metadata: {
                  headers: redactHeaders(req.headers),
                  query: queryObj,
                },
              };

              store.add(trace, replaySnapshot);
              emitNerve({ type: 'TRACE_COMPLETE', trace });
            } catch {
              // fail-safe isolation
            }
          });
        },
      );

      upstreamReq.on('error', (err) => {
        const durationMs = Number(
          (Number(process.hrtime.bigint() - startHr) / 1e6).toFixed(2),
        );
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        }
        res.end(
          JSON.stringify({
            error: 'Bad Gateway',
            message: err.message,
            target: target.origin,
          }),
        );

        const errSpan: Span = {
          id: rootSpanId,
          traceId,
          parentId: null,
          name: `${method} ${route}`,
          kind: 'http-in',
          startTime: 0,
          endTime: durationMs,
          durationMs,
          status: 'error',
          attributes: {
            'http.method': method,
            'http.route': route,
            'http.status_code': 502,
            'nerve.proxy_target': target.origin,
          },
          error: {
            name: err.name || 'ProxyError',
            message: err.message,
            stack: err.stack || err.message,
          },
        };
        const anomalies = analyzeTrace({
          id: traceId,
          statusCode: 502,
          durationMs,
          spans: [errSpan],
        });
        const trace: Trace = {
          id: traceId,
          method,
          route,
          statusCode: 502,
          startedAt,
          durationMs,
          status: 'error',
          spans: [errSpan],
          anomalies,
          replayable: false,
          metadata: {
            headers: redactHeaders(req.headers),
            query: queryObj,
          },
        };
        store.add(trace);
        emitNerve({ type: 'TRACE_COMPLETE', trace });
      });

      if (requestBody.length > 0) {
        upstreamReq.write(requestBody);
      }
      upstreamReq.end();
    });
  });

  await new Promise<void>((resolve, reject) => {
    proxyServer.once('error', reject);
    proxyServer.listen(listenPort, host, () => {
      proxyServer.off('error', reject);
      resolve();
    });
  });

  const addr = proxyServer.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : listenPort;
  const displayHost = host === '127.0.0.1' ? 'localhost' : host;

  return {
    proxyPort: actualPort,
    proxyUrl: `http://${displayHost}:${actualPort}`,
    targetUrl: target.origin,
    dashboardUrl: serverHandle?.url ?? null,
    dashboardPort: serverHandle?.port ?? null,
    store,
    async close() {
      await new Promise<void>((resolve) => {
        proxyServer.close(() => resolve());
      });
      await serverHandle?.close();
    },
  };
}
