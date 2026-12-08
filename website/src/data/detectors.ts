export type DetectorId =
  | 'N_PLUS_ONE'
  | 'WATERFALL'
  | 'EVENT_LOOP_BLOCK'
  | 'MEMORY_SPIKE'
  | 'SLOW_SPAN'
  | 'DUPLICATE_AND_ERROR';

export interface DetectorSpec {
  id: DetectorId;
  code: string;
  label: string;
  severity: 'CRITICAL' | 'WARNING' | 'CRITICAL / WARN';
  threshold: string;
  sourceRule: string;
  summary: string;
  remediation: string;
  routeExample: string;
  totalMs: number;
  savingsMs: number;
  mode: 'bars' | 'waveform' | 'heap';
  bars?: {
    id: string;
    label: string;
    startPct: number;
    widthPct: number;
    durationMs: number;
    tone: 'neutral' | 'crimson' | 'amber' | 'emerald';
  }[];
  samples?: number[];
}

export const DETECTORS: DetectorSpec[] = [
  {
    id: 'N_PLUS_ONE',
    code: 'N_PLUS_ONE',
    label: 'N+1 Query Storm',
    severity: 'CRITICAL',
    threshold: '>= 3 identical normalized SQL/DB queries',
    sourceRule: 'analyzer.ts :: normalizeQuery() strips literals, UUIDs & IN lists',
    summary:
      'Flags repeated parameterized database round-trips under the same trace when normalized SQL matches 3 or more times.',
    remediation: 'Batch via WHERE id = ANY($1), SQL JOIN, or request-scoped DataLoader.',
    routeExample: 'GET /api/orders -> 12x SELECT * FROM order_items WHERE order_id = ?',
    totalMs: 428,
    savingsMs: 396,
    mode: 'bars',
    bars: [
      { id: '1', label: 'SELECT orders', startPct: 2, widthPct: 10, durationMs: 18, tone: 'neutral' },
      { id: '2', label: 'order_items #1', startPct: 13, widthPct: 9, durationMs: 31, tone: 'crimson' },
      { id: '3', label: 'order_items #2', startPct: 23, widthPct: 9, durationMs: 34, tone: 'crimson' },
      { id: '4', label: 'order_items #3', startPct: 33, widthPct: 9, durationMs: 32, tone: 'crimson' },
      { id: '5', label: 'order_items #4', startPct: 43, widthPct: 10, durationMs: 37, tone: 'crimson' },
      { id: '6', label: 'order_items #5..12', startPct: 54, widthPct: 42, durationMs: 262, tone: 'crimson' },
    ],
  },
  {
    id: 'WATERFALL',
    code: 'WATERFALL',
    label: 'Async Waterfall',
    severity: 'CRITICAL / WARN',
    threshold: '>= 2 sequential I/O siblings > 120ms (> 400ms critical)',
    sourceRule: 'analyzer.ts :: WATERFALL_GAP_TOLERANCE_MS = 2ms',
    summary:
      'Detects independent db or http-out sibling spans executing strictly end-to-start (next.start >= prev.end - 2ms) under a shared parent.',
    remediation: 'Await concurrently using Promise.all([...]) so latency matches the slowest span.',
    routeExample: 'GET /api/checkout -> 4 sequential I/O calls (512ms serial vs 148ms parallel)',
    totalMs: 512,
    savingsMs: 364,
    mode: 'bars',
    bars: [
      { id: 'w1', label: 'pg: SELECT users', startPct: 2, widthPct: 21, durationMs: 108, tone: 'amber' },
      { id: 'w2', label: 'http: rates.internal', startPct: 23, widthPct: 29, durationMs: 148, tone: 'crimson' },
      { id: 'w3', label: 'http: risk.internal', startPct: 52, widthPct: 26, durationMs: 134, tone: 'crimson' },
      { id: 'w4', label: 'pg: INSERT audit', startPct: 78, widthPct: 20, durationMs: 122, tone: 'amber' },
    ],
  },
  {
    id: 'EVENT_LOOP_BLOCK',
    code: 'EVENT_LOOP_BLOCK',
    label: 'Event-Loop Block',
    severity: 'CRITICAL / WARN',
    threshold: '>= 50ms lag warning · >= 150ms lag critical',
    sourceRule: 'node:perf_hooks :: monitorEventLoopDelay({ resolution: 10 })',
    summary:
      'Measures real Node.js main-thread event loop delay during each AsyncLocalStorage request window without polling overhead.',
    remediation: 'Offload synchronous parsing/crypto to worker_threads or stream chunks incrementally.',
    routeExample: 'POST /api/reports/export -> 184ms synchronous CPU freeze',
    totalMs: 318,
    savingsMs: 184,
    mode: 'waveform',
    samples: [2, 3, 2, 4, 3, 18, 92, 184, 165, 112, 44, 11, 3, 2, 2, 3],
  },
  {
    id: 'MEMORY_SPIKE',
    code: 'MEMORY_SPIKE',
    label: 'Memory Spike',
    severity: 'CRITICAL / WARN',
    threshold: '>= 25MB heap delta warning · >= 80MB critical',
    sourceRule: 'process.memoryUsage().heapUsed delta per request window',
    summary:
      'Tracks V8 heapUsed expansion between request ingress and completion to surface unbounded array buffering and large JSON clones.',
    remediation: 'Replace buffered payloads with Node streams / cursors or bounded page sizes.',
    routeExample: 'GET /api/analytics/raw -> +94.2MB heapUsed delta during response build',
    totalMs: 246,
    savingsMs: 94,
    mode: 'heap',
    samples: [18, 20, 23, 28, 39, 54, 71, 89, 108, 112, 112, 106],
  },
  {
    id: 'SLOW_SPAN',
    code: 'SLOW_SPAN',
    label: 'Slow Leaf Span',
    severity: 'CRITICAL / WARN',
    threshold: '> 200ms leaf span or > 60% of trace (> 1000ms / > 80% critical)',
    sourceRule: 'analyzer.ts :: DEFAULT_SLOW_THRESHOLD_MS = 200ms',
    summary:
      'Pinpoints individual unindexed queries, bloated serialization, or slow upstream endpoints dominating request wall-clock time.',
    remediation: 'Add covering index, tighten payload projection, or cache deterministic responses.',
    routeExample: 'GET /api/search -> Full sequential table scan taking 642ms (86% of trace)',
    totalMs: 746,
    savingsMs: 610,
    mode: 'bars',
    bars: [
      { id: 's1', label: 'auth middleware', startPct: 2, widthPct: 6, durationMs: 14, tone: 'neutral' },
      { id: 's2', label: 'pg: full table scan', startPct: 9, widthPct: 84, durationMs: 642, tone: 'crimson' },
      { id: 's3', label: 'serialize response', startPct: 94, widthPct: 4, durationMs: 18, tone: 'neutral' },
    ],
  },
  {
    id: 'DUPLICATE_AND_ERROR',
    code: 'DUPLICATE_FETCH & 5XX',
    label: 'Duplicate Fetch & Unhandled 5xx',
    severity: 'CRITICAL / WARN',
    threshold: '>= 2 identical outbound URLs · any error span or status >= 500',
    sourceRule: 'analyzer.ts :: normalizeHttpKey() + error stack frame parser',
    summary:
      'Combines redundant outbound HTTP call detection (sorted query key normalization) with zero-loss unhandled error & 5xx stack capture.',
    remediation: 'Memoize shared upstream fetches per request and bind failing file:line:col in IDE.',
    routeExample: 'GET /api/feed -> 3x identical GET https://flags.internal/rules + 500 throw',
    totalMs: 294,
    savingsMs: 132,
    mode: 'bars',
    bars: [
      { id: 'd1', label: 'http: flags.internal (1)', startPct: 3, widthPct: 22, durationMs: 64, tone: 'neutral' },
      { id: 'd2', label: 'http: flags.internal (2)', startPct: 27, widthPct: 23, durationMs: 68, tone: 'amber' },
      { id: 'd3', label: 'http: flags.internal (3)', startPct: 52, widthPct: 22, durationMs: 64, tone: 'amber' },
      { id: 'd4', label: 'throw TypeError (HTTP 500)', startPct: 76, widthPct: 18, durationMs: 52, tone: 'crimson' },
    ],
  },
];
