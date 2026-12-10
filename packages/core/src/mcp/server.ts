import fs from 'node:fs';
import path from 'node:path';
import type { Trace } from '@nerve-xray/shared';
import { explainSqlQuery } from '../explain';
import { replayTrace } from '../replay';
import { normalizeFilePath } from '../stack';
import { computeRouteStats, type RouteStatsSort } from '../stats';
import type { TraceStore } from '../store';
import { runStressReplay } from '../stress';
import { NERVE_VERSION } from '../version';

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, Record<string, unknown>>;
    required?: string[];
  };
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'nerve_list_traces',
    description:
      'List recent traced HTTP/task requests captured by Nerve with latency, status, anomaly summary, and event-loop lag.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Maximum number of recent traces to return (default 20, max 100).',
        },
        anomaliesOnly: {
          type: 'boolean',
          description: 'When true, only return traces that have detected anomalies or 5xx errors.',
        },
        routeFilter: {
          type: 'string',
          description: 'Case-insensitive substring filter applied to route or method.',
        },
      },
    },
  },
  {
    name: 'nerve_get_latest_anomalies',
    description:
      'Return active performance and reliability anomalies (N+1 queries, waterfalls, slow spans, duplicate fetches, event-loop blocks, memory spikes, unhandled errors) across recent traces.',
    inputSchema: {
      type: 'object',
      properties: {
        severity: {
          type: 'string',
          enum: ['warning', 'critical', 'all'],
          description: 'Filter anomalies by severity (default "all").',
        },
      },
    },
  },
  {
    name: 'nerve_inspect_trace',
    description:
      'Inspect a specific trace in full detail, including span tree, SQL/HTTP attributes, runtime metrics, error stacks, and source locations.',
    inputSchema: {
      type: 'object',
      properties: {
        traceId: {
          type: 'string',
          description: 'The trace ID to inspect.',
        },
      },
      required: ['traceId'],
    },
  },
  {
    name: 'nerve_read_span_source',
    description:
      'Read the source code lines around a span source location inside projectRoot so you can inspect the exact offending line before fixing it.',
    inputSchema: {
      type: 'object',
      properties: {
        traceId: {
          type: 'string',
          description: 'Trace ID containing the span.',
        },
        spanId: {
          type: 'string',
          description: 'Span ID whose source file should be read.',
        },
        contextLines: {
          type: 'number',
          description: 'Number of lines before and after the target line (default 15, max 80).',
        },
      },
      required: ['traceId', 'spanId'],
    },
  },
  {
    name: 'nerve_replay_and_verify',
    description:
      'Re-fire the captured HTTP request for a trace against the local server and return the before/after TraceDiff (latency delta, DB query count delta, and resolved anomalies).',
    inputSchema: {
      type: 'object',
      properties: {
        traceId: {
          type: 'string',
          description: 'Baseline trace ID to replay and compare.',
        },
      },
      required: ['traceId'],
    },
  },
  {
    name: 'nerve_get_route_stats',
    description:
      'Aggregate live per-endpoint performance metrics across buffered traces (count, p50, p95, max latency, error rate, avg DB queries, and top anomalies).',
    inputSchema: {
      type: 'object',
      properties: {
        sortBy: {
          type: 'string',
          enum: ['p95', 'errors', 'anomalies', 'count'],
          description: 'Metric to sort endpoints by (default "p95").',
        },
      },
    },
  },
  {
    name: 'nerve_stress_replay',
    description:
      'Run a concurrent load burst (e.g. 25x or 50x) against a replayable trace endpoint and return p50/p95/p99 latency, throughput (RPS), errors, and breaking-point telemetry.',
    inputSchema: {
      type: 'object',
      properties: {
        traceId: {
          type: 'string',
          description: 'Baseline replayable trace ID to load-test.',
        },
        concurrency: {
          type: 'number',
          description: 'Number of concurrent workers (1-100, default 25).',
        },
        requests: {
          type: 'number',
          description: 'Total requests to execute (defaults to concurrency).',
        },
      },
      required: ['traceId'],
    },
  },
  {
    name: 'nerve_explain_query',
    description:
      'Analyze a read-only SQL SELECT query for full table scans, missing WHERE/LIMIT clauses, and generate CREATE INDEX recommendations.',
    inputSchema: {
      type: 'object',
      properties: {
        sql: {
          type: 'string',
          description: 'Single read-only SELECT or WITH...SELECT SQL query to analyze.',
        },
      },
      required: ['sql'],
    },
  },
];

