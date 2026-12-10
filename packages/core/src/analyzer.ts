import type { Anomaly, AnomalyType, RuntimeMetrics, Span, Trace } from '@nerve-xray/shared';
import { analyzeV22Anomalies } from './analyzers/v22';

export const N_PLUS_ONE_MIN_REPEATS = 3;
export const WATERFALL_MIN_TOTAL_MS = 120;
export const WATERFALL_CRITICAL_MS = 400;
export const WATERFALL_GAP_TOLERANCE_MS = 2;
export const SLOW_SHARE = 0.6;
export const SLOW_SHARE_MIN_TRACE_MS = 100;
export const DEFAULT_SLOW_THRESHOLD_MS = 200;
export const EVENT_LOOP_BLOCK_WARN_MS = 50;
export const EVENT_LOOP_BLOCK_CRIT_MS = 150;
export const MEMORY_SPIKE_WARN_MB = 25;
export const MEMORY_SPIKE_CRIT_MB = 80;

export function normalizeQuery(sql: string): string {
  return sql
    .replace(/'(?:[^']|'')*'/g, '?')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '?')
    .replace(/\b\d+(?:\.\d+)?\b/g, '?')
    .replace(/\(\s*\?(?:\s*,\s*\?)+\s*\)/g, '(?)')
    .replace(/\s+/g, ' ')
    .trim();
}

function getQueryText(span: Span): string {
  const stmt = span.attributes['db.statement'];
  return typeof stmt === 'string' && stmt.trim().length > 0 ? stmt : span.name;
}

