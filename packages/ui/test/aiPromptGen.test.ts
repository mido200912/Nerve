import { describe, expect, it } from 'vitest';
import type { Anomaly, Trace } from '@nerve-xray/shared';
import {
  buildAiFixPrompt,
  buildBulkAiFixPrompt,
  collectUniqueIssues,
} from '../src/utils/aiPromptGen';

describe('buildAiFixPrompt', () => {
  it('includes route, file location, savings, and SQL for N+1 anomalies', () => {
    const anomaly: Anomaly = {
      id: 'a1',
      type: 'N_PLUS_ONE',
      severity: 'critical',
      title: 'N+1 Query Storm Detected (12 identical queries)',
      description: 'Repeated query in loop.',
      affectedSpanIds: ['s1'],
      estimatedSavingsMs: 330,
      suggestedFix: 'Use WHERE id IN (...)',
      source: {
        filePath: 'C:/app/src/server.ts',
        displayPath: 'src/server.ts',
        line: 57,
        column: 20,
      },
    };

    const trace: Trace = {
      id: 't1',
      method: 'GET',
      route: '/api/n-plus-one',
      statusCode: 200,
      startedAt: 1000,
      durationMs: 420,
      status: 'warning',
      spans: [
        {
          id: 's1',
          traceId: 't1',
          parentId: 'root',
          name: 'SELECT * FROM order_items WHERE order_id = 1',
          kind: 'db',
          startTime: 10,
          endTime: 40,
          durationMs: 30,
          status: 'ok',
          attributes: {
            'db.statement': 'SELECT * FROM order_items WHERE order_id = 1',
          },
        },
      ],
      anomalies: [anomaly],
      metadata: { headers: {}, query: {} },
    };

    const prompt = buildAiFixPrompt(trace, anomaly);
    expect(prompt).toContain('GET /api/n-plus-one');
    expect(prompt).toContain('src/server.ts:57');
    expect(prompt).toContain('330ms');
    expect(prompt).toContain('SELECT * FROM order_items WHERE order_id = 1');
  });

  it('includes Promise.all guidance for waterfall anomalies', () => {
    const anomaly: Anomaly = {
      id: 'a2',
      type: 'WATERFALL',
      severity: 'critical',
      title: 'Async Waterfall: 3 sequential I/O calls (525ms)',
      description: 'Sequential fetches.',
      affectedSpanIds: [],
      estimatedSavingsMs: 335,
      suggestedFix: 'Use Promise.all([...])',
    };
    const trace: Trace = {
      id: 't2',
      method: 'GET',
      route: '/api/waterfall',
      statusCode: 200,
      startedAt: 1000,
      durationMs: 540,
      status: 'warning',
      spans: [],
      anomalies: [anomaly],
      metadata: { headers: {}, query: {} },
    };

    const prompt = buildAiFixPrompt(trace, anomaly);
    expect(prompt).toContain('Promise.all');
  });
});

