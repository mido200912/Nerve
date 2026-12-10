import { getContext, startSpan, type SpanHandle } from '../context';
import { redactUrl } from '../redactor';
import { formatTraceparent } from '../traceparent';
import {
  detectLlmProvider,
  extractLlmRequestMeta,
  extractLlmResponseMetrics,
} from './llm';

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
      let llmProvider: ReturnType<typeof detectLlmProvider> = null;
      let llmModel = 'unknown';
      const reqStartMs = performance.now();
      let forwardedInit = init;

      try {
        const info = extractFetchInfo(input, init);
        llmProvider = detectLlmProvider(info.url);
        const llmReq = llmProvider
          ? extractLlmRequestMeta(info.url, init?.body)
          : null;
        if (llmReq) {
          llmModel = llmReq.model;
        }

        const tp = formatTraceparent(ctx.trace.id, ctx.spanId, true);
        if (typeof Headers !== 'undefined' && typeof input === 'string') {
          try {
            const headers = new Headers(init?.headers);
            if (!headers.has('traceparent')) {
              headers.set('traceparent', tp);
              forwardedInit = { ...(init ?? {}), headers };
            }
          } catch {
            // Preserve caller init untouched on exotic headers
          }
        }

        const spanKind = llmProvider ? 'llm' : 'http-out';
        const spanName = llmProvider
          ? `LLM ${llmProvider}:${llmModel}`
          : `${info.method} ${info.host}${info.pathname}`;

        handle = startSpan(spanName, spanKind, {
          'http.method': info.method,
          'http.url': redactUrl(info.url),
          'http.host': info.host,
          traceparent: tp,
          ...(llmProvider
            ? {
                'llm.provider': llmProvider,
                'llm.model': llmModel,
                ...(llmReq?.streaming ? { 'llm.streaming': true } : {}),
              }
            : {}),
        });
      } catch {
        handle = null;
      }

      if (!handle) {
        return origFetch.call(this, input, forwardedInit);
      }

      const activeHandle = handle;
      return origFetch.call(this, input, forwardedInit).then(
        async (response) => {
          try {
            const status = response.status;
            const spanStatus =
              status >= 500 ? 'error' : status >= 400 ? 'warning' : 'ok';
            const baseAttrs: Record<string, string | number | boolean | null> = {
              'http.status_code': status,
            };

            if (llmProvider) {
              const ttftMs = Math.round((performance.now() - reqStartMs) * 10) / 10;
              baseAttrs['llm.ttftMs'] = ttftMs;
              try {
                const rawBody = await response.clone().text();
                const metrics = extractLlmResponseMetrics(
                  llmProvider,
                  llmModel,
                  rawBody,
                  ttftMs,
                );
                if (metrics) {
                  baseAttrs['llm.model'] = metrics.model;
                  if (metrics.promptTokens !== undefined) {
                    baseAttrs['llm.promptTokens'] = metrics.promptTokens;
                  }
                  if (metrics.completionTokens !== undefined) {
                    baseAttrs['llm.completionTokens'] = metrics.completionTokens;
                  }
                  if (metrics.totalTokens !== undefined) {
                    baseAttrs['llm.totalTokens'] = metrics.totalTokens;
                  }
                  if (metrics.estimatedCostUsd !== undefined) {
                    baseAttrs['llm.costUsd'] = metrics.estimatedCostUsd;
                  }
                }
              } catch {
                // Fail-safe: never fail caller response if clone/text fails.
              }
            }

            activeHandle.end(spanStatus, baseAttrs);
          } catch {
            // Fail-safe isolation.
          }
          return response;
        },
        (err: unknown) => {
          activeHandle.end('error', undefined, err);
          throw err;
        },
      );
    };
  } catch {
    // Fail-safe isolation.
  }
}
