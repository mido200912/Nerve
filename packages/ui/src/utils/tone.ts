import type { Anomaly, Span, Trace } from '@nerve-xray/shared';

export type Tone = 'ok' | 'warning' | 'critical' | 'idle';

export const TONE_COLOR: Record<Tone, string> = {
  ok: '#FAFAFA',
  warning: '#F59E0B',
  critical: '#C41E3A',
  idle: '#52525B',
};

export const EMERALD_ACCENT = '#10B981';

export function anomalyTone(anomaly: Anomaly): 'warning' | 'critical' {
  if (anomaly.type === 'N_PLUS_ONE' || anomaly.type === 'UNHANDLED_ERROR') {
    return 'critical';
  }
  if (
    (anomaly.type === 'EVENT_LOOP_BLOCK' ||
      anomaly.type === 'MEMORY_SPIKE' ||
      anomaly.type === 'LLM_STORM' ||
      anomaly.type === 'EXPENSIVE_LLM' ||
      anomaly.type === 'OVERFETCH_PAYLOAD') &&
    anomaly.severity === 'critical'
  ) {
    return 'critical';
  }
  return 'warning';
}

export function spanTone(span: Span, anomalies: Anomaly[]): Tone {
  if (span.status === 'error') {
    return 'critical';
  }
  let highest: Tone = span.status === 'warning' ? 'warning' : 'ok';
  for (const anomaly of anomalies) {
    if (!anomaly.affectedSpanIds.includes(span.id)) continue;
    const tone = anomalyTone(anomaly);
    if (tone === 'critical') return 'critical';
    if (tone === 'warning') highest = 'warning';
  }
  return highest;
}

export function anomalyBadge(anomaly: Anomaly, trace?: Pick<Trace, 'statusCode'>): string {
  switch (anomaly.type) {
    case 'N_PLUS_ONE':
      return `N+1 \u00d7${anomaly.affectedSpanIds.length}`;
    case 'WATERFALL':
      return 'WATERFALL';
    case 'SLOW_SPAN':
      return 'SLOW';
    case 'DUPLICATE_FETCH':
      return `DUP \u00d7${anomaly.affectedSpanIds.length}`;
    case 'EVENT_LOOP_BLOCK':
      return 'LOOP LAG';
    case 'MEMORY_SPIKE':
      return 'MEM SPIKE';
    case 'LLM_STORM':
      return `LLM \u00d7${anomaly.affectedSpanIds.length}`;
    case 'EXPENSIVE_LLM':
      return 'LLM COST';
    case 'OVERFETCH_PAYLOAD':
      return 'OVERFETCH';
    case 'UNHANDLED_ERROR': {
      const code = trace && trace.statusCode >= 500 ? trace.statusCode : 500;
      return `${code} ERR`;
    }
  }
}

export function traceTone(trace: Pick<Trace, 'status' | 'statusCode' | 'anomalies'>): Tone {
  if (trace.status === 'error' || trace.statusCode >= 500) return 'critical';
  for (const anomaly of trace.anomalies) {
    if (anomalyTone(anomaly) === 'critical') return 'critical';
  }
  if (trace.anomalies.length > 0 || trace.status === 'warning' || trace.statusCode >= 400) {
    return 'warning';
  }
  return 'ok';
}
