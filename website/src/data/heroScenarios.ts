export type ScenarioId = 'n_plus_one' | 'waterfall' | 'event_loop';

export interface BenchSpanNode {
  id: string;
  label: string;
  sublabel: string;
  kind: 'http' | 'handler' | 'io';
}

export interface HeroScenario {
  id: ScenarioId;
  tabLabel: string;
  method: string;
  route: string;
  faultLatencyMs: number;
  verifiedLatencyMs: number;
  deltaPercent: string;
  faultQueryCount: number;
  verifiedQueryCount: number;
  faultMetricLabel: string;
  verifiedMetricLabel: string;
  anomalySeverity: 'CRITICAL' | 'WARNING';
  anomalyCode: string;
  anomalyHeadline: string;
  savingsBadge: string;
  nodes: [BenchSpanNode, BenchSpanNode, BenchSpanNode];
  faultIoLabel: string;
  verifiedIoLabel: string;
  traceId: string;
  spanId: string;
  sourceFile: string;
  mcpCalls: {
    anomalyPayload: string;
    diffSnippet: string;
    replayPayload: string;
  };
}

export const HERO_SCENARIOS: Record<ScenarioId, HeroScenario> = {
  n_plus_one: {
    id: 'n_plus_one',
    tabLabel: 'N+1 Storm',
    method: 'GET',
    route: '/api/orders',
    faultLatencyMs: 428.4,
    verifiedLatencyMs: 24.1,
    deltaPercent: '-94.4%',
    faultQueryCount: 13,
    verifiedQueryCount: 2,
    faultMetricLabel: '13 DB Queries',
    verifiedMetricLabel: '2 DB Queries',
    anomalySeverity: 'CRITICAL',
    anomalyCode: 'N_PLUS_ONE',
    anomalyHeadline: 'CRITICAL: N+1 QUERY STORM · EST. SAVINGS -396ms',
    savingsBadge: '-396ms est.',
    nodes: [
      { id: 'http', label: 'HTTP Ingress', sublabel: 'GET /api/orders', kind: 'http' },
      { id: 'handler', label: 'orders.ts:42', sublabel: 'for (order of rows)', kind: 'handler' },
      { id: 'io', label: 'Postgres Pool', sublabel: 'SELECT * FROM items', kind: 'io' },
    ],
    faultIoLabel: '12x sequential queries inside loop (+396ms)',
    verifiedIoLabel: 'Batched WHERE order_id = ANY($1) (1 round-trip)',
    traceId: 'tr_94f8e1a2',
    spanId: 'sp_db_04',
    sourceFile: 'src/routes/orders.ts:42:18',
    mcpCalls: {
      anomalyPayload: `{
  "traceId": "tr_94f8e1a2",
  "route": "GET /api/orders",
  "type": "N_PLUS_ONE",
  "severity": "critical",
  "count": 12,
  "estimatedSavingsMs": 396,
  "source": "src/routes/orders.ts:42:18"
}`,
      diffSnippet: `--- a/src/routes/orders.ts
+++ b/src/routes/orders.ts
@@ -40,5 +40,6 @@
-for (const order of orders) {
-  order.items = await db.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
-}
+const ids = orders.map((o) => o.id);
+const items = await db.query('SELECT * FROM order_items WHERE order_id = ANY($1)', [ids]);
+attachItemsByOrderId(orders, items);`,
      replayPayload: `{
  "before": { "durationMs": 428.4, "dbQueries": 13, "anomalies": 1 },
  "after":  { "durationMs": 24.1,  "dbQueries": 2,  "anomalies": 0 },
  "deltaMs": -404.3,
  "resolved": ["N_PLUS_ONE"]
}`,
    },
  },
  waterfall: {
    id: 'waterfall',
    tabLabel: 'Async Waterfall',
    method: 'GET',
    route: '/api/checkout',
    faultLatencyMs: 512.0,
    verifiedLatencyMs: 148.2,
    deltaPercent: '-71.1%',
    faultQueryCount: 4,
    verifiedQueryCount: 4,
    faultMetricLabel: '4 Sequential I/O',
    verifiedMetricLabel: '4 Concurrent I/O',
    anomalySeverity: 'CRITICAL',
    anomalyCode: 'WATERFALL',
    anomalyHeadline: 'CRITICAL: ASYNC WATERFALL · 4 SEQUENTIAL CALLS (-364ms)',
    savingsBadge: '-364ms est.',
    nodes: [
      { id: 'http', label: 'HTTP Ingress', sublabel: 'GET /api/checkout', kind: 'http' },
      { id: 'handler', label: 'checkout.ts:29', sublabel: '4x serial await', kind: 'handler' },
      { id: 'io', label: 'DB + Stripe + Risk', sublabel: 'gap <= 2ms chain', kind: 'io' },
    ],
    faultIoLabel: 'Serial awaits stalled parent span for 512.0ms',
    verifiedIoLabel: 'Promise.all([...]) fan-out converged in 148.2ms',
    traceId: 'tr_62c1b09d',
    spanId: 'sp_http_02',
    sourceFile: 'src/routes/checkout.ts:29:15',
    mcpCalls: {
      anomalyPayload: `{
  "traceId": "tr_62c1b09d",
  "route": "GET /api/checkout",
  "type": "WATERFALL",
  "severity": "critical",
  "sequentialSpans": 4,
  "estimatedSavingsMs": 364,
  "source": "src/routes/checkout.ts:29:15"
}`,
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
      replayPayload: `{
  "before": { "durationMs": 512.0, "ioPattern": "serial",   "anomalies": 1 },
  "after":  { "durationMs": 148.2, "ioPattern": "parallel", "anomalies": 0 },
  "deltaMs": -363.8,
  "resolved": ["WATERFALL"]
}`,
    },
  },
  event_loop: {
    id: 'event_loop',
    tabLabel: 'CPU Event-Loop Block',
    method: 'POST',
    route: '/api/reports/export',
    faultLatencyMs: 318.6,
    verifiedLatencyMs: 19.4,
    deltaPercent: '-93.9%',
    faultQueryCount: 1,
    verifiedQueryCount: 1,
    faultMetricLabel: '184ms Loop Stall',
    verifiedMetricLabel: '1.8ms Loop Max',
    anomalySeverity: 'CRITICAL',
    anomalyCode: 'EVENT_LOOP_BLOCK',
    anomalyHeadline: 'CRITICAL: EVENT LOOP BLOCKED 184ms · NODE THREAD FROZEN',
    savingsBadge: '-184ms lag',
    nodes: [
      { id: 'http', label: 'HTTP Ingress', sublabel: 'POST /api/reports/export', kind: 'http' },
      { id: 'handler', label: 'export.ts:67', sublabel: 'JSON.stringify + sync hash', kind: 'handler' },
      { id: 'io', label: 'perf_hooks', sublabel: 'Event Loop Lag Monitor', kind: 'io' },
    ],
    faultIoLabel: 'Main V8 thread stalled 184ms (threshold >= 150ms)',
    verifiedIoLabel: 'Streamed chunked transform · max loop lag 1.8ms',
    traceId: 'tr_18e0f441',
    spanId: 'sp_rt_01',
    sourceFile: 'src/routes/export.ts:67:12',
    mcpCalls: {
      anomalyPayload: `{
  "traceId": "tr_18e0f441",
  "route": "POST /api/reports/export",
  "type": "EVENT_LOOP_BLOCK",
  "severity": "critical",
  "eventLoopMaxLagMs": 184,
  "source": "src/routes/export.ts:67:12"
}`,
      diffSnippet: `--- a/src/routes/export.ts
+++ b/src/routes/export.ts
@@ -65,4 +65,4 @@
-const csv = rows.map(formatCsvRowSync).join('\\n');
-res.send(Buffer.from(csv));
+await pipeline(Readable.from(rows), createCsvChunkTransform(), res);`,
      replayPayload: `{
  "before": { "durationMs": 318.6, "eventLoopMaxLagMs": 184, "anomalies": 1 },
  "after":  { "durationMs": 19.4,  "eventLoopMaxLagMs": 1.8, "anomalies": 0 },
  "deltaMs": -299.2,
  "resolved": ["EVENT_LOOP_BLOCK"]
}`,
    },
  },
};
