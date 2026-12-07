import { describe, expect, it } from 'vitest';
import type { Span } from '@nerve-xray/shared';
import { analyzeTrace, normalizeQuery } from '../src/analyzer';

function makeSpan(overrides: Partial<Span> & { id: string }): Span {
  const start = overrides.startTime ?? 0;
  const end = overrides.endTime ?? start + (overrides.durationMs ?? 10);
  const dur = overrides.durationMs ?? Math.max(0, end - start);
  return {
    id: overrides.id,
    traceId: overrides.traceId ?? 't1',
    parentId: overrides.parentId === undefined ? 'root' : overrides.parentId,
    name: overrides.name ?? 'span',
    kind: overrides.kind ?? 'function',
    startTime: start,
    endTime: end,
    durationMs: dur,
    status: overrides.status ?? 'ok',
    source: overrides.source,
    attributes: overrides.attributes ?? {},
    error: overrides.error,
  };
}

describe('normalizeQuery', () => {
  it('replaces numeric literals with placeholders', () => {
    expect(normalizeQuery('SELECT * FROM users WHERE id = 42')).toBe(
      'SELECT * FROM users WHERE id = ?',
    );
  });

  it('replaces single-quoted strings and UUIDs while preserving escaped quotes', () => {
    expect(
      normalizeQuery(
        "SELECT * FROM users WHERE name = 'O''Brien' AND id = 'a3bb189e-8bf9-3888-9912-ace4e6543002'",
      ),
    ).toBe('SELECT * FROM users WHERE name = ? AND id = ?');

    expect(
      normalizeQuery(
        'SELECT * FROM events WHERE req_id = a3bb189e-8bf9-3888-9912-ace4e6543002',
      ),
    ).toBe('SELECT * FROM events WHERE req_id = ?');
  });

  it('collapses IN (...) parameter lists and whitespace while leaving table1 intact', () => {
    expect(normalizeQuery('SELECT * FROM items WHERE id IN (1, 2, 3)')).toBe(
      'SELECT * FROM items WHERE id IN (?)',
    );
    expect(normalizeQuery('  SELECT  *  \n  FROM   table1  ')).toBe(
      'SELECT * FROM table1',
    );
  });
});