function isInsideRoot(targetPath: string, projectRoot: string): boolean {
  const normTarget = normalizeFilePath(path.resolve(targetPath));
  const normRoot = normalizeFilePath(path.resolve(projectRoot)).replace(/\/+$/, '');
  if (!normRoot) return false;
  const isWin = /^[A-Za-z]:\//.test(normRoot);
  const t = isWin ? normTarget.toLowerCase() : normTarget;
  const r = isWin ? normRoot.toLowerCase() : normRoot;
  return t === r || t.startsWith(`${r}/`);
}

function summarizeTrace(t: Trace) {
  return {
    id: t.id,
    method: t.method,
    route: t.route,
    statusCode: t.statusCode,
    durationMs: t.durationMs,
    startedAt: t.startedAt,
    spanCount: t.spans.length,
    anomalyCount: t.anomalies.length,
    anomalyTypes: t.anomalies.map((a) => a.type),
    eventLoopMaxLagMs: t.runtime?.eventLoopMaxLagMs ?? null,
    heapDeltaMb: t.runtime?.heapDeltaMb ?? null,
    replayable: Boolean(t.replayable),
  };
}

function toolResult(data: unknown, isError = false) {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(data, null, 2),
      },
    ],
    ...(isError ? { isError: true } : {}),
  };
}

export function getMcpInfo(port: number) {
  const mcpArgs = ['-y', 'nerve-xray', 'mcp', '--port', String(port)];
  return {
    ok: true,
    name: 'nerve-xray',
    version: NERVE_VERSION,
    httpEndpoint: `http://127.0.0.1:${port}/mcp`,
    stdioCommand: ['npx', ...mcpArgs],
    tools: MCP_TOOLS.map((t) => t.name),
    clients: {
      antigravity: {
        mcpServers: {
          nerve: {
            command: 'npx',
            args: mcpArgs,
          },
        },
      },
      opencode: {
        mcp: {
          nerve: {
            type: 'local',
            command: ['npx', ...mcpArgs],
          },
        },
      },
      claudeCode: {
        command: `claude mcp add nerve -- npx ${mcpArgs.join(' ')}`,
        mcpServers: {
          nerve: {
            command: 'npx',
            args: mcpArgs,
          },
        },
      },
      geminiCli: {
        mcpServers: {
          nerve: {
            command: 'npx',
            args: mcpArgs,
          },
        },
      },
      cursorWindsurf: {
        mcpServers: {
          nerve: {
            command: 'npx',
            args: mcpArgs,
          },
        },
      },
    },
  };
}

