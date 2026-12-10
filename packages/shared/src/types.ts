export type SpanKind = 'http-in' | 'middleware' | 'db' | 'http-out' | 'function' | 'cache' | 'llm' | 'error';
export type SpanStatus = 'ok' | 'warning' | 'error';
export type AnomalyType =
  | 'N_PLUS_ONE'
  | 'WATERFALL'
  | 'SLOW_SPAN'
  | 'DUPLICATE_FETCH'
  | 'UNHANDLED_ERROR'
  | 'EVENT_LOOP_BLOCK'
  | 'MEMORY_SPIKE'
  | 'LLM_STORM'
  | 'EXPENSIVE_LLM'
  | 'OVERFETCH_PAYLOAD';
export type AnomalySeverity = 'warning' | 'critical';

export type SupportedIDE =
  | 'antigravity'
  | 'vscode'
  | 'cursor'
  | 'windsurf'
  | 'zed'
  | 'webstorm'
  | 'custom';

export type SupportedAIAgent =
  | 'antigravity'
  | 'opencode'
  | 'claude-code'
  | 'gemini-cli'
  | 'cursor'
  | 'windsurf';

export interface ReplaySnapshot {
  protocol: 'http' | 'https';
  host: string;
  port: number;
  method: string;
  url: string;
  headers: Record<string, string>; // Keep raw headers in memory ONLY for local replay; never expose secrets to UI without redaction
  body?: string;                   // Capture up to 64KB of request body safely
}

export interface RuntimeMetrics {
  eventLoopMaxLagMs: number;
  heapDeltaMb: number;
}

export interface TraceDiff {
  baselineTraceId: string;
  replayedTraceId: string;
  durationBeforeMs: number;
  durationAfterMs: number;
  durationDeltaMs: number;
  durationDeltaPct: number;
  spanCountBefore: number;
  spanCountAfter: number;
  dbQueriesBefore: number;
  dbQueriesAfter: number;
  anomaliesBefore: number;
  anomaliesAfter: number;
  resolvedAnomalyTypes: AnomalyType[];
}

export interface SourceLocation {
  filePath: string;      // Absolute path normalized with forward slashes
  displayPath: string;   // Relative to project root (e.g., src/routes/orders.ts)
  line: number;
  column: number;
  functionName?: string;
}

export interface Span {
  id: string;
  traceId: string;
  parentId: string | null;
  name: string;                  // e.g., "GET /api/orders", "SELECT * FROM items WHERE order_id = ?", "AuthMiddleware"
  kind: SpanKind;
  startTime: number;             // High-res ms relative to trace start (0-based)
  endTime: number;
  durationMs: number;
  status: SpanStatus;
  source?: SourceLocation;
  attributes: Record<string, string | number | boolean | null>; // SQL query, HTTP status, URL, rows returned, etc.
  error?: {
    name: string;
    message: string;
    stack: string;
  };
}

export interface Anomaly {
  id: string;
  type: AnomalyType;
  severity: AnomalySeverity;
  title: string;                 // e.g., "N+1 Query Storm Detected (12 identical queries)"
  description: string;           // Clear, human-readable engineering explanation
  affectedSpanIds: string[];
  estimatedSavingsMs: number;    // Concrete ms saved if fixed
  suggestedFix: string;          // Actionable fix summary
  source?: SourceLocation;
}

export interface Trace {
  id: string;
  method: string;
  route: string;
  statusCode: number;
  startedAt: number;             // Epoch ms
  durationMs: number;
  status: SpanStatus;
  spans: Span[];
  anomalies: Anomaly[];
  runtime?: RuntimeMetrics;
  replayable?: boolean;
  replayOf?: string;
  responseBytes?: number;
  traceparent?: string;
  parentTraceId?: string;
  llmCostUsd?: number;
  llmTokens?: number;
  metadata: {
    headers: Record<string, string>; // Redacted
    query: Record<string, string>;
    demoMode?: boolean;
  };
}

export type WSMessage =
  | { type: 'INIT'; traces: Trace[]; projectRoot: string; demoEndpoints?: string[] }
  | { type: 'TRACE_START'; traceId: string; method: string; route: string; startedAt: number }
  | { type: 'SPAN_EMIT'; traceId: string; span: Span }
  | { type: 'TRACE_COMPLETE'; trace: Trace }
  | { type: 'TRACES_CLEARED' }
  | { type: 'REPLAY_RESULT'; diff: TraceDiff; replayedTrace: Trace }
  | { type: 'RUNTIME_HEALTH'; eventLoopLagMs: number; heapUsedMb: number }
  | { type: 'STRESS_RESULT'; result: StressReplayResult }
  | { type: 'AUTO_REPLAY'; event: WatchReplayEvent };

export interface NerveConfig {
  port?: number;
  host?: string;
  autoOpen?: boolean;
  enabled?: boolean;
  server?: boolean;
  maxTraces?: number;
  slowThresholdMs?: number;
  projectRoot?: string;
  demoMode?: boolean;
  demoEndpoints?: string[];
  captureFetch?: boolean;
  captureHttp?: boolean;
  captureSource?: boolean;
  ignorePaths?: Array<string | RegExp>;
  stackIgnore?: Array<string | RegExp>;
  silent?: boolean;
  watchAutoReplay?: boolean;
}

export interface LlmMetrics {
  provider: 'openai' | 'anthropic' | 'gemini' | 'mistral' | 'cohere' | 'ollama' | 'unknown';
  model: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  estimatedCostUsd?: number;
  ttftMs?: number;
  streaming?: boolean;
}

export interface StressReplayResult {
  baselineTraceId: string;
  concurrency: number;
  totalRequests: number;
  successCount: number;
  errorCount: number;
  minMs: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  throughputRps: number;
  breakingPointConcurrency?: number;
  sampleTraces: Array<{ traceId: string; statusCode: number; durationMs: number }>;
}

export interface SqlExplainResult {
  sql: string;
  engine: 'sqlite' | 'postgres' | 'mysql' | 'heuristic';
  planSummary: string;
  fullTableScan: boolean;
  estimatedRows?: number;
  executionTimeMs?: number;
  suggestedIndexes: string[];
  notes: string[];
  rawPlan: unknown;
}

export interface CompareRouteRow {
  route: string;
  beforeAvgMs: number;
  afterAvgMs: number;
  deltaMs: number;
  deltaPct: number;
  beforeP95Ms: number;
  afterP95Ms: number;
  beforeQueries: number;
  afterQueries: number;
  anomaliesBefore: number;
  anomaliesAfter: number;
}

export interface GitCompareReport {
  baseRef: string;
  headRef: string;
  routes: CompareRouteRow[];
  overallDeltaPct: number;
  regressions: string[];
  improvements: string[];
  generatedAt: number;
}

export interface WatchReplayEvent {
  changedFile: string;
  replayedTraceId: string;
  diff: TraceDiff;
  triggeredAt: number;
}
