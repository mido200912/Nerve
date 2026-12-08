export interface McpToolPreview {
  name: string;
  tagline: string;
  description: string;
  requestJson: string;
  responseJson: string;
}

export interface McpClientSetup {
  id: 'antigravity' | 'opencode' | 'claudeCode' | 'geminiCli' | 'cursorWindsurf';
  label: string;
  transport: string;
  fileHint: string;
  lang: 'json' | 'bash';
  snippet: string;
}

export const MCP_TOOL_PREVIEWS: McpToolPreview[] = [
  {
    name: 'nerve_get_latest_anomalies',
    tagline: 'Triage active critical & warning bottlenecks',
    description:
      'Returns active performance and reliability anomalies (N+1 queries, waterfalls, slow spans, duplicate fetches, event-loop blocks, memory spikes, unhandled errors) across buffered traces.',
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
      "severity": "critical",
      "estimatedSavingsMs": 396,
      "source": "src/routes/orders.ts:42:18"
    }
  ]
}`,
  },
  {
    name: 'nerve_read_span_source',
    tagline: 'Jump directly to offending file:line:col',
    description:
      'Reads source code lines around a span source location inside projectRoot so agents inspect exact code lines before editing.',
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
    "39 | const orders = await db.query('SELECT * FROM orders LIMIT 12');",
    "40 | for (const order of orders) {",
    "41 |   // <-- offending N+1 loop span captured here",
    "42 |   order.items = await db.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);",
    "43 | }"
  ]
}`,
  },
  {
    name: 'nerve_replay_and_verify',
    tagline: 'Re-fire HTTP request & return before/after diff',
    description:
      'Re-fires the captured HTTP request against the running local server and returns the before/after TraceDiff (latency delta, DB query count delta, resolved anomalies).',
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
      "anomalyTypes": ["N_PLUS_ONE"],
      "replayable": true
    }
  ]
}`,
  },
  {
    name: 'nerve_inspect_trace',
    tagline: 'Full span tree, SQL attributes & stack frames',
    description:
      'Inspects a trace in full detail, including nested AsyncLocalStorage span tree, normalized SQL/HTTP attributes, runtime metrics, and error stacks.',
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
  "durationMs": 512.0,
  "runtime": { "eventLoopMaxLagMs": 3.4, "heapDeltaMb": 1.8 },
  "spanCount": 5,
  "anomalies": ["WATERFALL"]
}`,
  },
  {
    name: 'nerve_get_route_stats',
    tagline: 'Live per-endpoint p50 / p95 / error telemetry',
    description:
      'Aggregates per-endpoint performance metrics across the 300-trace in-memory ring buffer: call count, p50, p95, max latency, error rate, and average DB queries.',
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
      "p95Ms": 538.4,
      "avgDbQueries": 4.0,
      "errorRate": 0
    }
  ]
}`,
  },
];

export const MCP_CLIENT_SETUPS: McpClientSetup[] = [
  {
    id: 'antigravity',
    label: 'Google Antigravity',
    transport: 'stdio bridge · npx -y nerve-xray mcp --port 4319',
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
    transport: 'local MCP · opencode.json',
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
    transport: 'CLI registration + HTTP fallback http://127.0.0.1:4319/mcp',
    fileHint: 'terminal',
    lang: 'bash',
    snippet: `claude mcp add nerve -- npx -y nerve-xray mcp --port 4319

# Or connect directly to the embedded HTTP JSON-RPC endpoint:
# POST http://127.0.0.1:4319/mcp  |  GET http://127.0.0.1:4319/mcp/info`,
  },
  {
    id: 'geminiCli',
    label: 'Gemini CLI',
    transport: 'stdio bridge · ~/.gemini/settings.json',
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
    id: 'cursorWindsurf',
    label: 'Cursor & Windsurf',
    transport: 'stdio bridge · .cursor/mcp.json',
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
