import http from 'node:http';
import https from 'node:https';
import moduleApi from 'node:module';
import { getContext, startSpan, type SpanHandle } from '../context';
import { redactUrl } from '../redactor';
import { formatTraceparent } from '../traceparent';

const HTTP_PATCHED_KEY = Symbol.for('nerve-xray.httpPatched');

function extractRequestMeta(
  protocol: 'http:' | 'https:',
  args: unknown[],
): { method: string; host: string; pathname: string; fullUrl: string } {
  let urlObj: URL | undefined;
  let opts: http.RequestOptions | undefined;

  const first = args[0];
  const second = args[1];

  if (typeof first === 'string') {
    try {
      urlObj = new URL(first);
    } catch {
      urlObj = undefined;
    }
    if (second && typeof second === 'object' && typeof second !== 'function') {
      opts = second as http.RequestOptions;
    }
  } else if (first instanceof URL) {
    urlObj = first;
    if (second && typeof second === 'object' && typeof second !== 'function') {
      opts = second as http.RequestOptions;
    }
  } else if (first && typeof first === 'object') {
    opts = first as http.RequestOptions;
  }

  const method = (opts?.method || 'GET').toUpperCase();
  const host =
    urlObj?.host ||
    String(opts?.hostname || opts?.host || 'localhost') +
      (opts?.port ? `:${String(opts.port)}` : '');
  const rawPath = urlObj
    ? `${urlObj.pathname}${urlObj.search}`
    : String(opts?.path || '/');
  const pathname = urlObj?.pathname || rawPath.split('?')[0] || '/';
  const fullUrl = urlObj ? urlObj.toString() : `${protocol}//${host}${rawPath}`;

  return { method, host, pathname, fullUrl };
}

function wrapHttpModule(
  mod: typeof http | typeof https,
  protocol: 'http:' | 'https:',
): void {
  const origRequest = mod.request;
  const origGet = mod.get;

  function patchMethod(
    orig: (...args: unknown[]) => http.ClientRequest,
  ): (...args: unknown[]) => http.ClientRequest {
    return function nerveHttpRequest(this: unknown, ...args: unknown[]): http.ClientRequest {
      const ctx = getContext();
      if (!ctx || ctx.trace.finished) {
        return orig.apply(this, args);
      }

      let handle: SpanHandle | null = null;
      let tp = '';
      try {
        const meta = extractRequestMeta(protocol, args);
        tp = formatTraceparent(ctx.trace.id, ctx.spanId, true);
        handle = startSpan(`${meta.method} ${meta.host}${meta.pathname}`, 'http-out', {
          'http.method': meta.method,
          'http.url': redactUrl(meta.fullUrl),
          'http.host': meta.host,
          traceparent: tp,
        });
      } catch {
        handle = null;
      }

      const req = orig.apply(this, args);
      if (!handle) {
        return req;
      }

      try {
        if (tp && !req.headersSent && !req.getHeader('traceparent')) {
          req.setHeader('traceparent', tp);
        }
      } catch {
        // Ignore immutable header errors.
      }

      const spanHandle = handle;
      try {
        req.once('response', (res) => {
          const status = res.statusCode ?? 200;
          const spanStatus =
            status >= 500 ? 'error' : status >= 400 ? 'warning' : 'ok';
          const finish = () => {
            spanHandle.end(spanStatus, { 'http.status_code': status });
          };
          res.once('end', finish);
          res.once('close', finish);
        });
        req.once('error', (err) => {
          spanHandle.end('error', undefined, err);
        });
      } catch {
        // Fail-safe isolation.
      }
      return req;
    };
  }

  (mod as { request: unknown }).request = patchMethod(
    origRequest as (...args: unknown[]) => http.ClientRequest,
  );
  (mod as { get: unknown }).get = patchMethod(
    origGet as (...args: unknown[]) => http.ClientRequest,
  );
}

export function installHttpCollector(): void {
  try {
    const g = globalThis as Record<symbol, unknown>;
    if (g[HTTP_PATCHED_KEY]) return;
    g[HTTP_PATCHED_KEY] = true;

    wrapHttpModule(http, 'http:');
    wrapHttpModule(https, 'https:');
    moduleApi.syncBuiltinESMExports();
  } catch {
    // Fail-safe isolation.
  }
}
