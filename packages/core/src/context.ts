import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';
import type {
  ReplaySnapshot,
  SourceLocation,
  Span,
  SpanKind,
  SpanStatus,
  Trace,
} from '@nerve-xray/shared';
import { analyzeTrace } from './analyzer';
import { emitNerve } from './events';
import { newSpanId, newTraceId } from './ids';
import {
  beginRuntimeSample,
  endRuntimeSample,
  type RuntimeSampleHandle,
} from './monitors/runtime';
import { redactAttributes } from './redactor';
import { captureSource, sourceFromError } from './stack';
import type { TraceStore } from './store';

export const MAX_SPANS_PER_TRACE = 2000;

export interface ContextRuntimeHooks {
  store: TraceStore;
  slowThresholdMs: number;
  captureSource: boolean;
  demoMode: boolean;
}

const DEFAULT_HOOKS: ContextRuntimeHooks = {
  store: {
    add: () => undefined,
    list: () => [],
    get: () => undefined,
    clear: () => undefined,
    size: 0,
  } as unknown as TraceStore,
  slowThresholdMs: 200,
  captureSource: true,
  demoMode: false,
};

let activeHooks: ContextRuntimeHooks = DEFAULT_HOOKS;

export function configureContextHooks(hooks: ContextRuntimeHooks): void {
  activeHooks = hooks;
}

export class ActiveTrace {
  readonly id: string;
  readonly method: string;
  route: string;
  readonly startedAt: number;
  readonly t0: number;
  readonly spans = new Map<string, Span>();
  readonly openSpans = new Set<SpanHandle>();
  readonly rootSpanId: string;
  readonly headers: Record<string, string>;
  readonly query: Record<string, string>;
  readonly demoMode: boolean;
  readonly runtimeSample: RuntimeSampleHandle;
  readonly replayOf?: string;
  readonly traceparent?: string;
  readonly parentTraceId?: string;
  responseBytes?: number;
  replaySnapshot?: ReplaySnapshot;
  finished = false;
  droppedSpans = 0;

  constructor(opts: {
    method: string;
    route: string;
    headers: Record<string, string>;
    query: Record<string, string>;
    demoMode: boolean;
    replayOf?: string;
    traceparent?: string;
    parentTraceId?: string;
    replaySnapshot?: ReplaySnapshot;
  }) {
    this.id = newTraceId();
    this.method = opts.method.toUpperCase();
    this.route = opts.route;
    this.startedAt = Date.now();
    this.t0 = performance.now();
    this.rootSpanId = newSpanId();
    this.headers = opts.headers;
    this.query = opts.query;
    this.demoMode = opts.demoMode;
    this.replayOf = opts.replayOf;
    this.traceparent = opts.traceparent;
    this.parentTraceId = opts.parentTraceId;
    this.replaySnapshot = opts.replaySnapshot;
    this.runtimeSample = beginRuntimeSample();
  }
}

export interface NerveContext {
  trace: ActiveTrace;
  spanId: string;
}

const ALS_KEY = Symbol.for('nerve-xray.als');

function getAls(): AsyncLocalStorage<NerveContext> {
  const g = globalThis as Record<symbol, AsyncLocalStorage<NerveContext> | undefined>;
  let als = g[ALS_KEY];
  if (!als) {
    als = new AsyncLocalStorage<NerveContext>();
    g[ALS_KEY] = als;
  }
  return als;
}

function roundMs(value: number): number {
  return Math.max(0, Math.round(value * 100) / 100);
}

function formatErrorInfo(err: unknown): { name: string; message: string; stack: string } {
  if (err instanceof Error) {
    return {
      name: err.name || 'Error',
      message: err.message || String(err),
      stack: err.stack || `${err.name}: ${err.message}`,
    };
  }
  const msg = typeof err === 'string' ? err : String(err);
  return {
    name: 'Error',
    message: msg,
    stack: msg,
  };
}

export class SpanHandle {
  readonly id: string;
  readonly trace: ActiveTrace;
  private readonly parentId: string | null;
  private readonly name: string;
  private readonly kind: SpanKind;
  private readonly startOffsetMs: number;
  private readonly source?: SourceLocation;
  private readonly attributes: Record<string, string | number | boolean | null>;
  private ended = false;

  constructor(opts: {
    id?: string;
    trace: ActiveTrace;
    parentId: string | null;
    name: string;
    kind: SpanKind;
    startOffsetMs: number;
    source?: SourceLocation;
    attributes?: Record<string, string | number | boolean | null>;
  }) {
    this.id = opts.id ?? newSpanId();
    this.trace = opts.trace;
    this.parentId = opts.parentId;
    this.name = opts.name;
    this.kind = opts.kind;
    this.startOffsetMs = roundMs(opts.startOffsetMs);
    this.source = opts.source;
    this.attributes = opts.attributes ? { ...opts.attributes } : {};
  }

  get isEnded(): boolean {
    return this.ended;
  }

