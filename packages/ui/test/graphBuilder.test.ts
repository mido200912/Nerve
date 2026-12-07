import { describe, expect, it } from 'vitest';
import type { Span, Trace } from '@nerve-xray/shared';
import { buildGraph } from '../src/utils/graphBuilder';

function makeN1Trace(): Trace {
  const spans: Span[] = [
    {
      id: 'root',
      traceId: 't1',
      parentId: null,
      name: 'GET /api/n-plus-one',
      kind: 'http-in',
      startTime: 0,
      endTime: 420,
      durationMs: 420,
      status: 'ok',
      attributes: {},
    },
    {
      id: 'mw1',
      traceId: 't1',
      parentId: 'root',
      name: 'authenticate',
      kind: 'middleware',
      startTime: 1,
      endTime: 4,
      durationMs: 3,
      status: 'ok',
      attributes: {},
    },
    {
      id: 'mw2',
      traceId: 't1',
      parentId: 'root',
      name: 'rateLimit',
      kind: 'middleware',
      startTime: 5,
      endTime: 7,
      durationMs: 2,
      status: 'ok',
      attributes: {},
    },
  ];

  const ids: string[] = [];
  for (let i = 1; i <= 12; i += 1) {
    const id = `q-${i}`;
    ids.push(id);
    spans.push({
      id,
      traceId: 't1',
      parentId: 'root',
      name: `SELECT * FROM order_items WHERE order_id = ${i}`,
      kind: 'db',
      startTime: 10 + (i - 1) * 30,
      endTime: 10 + i * 30,
      durationMs: 30,
      status: 'ok',
      attributes: {
        'db.statement': `SELECT * FROM order_items WHERE order_id = ${i}`,
      },
      source: {
        filePath: 'C:/app/src/server.ts',
        displayPath: 'src/server.ts',
        line: 57,
        column: 21,
      },
    });
  }

  return {
    id: 't1',
    method: 'GET',
    route: '/api/n-plus-one',
    statusCode: 200,
    startedAt: 1000,
    durationMs: 420,
    status: 'warning',
    spans,
    anomalies: [
      {
        id: 't1:N_PLUS_ONE:1',
        type: 'N_PLUS_ONE',
        severity: 'critical',
        title: 'N+1 Query Storm Detected (12 identical queries)',
        description: '12 identical queries',
        affectedSpanIds: ids,
        estimatedSavingsMs: 330,
        suggestedFix: 'Use WHERE id IN (...)',
      },
    ],
    metadata: { headers: {}, query: {} },
  };
}

describe('buildGraph', () => {
  it('collapses N+1 spans into a single group node and chains middleware when grouped', () => {
    const trace = makeN1Trace();
    const { nodes, edges } = buildGraph(trace, { groupNPlusOne: true });

    expect(nodes.some((n) => n.id === 'client')).toBe(true);
    expect(nodes.some((n) => n.id === 'response')).toBe(true);

    const groupNodes = nodes.filter((n) => n.data.role === 'group');
    expect(groupNodes).toHaveLength(1);
    expect(groupNodes[0]?.data.spanIds).toHaveLength(12);
    expect(groupNodes[0]?.data.badges[0]?.label).toBe('N+1 \u00d712');

    // Middleware chain: root -> mw1 -> mw2 -> group
    expect(edges.some((e) => e.source === 'root' && e.target === 'mw1')).toBe(true);
    expect(edges.some((e) => e.source === 'mw1' && e.target === 'mw2')).toBe(true);
    expect(
      edges.some((e) => e.source === 'mw2' && e.target === groupNodes[0]!.id),
    ).toBe(true);
  });

  it('expands N+1 spans into member nodes with 11 storm edges when ungrouped', () => {
    const trace = makeN1Trace();
    const { nodes, edges } = buildGraph(trace, { groupNPlusOne: false });

    const dbNodes = nodes.filter((n) => n.data.role === 'span' && n.data.kind === 'db');
    expect(dbNodes).toHaveLength(12);

    const stormEdges = edges.filter((e) => e.data?.storm);
    expect(stormEdges).toHaveLength(11);
  });

  it('builds a live graph with a virtual root and no response node when root is absent', () => {
    const liveTrace: Trace = {
      id: 'live-1',
      method: 'GET',
      route: '/api/fast',
      statusCode: 200,
      startedAt: 1000,
      durationMs: 12,
      status: 'ok',
      spans: [
        {
          id: 's1',
          traceId: 'live-1',
          parentId: 'missing-root',
          name: 'SELECT * FROM users WHERE id = 42',
          kind: 'db',
          startTime: 2,
          endTime: 12,
          durationMs: 10,
          status: 'ok',
          attributes: {},
        },
      ],
      anomalies: [],
      metadata: { headers: {}, query: {} },
    };

    const { nodes, edges } = buildGraph(liveTrace, { groupNPlusOne: true, live: true });
    expect(nodes.some((n) => n.id === '__root__')).toBe(true);
    expect(nodes.some((n) => n.id === 'response')).toBe(false);
    expect(edges.some((e) => e.source === 'client' && e.target === '__root__')).toBe(true);
  });
});
