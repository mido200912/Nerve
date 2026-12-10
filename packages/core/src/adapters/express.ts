import type { IncomingMessage } from 'node:http';
import type { NerveConfig } from '@nerve-xray/shared';
import {
  finishTrace,
  getContext,
  recordError,
  runWithContext,
  startSpan,
  startTrace,
} from '../context';
import { redactHeaders, redactQuery } from '../redactor';
import { captureReplaySnapshot, serializeReplayBody } from '../replay';
import { ensureRuntime } from '../runtime';
import { parseTraceparent } from '../traceparent';

export interface NerveRequest {
  method?: string;
  url?: string;
  originalUrl?: string;
  baseUrl?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
  socket?: IncomingMessage['socket'];
  route?: { path?: unknown };
}

export interface NerveResponse {
  statusCode: number;
  headersSent?: boolean;
  once(event: 'finish' | 'close', listener: () => void): unknown;
}

function byteLenOfChunk(chunk: unknown, encoding?: unknown): number {
  if (chunk === null || chunk === undefined) return 0;
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(chunk)) return chunk.length;
  if (chunk instanceof Uint8Array) return chunk.byteLength;
  if (typeof chunk === 'string') {
    return Buffer.byteLength(
      chunk,
      typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8',
    );
  }
  return 0;
}

export type NerveNext = (err?: unknown) => void;

function matchesIgnorePath(
  pathname: string,
  ignorePaths: Array<string | RegExp>,
): boolean {
  for (const rule of ignorePaths) {
    if (typeof rule === 'string') {
      if (pathname === rule || pathname.startsWith(`${rule}/`)) return true;
    } else if (rule.test(pathname)) {
      return true;
    }
  }
  return false;
}

function parseUrlParts(rawUrl: string | undefined): {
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
    return {
      pathname: rawUrl || '/',
      query: {},
    };
  }
}

export function createExpressMiddleware(
  config?: NerveConfig,
): (req: NerveRequest, res: NerveResponse, next: NerveNext) => void {
  const runtime = ensureRuntime(config);

  return function nerveMiddleware(
    req: NerveRequest,
    res: NerveResponse,
    next: NerveNext,
  ): void {
    if (!runtime.config.enabled) {
      next();
      return;
    }

    let activeTrace: ReturnType<typeof startTrace> | undefined;
    try {
      const existingCtx = getContext();
      if (existingCtx && !existingCtx.trace.finished) {
        // Already instrumented by preload HTTP hook; enrich route on finish without duplicating.
        res.once('finish', () => {
          try {
            const routePath = req.route?.path;
            if (typeof routePath === 'string') {
              const matched = `${req.baseUrl ?? ''}${routePath}` || '/';
              existingCtx.trace.route = matched;
              const root = existingCtx.trace.spans.get(existingCtx.trace.rootSpanId);
              if (root) {
                root.name = `${existingCtx.trace.method} ${matched}`;
              }
            }
            if (
              req.body !== undefined &&
              existingCtx.trace.replaySnapshot &&
              existingCtx.trace.replaySnapshot.body === undefined
            ) {
              existingCtx.trace.replaySnapshot.body = serializeReplayBody(req.body);
            }
          } catch {
            // Fail-safe isolation.
          }
        });
        next();
        return;
      }

      const rawUrl = req.originalUrl ?? req.url ?? '/';
      const { pathname, query } = parseUrlParts(rawUrl);

      if (matchesIgnorePath(pathname, runtime.config.ignorePaths)) {
        next();
        return;
      }

      const headers = req.headers ? redactHeaders(req.headers) : {};
      const rawReplayOf = req.headers?.['x-nerve-replay-of'];
      const replayOf =
        typeof rawReplayOf === 'string' && rawReplayOf.length > 0
          ? rawReplayOf
          : undefined;
      const rawTp = req.headers?.['traceparent'];
      const parsedTp = parseTraceparent(rawTp);
      const traceparentHeader =
        typeof rawTp === 'string' ? rawTp : Array.isArray(rawTp) ? rawTp[0] : undefined;
      const replaySnapshot = captureReplaySnapshot(req as IncomingMessage);

      activeTrace = startTrace({
        method: req.method ?? 'GET',
        route: pathname,
        headers,
        query,
        demoMode: runtime.config.demoMode,
        replayOf,
        traceparent: traceparentHeader,
        parentTraceId: parsedTp?.traceId,
        replaySnapshot,
      });

      const trace = activeTrace;
      let responseBytes = 0;
      try {
        const resRec = res as unknown as {
          headersSent?: boolean;
          setHeader?: (name: string, value: string) => unknown;
          write?: (...args: unknown[]) => boolean;
          end?: (...args: unknown[]) => unknown;
        };
        if (typeof resRec.setHeader === 'function' && !resRec.headersSent) {
          resRec.setHeader('x-nerve-trace-id', trace.id);
        }
        const origWrite = resRec.write;
        if (typeof origWrite === 'function') {
          resRec.write = function wrappedWrite(...args: unknown[]): boolean {
            try {
              responseBytes += byteLenOfChunk(args[0], args[1]);
            } catch {
              // ignore
            }
            return origWrite.apply(this, args);
          };
        }
        const origEnd = resRec.end;
        if (typeof origEnd === 'function') {
          resRec.end = function wrappedEnd(...args: unknown[]): unknown {
            try {
              if (typeof args[0] !== 'function') {
                responseBytes += byteLenOfChunk(args[0], args[1]);
              }
            } catch {
              // ignore
            }
            return origEnd.apply(this, args);
          };
        }
      } catch {
        // Fail-safe isolation.
      }

      const finalize = () => {
        try {
          if (
            req.body !== undefined &&
            trace.replaySnapshot &&
            trace.replaySnapshot.body === undefined
          ) {
            trace.replaySnapshot.body = serializeReplayBody(req.body);
          }
          const routePath = req.route?.path;
          const routeOverride =
            typeof routePath === 'string'
              ? `${req.baseUrl ?? ''}${routePath}` || '/'
              : undefined;
          finishTrace(trace, res.statusCode || 200, routeOverride, responseBytes);
        } catch {
          // Fail-safe isolation.
        }
      };

      res.once('finish', finalize);
      res.once('close', finalize);
    } catch {
      next();
      return;
    }

    runWithContext(
      { trace: activeTrace, spanId: activeTrace.rootSpanId },
      () => next(),
    );
  };
}