  end(
    status: SpanStatus = 'ok',
    attrs?: Record<string, string | number | boolean | null>,
    error?: unknown,
    forcedEndOffsetMs?: number,
  ): void {
    if (this.ended) return;
    this.ended = true;

    try {
      this.trace.openSpans.delete(this);

      if (attrs) {
        for (const [k, v] of Object.entries(attrs)) {
          this.attributes[k] = v;
        }
      }

      const rawEnd = forcedEndOffsetMs ?? performance.now() - this.trace.t0;
      const endTime = roundMs(Math.max(this.startOffsetMs, rawEnd));
      const durationMs = roundMs(Math.max(0, endTime - this.startOffsetMs));

      const span: Span = {
        id: this.id,
        traceId: this.trace.id,
        parentId: this.parentId,
        name: this.name,
        kind: this.kind,
        startTime: this.startOffsetMs,
        endTime,
        durationMs,
        status,
        ...(this.source ? { source: this.source } : {}),
        attributes: redactAttributes(this.attributes),
        ...(error !== undefined ? { error: formatErrorInfo(error) } : {}),
      };

      this.trace.spans.set(span.id, span);

      if (!this.trace.finished) {
        emitNerve({
          type: 'SPAN_EMIT',
          traceId: this.trace.id,
          span,
        });
      }
    } catch {
      // Fail-safe isolation.
    }
  }
}

export function getContext(): NerveContext | undefined {
  return getAls().getStore();
}

export function getActiveTraceId(): string | undefined {
  return getAls().getStore()?.trace.id;
}

export function runWithContext<T>(ctx: NerveContext, fn: () => T): T {
  return getAls().run(ctx, fn);
}

export function startTrace(opts: {
  method: string;
  route: string;
  headers: Record<string, string>;
  query: Record<string, string>;
  demoMode?: boolean;
  replayOf?: string;
  traceparent?: string;
  parentTraceId?: string;
  replaySnapshot?: ReplaySnapshot;
}): ActiveTrace {
  const trace = new ActiveTrace({
    method: opts.method,
    route: opts.route,
    headers: opts.headers,
    query: opts.query,
    demoMode: opts.demoMode ?? activeHooks.demoMode,
    replayOf: opts.replayOf,
    traceparent: opts.traceparent,
    parentTraceId: opts.parentTraceId,
    replaySnapshot: opts.replaySnapshot,
  });

  const rootHandle = new SpanHandle({
    id: trace.rootSpanId,
    trace,
    parentId: null,
    name: `${trace.method} ${trace.route}`,
    kind: 'http-in',
    startOffsetMs: 0,
    attributes: {
      'http.method': trace.method,
      'http.route': trace.route,
    },
  });
  trace.openSpans.add(rootHandle);

  emitNerve({
    type: 'TRACE_START',
    traceId: trace.id,
    method: trace.method,
    route: trace.route,
    startedAt: trace.startedAt,
  });

  return trace;
}

export function startSpan(
  name: string,
  kind: SpanKind,
  attributes?: Record<string, string | number | boolean | null>,
  opts?: { source?: SourceLocation | null },
): SpanHandle | null {
  try {
    const ctx = getContext();
    if (!ctx || ctx.trace.finished) {
      return null;
    }

    if (ctx.trace.spans.size + ctx.trace.openSpans.size >= MAX_SPANS_PER_TRACE) {
      ctx.trace.droppedSpans += 1;
      return null;
    }

    let source: SourceLocation | undefined;
    if (opts?.source !== undefined) {
      source = opts.source ?? undefined;
    } else if (activeHooks.captureSource) {
      source = captureSource();
    }

    const handle = new SpanHandle({
      trace: ctx.trace,
      parentId: ctx.spanId,
      name,
      kind,
      startOffsetMs: performance.now() - ctx.trace.t0,
      source,
      attributes,
    });

    ctx.trace.openSpans.add(handle);
    return handle;
  } catch {
    return null;
  }
}

export function withSpan<T>(
  name: string,
  kind: SpanKind,
  fn: () => T | Promise<T>,
  attributes?: Record<string, string | number | boolean | null>,
): T | Promise<T> {
  const ctx = getContext();
  if (!ctx || ctx.trace.finished) {
    return fn();
  }

  const handle = startSpan(name, kind, attributes);
  if (!handle) {
    return fn();
  }

  const childCtx: NerveContext = {
    trace: ctx.trace,
    spanId: handle.id,
  };

  let result: T | Promise<T>;
  try {
    result = runWithContext(childCtx, fn);
  } catch (err) {
    handle.end('error', undefined, err);
    throw err;
  }

  if (result !== null && typeof result === 'object' && typeof (result as PromiseLike<T>).then === 'function') {
    return (result as Promise<T>).then(
      (val) => {
        handle.end('ok');
        return val;
      },
      (err: unknown) => {
        handle.end('error', undefined, err);
        throw err;
      },
    );
  }

  handle.end('ok');
  return result;
}

