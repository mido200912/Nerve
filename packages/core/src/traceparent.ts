import { createHash } from 'node:crypto';
import type { Trace } from '@nerve-xray/shared';

export interface ParsedTraceparent {
  version: string;
  traceId: string;
  parentId: string;
  flags: string;
}

export interface DistributedTraceLink {
  parentTraceId: string;
  childTraceId: string;
  remoteTraceId: string;
}

const TRACEPARENT_RE = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const ZERO_TRACE_ID = '00000000000000000000000000000000';
const ZERO_SPAN_ID = '0000000000000000';
const HEX_32_RE = /^[0-9a-f]{32}$/;
const HEX_16_RE = /^[0-9a-f]{16}$/;

/**
 * Parses a strict W3C `traceparent` header (`00-<32hex>-<16hex>-<2hex>`),
 * rejecting malformed headers and all-zero trace/parent IDs.
 */
export function parseTraceparent(header: string | string[] | undefined): ParsedTraceparent | null {
  try {
    if (header === undefined || header === null) return null;
    const raw = Array.isArray(header) ? header[0] : header;
    if (typeof raw !== 'string') return null;

    const trimmed = raw.trim();
    const match = TRACEPARENT_RE.exec(trimmed);
    if (!match) return null;

    const [, version, traceId, parentId, flags] = match;
    if (version !== '00') return null;
    if (!traceId || traceId === ZERO_TRACE_ID) return null;
    if (!parentId || parentId === ZERO_SPAN_ID) return null;
    if (!flags) return null;

    return { version, traceId, parentId, flags };
  } catch {
    return null;
  }
}

function deterministicHex(input: string, length: number, fallback: string): string {
  const digest = createHash('sha256').update(input).digest('hex').slice(0, length);
  if (/^0+$/.test(digest)) {
    return fallback;
  }
  return digest;
}

function normalizeTraceId(traceId: string): string {
  const cleaned = String(traceId ?? '')
    .trim()
    .replace(/-/g, '')
    .toLowerCase();

  if (HEX_32_RE.test(cleaned) && cleaned !== ZERO_TRACE_ID) {
    return cleaned;
  }

  return deterministicHex(
    `trace:${String(traceId ?? '')}`,
    32,
    '00000000000000000000000000000001',
  );
}

function normalizeSpanId(spanId: string): string {
  const cleaned = String(spanId ?? '')
    .trim()
    .replace(/-/g, '')
    .toLowerCase();

  if (HEX_16_RE.test(cleaned) && cleaned !== ZERO_SPAN_ID) {
    return cleaned;
  }

  return deterministicHex(
    `span:${String(spanId ?? '')}`,
    16,
    '0000000000000001',
  );
}

/**
 * Formats a valid W3C `traceparent` header by deterministically normalizing
 * UUIDs or arbitrary IDs into non-zero 32-hex traceId and 16-hex parentId.
 */
export function formatTraceparent(traceId: string, spanId: string, sampled = true): string {
  const normTraceId = normalizeTraceId(traceId);
  const normSpanId = normalizeSpanId(spanId);
  const flags = sampled ? '01' : '00';
  return `00-${normTraceId}-${normSpanId}-${flags}`;
}

/**
 * Links distributed parent and child traces by matching `parentTraceId` or
 * incoming `traceparent` headers against parent traces and outgoing `http-out`
 * span `traceparent` attributes.
 */