function normalizeHttpKey(span: Span): string {
  const method = String(span.attributes['http.method'] ?? 'GET').toUpperCase();
  const rawUrl = span.attributes['http.url'];
  if (typeof rawUrl === 'string' && rawUrl.length > 0) {
    try {
      const parsed = new URL(rawUrl);
      const entries = Array.from(parsed.searchParams.entries()).sort((a, b) => {
        if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
        return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0;
      });
      const qs = entries
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join('&');
      return `${method} ${parsed.origin}${parsed.pathname}${qs ? `?${qs}` : ''}`;
    } catch {
      return `${method} ${rawUrl}`;
    }
  }
  return `${method} ${span.name}`;
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 3))}...`;
}

export function analyzeTrace(
  input: Pick<Trace, 'id' | 'statusCode' | 'durationMs' | 'spans' | 'runtime' | 'responseBytes'>,
  opts?: { slowThresholdMs?: number; maxPayloadBytes?: number },
): Anomaly[] {
  const slowThresholdMs = opts?.slowThresholdMs ?? DEFAULT_SLOW_THRESHOLD_MS;
  const spans = input.spans;
  const anomalies: Anomaly[] = [];
  const counters: Record<AnomalyType, number> = {
    N_PLUS_ONE: 0,
    WATERFALL: 0,
    SLOW_SPAN: 0,
    DUPLICATE_FETCH: 0,
    UNHANDLED_ERROR: 0,
    EVENT_LOOP_BLOCK: 0,
    MEMORY_SPIKE: 0,
    LLM_STORM: 0,
    EXPENSIVE_LLM: 0,
    OVERFETCH_PAYLOAD: 0,
  };

  const nextId = (type: AnomalyType): string => {
    counters[type] += 1;
    return `${input.id}:${type}:${counters[type]}`;
  };

  // 1. N+1 Query Detector
  const dbGroups = new Map<string, Span[]>();
  for (const span of spans) {
    if (span.kind !== 'db') continue;
    const norm = normalizeQuery(getQueryText(span));
    const list = dbGroups.get(norm);
    if (list) {
      list.push(span);
    } else {
      dbGroups.set(norm, [span]);
    }
  }

  const nPlusOneSpanIds = new Set<string>();
  for (const [normSql, group] of dbGroups.entries()) {
    if (group.length < N_PLUS_ONE_MIN_REPEATS) continue;
    const sorted = [...group].sort((a, b) => a.startTime - b.startTime);
    let sum = 0;
    for (const s of sorted) {
      sum += s.durationMs;
      nPlusOneSpanIds.add(s.id);
    }
    const avg = sum / sorted.length;
    const savings = Math.max(0, Math.round(sum - avg));

    anomalies.push({
      id: nextId('N_PLUS_ONE'),
      type: 'N_PLUS_ONE',
      severity: 'critical',
      title: `N+1 Query Storm Detected (${sorted.length} identical queries)`,
      description: `The normalized query "${truncate(normSql, 100)}" executed ${sorted.length} times inside a single request, totaling ${Math.round(sum)}ms.`,
      affectedSpanIds: sorted.map((s) => s.id),
      estimatedSavingsMs: savings,
      suggestedFix:
        'Batch these queries into a single round-trip using WHERE id IN (...), a SQL JOIN, or a request-scoped DataLoader.',
      source: sorted[0]?.source,
    });
  }

  // 2. Async Waterfall Detector
  const ioByParent = new Map<string, Span[]>();
  for (const span of spans) {
    if (span.kind !== 'db' && span.kind !== 'http-out') continue;
    if (nPlusOneSpanIds.has(span.id)) continue;
    const key = span.parentId ?? '__root__';
    const list = ioByParent.get(key);
    if (list) {
      list.push(span);
    } else {
      ioByParent.set(key, [span]);
    }
  }

  const pushWaterfallRun = (run: Span[]) => {
    if (run.length < 2) return;
    let sum = 0;
    let maxDur = 0;
    for (const s of run) {
      sum += s.durationMs;
      if (s.durationMs > maxDur) maxDur = s.durationMs;
    }
    if (sum <= WATERFALL_MIN_TOTAL_MS) return;

    const sumRounded = Math.round(sum);
    const savings = Math.max(0, Math.round(sum - maxDur));
    anomalies.push({
      id: nextId('WATERFALL'),
      type: 'WATERFALL',
      severity: sum > WATERFALL_CRITICAL_MS ? 'critical' : 'warning',
      title: `Async Waterfall: ${run.length} sequential I/O calls (${sumRounded}ms)`,
      description: `${run.length} independent I/O operations executed strictly one after another under the same parent instead of running concurrently.`,
      affectedSpanIds: run.map((s) => s.id),
      estimatedSavingsMs: savings,
      suggestedFix:
        'Run independent async I/O operations concurrently with Promise.all([...]) so total latency approaches the slowest single call.',
      source: run[0]?.source,
    });
  };

  for (const siblings of ioByParent.values()) {
    if (siblings.length < 2) continue;
    const sorted = [...siblings].sort(
      (a, b) => a.startTime - b.startTime || a.endTime - b.endTime,
    );
    let run: Span[] = [sorted[0]!];
    let runMaxEnd = sorted[0]!.endTime;

    for (let i = 1; i < sorted.length; i += 1) {
      const span = sorted[i]!;
      if (span.startTime >= runMaxEnd - WATERFALL_GAP_TOLERANCE_MS) {
        run.push(span);
        if (span.endTime > runMaxEnd) {
          runMaxEnd = span.endTime;
        }
      } else {
        pushWaterfallRun(run);
        run = [span];
        if (span.endTime > runMaxEnd) {
          runMaxEnd = span.endTime;
        }
      }
    }
    pushWaterfallRun(run);
  }

  // 3. Slow Bottleneck Detector
  const parentSpanIds = new Set<string>();
  for (const span of spans) {
    if (span.parentId) {
      parentSpanIds.add(span.parentId);
    }
  }

  for (const span of spans) {
    if (span.parentId === null) continue;
    if (span.kind === 'error' || span.status === 'error') continue;
    if (parentSpanIds.has(span.id)) continue; // Leaf spans only

    const dur = span.durationMs;
    const share = input.durationMs > 0 ? dur / input.durationMs : 0;
    const isSlowAbsolute = dur > slowThresholdMs;
    const isSlowShare =
      input.durationMs > SLOW_SHARE_MIN_TRACE_MS && share > SLOW_SHARE;

    if (!isSlowAbsolute && !isSlowShare) continue;

    const severity = dur > 1000 || share > 0.8 ? 'critical' : 'warning';
    const pct = Math.round(share * 100);
    const durRounded = Math.round(dur);
    const savings = Math.round(Math.max(0, dur - slowThresholdMs));

    anomalies.push({
      id: nextId('SLOW_SPAN'),
      type: 'SLOW_SPAN',
      severity,
      title: `Slow ${span.kind.toUpperCase()} Bottleneck: ${truncate(span.name, 60)} (${durRounded}ms)`,
      description: `"${span.name}" took ${durRounded}ms (${pct}% of the total ${Math.round(input.durationMs)}ms request), exceeding the ${slowThresholdMs}ms threshold.`,
      affectedSpanIds: [span.id],
      estimatedSavingsMs: savings,
      suggestedFix:
        'Add response caching, tighten timeouts, optimize the underlying query/endpoint, or move non-critical work off the request path.',
      source: span.source,
    });
  }

  // 4. Duplicate External Fetch Detector
  const fetchGroups = new Map<string, Span[]>();
  for (const span of spans) {
    if (span.kind !== 'http-out') continue;
    const key = normalizeHttpKey(span);
    const list = fetchGroups.get(key);
    if (list) {
      list.push(span);
    } else {
      fetchGroups.set(key, [span]);
    }
  }

  for (const [key, group] of fetchGroups.entries()) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => a.startTime - b.startTime);
    const sum = sorted.reduce((acc, s) => acc + s.durationMs, 0);
    const avg = sum / sorted.length;
    const savings = Math.max(0, Math.round(sum - avg));

    anomalies.push({
      id: nextId('DUPLICATE_FETCH'),
      type: 'DUPLICATE_FETCH',
      severity: 'warning',
      title: `Duplicate External Fetch (${sorted.length}x ${truncate(key, 64)})`,
      description: `The same external endpoint "${key}" was called ${sorted.length} times during a single request, totaling ${Math.round(sum)}ms.`,
      affectedSpanIds: sorted.map((s) => s.id),
      estimatedSavingsMs: savings,
      suggestedFix:
        'Memoize or deduplicate in-flight requests per trace (or reuse a shared helper promise) so the upstream call executes only once.',
      source: sorted[0]?.source,
    });
  }

  // 5. Unhandled Error Origin Detector
  const errorSpans = spans.filter((s) => s.status === 'error');
  if (errorSpans.length > 0 || input.statusCode >= 500) {
    const byId = new Map<string, Span>();
    for (const s of spans) byId.set(s.id, s);

    const depthOf = (span: Span): number => {
      let depth = 0;
      let cur: Span | undefined = span;
      const seen = new Set<string>();
      while (cur && cur.parentId && !seen.has(cur.id)) {
        seen.add(cur.id);
        depth += 1;
        cur = byId.get(cur.parentId);
      }
      return depth;
    };

    let rootCause: Span | undefined;
    if (errorSpans.length > 0) {
      let bestDepth = -1;
      for (const candidate of errorSpans) {
        const d = depthOf(candidate);
        if (
          d > bestDepth ||
          (d === bestDepth && rootCause && candidate.endTime > rootCause.endTime)
        ) {
          bestDepth = d;
          rootCause = candidate;
        }
      }
    } else {
      rootCause = spans.find((s) => s.parentId === null) ?? spans[0];
    }

    const errInfo = rootCause?.error;
    const title = errInfo
      ? truncate(`Unhandled ${errInfo.name}: ${errInfo.message}`, 120)
      : `HTTP ${input.statusCode} Server Error`;
    const description = errInfo
      ? `${errInfo.name}: ${errInfo.message}`
      : `Request completed with status ${input.statusCode}.`;
    const affectedSpanIds =
      errorSpans.length > 0
        ? errorSpans.map((s) => s.id)
        : rootCause
          ? [rootCause.id]
          : [];

    anomalies.push({
      id: nextId('UNHANDLED_ERROR'),
      type: 'UNHANDLED_ERROR',
      severity: 'critical',
      title,
      description,
      affectedSpanIds,
      estimatedSavingsMs: 0,
      suggestedFix:
        'Validate nullable results before dereferencing and handle expected upstream/database failures explicitly with structured error handling.',
      source: rootCause?.source,
    });
  }

  // 6. Event-Loop Blocking & Memory Spike Detectors
  const runtime: RuntimeMetrics | undefined = input.runtime;
  if (runtime) {
    const rootSpan = spans.find((s) => s.parentId === null) ?? spans[0];
    const cpuCandidate =
      spans
        .filter((s) => s.kind === 'function' && s.status !== 'error')
        .sort((a, b) => b.durationMs - a.durationMs)[0] ?? rootSpan;

    if (runtime.eventLoopMaxLagMs >= EVENT_LOOP_BLOCK_WARN_MS) {
      const lagMs = Math.round(runtime.eventLoopMaxLagMs);
      const isCritical = runtime.eventLoopMaxLagMs >= EVENT_LOOP_BLOCK_CRIT_MS;
      anomalies.push({
        id: nextId('EVENT_LOOP_BLOCK'),
        type: 'EVENT_LOOP_BLOCK',
        severity: isCritical ? 'critical' : 'warning',
        title: `Event Loop Blocked (${lagMs}ms main-thread stall)`,
        description: `Synchronous JavaScript execution stalled Node.js's event loop for ${lagMs}ms during this request, starving all concurrent connections.`,
        affectedSpanIds: cpuCandidate ? [cpuCandidate.id] : [],
        estimatedSavingsMs: lagMs,
        suggestedFix:
          'Offload CPU-heavy loops, synchronous crypto/compression, or large JSON work to worker_threads, use streaming transforms, or yield via async chunking.',
        source: cpuCandidate?.source ?? rootSpan?.source,
      });
    }

    if (runtime.heapDeltaMb >= MEMORY_SPIKE_WARN_MB) {
      const deltaMb = Math.round(runtime.heapDeltaMb * 10) / 10;
      const isCritical = runtime.heapDeltaMb >= MEMORY_SPIKE_CRIT_MB;
      anomalies.push({
        id: nextId('MEMORY_SPIKE'),
        type: 'MEMORY_SPIKE',
        severity: isCritical ? 'critical' : 'warning',
        title: `Heap Memory Spike (+${deltaMb} MB in single request)`,
        description: `V8 heap usage jumped by +${deltaMb} MB while handling this request, indicating unstreamed payload buffering or unbounded in-memory accumulation.`,
        affectedSpanIds: cpuCandidate ? [cpuCandidate.id] : [],
        estimatedSavingsMs: 0,
        suggestedFix:
          'Stream large payloads instead of buffering entire arrays/strings in memory, bound in-memory caches, and avoid retaining large closure references.',
        source: cpuCandidate?.source ?? rootSpan?.source,
      });
    }
  }

  const v22Anomalies = analyzeV22Anomalies(input, opts);
  for (const a of v22Anomalies) {
    anomalies.push({
      ...a,
      id: nextId(a.type),
    });
  }

  return anomalies;
}