describe('analyzeTrace', () => {
  it('detects N+1 query storms and excludes N+1 spans from waterfall', () => {
    const spans: Span[] = [
      makeSpan({
        id: 'root',
        parentId: null,
        kind: 'http-in',
        name: 'GET /api/n-plus-one',
        startTime: 0,
        endTime: 400,
        durationMs: 400,
      }),
      makeSpan({
        id: 'orders',
        kind: 'db',
        name: 'SELECT * FROM orders WHERE user_id = 42',
        attributes: { 'db.statement': 'SELECT * FROM orders WHERE user_id = 42' },
        startTime: 5,
        endTime: 30,
        durationMs: 25,
      }),
    ];

    const n1Ids: string[] = [];
    for (let i = 1; i <= 12; i += 1) {
      const id = `item-${i}`;
      n1Ids.push(id);
      const start = 35 + (i - 1) * 30;
      spans.push(
        makeSpan({
          id,
          kind: 'db',
          name: `SELECT * FROM order_items WHERE order_id = ${i}`,
          attributes: {
            'db.statement': `SELECT * FROM order_items WHERE order_id = ${i}`,
          },
          startTime: start,
          endTime: start + 30,
          durationMs: 30,
        }),
      );
    }

    const anomalies = analyzeTrace({
      id: 't1',
      statusCode: 200,
      durationMs: 400,
      spans,
    });

    const n1 = anomalies.filter((a) => a.type === 'N_PLUS_ONE');
    expect(n1).toHaveLength(1);
    expect(n1[0]?.severity).toBe('critical');
    expect(n1[0]?.affectedSpanIds).toHaveLength(12);
    expect(n1[0]?.estimatedSavingsMs).toBe(330);
    expect(n1[0]?.title).toBe('N+1 Query Storm Detected (12 identical queries)');

    const waterfalls = anomalies.filter((a) => a.type === 'WATERFALL');
    for (const wf of waterfalls) {
      expect(wf.affectedSpanIds.some((id) => n1Ids.includes(id))).toBe(false);
    }
  });

  it('does not flag 2 identical queries as N+1', () => {
    const spans = [
      makeSpan({ id: 'root', parentId: null, kind: 'http-in', startTime: 0, endTime: 50, durationMs: 50 }),
      makeSpan({
        id: 'q1',
        kind: 'db',
        attributes: { 'db.statement': 'SELECT * FROM users WHERE id = 1' },
        startTime: 5,
        endTime: 20,
        durationMs: 15,
      }),
      makeSpan({
        id: 'q2',
        kind: 'db',
        attributes: { 'db.statement': 'SELECT * FROM users WHERE id = 2' },
        startTime: 22,
        endTime: 37,
        durationMs: 15,
      }),
    ];

    const anomalies = analyzeTrace({ id: 't2', statusCode: 200, durationMs: 50, spans });
    expect(anomalies.some((a) => a.type === 'N_PLUS_ONE')).toBe(false);
  });

  it('detects sequential I/O waterfalls and ignores parallel or short calls', () => {
    const criticalSpans = [
      makeSpan({ id: 'root', parentId: null, kind: 'http-in', startTime: 0, endTime: 550, durationMs: 550 }),
      makeSpan({ id: 'h1', kind: 'http-out', name: 'GET a', attributes: { 'http.url': 'https://a.test/1' }, startTime: 0, endTime: 180, durationMs: 180 }),
      makeSpan({ id: 'h2', kind: 'http-out', name: 'GET b', attributes: { 'http.url': 'https://b.test/2' }, startTime: 181, endTime: 361, durationMs: 180 }),
      makeSpan({ id: 'h3', kind: 'http-out', name: 'GET c', attributes: { 'http.url': 'https://c.test/3' }, startTime: 362, endTime: 542, durationMs: 180 }),
    ];
    const critRes = analyzeTrace({ id: 'w1', statusCode: 200, durationMs: 550, spans: criticalSpans });
    const critWf = critRes.filter((a) => a.type === 'WATERFALL');
    expect(critWf).toHaveLength(1);
    expect(critWf[0]?.severity).toBe('critical');
    expect(critWf[0]?.estimatedSavingsMs).toBe(360);

    const warnSpans = [
      makeSpan({ id: 'root', parentId: null, kind: 'http-in', startTime: 0, endTime: 240, durationMs: 240 }),
      makeSpan({ id: 'h1', kind: 'http-out', name: 'GET a', attributes: { 'http.url': 'https://a.test/1' }, startTime: 0, endTime: 100, durationMs: 100 }),
      makeSpan({ id: 'h2', kind: 'http-out', name: 'GET b', attributes: { 'http.url': 'https://b.test/2' }, startTime: 100, endTime: 230, durationMs: 130 }),
    ];
    const warnRes = analyzeTrace({ id: 'w2', statusCode: 200, durationMs: 240, spans: warnSpans });
    const warnWf = warnRes.filter((a) => a.type === 'WATERFALL');
    expect(warnWf).toHaveLength(1);
    expect(warnWf[0]?.severity).toBe('warning');
    expect(warnWf[0]?.estimatedSavingsMs).toBe(100);

    const parallelSpans = [
      makeSpan({ id: 'root', parentId: null, kind: 'http-in', startTime: 0, endTime: 200, durationMs: 200 }),
      makeSpan({ id: 'h1', kind: 'http-out', name: 'GET a', attributes: { 'http.url': 'https://a.test/1' }, startTime: 0, endTime: 180, durationMs: 180 }),
      makeSpan({ id: 'h2', kind: 'http-out', name: 'GET b', attributes: { 'http.url': 'https://b.test/2' }, startTime: 5, endTime: 185, durationMs: 180 }),
      makeSpan({ id: 'h3', kind: 'http-out', name: 'GET c', attributes: { 'http.url': 'https://c.test/3' }, startTime: 10, endTime: 190, durationMs: 180 }),
    ];
    const parRes = analyzeTrace({ id: 'w3', statusCode: 200, durationMs: 200, spans: parallelSpans });
    expect(parRes.some((a) => a.type === 'WATERFALL')).toBe(false);

    const shortSeqSpans = [
      makeSpan({ id: 'root', parentId: null, kind: 'http-in', startTime: 0, endTime: 90, durationMs: 90 }),
      makeSpan({ id: 'h1', kind: 'db', name: 'q1', startTime: 0, endTime: 40, durationMs: 40 }),
      makeSpan({ id: 'h2', kind: 'db', name: 'q2', startTime: 41, endTime: 81, durationMs: 40 }),
    ];
    const shortRes = analyzeTrace({ id: 'w4', statusCode: 200, durationMs: 90, spans: shortSeqSpans });
    expect(shortRes.some((a) => a.type === 'WATERFALL')).toBe(false);
  });

  it('flags slow leaf spans and never flags root spans', () => {
    const spans = [
      makeSpan({ id: 'root', parentId: null, kind: 'http-in', startTime: 0, endTime: 300, durationMs: 300 }),
      makeSpan({ id: 'leaf', kind: 'http-out', name: 'GET https://slow.test/api', startTime: 10, endTime: 260, durationMs: 250 }),
    ];
    const anomalies = analyzeTrace({ id: 's1', statusCode: 200, durationMs: 300, spans });
    const slow = anomalies.filter((a) => a.type === 'SLOW_SPAN');
    expect(slow).toHaveLength(1);
    expect(slow[0]?.affectedSpanIds).toEqual(['leaf']);

    const rootOnly = [
      makeSpan({ id: 'root', parentId: null, kind: 'http-in', startTime: 0, endTime: 500, durationMs: 500 }),
    ];
    const rootAnomalies = analyzeTrace({ id: 's2', statusCode: 200, durationMs: 500, spans: rootOnly });
    expect(rootAnomalies.some((a) => a.type === 'SLOW_SPAN')).toBe(false);
  });

  it('detects duplicate external fetches', () => {
    const spans = [
      makeSpan({ id: 'root', parentId: null, kind: 'http-in', startTime: 0, endTime: 100, durationMs: 100 }),
      makeSpan({
        id: 'f1',
        kind: 'http-out',
        name: 'GET api.x.com/v1/flags',
        attributes: { 'http.method': 'GET', 'http.url': 'https://api.x.com/v1/flags' },
        startTime: 10,
        endTime: 40,
        durationMs: 30,
      }),
      makeSpan({
        id: 'f2',
        kind: 'http-out',
        name: 'GET api.x.com/v1/flags',
        attributes: { 'http.method': 'GET', 'http.url': 'https://api.x.com/v1/flags' },
        startTime: 12,
        endTime: 44,
        durationMs: 32,
      }),
    ];
    const anomalies = analyzeTrace({ id: 'd1', statusCode: 200, durationMs: 100, spans });
    const dup = anomalies.filter((a) => a.type === 'DUPLICATE_FETCH');
    expect(dup).toHaveLength(1);
    expect(dup[0]?.severity).toBe('warning');
    expect(dup[0]?.affectedSpanIds).toEqual(['f1', 'f2']);
  });

  it('pinpoints the deepest error span or falls back to root on 500', () => {
    const nested = [
      makeSpan({ id: 'root', parentId: null, kind: 'http-in', status: 'error', startTime: 0, endTime: 50, durationMs: 50 }),
      makeSpan({ id: 'mid', parentId: 'root', kind: 'function', status: 'error', startTime: 5, endTime: 40, durationMs: 35 }),
      makeSpan({
        id: 'deep',
        parentId: 'mid',
        kind: 'error',
        status: 'error',
        startTime: 30,
        endTime: 30,
        durationMs: 0,
        error: { name: 'TypeError', message: 'Cannot read lineItems', stack: 'TypeError: Cannot read lineItems' },
        source: {
          filePath: 'C:/app/src/server.ts',
          displayPath: 'src/server.ts',
          line: 99,
          column: 12,
        },
      }),
    ];
    const res1 = analyzeTrace({ id: 'e1', statusCode: 500, durationMs: 50, spans: nested });
    const err1 = res1.filter((a) => a.type === 'UNHANDLED_ERROR');
    expect(err1).toHaveLength(1);
    expect(err1[0]?.source?.line).toBe(99);
    expect(err1[0]?.title).toContain('TypeError');

    const root500 = [
      makeSpan({ id: 'root', parentId: null, kind: 'http-in', status: 'ok', startTime: 0, endTime: 20, durationMs: 20 }),
    ];
    const res2 = analyzeTrace({ id: 'e2', statusCode: 500, durationMs: 20, spans: root500 });
    const err2 = res2.filter((a) => a.type === 'UNHANDLED_ERROR');
    expect(err2).toHaveLength(1);
    expect(err2[0]?.affectedSpanIds).toEqual(['root']);
  });

  it('detects EVENT_LOOP_BLOCK and MEMORY_SPIKE runtime anomalies', () => {
    const spans = [
      makeSpan({ id: 'root', parentId: null, kind: 'http-in', startTime: 0, endTime: 190, durationMs: 190 }),
      makeSpan({ id: 'cpu', kind: 'function', name: 'sync.compute', startTime: 5, endTime: 185, durationMs: 180 }),
    ];

    const warnLoop = analyzeTrace({
      id: 'rt1',
      statusCode: 200,
      durationMs: 70,
      spans,
      runtime: { eventLoopMaxLagMs: 65, heapDeltaMb: 5 },
    });
    const loopWarn = warnLoop.find((a) => a.type === 'EVENT_LOOP_BLOCK');
    expect(loopWarn?.severity).toBe('warning');
    expect(warnLoop.some((a) => a.type === 'MEMORY_SPIKE')).toBe(false);

    const critBoth = analyzeTrace({
      id: 'rt2',
      statusCode: 200,
      durationMs: 190,
      spans,
      runtime: { eventLoopMaxLagMs: 180, heapDeltaMb: 32.5 },
    });
    const loopCrit = critBoth.find((a) => a.type === 'EVENT_LOOP_BLOCK');
    const memWarn = critBoth.find((a) => a.type === 'MEMORY_SPIKE');
    expect(loopCrit?.severity).toBe('critical');
    expect(loopCrit?.affectedSpanIds).toEqual(['cpu']);
    expect(memWarn?.severity).toBe('warning');
    expect(memWarn?.title).toContain('+32.5 MB');
  });
});
