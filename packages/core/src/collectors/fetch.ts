import { getContext, startSpan, type SpanHandle } from '../context';
import { redactUrl } from '../redactor';

const FETCH_PATCHED_KEY = Symbol.for('nerve-xray.fetchPatched');
const ORIG_FETCH_KEY = Symbol.for('nerve-xray.origFetch');

function extractFetchInfo(
  input: string | URL | Request,
  init?: RequestInit,
): { method: string; url: string; host: string; pathname: string } {
  let rawUrl = '';
  let method = init?.method;

  if (typeof input === 'string') {
    rawUrl = input;
  } else if (input instanceof URL) {
    rawUrl = input.toString();
  } else if (typeof input === 'object' && input !== null && 'url' in input) {
    rawUrl = String((input as { url: unknown }).url);
    if (!method && 'method' in input) {
      method = String((input as { method: unknown }).method);
    }
  }

  const finalMethod = (method || 'GET').toUpperCase();
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    return {
      method: finalMethod,
      url: parsed.toString(),
      host: parsed.host || 'localhost',
      pathname: parsed.pathname || '/',
    };
  } catch {
    return {
      method: finalMethod,
      url: rawUrl,
      host: 'unknown',
      pathname: rawUrl || '/',
    };
  }
}

export function installFetchCollector(): void {
  try {
    const g = globalThis as Record<symbol, unknown>;
    if (g[FETCH_PATCHED_KEY]) return;
    if (typeof globalThis.fetch !== 'function') return;

    const origFetch = globalThis.fetch;
    g[ORIG_FETCH_KEY] = origFetch;
    g[FETCH_PATCHED_KEY] = true;

    globalThis.fetch = function nerveFetch(
      this: unknown,
      input: string | URL | Request,
      init?: RequestInit,
    ): Promise<Response> {
      const ctx = getContext();
      if (!ctx || ctx.trace.finished) {
        return origFetch.call(this, input, init);
      }

      let handle: SpanHandle | null = null;
      try {
        const info = extractFetchInfo(input, init);
        handle = startSpan(`${info.method} ${info.host}${info.pathname}`, 'http-out', {
          'http.method': info.method,
          'http.url': redactUrl(info.url),
          'http.host': info.host,
        });
      } catch {
        handle = null;
      }

      if (!handle) {
        return origFetch.call(this, input, init);
      }

      return origFetch.call(this, input, init).then(
        (response) => {
          try {
            const status = response.status;
            const spanStatus =
              status >= 500 ? 'error' : status >= 400 ? 'warning' : 'ok';
            handle?.end(spanStatus, { 'http.status_code': status });
          } catch {
            // Fail-safe isolation.
          }
          return response;
        },
        (err: unknown) => {
          handle?.end('error', undefined, err);
          throw err;
        },
      );
    };
  } catch {
    // Fail-safe isolation.
  }
}
