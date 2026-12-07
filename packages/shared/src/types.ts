export type SpanKind = 'http-in' | 'middleware' | 'db' | 'http-out' | 'function' | 'cache' | 'error';
export type SpanStatus = 'ok' | 'warning' | 'error';
export type AnomalyType = 'N_PLUS_ONE' | 'WATERFALL' | 'SLOW_SPAN' | 'DUPLICATE_FETCH' | 'UNHANDLED_ERROR';
export type AnomalySeverity = 'warning' | 'critical';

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
  | { type: 'TRACES_CLEARED' };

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
}
