export type ScenarioId =
  | 'n_plus_one'
  | 'waterfall'
  | 'llm_storm'
  | 'event_loop'
  | 'unhandled_error';

export interface StressSnapshot {
  concurrency: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  rps: number;
  errorCount: number;
  breakingPoint?: number;
}

export interface HeroScenario {
  id: ScenarioId;
  tabLabel: string;
  method: string;
  route: string;
  faultStatusCode: number;
  verifiedStatusCode: number;
  controllerLabel: string;
  sinkLabel: string;
  faultLatencyMs: number;
  verifiedLatencyMs: number;
  deltaPercent: string;
  faultTone: 'crimson' | 'amber';
  faultMetricLabel: string;
  verifiedMetricLabel: string;
  anomalyCode: string;
  anomalyHeadline: string;
  savingsBadge: string;
  traceId: string;
  spanId: string;
  sourceFile: string;
  stackFrame: string;
  stressBefore: StressSnapshot;
  stressAfter: StressSnapshot;
  mcpCalls: {
    anomalySummary: string;
    diffSnippet: string;
    replaySummary: string;
  };
}

export const HERO_SCENARIOS: Record<ScenarioId, HeroScenario> = {
  n_plus_one: {
    id: 'n_plus_one',
    tabLabel: 'N+1 SQL storm',
    method: 'GET',
    route: '/api/orders',
    faultStatusCode: 200,
    verifiedStatusCode: 200,
    controllerLabel: 'OrderController',
    sinkLabel: 'Postgres Pool',
    faultLatencyMs: 428.4,
    verifiedLatencyMs: 24.1,
    deltaPercent: '-94.4%',
    faultTone: 'crimson',
    faultMetricLabel: '13 DB queries',
    verifiedMetricLabel: '2 DB queries',
    anomalyCode: 'N_PLUS_ONE',
    anomalyHeadline: 'N_PLUS_ONE: 12 identical loop queries detected',
    savingsBadge: '-396ms est.',
    traceId: 'tr_94f8e1a2',
    spanId: 'sp_db_04',
    sourceFile: 'src/routes/orders.ts:42:18',
    stackFrame: 'at OrderController (src/routes/orders.ts:42:18)',
    stressBefore: {
      concurrency: 25,
      p50Ms: 1180,
      p95Ms: 2940,
      p99Ms: 3420,
      rps: 16.4,
      errorCount: 4,
      breakingPoint: 18,
    },
    stressAfter: {
      concurrency: 25,
      p50Ms: 26.4,
      p95Ms: 41.2,
      p99Ms: 52.8,
      rps: 742.0,
      errorCount: 0,
    },
    mcpCalls: {
      anomalySummary: 'N_PLUS_ONE (critical) — 12x SELECT * FROM order_items WHERE order_id = ?',
      diffSnippet: `--- a/src/routes/orders.ts
+++ b/src/routes/orders.ts
@@ -40,5 +40,6 @@
-for (const order of orders) {
-  order.items = await db.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
-}
+const ids = orders.map((o) => o.id);
+const items = await db.query('SELECT * FROM order_items WHERE order_id = ANY($1)', [ids]);
+attachItemsByOrderId(orders, items);`,
      replaySummary: '428.4ms -> 24.1ms (-94.4%), 13 -> 2 queries, 0 issues',
    },
  },
  waterfall: {
    id: 'waterfall',
    tabLabel: 'Async waterfall',
    method: 'GET',
    route: '/api/checkout',
    faultStatusCode: 200,
    verifiedStatusCode: 200,
    controllerLabel: 'CheckoutHandler',
    sinkLabel: 'DB + Upstream I/O',
    faultLatencyMs: 542.0,
    verifiedLatencyMs: 156.2,
    deltaPercent: '-71.2%',
    faultTone: 'amber',
    faultMetricLabel: '3 serial awaits',
    verifiedMetricLabel: '3 concurrent calls',
    anomalyCode: 'WATERFALL',
    anomalyHeadline: 'WATERFALL: 3 independent async calls serialized',
    savingsBadge: '-385ms est.',
    traceId: 'tr_62c1b09d',
    spanId: 'sp_http_02',
    sourceFile: 'src/routes/checkout.ts:29:15',
    stackFrame: 'at CheckoutHandler (src/routes/checkout.ts:29:15)',
    stressBefore: {
      concurrency: 25,
      p50Ms: 685,
      p95Ms: 1290,
      p99Ms: 1540,
      rps: 31.2,
      errorCount: 0,
    },
    stressAfter: {
      concurrency: 25,
      p50Ms: 164,
      p95Ms: 228,
      p99Ms: 265,
      rps: 138.5,
      errorCount: 0,
    },
    mcpCalls: {
      anomalySummary: 'WATERFALL (critical) — 3 sibling db/http-out spans chained sequentially',
      diffSnippet: `--- a/src/routes/checkout.ts
+++ b/src/routes/checkout.ts
@@ -28,6 +28,6 @@
-const profile = await db.query('SELECT * FROM users WHERE id = $1', [userId]);
-const shipping = await fetch('https://rates.internal/quote?zip=' + zip);
-const risk = await fetch('https://risk.internal/score?user=' + userId);
+const [profile, shipping, risk] = await Promise.all([
+  db.query('SELECT * FROM users WHERE id = $1', [userId]),
+  fetch('https://rates.internal/quote?zip=' + zip),
+  fetch('https://risk.internal/score?user=' + userId),
+]);`,
      replaySummary: '542.0ms -> 156.2ms (-71.2%), serial awaits -> Promise.all, 0 issues',
    },
  },
  llm_storm: {
    id: 'llm_storm',
    tabLabel: 'LLM token storm',
    method: 'POST',
    route: '/api/chat',
    faultStatusCode: 200,
    verifiedStatusCode: 200,
    controllerLabel: 'AgentPipeline',
    sinkLabel: 'OpenAI / Claude',
    faultLatencyMs: 2840.0,
    verifiedLatencyMs: 410.0,
    deltaPercent: '-85.6%',
    faultTone: 'crimson',
    faultMetricLabel: '5 calls · $0.142',
    verifiedMetricLabel: '1 call · $0.018',
    anomalyCode: 'LLM_STORM',
    anomalyHeadline: 'LLM_STORM + EXPENSIVE_LLM: 5 prompt round-trips (11,400 tokens, $0.142)',
    savingsBadge: '-$0.124/req',
    traceId: 'tr_llm_82a1',
    spanId: 'sp_llm_01',
    sourceFile: 'src/routes/chat.ts:51:16',
    stackFrame: 'at runAgentSteps (src/routes/chat.ts:51:16)',
    stressBefore: {
      concurrency: 25,
      p50Ms: 3920,
      p95Ms: 7850,
      p99Ms: 9120,
      rps: 4.1,
      errorCount: 6,
      breakingPoint: 12,
    },
    stressAfter: {
      concurrency: 25,
      p50Ms: 438,
      p95Ms: 690,
      p99Ms: 815,
      rps: 52.6,
      errorCount: 0,
    },
    mcpCalls: {
      anomalySummary: 'LLM_STORM (critical) — 5 OpenAI/Anthropic calls totaling $0.142 in one request',
      diffSnippet: `--- a/src/routes/chat.ts
+++ b/src/routes/chat.ts
@@ -49,5 +49,6 @@
-for (const chunk of chunks) {
-  summaries.push(await callOpenAI('gpt-4o', chunk));
-}
+const cached = await promptCache.get(cacheKey);
+const summaries = cached ?? await callOpenAI('gpt-4o-mini', chunks.join('\\n'), {
+  max_tokens: 600,
+});`,
      replaySummary: '2840ms -> 410ms (-85.6%), $0.142 -> $0.018/req, 0 issues',
    },
  },
  event_loop: {
    id: 'event_loop',
    tabLabel: 'CPU stall',
    method: 'POST',
    route: '/api/reports/export',
    faultStatusCode: 200,
    verifiedStatusCode: 200,
    controllerLabel: 'ExportWorker',
    sinkLabel: 'V8 Event Loop',
    faultLatencyMs: 218.6,
    verifiedLatencyMs: 1.8,
    deltaPercent: '-99.2%',
    faultTone: 'crimson',
    faultMetricLabel: '218.6ms loop stall',
    verifiedMetricLabel: '1.8ms max lag',
    anomalyCode: 'EVENT_LOOP_BLOCK',
    anomalyHeadline: 'EVENT_LOOP_BLOCK: main thread frozen for 218.6ms',
    savingsBadge: '-216ms lag',
    traceId: 'tr_18e0f441',
    spanId: 'sp_rt_01',
    sourceFile: 'src/routes/export.ts:67:12',
    stackFrame: 'at formatCsvReport (src/routes/export.ts:67:12)',
    stressBefore: {
      concurrency: 25,
      p50Ms: 2640,
      p95Ms: 5180,
      p99Ms: 5490,
      rps: 8.9,
      errorCount: 3,
      breakingPoint: 9,
    },
    stressAfter: {
      concurrency: 25,
      p50Ms: 8.4,
      p95Ms: 14.9,
      p99Ms: 19.2,
      rps: 1840.0,
      errorCount: 0,
    },
    mcpCalls: {
      anomalySummary: 'EVENT_LOOP_BLOCK (critical) — perf_hooks lag peaked at 218.6ms',
      diffSnippet: `--- a/src/routes/export.ts
+++ b/src/routes/export.ts
@@ -65,4 +65,3 @@
-const csv = rows.map(formatCsvRowSync).join('\\n');
-res.send(Buffer.from(csv));
+await pipeline(Readable.from(rows), createCsvChunkTransform(), res);`,
      replaySummary: '218.6ms lag -> 1.8ms lag (-99.2%), streamed transform, 0 issues',
    },
  },
  unhandled_error: {
    id: 'unhandled_error',
    tabLabel: 'Unhandled 500',
    method: 'GET',
    route: '/api/payments/webhook',
    faultStatusCode: 500,
    verifiedStatusCode: 200,
    controllerLabel: 'WebhookRouter',
    sinkLabel: 'Stripe Verifier',
    faultLatencyMs: 38.2,
    verifiedLatencyMs: 14.2,
    deltaPercent: 'HTTP 200',
    faultTone: 'crimson',
    faultMetricLabel: 'TypeError (HTTP 500)',
    verifiedMetricLabel: 'Handled (HTTP 200)',
    anomalyCode: 'UNHANDLED_ERROR',
    anomalyHeadline: 'UNHANDLED_ERROR: Cannot read properties of undefined (reading id)',
    savingsBadge: '500 -> 200',
    traceId: 'tr_49d3a70e',
    spanId: 'sp_err_03',
    sourceFile: 'src/routes/webhook.ts:88:24',
    stackFrame: 'at verifyWebhookEvent (src/routes/webhook.ts:88:24)',
    stressBefore: {
      concurrency: 25,
      p50Ms: 39.0,
      p95Ms: 62.4,
      p99Ms: 74.1,
      rps: 412.0,
      errorCount: 25,
      breakingPoint: 1,
    },
    stressAfter: {
      concurrency: 25,
      p50Ms: 14.8,
      p95Ms: 22.1,
      p99Ms: 28.0,
      rps: 1490.0,
      errorCount: 0,
    },
    mcpCalls: {
      anomalySummary: 'UNHANDLED_ERROR (critical) — TypeError reading "id" on undefined customer',
      diffSnippet: `--- a/src/routes/webhook.ts
+++ b/src/routes/webhook.ts
@@ -86,3 +86,4 @@
-const customerId = event.data.object.customer.id;
+const customerId = event.data?.object?.customer?.id ?? null;
+if (!customerId) return res.status(200).json({ skipped: true });`,
      replaySummary: 'HTTP 500 -> HTTP 200, 14.2ms, 0 issues',
    },
  },
};
