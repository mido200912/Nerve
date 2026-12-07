import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Trace } from '@nerve-xray/shared';
import { buildFallbackUri, openInEditor } from '../src/editor';
import { computeTraceDiff } from '../src/replay';

function makeTrace(
  id: string,
  durationMs: number,
  dbCount: number,
  anomalyTypes: Trace['anomalies'][number]['type'][],
): Trace {
  const spans = Array.from({ length: dbCount }, (_, idx) => ({
    id: `${id}-db-${idx}`,
    traceId: id,
    parentId: 'root',
    name: 'SELECT 1',
    kind: 'db' as const,
    startTime: idx * 10,
    endTime: idx * 10 + 10,
    durationMs: 10,
    status: 'ok' as const,
    attributes: {},
  }));

  return {
    id,
    method: 'GET',
    route: '/api/orders',
    statusCode: 200,
    startedAt: Date.now(),
    durationMs,
    status: anomalyTypes.length > 0 ? 'warning' : 'ok',
    spans,
    anomalies: anomalyTypes.map((type, idx) => ({
      id: `${id}:${type}:${idx + 1}`,
      type,
      severity: 'critical' as const,
      title: type,
      description: type,
      affectedSpanIds: [],
      estimatedSavingsMs: 100,
      suggestedFix: 'fix',
    })),
    metadata: { headers: {}, query: {} },
  };
}

describe('computeTraceDiff', () => {
  it('computes latency improvement, DB delta, and resolved anomalies', () => {
    const before = makeTrace('b1', 400, 13, ['N_PLUS_ONE', 'SLOW_SPAN']);
    const after = makeTrace('a1', 40, 2, ['SLOW_SPAN']);

    const diff = computeTraceDiff(before, after);
    expect(diff.durationBeforeMs).toBe(400);
    expect(diff.durationAfterMs).toBe(40);
    expect(diff.durationDeltaMs).toBe(-360);
    expect(diff.durationDeltaPct).toBe(-90);
    expect(diff.dbQueriesBefore).toBe(13);
    expect(diff.dbQueriesAfter).toBe(2);
    expect(diff.anomaliesBefore).toBe(2);
    expect(diff.anomaliesAfter).toBe(1);
    expect(diff.resolvedAnomalyTypes).toEqual(['N_PLUS_ONE']);
  });
});

describe('editor launcher', () => {
  it('builds fallback protocol URIs across all supported IDEs', () => {
    expect(
      buildFallbackUri('antigravity', 'C:\\app\\src\\server.ts', 12, 4),
    ).toBe('antigravity://file/C:/app/src/server.ts:12:4');
    expect(buildFallbackUri('zed', '/Users/dev/app/index.ts', 9, 2)).toBe(
      'zed://file/Users/dev/app/index.ts:9:2',
    );
    expect(buildFallbackUri('webstorm', '/Users/dev/app/index.ts', 9, 2)).toBe(
      'webstorm://open?file=%2FUsers%2Fdev%2Fapp%2Findex.ts&line=9&column=2',
    );
  });

  it('rejects paths outside projectRoot to prevent traversal', async () => {
    const projectRoot = path.resolve(__dirname, '..');
    const outsidePath = path.resolve(projectRoot, '../../package.json');
    const res = await openInEditor({
      ide: 'vscode',
      filePath: outsidePath,
      line: 1,
      column: 1,
      projectRoot,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('outside project root');
  });
});
