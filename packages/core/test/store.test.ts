import { describe, expect, it } from 'vitest';
import type { Trace } from '@nerve-xray/shared';
import { TraceStore } from '../src/store';

function makeTrace(id: string): Trace {
  return {
    id,
    method: 'GET',
    route: `/${id}`,
    statusCode: 200,
    startedAt: Date.now(),
    durationMs: 10,
    status: 'ok',
    spans: [],
    anomalies: [],
    metadata: { headers: {}, query: {} },
  };
}

describe('TraceStore', () => {
  it('evicts oldest traces when capacity is exceeded and preserves order', () => {
    const store = new TraceStore(3);
    store.add(makeTrace('t1'));
    store.add(makeTrace('t2'));
    store.add(makeTrace('t3'));
    store.add(makeTrace('t4'));
    store.add(makeTrace('t5'));

    expect(store.size).toBe(3);
    expect(store.list().map((t) => t.id)).toEqual(['t3', 't4', 't5']);
    expect(store.get('t1')).toBeUndefined();
    expect(store.get('t4')?.route).toBe('/t4');

    store.clear();
    expect(store.size).toBe(0);
    expect(store.list()).toEqual([]);
  });
});