async function executeTool(
  name: string,
  rawArgs: Record<string, unknown>,
  ctx: { store: TraceStore; projectRoot: string },
) {
  switch (name) {
    case 'nerve_list_traces': {
      const limit = Math.min(
        100,
        Math.max(1, typeof rawArgs.limit === 'number' ? rawArgs.limit : 20),
      );
      const anomaliesOnly = Boolean(rawArgs.anomaliesOnly);
      const routeFilter =
        typeof rawArgs.routeFilter === 'string'
          ? rawArgs.routeFilter.trim().toLowerCase()
          : '';

      const newestFirst = [...ctx.store.list()].reverse();
      const filtered = newestFirst.filter((t) => {
        if (anomaliesOnly && t.anomalies.length === 0 && t.statusCode < 500) {
          return false;
        }
        if (routeFilter) {
          const hay = `${t.method} ${t.route}`.toLowerCase();
          if (!hay.includes(routeFilter)) return false;
        }
        return true;
      });

      return toolResult({
        totalBuffered: ctx.store.size,
        traces: filtered.slice(0, limit).map(summarizeTrace),
      });
    }

    case 'nerve_get_latest_anomalies': {
      const severityFilter =
        rawArgs.severity === 'warning' || rawArgs.severity === 'critical'
          ? rawArgs.severity
          : 'all';

      const newestFirst = [...ctx.store.list()].reverse();
      const items: Array<Record<string, unknown>> = [];

      for (const trace of newestFirst) {
        for (const anomaly of trace.anomalies) {
          if (severityFilter !== 'all' && anomaly.severity !== severityFilter) {
            continue;
          }
          items.push({
            traceId: trace.id,
            method: trace.method,
            route: trace.route,
            statusCode: trace.statusCode,
            traceDurationMs: trace.durationMs,
            replayable: Boolean(trace.replayable),
            anomaly,
          });
        }
      }

      return toolResult({
        count: items.length,
        anomalies: items.slice(0, 50),
      });
    }

    case 'nerve_inspect_trace': {
      const traceId = typeof rawArgs.traceId === 'string' ? rawArgs.traceId : '';
      if (!traceId) {
        return toolResult({ error: 'traceId is required' }, true);
      }
      const trace = ctx.store.get(traceId);
      if (!trace) {
        return toolResult({ error: `Trace not found: ${traceId}` }, true);
      }
      return toolResult(trace);
    }

    case 'nerve_read_span_source': {
      const traceId = typeof rawArgs.traceId === 'string' ? rawArgs.traceId : '';
      const spanId = typeof rawArgs.spanId === 'string' ? rawArgs.spanId : '';
      const contextLines = Math.min(
        80,
        Math.max(1, typeof rawArgs.contextLines === 'number' ? rawArgs.contextLines : 15),
      );

      if (!traceId || !spanId) {
        return toolResult({ error: 'traceId and spanId are required' }, true);
      }

      const trace = ctx.store.get(traceId);
      if (!trace) {
        return toolResult({ error: `Trace not found: ${traceId}` }, true);
      }

      const span = trace.spans.find((s) => s.id === spanId);
      if (!span) {
        return toolResult({ error: `Span not found: ${spanId}` }, true);
      }
      if (!span.source?.filePath) {
        return toolResult({ error: 'Span does not have a captured source location' }, true);
      }

      const targetPath = path.isAbsolute(span.source.filePath)
        ? path.resolve(span.source.filePath)
        : path.resolve(ctx.projectRoot, span.source.filePath);

      if (!isInsideRoot(targetPath, ctx.projectRoot)) {
        return toolResult({ error: 'Source file is outside projectRoot' }, true);
      }

      let content: string;
      try {
        content = fs.readFileSync(targetPath, 'utf8');
      } catch (err) {
        return toolResult(
          {
            error: `Failed to read source file: ${err instanceof Error ? err.message : String(err)}`,
          },
          true,
        );
      }

      const allLines = content.split(/\r?\n/);
      const targetLine = Math.max(1, Math.min(allLines.length, span.source.line));
      const startLine = Math.max(1, targetLine - contextLines);
      const endLine = Math.min(allLines.length, targetLine + contextLines);
      const numberedLines = [];
      for (let ln = startLine; ln <= endLine; ln += 1) {
        numberedLines.push({
          line: ln,
          isTarget: ln === targetLine,
          code: allLines[ln - 1] ?? '',
        });
      }

      return toolResult({
        filePath: normalizeFilePath(targetPath),
        displayPath: span.source.displayPath,
        targetLine,
        column: span.source.column,
        startLine,
        endLine,
        numberedLines,
      });
    }

    case 'nerve_replay_and_verify': {
      const traceId = typeof rawArgs.traceId === 'string' ? rawArgs.traceId : '';
      if (!traceId) {
        return toolResult({ error: 'traceId is required' }, true);
      }
      try {
        const result = await replayTrace(traceId, ctx.store);
        return toolResult({
          diff: result.diff,
          replayedTrace: summarizeTrace(result.replayedTrace),
          remainingAnomalies: result.replayedTrace.anomalies,
        });
      } catch (err) {
        return toolResult(
          { error: err instanceof Error ? err.message : String(err) },
          true,
        );
      }
    }

    case 'nerve_get_route_stats': {
      const sortBy: RouteStatsSort =
        rawArgs.sortBy === 'errors' ||
        rawArgs.sortBy === 'anomalies' ||
        rawArgs.sortBy === 'count'
          ? rawArgs.sortBy
          : 'p95';
      const stats = computeRouteStats(ctx.store.list(), sortBy);
      return toolResult({
        totalBufferedTraces: ctx.store.size,
        endpoints: stats,
      });
    }

    case 'nerve_stress_replay': {
      const traceId = typeof rawArgs.traceId === 'string' ? rawArgs.traceId : '';
      if (!traceId) {
        return toolResult({ error: 'traceId is required' }, true);
      }
      const concurrency =
        typeof rawArgs.concurrency === 'number' ? rawArgs.concurrency : 25;
      const requests =
        typeof rawArgs.requests === 'number' ? rawArgs.requests : concurrency;
      try {
        const result = await runStressReplay(traceId, ctx.store, {
          concurrency,
          requests,
        });
        return toolResult(result);
      } catch (err) {
        return toolResult(
          { error: err instanceof Error ? err.message : String(err) },
          true,
        );
      }
    }

    case 'nerve_explain_query': {
      const sql = typeof rawArgs.sql === 'string' ? rawArgs.sql : '';
      if (!sql.trim()) {
        return toolResult({ error: 'sql is required' }, true);
      }
      try {
        const result = await explainSqlQuery(sql);
        return toolResult(result);
      } catch (err) {
        return toolResult(
          { error: err instanceof Error ? err.message : String(err) },
          true,
        );
      }
    }

    default:
      return toolResult({ error: `Unknown tool: ${name}` }, true);
  }
}

