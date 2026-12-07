import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { Trace, WSMessage } from '@nerve-xray/shared';
import { WebSocket, WebSocketServer } from 'ws';
import { emitNerve, onNerveEvent } from './events';
import type { TraceStore } from './store';
import { NERVE_VERSION } from './version';

const MAX_PORT_ATTEMPTS = 20;
const HEARTBEAT_MS = 25_000;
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

        if (method === 'GET' && pathname === '/__nerve/api/health') {
          sendJson(res, 200, {
            ok: true,
            version: NERVE_VERSION,
            traces: opts.store.size,
          });
          return;
        }

        if (method === 'GET' && pathname === '/__nerve/api/traces') {
          sendJson(res, 200, opts.store.list());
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
