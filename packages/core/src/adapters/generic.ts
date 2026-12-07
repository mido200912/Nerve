import type { NerveConfig, SpanKind } from '@nerve-xray/shared';
import {
  finishTrace,
  recordError,
  runWithContext,
  startTrace,
  withSpan,
} from '../context';
import { ensureRuntime } from '../runtime';

export function span<T>(
  name: string,
  fn: () => T | Promise<T>,
  opts?: {
    kind?: SpanKind;
    attributes?: Record<string, string | number | boolean | null>;
  },
): T | Promise<T> {
  return withSpan(name, opts?.kind ?? 'function', fn, opts?.attributes);
}

export async function trace<T>(
  name: string,
  fn: () => T | Promise<T>,
  config?: NerveConfig,
): Promise<T> {
  const runtime = ensureRuntime(config);
  if (!runtime.config.enabled) {
    return fn();
  }

  const activeTrace = startTrace({
    method: 'TASK',
    route: name,
    headers: {},
    query: {},
    demoMode: runtime.config.demoMode,
  });

  try {
    const result = await runWithContext(
      { trace: activeTrace, spanId: activeTrace.rootSpanId },
      fn,
    );
    finishTrace(activeTrace, 200);
    return result;
  } catch (err) {
    runWithContext(
      { trace: activeTrace, spanId: activeTrace.rootSpanId },
      () => {
        recordError(err);
      },
    );
    finishTrace(activeTrace, 500);
    throw err;
  }
}
