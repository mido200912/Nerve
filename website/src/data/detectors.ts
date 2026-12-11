export type DetectorId =
  | 'N_PLUS_ONE'
  | 'WATERFALL'
  | 'EVENT_LOOP_BLOCK'
  | 'MEMORY_SPIKE'
  | 'SLOW_SPAN'
  | 'DUPLICATE_FETCH'
  | 'UNHANDLED_ERROR'
  | 'LLM_STORM'
  | 'EXPENSIVE_LLM'
  | 'OVERFETCH_PAYLOAD';

export interface DetectorSpec {
  id: DetectorId;
  code: string;
  label: string;
  severity: 'critical' | 'warning';
  threshold: string;
  sourceRule: string;
  summary: string;
  remediation: string;
  totalMs: number;
  savingsMs: number;
  unit?: 'ms' | 'MB' | 'USD';
}

export const DETECTORS: DetectorSpec[] = [
  {
    id: 'N_PLUS_ONE',
    code: 'N_PLUS_ONE',
    label: 'N+1 SQL storm',
    severity: 'critical',
    threshold: '>= 3 matching normalized queries',
    sourceRule: 'analyzer.ts :: normalizeQuery() replaces literals, UUIDs, and IN lists',
    summary:
      'Flags repeated parameterized database round-trips under the same trace when normalized SQL matches 3 or more times.',
    remediation: 'Batch via WHERE id = ANY($1), a SQL JOIN, or a request-scoped DataLoader.',
    totalMs: 428,
    savingsMs: 396,
  },
  {
    id: 'WATERFALL',
    code: 'WATERFALL',
    label: 'Async I/O waterfall',
    severity: 'warning',
    threshold: '>= 2 serial sibling spans > 120ms (> 400ms critical)',
    sourceRule: 'analyzer.ts :: WATERFALL_GAP_TOLERANCE_MS = 2ms',
    summary:
      'Detects independent db or http-out sibling spans executing strictly end-to-start (next.start >= prev.end - 2ms).',
    remediation: 'Launch independent calls together with Promise.all([...]).',
    totalMs: 542,
    savingsMs: 385,
  },
  {
    id: 'LLM_STORM',
    code: 'LLM_STORM',
    label: 'LLM call storm',
    severity: 'critical',
    threshold: '>= 3 LLM provider calls (>= 5 or >= 2s critical)',
    sourceRule: 'analyzers/v22.ts + collectors/llm.ts',
    summary:
      'Detects sequential prompt loops hitting OpenAI, Anthropic, Gemini, Mistral, Cohere, or Ollama inside one HTTP handler.',
    remediation: 'Consolidate prompts into one batch call or parallelize independent chain steps.',
    totalMs: 2840,
    savingsMs: 2150,
  },
  {
    id: 'EXPENSIVE_LLM',
    code: 'EXPENSIVE_LLM',
    label: 'High LLM token spend',
    severity: 'warning',
    threshold: '>= $0.02 USD or >= 8,000 tokens ($0.10 critical)',
    sourceRule: 'collectors/llm.ts :: per-model token & pricing table',
    summary:
      'Extracts prompt/completion token counts and computes USD cost directly from provider JSON and SSE usage payloads.',
    remediation: 'Trim context windows, cap max_tokens, cache prompts, or route routine calls to smaller models.',
    totalMs: 1940,
    savingsMs: 124,
    unit: 'USD',
  },
  {
    id: 'EVENT_LOOP_BLOCK',
    code: 'EVENT_LOOP_BLOCK',
    label: 'Event-loop stall',
    severity: 'critical',
    threshold: '>= 50ms lag warning, >= 150ms critical',
    sourceRule: 'node:perf_hooks :: monitorEventLoopDelay({ resolution: 10 })',
    summary:
      'Measures Node.js main-thread lag per AsyncLocalStorage request window without polling overhead.',
    remediation: 'Offload synchronous parsing, compression, or crypto to worker_threads or streams.',
    totalMs: 318,
    savingsMs: 184,
  },
  {
    id: 'MEMORY_SPIKE',
    code: 'MEMORY_SPIKE',
    label: 'V8 heap spike',
    severity: 'warning',
    threshold: '>= 25MB heap expansion (>= 80MB critical)',
    sourceRule: 'process.memoryUsage().heapUsed delta per request window',
    summary:
      'Tracks heap expansion between request ingress and finish to surface unbounded arrays or buffered exports.',
    remediation: 'Switch to streaming responses, pagination cursors, and bounded caches.',
    totalMs: 246,
    savingsMs: 94,
    unit: 'MB',
  },
  {
    id: 'OVERFETCH_PAYLOAD',
    code: 'OVERFETCH_PAYLOAD',
    label: 'Payload overfetch & SELECT *',
    severity: 'warning',
    threshold: '>= 512KB HTTP response or slow/large SELECT *',
    sourceRule: 'analyzers/v22.ts :: responseBytes + db span projection check',
    summary:
      'Catches bloated HTTP JSON responses over 512KB (2MB critical) and unprojected SELECT * queries taking >= 40ms or >= 100 rows.',
    remediation: 'Project explicit columns in SQL, paginate collections, and omit unused fields before serialization.',
    totalMs: 412,
    savingsMs: 260,
  },
  {
    id: 'SLOW_SPAN',
    code: 'SLOW_SPAN',
    label: 'Slow leaf span',
    severity: 'critical',
    threshold: '> 200ms leaf span or > 60% of trace time',
    sourceRule: 'analyzer.ts :: DEFAULT_SLOW_THRESHOLD_MS = 200ms',
    summary:
      'Pinpoints individual unindexed queries or slow external endpoints dominating request wall-clock time.',
    remediation: 'Run EXPLAIN via Nerve to generate covering indexes or add short-lived response caching.',
    totalMs: 746,
    savingsMs: 610,
  },
  {
    id: 'DUPLICATE_FETCH',
    code: 'DUPLICATE_FETCH',
    label: 'Duplicate external fetch',
    severity: 'warning',
    threshold: '>= 2 identical outbound URL calls',
    sourceRule: 'analyzer.ts :: normalizeHttpKey() sorts query params',
    summary:
      'Flags redundant outbound HTTP requests hitting the exact same endpoint and query parameters within one request.',
    remediation: 'Share a single in-flight promise per request scope instead of re-fetching across helpers.',
    totalMs: 310,
    savingsMs: 145,
  },
  {
    id: 'UNHANDLED_ERROR',
    code: 'UNHANDLED_ERROR',
    label: 'Unhandled 5xx & error origin',
    severity: 'critical',
    threshold: 'Any error span or status >= 500',
    sourceRule: 'analyzer.ts :: deepest error span stack frame parser',
    summary:
      'Pinpoints the deepest failing span, exact user source file:line:column, and full redacted request context.',
    remediation: 'Validate nullable fields at boundaries and return structured error status codes.',
    totalMs: 38,
    savingsMs: 38,
  },
];
