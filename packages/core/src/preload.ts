import http from 'node:http';
import https from 'node:https';
import moduleApi from 'node:module';
import { installAutoDbCollectors } from './collectors/auto-db';
import {
  finishTrace,
  getContext,
  runWithContext,
  startTrace,
} from './context';
import { redactHeaders, redactQuery } from './redactor';
import { captureReplaySnapshot, serializeReplayBody } from './replay';
import { ensureRuntime } from './runtime';
import { parseTraceparent } from './traceparent';

function chunkByteLength(chunk: unknown, encoding?: unknown): number {
  if (chunk === null || chunk === undefined) return 0;
  if (Buffer.isBuffer(chunk)) return chunk.length;
  if (chunk instanceof Uint8Array) return chunk.byteLength;
  if (typeof chunk === 'string') {
    return Buffer.byteLength(
      chunk,
      typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8',
    );
  }
  return 0;
}

const PRELOAD_KEY = Symbol.for('nerve-xray.preloadActive');
const SERVER_PATCHED_KEY = Symbol.for('nerve-xray.httpServerPatched');

function isPackageManagerWrapper(): boolean {
  const entry = (process.argv[1] ?? '').replace(/\\/g, '/').toLowerCase();
  if (!entry) return false;
  return (
    entry.endsWith('/npm-cli.js') ||
    entry.endsWith('/npx-cli.js') ||
    entry.includes('/pnpm/') ||
    entry.includes('/yarn/') ||
    entry.includes('/corepack/')
  );
}

function parseRequestParts(rawUrl: string | undefined): {
  pathname: string;
  query: Record<string, string>;
} {
  try {
    const parsed = new URL(rawUrl || '/', 'http://localhost');
    return {
      pathname: parsed.pathname || '/',
      query: redactQuery(parsed.searchParams),
    };
  } catch {
    return { pathname: rawUrl || '/', query: {} };
  }
}

function patchHttpServerEmit(
  ServerCtor: typeof http.Server | typeof https.Server,
  ignorePaths: Array<string | RegExp>,
  demoMode: boolean,
): void {
  const proto = ServerCtor.prototype as unknown as Record<string, unknown> &
    Record<symbol, unknown>;
  if (!proto || proto[SERVER_PATCHED_KEY]) return;
  proto[SERVER_PATCHED_KEY] = true;

  const origEmit = proto.emit as (
    this: unknown,
    event: string | symbol,
    ...args: unknown[]
  ) => boolean;

  proto.emit = function nerveServerEmit(
    this: unknown,
    event: string | symbol,
    ...args: unknown[]
  ): boolean {
    if (event !== 'request') {
      return origEmit.apply(this, [event, ...args]);
    }

    const req = args[0] as
      | (http.IncomingMessage & {
          originalUrl?: string;
          baseUrl?: string;
          body?: unknown;
          route?: { path?: unknown };
        })
      | undefined;
    const res = args[1] as http.ServerResponse | undefined;

    if (!req || !res) {
      return origEmit.apply(this, [event, ...args]);
    }

    const existing = getContext();
    if (existing && !existing.trace.finished) {
      return origEmit.apply(this, [event, ...args]);
    }

    let trace: ReturnType<typeof startTrace> | undefined;
    try {
      const rawUrl = req.originalUrl ?? req.url ?? '/';
      const { pathname, query } = parseRequestParts(rawUrl);

      for (const rule of ignorePaths) {
        if (typeof rule === 'string') {
          if (pathname === rule || pathname.startsWith(`${rule}/`)) {
            return origEmit.apply(this, [event, ...args]);
          }
        } else if (rule.test(pathname)) {
          return origEmit.apply(this, [event, ...args]);
        }
      }

      const rawReplayOf = req.headers?.['x-nerve-replay-of'];
      const replayOf =
        typeof rawReplayOf === 'string' && rawReplayOf.length > 0
          ? rawReplayOf
          : undefined;
      const rawTp = req.headers?.['traceparent'];
      const parsedTp = parseTraceparent(rawTp);
      const traceparentHeader =
        typeof rawTp === 'string' ? rawTp : Array.isArray(rawTp) ? rawTp[0] : undefined;

      trace = startTrace({
        method: req.method ?? 'GET',
        route: pathname,
        headers: req.headers ? redactHeaders(req.headers) : {},
        query,
        demoMode,
        replayOf,
        traceparent: traceparentHeader,
        parentTraceId: parsedTp?.traceId,
        replaySnapshot: captureReplaySnapshot(req),
      });

      const active = trace;
      let responseBytes = 0;
      try {
        if (!res.headersSent) {
          res.setHeader('x-nerve-trace-id', active.id);
        }
        const origWrite = res.write.bind(res);
        res.write = ((...writeArgs: unknown[]) => {
          try {
            responseBytes += chunkByteLength(writeArgs[0], writeArgs[1]);
          } catch {
            // ignore
          }
          return (origWrite as (...a: unknown[]) => boolean)(...writeArgs);
        }) as typeof res.write;
        const origEnd = res.end.bind(res);
        res.end = ((...endArgs: unknown[]) => {
          try {
            if (typeof endArgs[0] !== 'function') {
              responseBytes += chunkByteLength(endArgs[0], endArgs[1]);
            }
          } catch {
            // ignore
          }
          return (origEnd as (...a: unknown[]) => http.ServerResponse)(...endArgs);
        }) as typeof res.end;
      } catch {
        // Fail-safe isolation.
      }

      const finalize = () => {
        try {
          if (
            req.body !== undefined &&
            active.replaySnapshot &&
            active.replaySnapshot.body === undefined
          ) {
            active.replaySnapshot.body = serializeReplayBody(req.body);
          }
          const routePath = req.route?.path;
          const routeOverride =
            typeof routePath === 'string'
              ? `${req.baseUrl ?? ''}${routePath}` || '/'
              : undefined;
          finishTrace(active, res.statusCode || 200, routeOverride, responseBytes);
        } catch {
          // Fail-safe isolation.
        }
      };

      res.once('finish', finalize);
      res.once('close', finalize);
    } catch {
      return origEmit.apply(this, [event, ...args]);
    }

    return runWithContext(
      { trace, spanId: trace.rootSpanId },
      () => origEmit.apply(this, [event, ...args]),
    );
  };
}

export function initPreload(): void {
  try {
    if (isPackageManagerWrapper()) return;

    const g = globalThis as Record<symbol, unknown>;
    if (g[PRELOAD_KEY]) return;
    g[PRELOAD_KEY] = true;

    const activePid = process.env.NERVE_ACTIVE_PID;
    const isNestedChild =
      Boolean(activePid) && activePid !== String(process.pid);
    if (!activePid) {
      process.env.NERVE_ACTIVE_PID = String(process.pid);
    }

    const port = Number(process.env.NERVE_PORT ?? 4319);
    const autoOpen = process.env.NERVE_OPEN === '1';
    const silent = process.env.NERVE_SILENT === '1' || isNestedChild;

    const runtime = ensureRuntime({
      port: Number.isFinite(port) && port > 0 ? port : 4319,
      autoOpen: isNestedChild ? false : autoOpen,
      server: !isNestedChild,
      silent,
    });

    if (runtime.config.enabled) {
      patchHttpServerEmit(
        http.Server,
        runtime.config.ignorePaths,
        runtime.config.demoMode,
      );
      patchHttpServerEmit(
        https.Server,
        runtime.config.ignorePaths,
        runtime.config.demoMode,
      );
      installAutoDbCollectors();
      moduleApi.syncBuiltinESMExports();
    }
  } catch {
    // Fail-safe isolation: never crash host process on preload.
  }
}

initPreload();