export async function handleMcpRequest(
  rawBody: unknown,
  ctx: { store: TraceStore; projectRoot: string },
): Promise<JsonRpcResponse | null> {
  if (!rawBody || typeof rawBody !== 'object') {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid Request' },
    };
  }

  const req = rawBody as {
    jsonrpc?: unknown;
    id?: unknown;
    method?: unknown;
    params?: unknown;
  };

  const hasId = req.id !== undefined && req.id !== null;
  const id = (typeof req.id === 'string' || typeof req.id === 'number'
    ? req.id
    : null) as string | number | null;
  const method = typeof req.method === 'string' ? req.method : '';

  if (!method) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32600, message: 'Missing method' },
    };
  }

  // Notifications (such as notifications/initialized) do not receive a JSON-RPC response.
  if (method.startsWith('notifications/') || !hasId) {
    return null;
  }

  switch (method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: {
            tools: {},
          },
          serverInfo: {
            name: 'nerve-xray',
            version: NERVE_VERSION,
          },
        },
      };

    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };

    case 'tools/list':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: MCP_TOOLS,
        },
      };

    case 'tools/call': {
      const params =
        req.params && typeof req.params === 'object'
          ? (req.params as Record<string, unknown>)
          : {};
      const toolName = typeof params.name === 'string' ? params.name : '';
      const args =
        params.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, unknown>)
          : {};
      if (!toolName) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Missing tool name' },
        };
      }
      const result = await executeTool(toolName, args, ctx);
      return {
        jsonrpc: '2.0',
        id,
        result,
      };
    }

    default:
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      };
  }
}
