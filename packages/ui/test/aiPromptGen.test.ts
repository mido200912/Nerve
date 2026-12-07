import { describe, expect, it } from 'vitest';
import type { Anomaly, Trace } from '@nerve-xray/shared';
import { buildAiFixPrompt } from '../src/utils/aiPromptGen';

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
