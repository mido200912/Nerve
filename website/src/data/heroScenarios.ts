export type ScenarioId = 'n_plus_one' | 'waterfall' | 'event_loop';

export interface HeroScenario {
  id: ScenarioId;
  tabLabel: string;
  method: string;
  route: string;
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
  mcpCalls: {
    anomalySummary: string;
    diffSnippet: string;
    replaySummary: string;
  };
}

export const HERO_SCENARIOS: Record<ScenarioId, HeroScenario> = {
  n_plus_one: {
    id: 'n_plus_one',
    tabLabel: 'N+1 Storm',
    method: 'GET',
    route: '/api/orders',
    controllerLabel: 'OrderController',
    sinkLabel: 'Postgres Pool',
    faultLatencyMs: 428.4,
    verifiedLatencyMs: 24.1,
    deltaPercent: '-94.4%',
    faultTone: 'crimson',
    faultMetricLabel: '13 DB Queries',
    verifiedMetricLabel: '2 DB Queries',
    anomalyCode: 'N_PLUS_ONE',
    anomalyHeadline: 'N_PLUS_ONE · 12 identical loop queries detected',
    savingsBadge: '-396ms est.',
    traceId: 'tr_94f8e1a2',
    spanId: 'sp_db_04',
    sourceFile: 'src/routes/orders.ts:42:18',
    mcpCalls: {
      anomalySummary: 'N_PLUS_ONE (critical) · 12x SELECT * FROM order_items WHERE order_id = ?',
      diffSnippet: `--- a/src/routes/orders.ts
+++ b/src/routes/orders.ts
@@ -40,5 +40,6 @@
-for (const order of orders) {
-  order.items = await db.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
-}
+const ids = orders.map((o) => o.id);
+const items = await db.query('SELECT * FROM order_items WHERE order_id = ANY($1)', [ids]);
+attachItemsByOrderId(orders, items);`,
      replaySummary: '428.4ms -> 24.1ms (-94.4%) · 13 -> 2 queries · 0 anomalies',
    },
  },
  waterfall: {
    id: 'waterfall',
    tabLabel: 'Async Waterfall',
    method: 'GET',
    route: '/api/checkout',
    controllerLabel: 'CheckoutHandler',
    sinkLabel: 'DB + Upstream I/O',
    faultLatencyMs: 542.0,
    verifiedLatencyMs: 156.2,
    deltaPercent: '-71.2%',
    faultTone: 'amber',
    faultMetricLabel: '3 Sequential Awaits',
    verifiedMetricLabel: '3 Concurrent Calls',
    anomalyCode: 'WATERFALL',
    anomalyHeadline: 'WATERFALL · 3 independent async calls serialized',
    savingsBadge: '-385ms est.',
    traceId: 'tr_62c1b09d',
    spanId: 'sp_http_02',
    sourceFile: 'src/routes/checkout.ts:29:15',
    mcpCalls: {
      anomalySummary: 'WATERFALL (critical) · 3 sibling db/http-out spans chained sequentially',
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
      replaySummary: '542.0ms -> 156.2ms (-71.2%) · serial -> Promise.all · 0 anomalies',
    },
  },
  event_loop: {
    id: 'event_loop',
    tabLabel: 'CPU Block',
    method: 'POST',
    route: '/api/reports/export',
    controllerLabel: 'ExportWorker',
    sinkLabel: 'V8 Event Loop',
    faultLatencyMs: 218.6,
    verifiedLatencyMs: 1.8,
    deltaPercent: '-99.2%',
    faultTone: 'crimson',
    faultMetricLabel: '218.6ms Loop Stall',
    verifiedMetricLabel: '1.8ms Max Lag',
    anomalyCode: 'EVENT_LOOP_BLOCK',
    anomalyHeadline: 'EVENT_LOOP_BLOCK · Main thread frozen for 218.6ms',
    savingsBadge: '-216ms lag',
    traceId: 'tr_18e0f441',
    spanId: 'sp_rt_01',
    sourceFile: 'src/routes/export.ts:67:12',
    mcpCalls: {
      anomalySummary: 'EVENT_LOOP_BLOCK (critical) · perf_hooks lag peaked at 218.6ms',
      diffSnippet: `--- a/src/routes/export.ts
+++ b/src/routes/export.ts
@@ -65,4 +65,3 @@
-const csv = rows.map(formatCsvRowSync).join('\\n');
-res.send(Buffer.from(csv));
+await pipeline(Readable.from(rows), createCsvChunkTransform(), res);`,
      replaySummary: '218.6ms lag -> 1.8ms lag (-99.2%) · streamed transform · 0 anomalies',
    },
  },
};