export function recordError(err: unknown): void {
  try {
    const ctx = getContext();
    if (!ctx || ctx.trace.finished) return;
    if (ctx.trace.spans.size + ctx.trace.openSpans.size >= MAX_SPANS_PER_TRACE) {
      ctx.trace.droppedSpans += 1;
      return;
    }

    const info = formatErrorInfo(err);
    const rawName = `${info.name}: ${info.message}`;
    const spanName = rawName.length > 140 ? `${rawName.slice(0, 137)}...` : rawName;
    const source = sourceFromError(err) ?? (activeHooks.captureSource ? captureSource() : undefined);
    const nowOffset = performance.now() - ctx.trace.t0;

    const handle = new SpanHandle({
      trace: ctx.trace,
      parentId: ctx.spanId,
      name: spanName,
      kind: 'error',
      startOffsetMs: nowOffset,
      source,
    });
    handle.end('error', undefined, err, nowOffset);
  } catch {
    // Fail-safe isolation.
  }
}

export function finishTrace(
  trace: ActiveTrace,
  statusCode: number,
  routeOverride?: string,
  responseBytes?: number,
): Trace | undefined {
  if (trace.finished) return undefined;
  trace.finished = true;

  try {
    if (routeOverride && routeOverride.length > 0) {
      trace.route = routeOverride;
    }

    const endOffset = roundMs(performance.now() - trace.t0);
    const rootStatus: SpanStatus =
      statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warning' : 'ok';

    const pending = Array.from(trace.openSpans);
    for (const handle of pending) {
      if (handle.id === trace.rootSpanId) {
        const rootAttrs: Record<string, string | number | boolean | null> = {
          'http.status_code': statusCode,
          'http.route': trace.route,
        };
        if (trace.droppedSpans > 0) {
          rootAttrs['nerve.droppedSpans'] = trace.droppedSpans;
        }
        handle.end(rootStatus, rootAttrs, undefined, endOffset);
      } else {
        handle.end('ok', { unfinished: true }, undefined, endOffset);
      }
    }

    const rootSpan = trace.spans.get(trace.rootSpanId);
    if (rootSpan && routeOverride) {
      rootSpan.name = `${trace.method} ${trace.route}`;
    }

    const spans = Array.from(trace.spans.values()).sort(
      (a, b) => a.startTime - b.startTime || a.endTime - b.endTime,
    );

    const runtimeMetrics = endRuntimeSample(trace.runtimeSample);
    const finalResponseBytes =
      typeof responseBytes === 'number' && Number.isFinite(responseBytes)
        ? responseBytes
        : trace.responseBytes;

    let llmCostUsd = 0;
    let llmTokens = 0;
    for (const s of spans) {
      if (s.kind !== 'llm') continue;
      const c = s.attributes['llm.costUsd'];
      const tok = s.attributes['llm.totalTokens'];
      if (typeof c === 'number' && Number.isFinite(c)) llmCostUsd += c;
      if (typeof tok === 'number' && Number.isFinite(tok)) llmTokens += tok;
    }

    const anomalies = analyzeTrace(
      {
        id: trace.id,
        statusCode,
        durationMs: endOffset,
        spans,
        runtime: runtimeMetrics,
        responseBytes: finalResponseBytes,
      },
      { slowThresholdMs: activeHooks.slowThresholdMs },
    );

    const hasErrorSpan = spans.some((s) => s.status === 'error');
    const traceStatus: SpanStatus =
      rootStatus === 'error' || hasErrorSpan
        ? 'error'
        : anomalies.length > 0 || statusCode >= 400
          ? 'warning'
          : 'ok';

    const completed: Trace = {
      id: trace.id,
      method: trace.method,
      route: trace.route,
      statusCode,
      startedAt: trace.startedAt,
      durationMs: endOffset,
      status: traceStatus,
      spans,
      anomalies,
      runtime: runtimeMetrics,
      ...(trace.replaySnapshot ? { replayable: true } : {}),
      ...(trace.replayOf ? { replayOf: trace.replayOf } : {}),
      ...(typeof finalResponseBytes === 'number' ? { responseBytes: finalResponseBytes } : {}),
      ...(trace.traceparent ? { traceparent: trace.traceparent } : {}),
      ...(trace.parentTraceId ? { parentTraceId: trace.parentTraceId } : {}),
      ...(llmCostUsd > 0 ? { llmCostUsd: Math.round(llmCostUsd * 1_000_000) / 1_000_000 } : {}),
      ...(llmTokens > 0 ? { llmTokens } : {}),
      metadata: {
        headers: trace.headers,
        query: trace.query,
        ...(trace.demoMode ? { demoMode: true } : {}),
      },
    };

    activeHooks.store.add(completed, trace.replaySnapshot);
    emitNerve({ type: 'TRACE_COMPLETE', trace: completed });
    return completed;
  } catch {
    return undefined;
  }
}
