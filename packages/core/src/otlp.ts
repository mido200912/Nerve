import type {
  SourceLocation,
  Span,
  SpanKind,
  SpanStatus,
  Trace,
} from '@nerve-xray/shared';
import { analyzeTrace } from './analyzer';
import { newSpanId, newTraceId } from './ids';
import { REDACTED, SENSITIVE_KEY, redactHeaders, redactUrl } from './redactor';
import { normalizeFilePath, toDisplayPath } from './stack';

type ScalarAttr = string | number | boolean | null;

interface RawOtlpAttr {
  key?: unknown;
  value?: Record<string, unknown>;
}

interface RawOtlpEvent {
  name?: unknown;
  attributes?: RawOtlpAttr[];
}

interface RawOtlpSpan {
  traceId?: unknown;
  spanId?: unknown;
  parentSpanId?: unknown;
  name?: unknown;
  kind?: unknown;
  startTimeUnixNano?: unknown;
  endTimeUnixNano?: unknown;
  attributes?: RawOtlpAttr[];
  events?: RawOtlpEvent[];
  status?: {
    code?: unknown;
    message?: unknown;
  };
}

function decodeAnyValue(val: unknown): ScalarAttr {
  if (!val || typeof val !== 'object') return null;
  const v = val as Record<string, unknown>;
  if (typeof v.stringValue === 'string') return v.stringValue;
  if (typeof v.intValue === 'string' || typeof v.intValue === 'number') {
    const n = Number(v.intValue);
    return Number.isFinite(n) ? n : String(v.intValue);
  }
  if (typeof v.doubleValue === 'number') return v.doubleValue;
  if (typeof v.boolValue === 'boolean') return v.boolValue;
  if (v.arrayValue && typeof v.arrayValue === 'object') {
    const arr = (v.arrayValue as { values?: unknown[] }).values;
    if (Array.isArray(arr)) {
      return arr
        .map((item) => decodeAnyValue(item))
        .filter((x) => x !== null)
        .join(', ');
    }
  }
  return null;
}

function parseAttributes(list: unknown): Record<string, ScalarAttr> {
  const out: Record<string, ScalarAttr> = {};
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as RawOtlpAttr;
    if (typeof raw.key !== 'string' || !raw.key) continue;
    const decoded = decodeAnyValue(raw.value);
    if (decoded === null) continue;
    if (SENSITIVE_KEY.test(raw.key)) {
      out[raw.key] = REDACTED;
    } else if (
      (raw.key === 'url.full' || raw.key === 'http.url') &&
      typeof decoded === 'string'
    ) {
      out[raw.key] = redactUrl(decoded);
    } else {
      out[raw.key] = decoded;
    }
  }
  return out;
}

function parseNano(raw: unknown): bigint | null {
  if (typeof raw === 'string' && /^\d+$/.test(raw)) {
    try {
      return BigInt(raw);
    } catch {
      return null;
    }
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return BigInt(Math.trunc(raw));
  }
  return null;
}

function inferSpanKind(
  otelKind: number,
  attrs: Record<string, ScalarAttr>,
): SpanKind {
  if (attrs['cache.key'] || attrs['db.system'] === 'redis') {
    return 'cache';
  }
  if (
    typeof attrs['db.statement'] === 'string' ||
    typeof attrs['db.query.text'] === 'string' ||
    typeof attrs['db.system'] === 'string'
  ) {
    return 'db';
  }
  if (otelKind === 2) return 'http-in';
  if (
    otelKind === 3 &&
    (attrs['http.request.method'] ||
      attrs['http.method'] ||
      attrs['url.full'] ||
      attrs['http.url'])
  ) {
    return 'http-out';
  }
  return 'function';
}

function normalizeSpanAttributes(
  rawAttrs: Record<string, ScalarAttr>,
): Record<string, ScalarAttr> {
  const attrs: Record<string, ScalarAttr> = { ...rawAttrs };
  // Bridge OTel v1.21+ semantic conventions to Nerve analyzer keys cleanly
  if (typeof attrs['db.query.text'] === 'string' && !attrs['db.statement']) {
    attrs['db.statement'] = attrs['db.query.text'];
  }
  if (typeof attrs['http.request.method'] === 'string' && !attrs['http.method']) {
    attrs['http.method'] = attrs['http.request.method'];
  }
  if (typeof attrs['url.full'] === 'string' && !attrs['http.url']) {
    attrs['http.url'] = attrs['url.full'];
  }
  if (
    typeof attrs['http.response.status_code'] === 'number' &&
    attrs['http.status_code'] === undefined
  ) {
    attrs['http.status_code'] = attrs['http.response.status_code'];
  }
  return attrs;
}

