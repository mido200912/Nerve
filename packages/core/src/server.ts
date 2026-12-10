import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { SupportedIDE, Trace, WSMessage } from '@nerve-xray/shared';
import { WebSocket, WebSocketServer } from 'ws';
import { openInEditor } from './editor';
import { emitNerve, onNerveEvent } from './events';
import { explainSqlQuery } from './explain';
import { getMcpInfo, handleMcpRequest } from './mcp/server';
import { getCurrentRuntimeHealth } from './monitors/runtime';
import { ingestOtlpTraces } from './otlp';
import { replayTrace } from './replay';
import { computeRouteStats, type RouteStatsSort } from './stats';
import type { TraceStore } from './store';
import { runStressReplay } from './stress';
import { linkDistributedTraces } from './traceparent';
import { NERVE_VERSION } from './version';

const MAX_PORT_ATTEMPTS = 20;
const HEARTBEAT_MS = 25_000;
const HEALTH_BROADCAST_MS = 2_000;
const MAX_JSON_BODY_BYTES = 64 * 1024;
const MAX_WS_BUFFERED_BYTES = 8 * 1024 * 1024;
const ALLOWED_LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
};

export interface NerveServerHandle {
  port: number;
  url: string;
  close(): Promise<void>;
}

export interface StartNerveServerOptions {
  port: number;
  host: string;
  store: TraceStore;
  getInit: () => {
    traces: Trace[];
    projectRoot: string;
    demoEndpoints?: string[];
  };
}

export function getUiDir(): string {
  return path.join(__dirname, 'ui');
}

