import type { Anomaly, Trace, WSMessage } from '@nerve-xray/shared';
import WebSocket from 'ws';
import { computeRouteStats } from './stats.js';

export interface TopRouteStat {
  route: string;
  count: number;
  avgMs: number;
  p95Ms: number;
  errorRatePct: number;
  anomalyCount: number;
}

export interface TopHealthMetrics {
  eventLoopLagMs: number;
  heapUsedMb: number;
}

export interface RenderTopFrameOptions {
  traces: Trace[];
  stats?: TopRouteStat[];
  health?: TopHealthMetrics;
  width?: number;
  height?: number;
  targetUrl?: string;
  color?: boolean;
}

export interface RunNerveTopOptions {
  host?: string;
  port?: number;
  intervalMs?: number;
}

export interface NerveTopHandle {
  stop: () => void;
}

const ANSI_ESCAPE_RE = /\x1b\[[0-9;]*m/g;
const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const CYAN = '\x1b[36m';
const WHITE = '\x1b[97m';

function visibleLength(text: string): number {
  return text.replace(ANSI_ESCAPE_RE, '').length;
}

function truncatePlain(text: string, maxLen: number): string {
  if (maxLen <= 0) return '';
  if (text.length <= maxLen) return text;
  if (maxLen === 1) return text.slice(0, 1);
  return `${text.slice(0, maxLen - 1)}…`;
}

function clampLine(line: string, width: number, useColor: boolean): string {
  if (width <= 0) return '';
  if (visibleLength(line) <= width) return line;

  const targetVisible = width > 1 ? width - 1 : 1;
  let visibleCount = 0;
  let i = 0;
  let out = '';
  let sawAnsi = false;

  while (i < line.length && visibleCount < targetVisible) {
    if (line[i] === '\x1b' && line[i + 1] === '[') {
      const end = line.indexOf('m', i + 2);
      if (end !== -1) {
        out += line.slice(i, end + 1);
        sawAnsi = true;
        i = end + 1;
        continue;
      }
    }
    out += line[i]!;
    visibleCount += 1;
    i += 1;
  }

  if (width > 1) {
    out += '…';
  }
  if (useColor && sawAnsi) {
    out += RESET;
  }
  return out;
}

function padRight(text: string, width: number): string {
  const len = visibleLength(text);
  if (len >= width) return text;
  return `${text}${' '.repeat(width - len)}`;
}

function padLeft(text: string, width: number): string {
  const len = visibleLength(text);
  if (len >= width) return text;
  return `${' '.repeat(width - len)}${text}`;
}

function pickTopAnomaly(anomalies: Anomaly[]): Anomaly | undefined {
  if (!Array.isArray(anomalies) || anomalies.length === 0) return undefined;
  return [...anomalies].sort((a, b) => {
    const sevA = a.severity === 'critical' ? 2 : 1;
    const sevB = b.severity === 'critical' ? 2 : 1;
    if (sevA !== sevB) return sevB - sevA;
    return (b.estimatedSavingsMs ?? 0) - (a.estimatedSavingsMs ?? 0);
  })[0];
}

function formatMs(ms: number): string {
  if (!Number.isFinite(ms)) return '0.0ms';
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${ms.toFixed(1)}ms`;
}

/**
 * Render a monochrome+signal ANSI terminal dashboard frame for `nerve top`.
 */
export function renderTopFrame(opts: RenderTopFrameOptions): string {
  const width = Math.max(10, Math.floor(opts.width ?? 100));
  const height = Math.max(8, Math.floor(opts.height ?? 30));
  const useColor =
    opts.color ?? (Boolean(process.stdout.isTTY) && !process.env.NO_COLOR);

  const paint = (code: string, text: string): string =>
    useColor ? `${code}${text}${RESET}` : text;

  const traces = Array.isArray(opts.traces) ? opts.traces : [];
  const targetUrl = opts.targetUrl ?? 'http://127.0.0.1:4319';

  const resolvedStats: TopRouteStat[] = (
    opts.stats !== undefined
      ? opts.stats.map((s) => ({ ...s }))
      : computeRouteStats(traces, 'p95').map((s) => ({
          route: `${s.method} ${s.route}`,
          count: s.count,
          avgMs: s.avgMs,
          p95Ms: s.p95Ms,
          errorRatePct: s.errorRatePct,
          anomalyCount: s.anomalyCount,
        }))
  ).sort((a, b) => b.p95Ms - a.p95Ms || b.count - a.count);

  const totalAnomalies = traces.reduce(
    (sum, t) => sum + (Array.isArray(t.anomalies) ? t.anomalies.length : 0),
    0,
  );

  const lagText =
    opts.health && Number.isFinite(opts.health.eventLoopLagMs)
      ? `${opts.health.eventLoopLagMs.toFixed(1)}ms`
      : '—';
  const heapText =
    opts.health && Number.isFinite(opts.health.heapUsedMb)
      ? `${opts.health.heapUsedMb.toFixed(1)}MB`
      : '—';

  const lagColored =
    opts.health && Number.isFinite(opts.health.eventLoopLagMs)
      ? opts.health.eventLoopLagMs >= 50
        ? paint(RED, lagText)
        : opts.health.eventLoopLagMs >= 15
          ? paint(YELLOW, lagText)
          : paint(GREEN, lagText)
      : paint(DIM, lagText);

  const heapColored =
    opts.health && Number.isFinite(opts.health.heapUsedMb)
      ? opts.health.heapUsedMb >= 512
        ? paint(YELLOW, heapText)
        : paint(WHITE, heapText)
      : paint(DIM, heapText);

  const headerTitle = paint(`${BOLD}${WHITE}`, 'NERVE TOP // LIVE RUNTIME MONITOR');
  const headerTarget = paint(CYAN, targetUrl);
  const divider = paint(DIM, '─'.repeat(width));

  const headerLines = [
    `${headerTitle}  ${paint(DIM, 'target:')} ${headerTarget}`,
    `${paint(DIM, 'EL Lag:')} ${lagColored}  ${paint(DIM, 'Heap:')} ${heapColored}  ${paint(DIM, 'Traces:')} ${paint(WHITE, String(traces.length))}  ${paint(DIM, 'Anomalies:')} ${totalAnomalies > 0 ? paint(YELLOW, String(totalAnomalies)) : paint(DIM, '0')}`,
    divider,
  ];

  const routeColWidth = Math.max(10, width - 38);
  const routeHeader = `${padRight(paint(DIM, 'Route'), routeColWidth)} ${padLeft(paint(DIM, 'Calls'), 5)} ${padLeft(paint(DIM, 'Avg'), 7)} ${padLeft(paint(DIM, 'p95'), 7)} ${padLeft(paint(DIM, 'Err%'), 6)} ${padLeft(paint(DIM, 'Anom'), 5)}`;

  const maxBodyLines = Math.max(4, height - headerLines.length - 5);
  const maxRouteRows = Math.max(
    1,
    Math.min(resolvedStats.length || 1, Math.floor(maxBodyLines / 2)),
  );
  const maxTraceRows = Math.max(1, maxBodyLines - maxRouteRows);

  const routeSection: string[] = [
    paint(`${BOLD}${WHITE}`, 'SLOWEST ROUTES'),
    routeHeader,
  ];

  if (resolvedStats.length === 0) {
    routeSection.push(
      paint(DIM, '  No routes recorded yet — waiting for live traffic.'),
    );
  } else {
    for (const row of resolvedStats.slice(0, maxRouteRows)) {
      const routeLabel = truncatePlain(row.route, routeColWidth);
      const callsStr = padLeft(String(row.count), 5);
      const avgStr = padLeft(formatMs(row.avgMs), 7);
      const rawP95 = formatMs(row.p95Ms);
      const p95Colored =
        row.p95Ms >= 500
          ? paint(RED, padLeft(rawP95, 7))
          : row.p95Ms >= 150
            ? paint(YELLOW, padLeft(rawP95, 7))
            : padLeft(rawP95, 7);
      const rawErr = `${row.errorRatePct.toFixed(1)}%`;
      const errColored =
        row.errorRatePct > 0
          ? paint(RED, padLeft(rawErr, 6))
          : paint(DIM, padLeft(rawErr, 6));
      const rawAnom = String(row.anomalyCount);
      const anomColored =
        row.anomalyCount > 0
          ? paint(YELLOW, padLeft(rawAnom, 5))
          : paint(DIM, padLeft(rawAnom, 5));

      routeSection.push(
        `${padRight(routeLabel, routeColWidth)} ${callsStr} ${avgStr} ${p95Colored} ${errColored} ${anomColored}`,
      );
    }
  }

  const latestTraces = [...traces]
    .sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))
    .slice(0, maxTraceRows);

  const traceSection: string[] = [
    '',
    paint(`${BOLD}${WHITE}`, 'LATEST TRACES'),
  ];

  if (latestTraces.length === 0) {
    traceSection.push(paint(DIM, '  No traces captured yet.'));
  } else {
    const traceRouteWidth = Math.max(10, Math.floor((width - 24) * 0.48));
    for (const t of latestTraces) {
      const codeStr = String(t.statusCode ?? 0).padStart(3, ' ');
      const statusColored =
        t.statusCode >= 500 || t.status === 'error'
          ? paint(RED, codeStr)
          : t.statusCode >= 400 || t.status === 'warning'
            ? paint(YELLOW, codeStr)
            : paint(GREEN, codeStr);
      const endpoint = truncatePlain(
        `${(t.method || 'GET').toUpperCase()} ${t.route || '/'}`,
        traceRouteWidth,
      );
      const dur = padLeft(formatMs(t.durationMs ?? 0), 8);
      const topAnomaly = pickTopAnomaly(t.anomalies ?? []);
      const anomalyText = topAnomaly
        ? paint(
            topAnomaly.severity === 'critical' ? RED : YELLOW,
            `[${topAnomaly.type}] ${topAnomaly.title}`,
          )
        : paint(DIM, 'ok');

      traceSection.push(
        `${statusColored}  ${padRight(endpoint, traceRouteWidth)}  ${dur}  ${anomalyText}`,
      );
    }
  }

  const footer = paint(DIM, 'Keys: [q] or [Ctrl+C] to quit');
  const allLines = [...headerLines, ...routeSection, ...traceSection, footer];
  const boundedLines =
    allLines.length > height
      ? [...allLines.slice(0, Math.max(1, height - 1)), footer]
      : allLines;

  return boundedLines
    .map((line) => clampLine(line, width, useColor))
    .join('\n');
}

function extractTracesPayload(raw: unknown): Trace[] | null {
  if (Array.isArray(raw)) return raw as Trace[];
  if (raw && typeof raw === 'object') {
    const candidate = (raw as { traces?: unknown }).traces;
    if (Array.isArray(candidate)) return candidate as Trace[];
  }
  return null;
}

function extractStatsPayload(raw: unknown): TopRouteStat[] | null {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { stats?: unknown }).stats)
      ? (raw as { stats: unknown[] }).stats
      : null;
  if (!list) return null;

  const out: TopRouteStat[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const routePart = typeof obj.route === 'string' ? obj.route : '/';
    const methodPart = typeof obj.method === 'string' ? `${obj.method.toUpperCase()} ` : '';
    out.push({
      route: routePart.includes(' ') ? routePart : `${methodPart}${routePart}`,
      count: typeof obj.count === 'number' ? obj.count : 0,
      avgMs: typeof obj.avgMs === 'number' ? obj.avgMs : 0,
      p95Ms: typeof obj.p95Ms === 'number' ? obj.p95Ms : 0,
      errorRatePct: typeof obj.errorRatePct === 'number' ? obj.errorRatePct : 0,
      anomalyCount: typeof obj.anomalyCount === 'number' ? obj.anomalyCount : 0,
    });
  }
  return out;
}

/**
 * Live-updating terminal monitor polling Nerve HTTP endpoints and optional WS runtime health.
 */
export async function runNerveTop(
  opts?: RunNerveTopOptions,
): Promise<NerveTopHandle> {
  const host = opts?.host ?? '127.0.0.1';
  const port = opts?.port ?? 4319;
  const intervalMs = Math.max(250, Math.floor(opts?.intervalMs ?? 1000));
  const baseUrl = `http://${host}:${port}`;

  let stopped = false;
  let traces: Trace[] = [];
  let stats: TopRouteStat[] | undefined;
  let health: TopHealthMetrics | undefined;
  let activeController: AbortController | null = null;
  let ws: WebSocket | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let rawModeEnabled = false;
  let onStdinData: ((chunk: Buffer | string) => void) | null = null;

  const renderNow = (): void => {
    if (stopped) return;
    const width = process.stdout.columns ?? 100;
    const height = process.stdout.rows ?? 30;
    const frame = renderTopFrame({
      traces,
      stats,
      health,
      width,
      height,
      targetUrl: baseUrl,
    });
    process.stdout.write(`\x1b[H\x1b[2J${frame}\n`);
  };

  const fetchJsonWithTimeout = async (url: string): Promise<unknown> => {
    const controller = new AbortController();
    activeController = controller;
    const timeout = setTimeout(() => controller.abort(), Math.min(4000, intervalMs));
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
      if (activeController === controller) {
        activeController = null;
      }
    }
  };

  const pollOnce = async (): Promise<void> => {
    if (stopped) return;
    const [tracesRaw, statsRaw] = await Promise.all([
      fetchJsonWithTimeout(`${baseUrl}/api/traces`),
      fetchJsonWithTimeout(`${baseUrl}/api/stats`),
    ]);
    if (stopped) return;

    const parsedTraces = extractTracesPayload(tracesRaw);
    if (parsedTraces) {
      traces = parsedTraces;
    }
    const parsedStats = extractStatsPayload(statsRaw);
    stats = parsedStats ?? undefined;
    renderNow();
  };

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (activeController) {
      try {
        activeController.abort();
      } catch {
        // Ignore abort error.
      }
      activeController = null;
    }
    if (ws) {
      try {
        ws.close();
      } catch {
        try {
          ws.terminate();
        } catch {
          // Ignore terminate error.
        }
      }
      ws = null;
    }
    if (onStdinData && process.stdin.isTTY) {
      try {
        process.stdin.off('data', onStdinData);
        if (rawModeEnabled && typeof process.stdin.setRawMode === 'function') {
          process.stdin.setRawMode(false);
        }
        process.stdin.pause();
      } catch {
        // Ignore stdin cleanup errors.
      }
      onStdinData = null;
    }
  };

  try {
    ws = new WebSocket(`ws://${host}:${port}/__nerve/ws`);
    ws.on('message', (data) => {
      if (stopped) return;
      try {
        const msg = JSON.parse(String(data)) as WSMessage;
        if (msg && msg.type === 'RUNTIME_HEALTH') {
          health = {
            eventLoopLagMs: msg.eventLoopLagMs,
            heapUsedMb: msg.heapUsedMb,
          };
        }
      } catch {
        // Ignore malformed WS message.
      }
    });
    ws.on('error', () => {
      // Optional health channel; HTTP polling continues independently.
    });
  } catch {
    ws = null;
  }

  if (process.stdin.isTTY) {
    try {
      if (typeof process.stdin.setRawMode === 'function') {
        process.stdin.setRawMode(true);
        rawModeEnabled = true;
      }
      process.stdin.resume();
      onStdinData = (chunk: Buffer | string) => {
        const key = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
        if (key === 'q' || key === 'Q' || key === '\u0003') {
          stop();
        }
      };
      process.stdin.on('data', onStdinData);
    } catch {
      // Ignore TTY stdin setup errors.
    }
  }

  await pollOnce();
  if (!stopped) {
    pollTimer = setInterval(() => {
      void pollOnce();
    }, intervalMs);
  }

  return { stop };
}