function extractSource(
  attrs: Record<string, ScalarAttr>,
  projectRoot: string,
): SourceLocation | undefined {
  const rawFile = attrs['code.filepath'];
  if (typeof rawFile !== 'string' || !rawFile.trim()) return undefined;
  const filePath = normalizeFilePath(rawFile);
  const line =
    typeof attrs['code.lineno'] === 'number' && attrs['code.lineno'] > 0
      ? Math.floor(attrs['code.lineno'])
      : 1;
  const column =
    typeof attrs['code.column'] === 'number' && attrs['code.column'] > 0
      ? Math.floor(attrs['code.column'])
      : 1;
  const fn =
    typeof attrs['code.function'] === 'string' && attrs['code.function'].trim()
      ? attrs['code.function'].trim()
      : undefined;

  return {
    filePath,
    displayPath: toDisplayPath(filePath, projectRoot),
    line,
    column,
    ...(fn ? { functionName: fn } : {}),
  };
}

function extractException(
  rawSpan: RawOtlpSpan,
): { name: string; message: string; stack: string } | undefined {
  if (Array.isArray(rawSpan.events)) {
    for (const ev of rawSpan.events) {
      if (!ev || typeof ev !== 'object') continue;
      if (ev.name !== 'exception') continue;
      const attrs = parseAttributes(ev.attributes);
      const name =
        typeof attrs['exception.type'] === 'string'
          ? attrs['exception.type']
          : 'Error';
      const message =
        typeof attrs['exception.message'] === 'string'
          ? attrs['exception.message']
          : 'Exception captured in OTLP span';
      const stack =
        typeof attrs['exception.stacktrace'] === 'string'
          ? attrs['exception.stacktrace']
          : `${name}: ${message}`;
      return { name, message, stack };
    }
  }

  const statusCode =
    rawSpan.status && typeof rawSpan.status.code === 'number'
      ? rawSpan.status.code
      : typeof rawSpan.status?.code === 'string' &&
          rawSpan.status.code === 'STATUS_CODE_ERROR'
        ? 2
        : 0;
  if (statusCode === 2) {
    const msg =
      typeof rawSpan.status?.message === 'string' && rawSpan.status.message
        ? rawSpan.status.message
        : 'OTLP span error';
    return { name: 'SpanError', message: msg, stack: `SpanError: ${msg}` };
  }
  return undefined;
}

interface PendingSpan {
  traceId: string;
  id: string;
  parentId: string | null;
  name: string;
  kind: SpanKind;
  startNs: bigint;
  endNs: bigint;
  status: SpanStatus;
  source?: SourceLocation;
  attributes: Record<string, ScalarAttr>;
  error?: { name: string; message: string; stack: string };
}

/**
 * Parses an OTLP/HTTP JSON payload (`ExportTraceServiceRequest`) into Nerve Traces
 * and runs Nerve's full anomaly analyzer so Python, Go, Rust, Java, PHP, and .NET
 * backends gain N+1, Waterfall, Slow Span, and MCP triage with zero Docker/Collector bloat.
 */
