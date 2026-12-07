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
import { ensureRuntime } from '../runtime';

export interface NerveRequest {
  method?: string;
  url?: string;
  originalUrl?: string;
  baseUrl?: string;
  headers?: Record<string, string | string[] | undefined>;
  route?: { path?: unknown };
}

export interface NerveResponse {
  statusCode: number;
  once(event: 'finish' | 'close', listener: () => void): unknown;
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
      const rawUrl = req.originalUrl ?? req.url ?? '/';
      const { pathname, query } = parseUrlParts(rawUrl);

      if (matchesIgnorePath(pathname, runtime.config.ignorePaths)) {
        next();
        return;
      }

      const headers = req.headers ? redactHeaders(req.headers) : {};
      activeTrace = startTrace({
        method: req.method ?? 'GET',
        route: pathname,
        headers,
        query,
        demoMode: runtime.config.demoMode,
      });

      const trace = activeTrace;
      const finalize = () => {
        try {
          const routePath = req.route?.path;
          const routeOverride =
            typeof routePath === 'string'
              ? `${req.baseUrl ?? ''}${routePath}` || '/'
              : undefined;
          finishTrace(trace, res.statusCode || 200, routeOverride);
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
