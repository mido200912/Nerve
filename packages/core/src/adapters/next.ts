import type { NerveConfig } from '@nerve-xray/shared';
import {
  finishTrace,
  recordError,
  runWithContext,
  startTrace,
} from '../context';
import { redactHeaders, redactQuery } from '../redactor';
import { ensureRuntime } from '../runtime';

export function withNerve<A extends unknown[]>(
  handler: (req: Request, ...args: A) => Response | Promise<Response>,
  options?: { route?: string; config?: NerveConfig },
): (req: Request, ...args: A) => Promise<Response> {
  const runtime = ensureRuntime(options?.config);

  return async function nerveNextHandler(
    req: Request,
    ...args: A
  ): Promise<Response> {
    if (!runtime.config.enabled) {
      return handler(req, ...args);
    }

    let pathname = '/';
    let query: Record<string, string> = {};
    try {
      const parsed = new URL(req.url, 'http://localhost');
      pathname = parsed.pathname || '/';
      query = redactQuery(parsed.searchParams);
    } catch {
      pathname = options?.route ?? '/';
    }

    const trace = startTrace({
      method: req.method || 'GET',
      route: options?.route ?? pathname,
      headers: redactHeaders(req.headers),
      query,
      demoMode: runtime.config.demoMode,
    });

    try {
      const response = await runWithContext(
        { trace, spanId: trace.rootSpanId },
        () => handler(req, ...args),
      );
      finishTrace(trace, response.status || 200);
      return response;
    } catch (err) {
      runWithContext({ trace, spanId: trace.rootSpanId }, () => {
        recordError(err);
      });
      finishTrace(trace, 500);
      throw err;
    }
  };
}