export function wrapMiddleware<
  Req extends NerveRequest = NerveRequest,
  Res extends NerveResponse = NerveResponse,
>(
  name: string,
  mw: (req: Req, res: Res, next: NerveNext) => unknown,
): (req: Req, res: Res, next: NerveNext) => unknown {
  return function nerveWrappedMiddleware(
    req: Req,
    res: Res,
    next: NerveNext,
  ): unknown {
    const parentCtx = getContext();
    if (!parentCtx || parentCtx.trace.finished) {
      return mw(req, res, next);
    }

    const handle = startSpan(name, 'middleware', {
      'middleware.name': name,
    });
    if (!handle) {
      return mw(req, res, next);
    }

    let nextCalled = false;
    const wrappedNext: NerveNext = (err?: unknown) => {
      if (nextCalled) return;
      nextCalled = true;
      if (err !== undefined) {
        handle.end('error', undefined, err);
      } else {
        handle.end('ok');
      }
      runWithContext(parentCtx, () => next(err));
    };

    try {
      res.once('finish', () => {
        if (!handle.isEnded) {
          handle.end('ok');
        }
      });
    } catch {
      // Fail-safe isolation.
    }

    let result: unknown;
    try {
      result = runWithContext(
        { trace: handle.trace, spanId: handle.id },
        () => mw(req, res, wrappedNext),
      );
    } catch (err) {
      if (!handle.isEnded) {
        handle.end('error', undefined, err);
      }
      throw err;
    }

    if (
      result !== null &&
      typeof result === 'object' &&
      typeof (result as PromiseLike<unknown>).then === 'function'
    ) {
      return (result as Promise<unknown>).then(
        (val) => val,
        (err: unknown) => {
          if (!handle.isEnded) {
            handle.end('error', undefined, err);
          }
          throw err;
        },
      );
    }

    return result;
  };
}

export function nerveErrorHandler(): (
  err: unknown,
  req: NerveRequest,
  res: NerveResponse,
  next: NerveNext,
) => void {
  // Express requires exactly 4 declared parameters on error-handling middleware.
  return function nerveExpressErrorHandler(
    err: unknown,
    _req: NerveRequest,
    _res: NerveResponse,
    next: NerveNext,
  ): void {
    recordError(err);
    next(err);
  };
}