export function linkDistributedTraces(traces: Trace[]): DistributedTraceLink[] {
  if (!Array.isArray(traces) || traces.length === 0) return [];

  const byId = new Map<string, Trace>();
  const byNormTraceId = new Map<string, Trace[]>();
  const byHttpOutTpKey = new Map<string, Trace>();
  const byHttpOutTraceId = new Map<string, Trace[]>();

  const addToListMap = (map: Map<string, Trace[]>, key: string, trace: Trace): void => {
    const existing = map.get(key);
    if (existing) {
      if (!existing.includes(trace)) existing.push(trace);
    } else {
      map.set(key, [trace]);
    }
  };

  for (const trace of traces) {
    if (!trace || typeof trace.id !== 'string') continue;
    byId.set(trace.id, trace);

    const normId = normalizeTraceId(trace.id);
    addToListMap(byNormTraceId, normId, trace);

    const incomingTp = parseTraceparent(trace.traceparent);
    if (incomingTp) {
      addToListMap(byNormTraceId, incomingTp.traceId, trace);
    }

    if (Array.isArray(trace.spans)) {
      for (const span of trace.spans) {
        if (!span || span.kind !== 'http-out') continue;
        const rawSpanTp = span.attributes?.['traceparent'];
        const parsedSpanTp =
          typeof rawSpanTp === 'string' ? parseTraceparent(rawSpanTp) : null;

        if (parsedSpanTp) {
          const exactKey = `${parsedSpanTp.traceId}:${parsedSpanTp.parentId}`;
          if (!byHttpOutTpKey.has(exactKey)) {
            byHttpOutTpKey.set(exactKey, trace);
          }
          addToListMap(byHttpOutTraceId, parsedSpanTp.traceId, trace);
        } else if (typeof span.id === 'string') {
          const derivedTraceId = incomingTp?.traceId ?? normId;
          const derivedSpanId = normalizeSpanId(span.id);
          const derivedKey = `${derivedTraceId}:${derivedSpanId}`;
          if (!byHttpOutTpKey.has(derivedKey)) {
            byHttpOutTpKey.set(derivedKey, trace);
          }
        }
      }
    }
  }

  const links: DistributedTraceLink[] = [];
  const seenLinks = new Set<string>();

  const pushLink = (parent: Trace, child: Trace, remoteTraceId: string): void => {
    if (parent.id === child.id) return;
    const dedupeKey = `${parent.id}->${child.id}`;
    if (seenLinks.has(dedupeKey)) return;
    seenLinks.add(dedupeKey);
    links.push({
      parentTraceId: parent.id,
      childTraceId: child.id,
      remoteTraceId,
    });
  };

  for (const child of traces) {
    if (!child || typeof child.id !== 'string') continue;
    const childTp = parseTraceparent(child.traceparent);

    // 1. Direct parentTraceId matching
    if (typeof child.parentTraceId === 'string' && child.parentTraceId.trim().length > 0) {
      const directParent = byId.get(child.parentTraceId);
      if (directParent && directParent.id !== child.id) {
        const parentTp = parseTraceparent(directParent.traceparent);
        const remoteTraceId =
          childTp?.traceId ?? parentTp?.traceId ?? normalizeTraceId(directParent.id);
        pushLink(directParent, child, remoteTraceId);
        continue;
      }

      const normParentRef = normalizeTraceId(child.parentTraceId);
      const candidates = byNormTraceId.get(normParentRef) ?? [];
      const matched = candidates.find((c) => c.id !== child.id);
      if (matched) {
        pushLink(matched, child, childTp?.traceId ?? normParentRef);
        continue;
      }
    }

    // 2. W3C traceparent matching against outgoing http-out spans or parent traces
    if (!childTp) continue;

    const exactKey = `${childTp.traceId}:${childTp.parentId}`;
    const exactSpanParent = byHttpOutTpKey.get(exactKey);
    if (exactSpanParent && exactSpanParent.id !== child.id) {
      pushLink(exactSpanParent, child, childTp.traceId);
      continue;
    }

    const outTraceCandidates = (byHttpOutTraceId.get(childTp.traceId) ?? []).filter(
      (c) => c.id !== child.id,
    );
    if (outTraceCandidates.length > 0) {
      const preferred =
        outTraceCandidates.find((c) => c.startedAt <= child.startedAt) ?? outTraceCandidates[0];
      if (preferred) {
        pushLink(preferred, child, childTp.traceId);
        continue;
      }
    }

    const traceIdCandidates = (byNormTraceId.get(childTp.traceId) ?? []).filter(
      (c) => c.id !== child.id,
    );
    if (traceIdCandidates.length > 0) {
      // Prefer a root trace (without its own incoming traceparent) or an earlier trace
      const preferred =
        traceIdCandidates.find((c) => !c.traceparent && !c.parentTraceId) ??
        traceIdCandidates.find((c) => c.startedAt <= child.startedAt) ??
        traceIdCandidates[0];
      if (preferred) {
        pushLink(preferred, child, childTp.traceId);
      }
    }
  }

  return links;
}