describe('buildBulkAiFixPrompt', () => {
  it('combines, deduplicates, sorts critical-first, and includes SQL/stack/replay IDs', () => {
    const n1Anomaly: Anomaly = {
      id: 't1:N_PLUS_ONE:1',
      type: 'N_PLUS_ONE',
      severity: 'critical',
      title: 'N+1 Query Storm Detected (12 identical queries)',
      description: '12 identical queries',
      affectedSpanIds: ['s1'],
      estimatedSavingsMs: 330,
      suggestedFix: 'Use WHERE id IN (...)',
      source: {
        filePath: 'C:/app/src/server.ts',
        displayPath: 'src/server.ts',
        line: 84,
        column: 20,
      },
    };

    const dupAnomaly: Anomaly = {
      id: 't2:DUPLICATE_FETCH:1',
      type: 'DUPLICATE_FETCH',
      severity: 'warning',
      title: 'Duplicate External Fetch',
      description: 'Fetched twice',
      affectedSpanIds: ['s2'],
      estimatedSavingsMs: 25,
      suggestedFix: 'Memoize per request',
      source: {
        filePath: 'C:/app/src/server.ts',
        displayPath: 'src/server.ts',
        line: 112,
        column: 10,
      },
    };

    const crashAnomaly: Anomaly = {
      id: 't3:UNHANDLED_ERROR:1',
      type: 'UNHANDLED_ERROR',
      severity: 'critical',
      title: 'Unhandled TypeError: Cannot read properties of undefined',
      description: 'TypeError in /api/crash',
      affectedSpanIds: ['s3'],
      estimatedSavingsMs: 0,
      suggestedFix: 'Check rows[0]',
      source: {
        filePath: 'C:/app/src/server.ts',
        displayPath: 'src/server.ts',
        line: 145,
        column: 12,
      },
    };

    const traces: Trace[] = [
      {
        id: 't-warn',
        method: 'GET',
        route: '/api/slow-external',
        statusCode: 200,
        startedAt: 1000,
        durationMs: 700,
        status: 'warning',
        spans: [
          {
            id: 's2',
            traceId: 't-warn',
            parentId: 'root',
            name: 'GET 127.0.0.1/v1/flags',
            kind: 'http-out',
            startTime: 5,
            endTime: 30,
            durationMs: 25,
            status: 'ok',
            attributes: {
              'http.method': 'GET',
              'http.url': 'http://127.0.0.1:3031/v1/flags',
            },
          },
        ],
        anomalies: [dupAnomaly],
        metadata: { headers: {}, query: {} },
      },
      {
        id: 't-n1-older',
        method: 'GET',
        route: '/api/n-plus-one',
        statusCode: 200,
        startedAt: 1500,
        durationMs: 420,
        status: 'warning',
        spans: [],
        anomalies: [n1Anomaly],
        metadata: { headers: {}, query: {} },
      },
      {
        id: 't-n1-newer',
        method: 'GET',
        route: '/api/n-plus-one',
        statusCode: 200,
        startedAt: 2000,
        durationMs: 410,
        status: 'warning',
        spans: [
          {
            id: 's1',
            traceId: 't-n1-newer',
            parentId: 'root',
            name: 'SELECT * FROM order_items WHERE order_id = 101',
            kind: 'db',
            startTime: 10,
            endTime: 40,
            durationMs: 30,
            status: 'ok',
            attributes: {
              'db.statement': 'SELECT * FROM order_items WHERE order_id = 101',
            },
          },
        ],
        anomalies: [n1Anomaly],
        metadata: { headers: {}, query: {} },
      },
      {
        id: 't-crash',
        method: 'GET',
        route: '/api/crash',
        statusCode: 500,
        startedAt: 2500,
        durationMs: 20,
        status: 'error',
        spans: [
          {
            id: 's3',
            traceId: 't-crash',
            parentId: 'root',
            name: 'TypeError: Cannot read properties of undefined',
            kind: 'error',
            startTime: 15,
            endTime: 15,
            durationMs: 0,
            status: 'error',
            attributes: {},
            error: {
              name: 'TypeError',
              message: 'Cannot read properties of undefined',
              stack: 'TypeError: Cannot read properties of undefined\n    at src/server.ts:145:12',
            },
          },
        ],
        anomalies: [crashAnomaly],
        metadata: { headers: {}, query: {} },
      },
    ];

    const issues = collectUniqueIssues(traces);
    expect(issues).toHaveLength(3);
    expect(issues[0]?.anomaly.type).toBe('N_PLUS_ONE');
    expect(issues[0]?.occurrences).toBe(2);
    expect(issues[1]?.anomaly.type).toBe('UNHANDLED_ERROR');
    expect(issues[2]?.anomaly.type).toBe('DUPLICATE_FETCH');

    const prompt = buildBulkAiFixPrompt(traces, {
      projectRoot: 'D:/Downloads/Nerve/examples/demo-app',
      scopeLabel: 'All Buffered Traces',
    });

    expect(prompt).toContain('# Fix 3 Runtime Issues (All Buffered Traces)');
    expect(prompt).toContain('2x');
    expect(prompt).toContain('SELECT * FROM order_items WHERE order_id = 101');
    expect(prompt).toContain('TypeError: Cannot read properties of undefined');
    expect(prompt).toContain('nerve_replay_and_verify');
    expect(prompt).toContain('`t-n1-newer`');
    expect(prompt).toContain('`t-crash`');
    expect(prompt).toContain('`t-warn`');
  });
});
