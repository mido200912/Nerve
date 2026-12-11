export interface McpToolPreview {
  name: string;
  tagline: string;
  description: string;
  requestJson: string;
  responseJson: string;
}

export interface McpClientSetup {
  id: 'antigravity' | 'opencode' | 'claudeCode' | 'geminiCli' | 'cursor' | 'windsurf';
  label: string;
  transport: string;
  fileHint: string;
  lang: 'json' | 'bash';
  snippet: string;
}

export const MCP_TOOL_PREVIEWS: McpToolPreview[] = [
  {
    name: 'nerve_get_latest_anomalies',
    tagline: 'Triage active bottlenecks across recent traces',
    description:
      'Returns active performance and reliability anomalies (N+1 queries, waterfalls, slow spans, duplicate fetches, event-loop blocks, memory spikes, unhandled errors).',
    requestJson: `{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "nerve_get_latest_anomalies",
    "arguments": { "severity": "critical" }
  }
}`,
    responseJson: `{
  "totalAnomalies": 1,
  "anomalies": [
    {
      "traceId": "tr_94f8e1a2",
      "route": "GET /api/orders",
      "type": "N_PLUS_ONE",
      "estimatedSavingsMs": 396,
      "source": "src/routes/orders.ts:42:18"
    }
  ]
}`,
  },
  {
    name: 'nerve_read_span_source',
    tagline: 'Read exact AST source lines inside projectRoot',
    description:
      'Reads source code lines around a span source location inside projectRoot so agents inspect exact code before patching.',
    requestJson: `{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "nerve_read_span_source",
    "arguments": {
      "traceId": "tr_94f8e1a2",
      "spanId": "sp_db_04",
      "contextLines": 6
    }
  }
}`,
    responseJson: `{
  "filePath": "src/routes/orders.ts",
  "line": 42,
  "column": 18,
  "snippet": [
    "40 | for (const order of orders) {",
    "41 |   order.items = await db.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);",
    "42 | }"
  ]
}`,
  },
  {
    name: 'nerve_replay_and_verify',
    tagline: 'Re-fire HTTP request & return before/after TraceDiff',
    description:
      'Re-fires the captured HTTP request against the running local server and returns the before/after TraceDiff (latency delta, DB query delta, resolved anomalies).',
    requestJson: `{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "tools/call",
  "params": {
    "name": "nerve_replay_and_verify",
    "arguments": { "traceId": "tr_94f8e1a2" }
  }
}`,
    responseJson: `{
  "baselineTraceId": "tr_94f8e1a2",
  "replayedTraceId": "tr_b7a02c11",
  "before": { "durationMs": 428.4, "dbQueries": 13, "anomalyCount": 1 },
  "after":  { "durationMs": 24.1,  "dbQueries": 2,  "anomalyCount": 0 },
  "deltaMs": -404.3,
  "resolved": ["N_PLUS_ONE"]
}`,
  },
  {
    name: 'nerve_list_traces',
    tagline: 'Filter recent traces by route or anomalies',
    description:
      'Lists recent traced HTTP/task requests captured by Nerve with latency, HTTP status, anomaly summary, and runtime event-loop lag.',
    requestJson: `{
  "jsonrpc": "2.0",
  "id": 4,
  "method": "tools/call",
  "params": {
    "name": "nerve_list_traces",
    "arguments": { "limit": 5, "anomaliesOnly": true }
  }
}`,
    responseJson: `{
  "total": 2,
  "traces": [
    {
      "id": "tr_94f8e1a2",
      "method": "GET",
      "route": "/api/orders",
      "statusCode": 200,
      "durationMs": 428.4,
      "anomalyTypes": ["N_PLUS_ONE"]
    }
  ]
}`,
  },
  {
    name: 'nerve_inspect_trace',
    tagline: 'Inspect full AsyncLocalStorage span tree & stacks',
    description:
      'Inspects a specific trace in full detail, including nested span tree, normalized SQL/HTTP attributes, runtime metrics, and error stacks.',
    requestJson: `{
  "jsonrpc": "2.0",
  "id": 5,
  "method": "tools/call",
  "params": {
    "name": "nerve_inspect_trace",
    "arguments": { "traceId": "tr_62c1b09d" }
  }
}`,
    responseJson: `{
  "id": "tr_62c1b09d",
  "route": "GET /api/checkout",
  "durationMs": 542.0,
  "runtime": { "eventLoopMaxLagMs": 3.4, "heapDeltaMb": 1.8 },
  "spanCount": 5,
  "anomalies": ["WATERFALL"]
}`,
  },
  {
    name: 'nerve_get_route_stats',
    tagline: 'Aggregate live p50 / p95 / error telemetry per route',
    description:
      'Aggregates per-endpoint performance metrics across the 300-trace in-memory ring buffer: call count, p50, p95, max latency, error rate, and avg DB queries.',
    requestJson: `{
  "jsonrpc": "2.0",
  "id": 6,
  "method": "tools/call",
  "params": {
    "name": "nerve_get_route_stats",
    "arguments": { "sortBy": "p95" }
  }
}`,
    responseJson: `{
  "routes": [
    {
      "route": "GET /api/checkout",
      "count": 14,
      "p50Ms": 492.0,
      "p95Ms": 542.0,
      "avgDbQueries": 4.0,
      "errorRate": 0
    }
  ]
}`,
  },
  {
    name: 'nerve_stress_replay',
    tagline: 'Concurrent load burst (25x-100x) with breaking point detection',
    description:
      'Fires concurrent HTTP replay bursts against any captured trace and reports p50/p95/p99 latency, req/s throughput, errors, and concurrency breaking point.',
    requestJson: `{
  "jsonrpc": "2.0",
  "id": 7,
  "method": "tools/call",
  "params": {
    "name": "nerve_stress_replay",
    "arguments": { "traceId": "tr_94f8e1a2", "concurrency": 25 }
  }
}`,
    responseJson: `{
  "concurrency": 25,
  "successCount": 21,
  "errorCount": 4,
  "p50Ms": 1180.0,
  "p95Ms": 2940.0,
  "throughputRps": 16.4,
  "breakingPointConcurrency": 18
}`,
  },
  {
    name: 'nerve_explain_query',
    tagline: 'Read-only SQL EXPLAIN and CREATE INDEX generator',
    description:
      'Validates single read-only SELECT statements, flags full table scans or SELECT * overfetches, and outputs exact CREATE INDEX DDL.',
    requestJson: `{
  "jsonrpc": "2.0",
  "id": 8,
  "method": "tools/call",
  "params": {
    "name": "nerve_explain_query",
    "arguments": {
      "sql": "SELECT * FROM order_items WHERE order_id = 1042"
    }
  }
}`,
    responseJson: `{
  "engine": "heuristic",
  "fullTableScan": true,
  "suggestedIndexes": [
    "CREATE INDEX CONCURRENTLY idx_order_items_order_id ON order_items (order_id);"
  ]
}`,
  },
];