export function ingestOtlpTraces(
  payload: unknown,
  projectRoot: string,
): Trace[] {
  if (!payload || typeof payload !== 'object') return [];
  const rootObj = payload as { resourceSpans?: unknown[] };
  if (!Array.isArray(rootObj.resourceSpans)) return [];

  const byTrace = new Map<string, PendingSpan[]>();
  const nowNs = BigInt(Date.now()) * 1_000_000n;

  for (const rs of rootObj.resourceSpans) {
    if (!rs || typeof rs !== 'object') continue;
    const rsObj = rs as {
      resource?: { attributes?: RawOtlpAttr[] };
      scopeSpans?: unknown[];
      instrumentationLibrarySpans?: unknown[];
    };

    const resourceAttrs = parseAttributes(rsObj.resource?.attributes);
    const serviceName =
      typeof resourceAttrs['service.name'] === 'string'
        ? resourceAttrs['service.name']
        : undefined;
    const sdkLang =
      typeof resourceAttrs['telemetry.sdk.language'] === 'string'
        ? resourceAttrs['telemetry.sdk.language']
        : undefined;

    const scopeContainers = Array.isArray(rsObj.scopeSpans)
      ? rsObj.scopeSpans
      : Array.isArray(rsObj.instrumentationLibrarySpans)
        ? rsObj.instrumentationLibrarySpans
        : [];

    for (const ss of scopeContainers) {
      if (!ss || typeof ss !== 'object') continue;
      const spans = (ss as { spans?: unknown[] }).spans;
      if (!Array.isArray(spans)) continue;

      for (const item of spans) {
        if (!item || typeof item !== 'object') continue;
        const raw = item as RawOtlpSpan;

        const traceId =
          typeof raw.traceId === 'string' && raw.traceId.trim().length > 0
            ? raw.traceId.trim()
            : newTraceId();
        const spanId =
          typeof raw.spanId === 'string' && raw.spanId.trim().length > 0
            ? raw.spanId.trim()
            : newSpanId();
        const parentId =
          typeof raw.parentSpanId === 'string' &&
          raw.parentSpanId.trim().length > 0 &&
          !/^0+$/.test(raw.parentSpanId.trim())
            ? raw.parentSpanId.trim()
            : null;

        const startNs = parseNano(raw.startTimeUnixNano) ?? nowNs;
        const endNsRaw = parseNano(raw.endTimeUnixNano) ?? startNs;
        const endNs = endNsRaw >= startNs ? endNsRaw : startNs;

        const rawAttrs = normalizeSpanAttributes(parseAttributes(raw.attributes));
        if (serviceName && !rawAttrs['service.name']) {
          rawAttrs['service.name'] = serviceName;
        }
        if (sdkLang && !rawAttrs['telemetry.sdk.language']) {
          rawAttrs['telemetry.sdk.language'] = sdkLang;
        }

        const otelKind = typeof raw.kind === 'number' ? raw.kind : 1;
        const kind = inferSpanKind(otelKind, rawAttrs);
        const error = extractException(raw);
        const httpStatus =
          typeof rawAttrs['http.status_code'] === 'number'
            ? rawAttrs['http.status_code']
            : 200;

        const status: SpanStatus =
          error || httpStatus >= 500
            ? 'error'
            : httpStatus >= 400
              ? 'warning'
              : 'ok';

        const pending: PendingSpan = {
          traceId,
          id: spanId,
          parentId,
          name:
            typeof raw.name === 'string' && raw.name.trim().length > 0
              ? raw.name.trim()
              : kind,
          kind,
          startNs,
          endNs,
          status,
          source: extractSource(rawAttrs, projectRoot),
          attributes: rawAttrs,
          ...(error ? { error } : {}),
        };

        const group = byTrace.get(traceId);
        if (group) group.push(pending);
        else byTrace.set(traceId, [pending]);
      }
    }
  }

  const traces: Trace[] = [];

  for (const [traceId, rawSpans] of byTrace.entries()) {
    if (rawSpans.length === 0) continue;

    let minStartNs = rawSpans[0]!.startNs;
    let maxEndNs = rawSpans[0]!.endNs;
    for (const s of rawSpans) {
      if (s.startNs < minStartNs) minStartNs = s.startNs;
      if (s.endNs > maxEndNs) maxEndNs = s.endNs;
    }

    const spans: Span[] = rawSpans
      .map((s) => {
        const startTime = Number(s.startNs - minStartNs) / 1e6;
        const endTime = Number(s.endNs - minStartNs) / 1e6;
        const durationMs = Math.max(0, Number((endTime - startTime).toFixed(2)));
        return {
          id: s.id,
          traceId,
          parentId: s.parentId,
          name: s.name,
          kind: s.kind,
          startTime: Number(startTime.toFixed(2)),
          endTime: Number(endTime.toFixed(2)),
          durationMs,
          status: s.status,
          ...(s.source ? { source: s.source } : {}),
          attributes: s.attributes,
          ...(s.error ? { error: s.error } : {}),
        };
      })
      .sort((a, b) => a.startTime - b.startTime);

    const rootSpan =
      spans.find((s) => s.kind === 'http-in') ??
      spans.find((s) => s.parentId === null) ??
      spans[0]!;

    const rawMethod = rootSpan.attributes['http.method'];
    const method =
      typeof rawMethod === 'string' && rawMethod.trim()
        ? rawMethod.toUpperCase()
        : 'OTLP';

    const rawRoute =
      rootSpan.attributes['http.route'] ??
      rootSpan.attributes['url.path'] ??
      rootSpan.attributes['http.target'];
    let route =
      typeof rawRoute === 'string' && rawRoute.trim()
        ? rawRoute.trim()
        : rootSpan.name;
    if (route === rootSpan.name && typeof rootSpan.attributes['http.url'] === 'string') {
      try {
        route = new URL(rootSpan.attributes['http.url']).pathname;
      } catch {
        // keep span name
      }
    }

    const rawStatus = rootSpan.attributes['http.status_code'];
    let statusCode = typeof rawStatus === 'number' ? rawStatus : 200;
    if (statusCode === 200 && spans.some((s) => s.status === 'error')) {
      statusCode = 500;
    }

    const totalDurationMs = Math.max(
      rootSpan.durationMs,
      Number((Number(maxEndNs - minStartNs) / 1e6).toFixed(2)),
    );
    const startedAt = Number(minStartNs / 1_000_000n);

    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(rootSpan.attributes)) {
      if (k.startsWith('http.request.header.') && v !== null) {
        headers[k.slice('http.request.header.'.length)] = String(v);
      }
    }
    if (typeof rootSpan.attributes['service.name'] === 'string') {
      headers['x-nerve-service'] = rootSpan.attributes['service.name'];
    }
    if (typeof rootSpan.attributes['telemetry.sdk.language'] === 'string') {
      headers['x-nerve-language'] = rootSpan.attributes['telemetry.sdk.language'];
    }

    const draft = {
      id: traceId,
      statusCode,
      durationMs: totalDurationMs,
      spans,
    };

    const anomalies = analyzeTrace(draft);
    const traceStatus: SpanStatus =
      statusCode >= 500 ||
      spans.some((s) => s.status === 'error') ||
      anomalies.some((a) => a.severity === 'critical')
        ? 'error'
        : anomalies.length > 0 || statusCode >= 400
          ? 'warning'
          : 'ok';

    traces.push({
      id: traceId,
      method,
      route,
      statusCode,
      startedAt,
      durationMs: totalDurationMs,
      status: traceStatus,
      spans,
      anomalies,
      replayable: false,
      metadata: {
        headers: redactHeaders(headers),
        query: {},
      },
    });
  }

  return traces;
}
