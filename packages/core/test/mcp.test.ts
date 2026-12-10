import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Trace } from '@nerve-xray/shared';
import { handleMcpRequest } from '../src/mcp/server';
import { TraceStore } from '../src/store';

function seedStore(): { store: TraceStore; projectRoot: string } {
  const store = new TraceStore(10);
  const projectRoot = path.resolve(__dirname, '..');
  const validSourceFile = path.resolve(__dirname, '../src/analyzer.ts').replace(/\\/g, '/');

  const trace: Trace = {
    id: 'trace-mcp-1',
    method: 'GET',
    route: '/api/orders',
    statusCode: 200,
    startedAt: Date.now(),
    durationMs: 420,
    status: 'warning',
    spans: [
      {
        id: 'span-root',
        traceId: 'trace-mcp-1',
        parentId: null,
        name: 'GET /api/orders',
        kind: 'http-in',
        startTime: 0,
        endTime: 420,
        durationMs: 420,
        status: 'ok',
        attributes: {},
      },
      {
        id: 'span-db-1',
        traceId: 'trace-mcp-1',
        parentId: 'span-root',
        name: 'SELECT * FROM order_items WHERE order_id = 1',
        kind: 'db',
        startTime: 10,
        endTime: 45,
        durationMs: 35,
        status: 'ok',
        attributes: { 'db.statement': 'SELECT * FROM order_items WHERE order_id = 1' },
        source: {
          filePath: validSourceFile,
          displayPath: 'src/analyzer.ts',
          line: 10,
          column: 1,
        },
      },
      {
        id: 'span-escape',
        traceId: 'trace-mcp-1',
        parentId: 'span-root',
        name: 'escape',
        kind: 'function',
        startTime: 50,
        endTime: 55,
        durationMs: 5,
        status: 'ok',
        attributes: {},
        source: {
          filePath: path.resolve(projectRoot, '../../package.json').replace(/\\/g, '/'),
          displayPath: '../../package.json',
          line: 1,
          column: 1,
        },
      },
    ],
    anomalies: [
      {
        id: 'trace-mcp-1:N_PLUS_ONE:1',
        type: 'N_PLUS_ONE',
        severity: 'critical',
        title: 'N+1 Query Storm Detected (12 identical queries)',
        description: 'Repeated query',
        affectedSpanIds: ['span-db-1'],
        estimatedSavingsMs: 350,
        suggestedFix: 'Use IN (...)',
      },
    ],
    metadata: { headers: {}, query: {} },
  };

  store.add(trace);
  return { store, projectRoot };
}

describe('MCP server', () => {
  it('handles initialize and lists all 5 tools', async () => {
    const ctx = seedStore();
    const initRes = await handleMcpRequest(
      { jsonrpc: '2.0', id: 1, method: 'initialize' },
      ctx,
    );
    expect(initRes?.result).toMatchObject({
      protocolVersion: '2024-11-05',
      serverInfo: { name: 'nerve-xray' },
    });

    const listRes = await handleMcpRequest(
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      ctx,
    );
    const tools = (listRes?.result as { tools: Array<{ name: string }> }).tools;
    expect(tools.map((t) => t.name)).toEqual([
      'nerve_list_traces',
      'nerve_get_latest_anomalies',
      'nerve_inspect_trace',
      'nerve_read_span_source',
      'nerve_replay_and_verify',
      'nerve_get_route_stats',
      'nerve_stress_replay',
      'nerve_explain_query',
    ]);
  });

  it('executes trace listing, anomaly lookup, inspection, route stats, explain query, and safe source reads', async () => {
    const ctx = seedStore();

    const listCall = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'nerve_list_traces', arguments: { anomaliesOnly: true } },
      },
      ctx,
    );
    const listText = (listCall?.result as { content: Array<{ text: string }> }).content[0]!.text;
    expect(JSON.parse(listText).traces).toHaveLength(1);

    const anomCall = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'nerve_get_latest_anomalies', arguments: { severity: 'critical' } },
      },
      ctx,
    );
    const anomText = (anomCall?.result as { content: Array<{ text: string }> }).content[0]!.text;
    expect(JSON.parse(anomText).count).toBe(1);

    const inspectCall = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'nerve_inspect_trace', arguments: { traceId: 'trace-mcp-1' } },
      },
      ctx,
    );
    const inspectText = (inspectCall?.result as { content: Array<{ text: string }> }).content[0]!.text;
    expect(JSON.parse(inspectText).route).toBe('/api/orders');

    const readCall = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: 'nerve_read_span_source',
          arguments: { traceId: 'trace-mcp-1', spanId: 'span-db-1', contextLines: 5 },
        },
      },
      ctx,
    );
    const readText = (readCall?.result as { content: Array<{ text: string }> }).content[0]!.text;
    const readData = JSON.parse(readText) as {
      displayPath: string;
      numberedLines: Array<{ line: number; code: string }>;
    };
    expect(readData.displayPath).toBe('src/analyzer.ts');
    expect(readData.numberedLines.length).toBeGreaterThan(0);

    const escapeCall = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
          name: 'nerve_read_span_source',
          arguments: { traceId: 'trace-mcp-1', spanId: 'span-escape' },
        },
      },
      ctx,
    );
    expect((escapeCall?.result as { isError?: boolean }).isError).toBe(true);

    const statsCall = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: { name: 'nerve_get_route_stats', arguments: { sortBy: 'p95' } },
      },
      ctx,
    );
    const statsText = (statsCall?.result as { content: Array<{ text: string }> }).content[0]!.text;
    const statsData = JSON.parse(statsText) as { endpoints: Array<{ route: string; p95Ms: number }> };
    expect(statsData.endpoints[0]?.route).toBe('/api/orders');
    expect(statsData.endpoints[0]?.p95Ms).toBe(420);

    const explainCall = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: {
          name: 'nerve_explain_query',
          arguments: { sql: 'SELECT * FROM order_items WHERE order_id = 42' },
        },
      },
      ctx,
    );
    const explainText = (explainCall?.result as { content: Array<{ text: string }> }).content[0]!.text;
    const explainData = JSON.parse(explainText) as { fullTableScan: boolean; suggestedIndexes: string[] };
    expect(explainData.fullTableScan).toBe(true);
    expect(explainData.suggestedIndexes.length).toBeGreaterThan(0);

    const unsafeExplain = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: {
          name: 'nerve_explain_query',
          arguments: { sql: 'DROP TABLE order_items;' },
        },
      },
      ctx,
    );
    expect((unsafeExplain?.result as { isError?: boolean }).isError).toBe(true);
  });
});