export const MCP_CLIENT_SETUPS: McpClientSetup[] = [
  {
    id: 'antigravity',
    label: 'Google Antigravity',
    transport: 'stdio bridge: npx -y nerve-xray mcp --port 4319',
    fileHint: 'mcp_config.json',
    lang: 'json',
    snippet: `{
  "mcpServers": {
    "nerve": {
      "command": "npx",
      "args": ["-y", "nerve-xray", "mcp", "--port", "4319"]
    }
  }
}`,
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    transport: 'local MCP: opencode.json',
    fileHint: 'opencode.json',
    lang: 'json',
    snippet: `{
  "mcp": {
    "nerve": {
      "type": "local",
      "command": ["npx", "-y", "nerve-xray", "mcp", "--port", "4319"]
    }
  }
}`,
  },
  {
    id: 'claudeCode',
    label: 'Claude Code',
    transport: 'CLI add + HTTP JSON-RPC on 127.0.0.1:4319/mcp',
    fileHint: 'terminal',
    lang: 'bash',
    snippet: `claude mcp add nerve -- npx -y nerve-xray mcp --port 4319

# Direct HTTP JSON-RPC endpoint is also exposed on port 4319:
# POST http://127.0.0.1:4319/mcp`,
  },
  {
    id: 'geminiCli',
    label: 'Gemini CLI',
    transport: 'stdio bridge: ~/.gemini/settings.json',
    fileHint: '~/.gemini/settings.json',
    lang: 'json',
    snippet: `{
  "mcpServers": {
    "nerve": {
      "command": "npx",
      "args": ["-y", "nerve-xray", "mcp", "--port", "4319"]
    }
  }
}`,
  },
  {
    id: 'cursor',
    label: 'Cursor',
    transport: 'stdio bridge: .cursor/mcp.json',
    fileHint: '.cursor/mcp.json',
    lang: 'json',
    snippet: `{
  "mcpServers": {
    "nerve": {
      "command": "npx",
      "args": ["-y", "nerve-xray", "mcp", "--port", "4319"]
    }
  }
}`,
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    transport: 'stdio bridge: ~/.codeium/windsurf/mcp_config.json',
    fileHint: '~/.codeium/windsurf/mcp_config.json',
    lang: 'json',
    snippet: `{
  "mcpServers": {
    "nerve": {
      "command": "npx",
      "args": ["-y", "nerve-xray", "mcp", "--port", "4319"]
    }
  }
}`,
  },
];

export const SUPPORTED_IDES = [
  'Antigravity',
  'VS Code',
  'Cursor',
  'Windsurf',
  'Zed',
  'WebStorm',
  'Custom CLI',
] as const;