function extractHostname(rawHostHeader: string | undefined): string | null {
  if (!rawHostHeader) return null;
  try {
    return new URL(`http://${rawHostHeader}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function extractOriginHostname(originHeader: string | undefined): string | null {
  if (!originHeader) return null;
  try {
    return new URL(originHeader).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isLocalRequestAllowed(req: http.IncomingMessage): boolean {
  const hostName = extractHostname(req.headers.host);
  if (!hostName || !ALLOWED_LOCAL_HOSTS.has(hostName)) {
    return false;
  }
  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && originHeader.length > 0) {
    const originHost = extractOriginHostname(originHeader);
    if (!originHost || !ALLOWED_LOCAL_HOSTS.has(originHost)) {
      return false;
    }
  }
  return true;
}

function applySecurityHeaders(res: http.ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
): void {
  applySecurityHeaders(res);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  res.end(JSON.stringify(body));
}

function readJsonBody(
  req: http.IncomingMessage,
  maxBytes = MAX_JSON_BODY_BYTES,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      total += buf.length;
      if (total > maxBytes) {
        settled = true;
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function listenOnPort(
  server: http.Server,
  port: number,
  host: string,
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException) => {
      server.off('listening', onListening);
      if (err.code === 'EADDRINUSE') {
        resolve(false);
      } else {
        reject(err);
      }
    };
    const onListening = () => {
      server.off('error', onError);
      resolve(true);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

function serveStaticUi(req: http.IncomingMessage, res: http.ServerResponse): void {
  applySecurityHeaders(res);
  const uiDir = path.resolve(getUiDir());

  let pathname = '/';
  try {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    pathname = decodeURIComponent(parsed.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let targetPath = path.resolve(uiDir, relative);

  if (targetPath !== uiDir && !targetPath.startsWith(`${uiDir}${path.sep}`)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  let isFallback = false;
  try {
    const stat = fs.statSync(targetPath);
    if (stat.isDirectory()) {
      targetPath = path.join(uiDir, 'index.html');
      isFallback = true;
    }
  } catch {
    targetPath = path.join(uiDir, 'index.html');
    isFallback = true;
  }

  if (!fs.existsSync(targetPath)) {
    res.writeHead(503, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
    });
    res.end(
      '<!doctype html><html><body style="background:#09090b;color:#fafafa;font-family:monospace;padding:32px"><h1>UI bundle not built &mdash; run npm run build</h1></body></html>',
    );
    return;
  }

  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  const relFromUi = path.relative(uiDir, targetPath).replace(/\\/g, '/');
  const isImmutableAsset = !isFallback && relFromUi.startsWith('assets/');

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': isImmutableAsset
      ? 'public, max-age=31536000, immutable'
      : 'no-cache',
  });

  const stream = fs.createReadStream(targetPath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end('Internal Error');
  });
  stream.pipe(res);
}

export async function startNerveServer(
  opts: StartNerveServerOptions,
): Promise<NerveServerHandle | null> {
  try {
    const wss = new WebSocketServer({ noServer: true });
    const aliveClients = new WeakMap<WebSocket, boolean>();

    const server = http.createServer((req, res) => {
      try {
        const method = (req.method ?? 'GET').toUpperCase();
        let pathname = '/';
        try {
          pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
        } catch {
          pathname = '/';
        }

        if (
          method === 'GET' &&
          (pathname === '/__nerve/api/health' || pathname === '/api/health')
        ) {
          const addr = server.address();
          const activePort =
            typeof addr === 'object' && addr ? addr.port : opts.port;
          sendJson(res, 200, {
            ok: true,
            version: NERVE_VERSION,
            traces: opts.store.size,
            otlpEndpoint: `http://127.0.0.1:${activePort}/v1/traces`,
            mcpEndpoint: `http://127.0.0.1:${activePort}/mcp`,
          });
          return;
        }

        if (
          method === 'GET' &&
          (pathname === '/__nerve/api/traces' || pathname === '/api/traces')
        ) {
          sendJson(res, 200, opts.store.list());
          return;
        }

        if (
          method === 'GET' &&
          (pathname === '/__nerve/api/stats' || pathname === '/api/stats')
        ) {
          let sortBy: RouteStatsSort = 'p95';
          try {
            const sp = new URL(req.url || '/', 'http://127.0.0.1').searchParams.get('sortBy');
            if (sp === 'errors' || sp === 'anomalies' || sp === 'count' || sp === 'p95') {
              sortBy = sp;
            }
          } catch {
            // default p95
          }
          const traces = opts.store.list();
          sendJson(res, 200, {
            totalTraces: traces.length,
            routes: computeRouteStats(traces, sortBy),
            distributedLinks: linkDistributedTraces(traces),
          });
          return;
        }

        if (
          method === 'GET' &&
          (pathname === '/api/export' || pathname === '/__nerve/api/export')
        ) {
          applySecurityHeaders(res);
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': 'attachment; filename="nerve-traces.nerve.json"',
            'Cache-Control': 'no-cache',
          });
          res.end(
            JSON.stringify(
              {
                schema: 'nerve-snapshot/v1',
                version: NERVE_VERSION,
                exportedAt: Date.now(),
                traces: opts.store.list(),
              },
              null,
              2,
            ),
          );
          return;
        }

        if (
          method === 'POST' &&
          (pathname === '/api/import' || pathname === '/__nerve/api/import')
        ) {
          if (!isLocalRequestAllowed(req)) {
            sendJson(res, 403, { error: 'Forbidden origin or host' });
            return;
          }
          void readJsonBody(req, 4 * 1024 * 1024)
            .then((raw) => {
              const body =
                raw && typeof raw === 'object'
                  ? (raw as { traces?: unknown[] })
                  : {};
              const incoming = Array.isArray(body.traces) ? body.traces : [];
              let imported = 0;
              for (const item of incoming) {
                if (!item || typeof item !== 'object') continue;
                const t = item as Trace;
                if (
                  typeof t.id !== 'string' ||
                  typeof t.method !== 'string' ||
                  typeof t.route !== 'string' ||
                  !Array.isArray(t.spans)
                ) {
                  continue;
                }
                opts.store.add(t);
                emitNerve({ type: 'TRACE_COMPLETE', trace: t });
                imported += 1;
              }
              sendJson(res, 200, { ok: true, imported });
            })
            .catch((err: unknown) => {
              sendJson(res, 400, {
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              });
            });
          return;
        }

        if (
          method === 'POST' &&
          (pathname === '/v1/traces' || pathname === '/__nerve/v1/traces')
        ) {
          if (!isLocalRequestAllowed(req)) {
            sendJson(res, 403, { error: 'Forbidden origin or host' });
            return;
          }
          void readJsonBody(req, 2 * 1024 * 1024)
            .then((raw) => {
              const traces = ingestOtlpTraces(raw, opts.getInit().projectRoot);
              for (const trace of traces) {
                opts.store.add(trace);
                emitNerve({ type: 'TRACE_COMPLETE', trace });
              }
              sendJson(res, 200, {
                partialSuccess: {},
                ingestedTraces: traces.length,
              });
            })
            .catch((err: unknown) => {
              sendJson(res, 400, {
                error: err instanceof Error ? err.message : String(err),
              });
            });
          return;
        }

        if (method === 'DELETE' && pathname === '/__nerve/api/traces') {
          if (!isLocalRequestAllowed(req)) {
            sendJson(res, 403, { error: 'Forbidden origin or host' });
            return;
          }
          opts.store.clear();
          emitNerve({ type: 'TRACES_CLEARED' });
          sendJson(res, 200, { ok: true });
          return;
        }

        const replayMatch = /^\/(?:__nerve\/)?api\/traces\/([^/]+)\/replay$/.exec(
          pathname,
        );
        if (method === 'POST' && replayMatch) {
          if (!isLocalRequestAllowed(req)) {
            sendJson(res, 403, { error: 'Forbidden origin or host' });
            return;
          }
          const traceId = decodeURIComponent(replayMatch[1]!);
          void replayTrace(traceId, opts.store)
            .then((result) => {
              sendJson(res, 200, result);
            })
            .catch((err: unknown) => {
              sendJson(res, 400, {
                error: err instanceof Error ? err.message : String(err),
              });
            });
          return;
        }

        const stressMatch = /^\/(?:__nerve\/)?api\/traces\/([^/]+)\/stress$/.exec(
          pathname,
        );
        if (method === 'POST' && stressMatch) {
          if (!isLocalRequestAllowed(req)) {
            sendJson(res, 403, { error: 'Forbidden origin or host' });
            return;
          }
          const traceId = decodeURIComponent(stressMatch[1]!);
          void readJsonBody(req)
            .catch(() => ({}))
            .then(async (raw) => {
              const body = (raw && typeof raw === 'object' ? raw : {}) as Record<
                string,
                unknown
              >;
              const concurrency =
                typeof body.concurrency === 'number' ? body.concurrency : 25;
              const requests =
                typeof body.requests === 'number' ? body.requests : concurrency;
              const result = await runStressReplay(traceId, opts.store, {
                concurrency,
                requests,
              });
              sendJson(res, 200, result);
            })
            .catch((err: unknown) => {
              sendJson(res, 400, {
                error: err instanceof Error ? err.message : String(err),
              });
            });
          return;
        }

        if (
          method === 'POST' &&
          (pathname === '/api/explain' || pathname === '/__nerve/api/explain')
        ) {
          if (!isLocalRequestAllowed(req)) {
            sendJson(res, 403, { error: 'Forbidden origin or host' });
            return;
          }
          void readJsonBody(req)
            .then(async (raw) => {
              const body = (raw && typeof raw === 'object' ? raw : {}) as Record<
                string,
                unknown
              >;
              const sql = typeof body.sql === 'string' ? body.sql : '';
              if (!sql.trim()) {
                sendJson(res, 400, { error: 'sql is required' });
                return;
              }
              const result = await explainSqlQuery(sql);
              sendJson(res, 200, result);
            })
            .catch((err: unknown) => {
              sendJson(res, 400, {
                error: err instanceof Error ? err.message : String(err),
              });
            });
          return;
        }

        if (
          method === 'POST' &&
          (pathname === '/api/open-editor' || pathname === '/__nerve/api/open-editor')
        ) {
          if (!isLocalRequestAllowed(req)) {
            sendJson(res, 403, { error: 'Forbidden origin or host' });
            return;
          }
          void readJsonBody(req)
            .then(async (raw) => {
              const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<
                string,
                unknown
              >;
              const ide = (typeof payload.ide === 'string'
                ? payload.ide
                : 'vscode') as SupportedIDE;
              const filePath =
                typeof payload.filePath === 'string' ? payload.filePath : '';
              const line = typeof payload.line === 'number' ? payload.line : 1;
              const column =
                typeof payload.column === 'number' ? payload.column : 1;
              const customCommand =
                typeof payload.customCommand === 'string'
                  ? payload.customCommand
                  : undefined;
              const result = await openInEditor({
                ide,
                filePath,
                line,
                column,
                customCommand,
                projectRoot: opts.getInit().projectRoot,
              });
              sendJson(res, result.error ? 400 : 200, result);
            })
            .catch((err: unknown) => {
              sendJson(res, 400, {
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              });
            });
          return;
        }

        if (method === 'GET' && pathname === '/mcp/info') {
          const addr = server.address();
          const activePort =
            typeof addr === 'object' && addr ? addr.port : opts.port;
          sendJson(res, 200, getMcpInfo(activePort));
          return;
        }

        if (method === 'POST' && pathname === '/mcp') {
          if (!isLocalRequestAllowed(req)) {
            sendJson(res, 403, { error: 'Forbidden origin or host' });
            return;
          }
          void readJsonBody(req, 256 * 1024)
            .then(async (raw) => {
              const rpcRes = await handleMcpRequest(raw, {
                store: opts.store,
                projectRoot: opts.getInit().projectRoot,
              });
              if (rpcRes === null) {
                applySecurityHeaders(res);
                res.writeHead(204);
                res.end();
                return;
              }
              sendJson(res, 200, rpcRes);
            })
            .catch((err: unknown) => {
              sendJson(res, 400, {
                jsonrpc: '2.0',
                id: null,
                error: {
                  code: -32700,
                  message: err instanceof Error ? err.message : 'Parse error',
                },
              });
            });
          return;
        }

        if (method === 'GET' || method === 'HEAD') {
          serveStaticUi(req, res);
          return;
        }

        applySecurityHeaders(res);
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
      } catch {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        res.end('Internal Server Error');
      }
    });

    server.on('upgrade', (req, socket, head) => {
      try {
        let pathname = '/';
        try {
          pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
        } catch {
          pathname = '/';
        }

        if (pathname !== '/__nerve/ws') {
          socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
          socket.destroy();
          return;
        }

        if (!isLocalRequestAllowed(req)) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }

        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      } catch {
        socket.destroy();
      }
    });

    wss.on('connection', (ws) => {
      aliveClients.set(ws, true);
      ws.on('pong', () => {
        aliveClients.set(ws, true);
      });
      try {
        const init = opts.getInit();
        const msg: WSMessage = {
          type: 'INIT',
          traces: init.traces,
          projectRoot: init.projectRoot,
          ...(init.demoEndpoints ? { demoEndpoints: init.demoEndpoints } : {}),
        };
        ws.send(JSON.stringify(msg));
      } catch {
        // Ignore initial send failures.
      }
    });

    const unsubscribe = onNerveEvent((msg) => {
      if (wss.clients.size === 0) return;
      const payload = JSON.stringify(msg);
      for (const client of wss.clients) {
        if (client.readyState !== WebSocket.OPEN) continue;
        if (client.bufferedAmount > MAX_WS_BUFFERED_BYTES) continue;
        try {
          client.send(payload);
        } catch {
          // Ignore individual client send errors.
        }
      }
    });

    const heartbeat = setInterval(() => {
      for (const client of wss.clients) {
        if (aliveClients.get(client) === false) {
          client.terminate();
          continue;
        }
        aliveClients.set(client, false);
        try {
          client.ping();
        } catch {
          // Ignore ping error.
        }
      }
    }, HEARTBEAT_MS);
    heartbeat.unref();

    const healthTimer = setInterval(() => {
      if (wss.clients.size === 0) return;
      try {
        const health = getCurrentRuntimeHealth();
        emitNerve({
          type: 'RUNTIME_HEALTH',
          eventLoopLagMs: health.eventLoopLagMs,
          heapUsedMb: health.heapUsedMb,
        });
      } catch {
        // Ignore health broadcast error.
      }
    }, HEALTH_BROADCAST_MS);
    healthTimer.unref();

    let boundPort: number | null = null;
    for (let i = 0; i < MAX_PORT_ATTEMPTS; i += 1) {
      const candidate = opts.port + i;
      const ok = await listenOnPort(server, candidate, opts.host);
      if (ok) {
        boundPort = candidate;
        break;
      }
    }

    if (boundPort === null) {
      clearInterval(heartbeat);
      clearInterval(healthTimer);
      unsubscribe();
      console.warn(
        `[nerve-xray] Could not bind dashboard server on ports ${opts.port}-${opts.port + MAX_PORT_ATTEMPTS - 1}. Continuing without UI server.`,
      );
      return null;
    }

    server.unref();
    const displayHost = opts.host === '127.0.0.1' ? 'localhost' : opts.host;
    const url = `http://${displayHost}:${boundPort}`;

    return {
      port: boundPort,
      url,
      async close() {
        clearInterval(heartbeat);
        clearInterval(healthTimer);
        unsubscribe();
        for (const client of wss.clients) {
          try {
            client.terminate();
          } catch {
            // Ignore.
          }
        }
        await new Promise<void>((resolve) => {
          wss.close(() => {
            server.close(() => resolve());
          });
        });
      },
    };
  } catch (err) {
    console.warn(
      `[nerve-xray] Failed to start dashboard server: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
}
