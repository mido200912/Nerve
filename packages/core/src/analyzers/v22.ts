import type { Anomaly, AnomalySeverity, AnomalyType, LlmMetrics, Span, Trace } from '@nerve-xray/shared';
import { estimateLlmCostUsd } from '../collectors/llm.js';

export const LLM_STORM_MIN_SPANS = 3;
export const LLM_STORM_CRIT_SPANS = 5;
export const LLM_STORM_CRIT_DURATION_MS = 2000;

export const DEFAULT_LLM_COST_WARN_USD = 0.02;
export const DEFAULT_LLM_COST_CRIT_USD = 0.1;
export const EXPENSIVE_LLM_TOKEN_THRESHOLD = 8000;

export const DEFAULT_MAX_PAYLOAD_BYTES = 524288; // 512 KB
export const CRITICAL_PAYLOAD_BYTES = 2097152; // 2 MB
export const OVERFETCH_DB_MIN_DURATION_MS = 40;
export const OVERFETCH_DB_MIN_ROWS = 100;

const SELECT_STAR_RE = /\bSELECT\s+(?:[a-zA-Z0-9_."`]+\.)?\*/i;

export interface V22AnalyzerOptions {
  slowThresholdMs?: number;
  maxPayloadBytes?: number;
  llmCostWarnUsd?: number;
  llmCostCritUsd?: number;
}

function getNumericAttr(span: Span, keys: readonly string[]): number | undefined {
  for (const key of keys) {
    const val = span.attributes?.[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      return val;
    }
  }
  return undefined;
}

function getStringAttr(span: Span, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const val = span.attributes?.[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

function extractSpanLlmStats(span: Span): { costUsd: number; totalTokens: number } {
  const promptTokens =
    getNumericAttr(span, [
      'llm.prompt_tokens',
      'llm.input_tokens',
      'llm.tokens.prompt',
      'llm.promptTokens',
    ]) ?? 0;

  const completionTokens =
    getNumericAttr(span, [
      'llm.completion_tokens',
      'llm.output_tokens',
      'llm.tokens.completion',
      'llm.completionTokens',
    ]) ?? 0;

  const explicitTotal = getNumericAttr(span, [
    'llm.total_tokens',
    'llm.tokens.total',
    'llm.totalTokens',
  ]);
  const totalTokens = explicitTotal ?? promptTokens + completionTokens;

  let costUsd = getNumericAttr(span, [
    'llm.cost_usd',
    'llm.estimated_cost_usd',
    'llm.costUsd',
    'costUsd',
  ]);

  if (costUsd === undefined && (promptTokens > 0 || completionTokens > 0)) {
    const providerRaw = getStringAttr(span, ['llm.provider', 'provider']);
    const model = getStringAttr(span, ['llm.model', 'model']);
    if (model) {
      const provider = (providerRaw?.toLowerCase() ?? 'unknown') as LlmMetrics['provider'];
      costUsd = estimateLlmCostUsd(provider, model, promptTokens, completionTokens);
    }
  }

  return {
    costUsd: costUsd ?? 0,
    totalTokens: Math.max(0, totalTokens),
  };
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${bytes} B`;
}

/**
 * Runs v2.2.0 anomaly detectors for LLM storms, expensive LLM usage,
 * and overfetched HTTP/DB payloads.
 */
export function analyzeV22Anomalies(
  input: Pick<Trace, 'id' | 'statusCode' | 'durationMs' | 'spans' | 'runtime' | 'responseBytes'>,
  opts?: V22AnalyzerOptions,
): Anomaly[] {
  const spans = Array.isArray(input.spans) ? input.spans : [];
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

  // 1. LLM_STORM & 2. EXPENSIVE_LLM
  const llmSpans = spans
    .filter((s) => s && s.kind === 'llm')
    .sort((a, b) => a.startTime - b.startTime);

  if (llmSpans.length > 0) {
    let totalLlmDurationMs = 0;
    let maxSingleDurationMs = 0;
    let totalCostUsd = 0;
    let totalTokens = 0;

    for (const span of llmSpans) {
      const dur = Number.isFinite(span.durationMs) ? Math.max(0, span.durationMs) : 0;
      totalLlmDurationMs += dur;
      if (dur > maxSingleDurationMs) maxSingleDurationMs = dur;

      const stats = extractSpanLlmStats(span);
      totalCostUsd += stats.costUsd;
      totalTokens += stats.totalTokens;
    }

    if (llmSpans.length >= LLM_STORM_MIN_SPANS) {
      const isCritical =
        llmSpans.length >= LLM_STORM_CRIT_SPANS ||
        totalLlmDurationMs >= LLM_STORM_CRIT_DURATION_MS;
      const severity: AnomalySeverity = isCritical ? 'critical' : 'warning';
      const savingsMs = Math.max(0, Math.round(totalLlmDurationMs - maxSingleDurationMs));

      anomalies.push({
        id: nextId('LLM_STORM'),
        type: 'LLM_STORM',
        severity,
        title: `LLM Call Storm Detected (${llmSpans.length} LLM calls)`,
        description: `The request triggered ${llmSpans.length} LLM invocations totaling ${Math.round(totalLlmDurationMs)}ms.`,
        affectedSpanIds: llmSpans.map((s) => s.id),
        estimatedSavingsMs: savingsMs,
        suggestedFix:
          'Batch prompts, cache deterministic completions, or parallelize independent LLM calls.',
        source: llmSpans[0]?.source,
      });
    }

    const warnUsd = opts?.llmCostWarnUsd ?? DEFAULT_LLM_COST_WARN_USD;
    const critUsd = opts?.llmCostCritUsd ?? DEFAULT_LLM_COST_CRIT_USD;

    if (totalCostUsd >= warnUsd || totalTokens >= EXPENSIVE_LLM_TOKEN_THRESHOLD) {
      const severity: AnomalySeverity = totalCostUsd >= critUsd ? 'critical' : 'warning';
      const roundedCost = Number(totalCostUsd.toFixed(6));

      anomalies.push({
        id: nextId('EXPENSIVE_LLM'),
        type: 'EXPENSIVE_LLM',
        severity,
        title: `Expensive LLM Usage ($${roundedCost.toFixed(4)}, ${totalTokens} tokens)`,
        description: `LLM calls in this trace consumed ${totalTokens} tokens and an estimated $${roundedCost.toFixed(4)} USD.`,
        affectedSpanIds: llmSpans.map((s) => s.id),
        estimatedSavingsMs: 0,
        suggestedFix:
          'Trim prompt context, route simpler tasks to smaller models (e.g. gpt-4o-mini / haiku / flash), or enable prompt caching.',
        source: llmSpans[0]?.source,
      });
    }
  }

  // 3. OVERFETCH_PAYLOAD (large HTTP responseBytes OR SELECT * DB span)
  const maxPayloadBytes = opts?.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
  const critPayloadBytes = Math.max(maxPayloadBytes, CRITICAL_PAYLOAD_BYTES);

  if (
    typeof input.responseBytes === 'number' &&
    Number.isFinite(input.responseBytes) &&
    input.responseBytes >= maxPayloadBytes
  ) {
    const severity: AnomalySeverity =
      input.responseBytes >= critPayloadBytes ? 'critical' : 'warning';
    const rootSpan = spans.find((s) => s && s.kind === 'http-in');

    anomalies.push({
      id: nextId('OVERFETCH_PAYLOAD'),
      type: 'OVERFETCH_PAYLOAD',
      severity,
      title: `Overfetched HTTP Response Payload (${formatBytes(input.responseBytes)})`,
      description: `The endpoint returned ${formatBytes(input.responseBytes)} (${input.responseBytes} bytes), exceeding the ${formatBytes(maxPayloadBytes)} threshold.`,
      affectedSpanIds: rootSpan ? [rootSpan.id] : [],
      estimatedSavingsMs: 0,
      suggestedFix:
        'Add pagination, sparse field selection, or response compression to avoid sending unused data over the wire.',
      source: rootSpan?.source,
    });
  }

  const overfetchDbSpans = spans.filter((span) => {
    if (!span || span.kind !== 'db') return false;
    const sql = getStringAttr(span, ['db.statement']) ?? span.name ?? '';
    if (!SELECT_STAR_RE.test(sql)) return false;

    const rows = getNumericAttr(span, [
      'db.rows',
      'db.rows_returned',
      'db.rowCount',
      'rows',
      'rowsReturned',
    ]);
    const dur = Number.isFinite(span.durationMs) ? span.durationMs : 0;
    return dur >= OVERFETCH_DB_MIN_DURATION_MS || (rows !== undefined && rows >= OVERFETCH_DB_MIN_ROWS);
  });

  if (overfetchDbSpans.length > 0) {
    const totalDbMs = overfetchDbSpans.reduce(
      (sum, s) => sum + (Number.isFinite(s.durationMs) ? Math.max(0, s.durationMs) : 0),
      0,
    );

    anomalies.push({
      id: nextId('OVERFETCH_PAYLOAD'),
      type: 'OVERFETCH_PAYLOAD',
      severity: 'warning',
      title: `Overfetching SELECT * Query Detected (${overfetchDbSpans.length} ${overfetchDbSpans.length === 1 ? 'query' : 'queries'})`,
      description: `Database ${overfetchDbSpans.length === 1 ? 'query uses' : 'queries use'} SELECT * and ${overfetchDbSpans.length === 1 ? 'took' : 'totaled'} ${Math.round(totalDbMs)}ms or returned >= ${OVERFETCH_DB_MIN_ROWS} rows.`,
      affectedSpanIds: overfetchDbSpans.map((s) => s.id),
      estimatedSavingsMs: Math.round(totalDbMs * 0.4),
      suggestedFix:
        'Select only the required columns instead of SELECT * and enforce a LIMIT clause for unbounded result sets.',
      source: overfetchDbSpans[0]?.source,
    });
  }

  return anomalies;
}
