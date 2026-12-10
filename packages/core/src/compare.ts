import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  CompareRouteRow,
  GitCompareReport,
  Trace,
} from '@nerve-xray/shared';
import { startNerveProxy, type NerveProxyHandle } from './proxy.js';
import { computePercentile } from './stress.js';

export interface GitCompareOptions {
  repoDir: string;
  baseRef: string;
  headRef: string;
  startCmd: string;
  endpoints: string[];
  port?: number;
  timeoutMs?: number;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function groupTracesByRoute(traces: Trace[]): Map<string, Trace[]> {
  const groups = new Map<string, Trace[]>();
  for (const trace of traces) {
    const key = `${trace.method.toUpperCase()} ${trace.route}`;
    const existing = groups.get(key);
    if (existing) {
      existing.push(trace);
    } else {
      groups.set(key, [trace]);
    }
  }
  return groups;
}

function summarizeGroup(traces: Trace[]): {
  avgMs: number;
  p95Ms: number;
  queries: number;
  anomalies: number;
} {
  if (traces.length === 0) {
    return { avgMs: 0, p95Ms: 0, queries: 0, anomalies: 0 };
  }
  const durations = traces.map((t) => t.durationMs).sort((a, b) => a - b);
  const sumDuration = durations.reduce((acc, d) => acc + d, 0);
  const totalQueries = traces.reduce(
    (acc, t) => acc + t.spans.filter((s) => s.kind === 'db').length,
    0,
  );
  const totalAnomalies = traces.reduce((acc, t) => acc + t.anomalies.length, 0);

  return {
    avgMs: round2(sumDuration / traces.length),
    p95Ms: round2(computePercentile(durations, 95)),
    queries: round1(totalQueries / traces.length),
    anomalies: round1(totalAnomalies / traces.length),
  };
}

/**
 * Aggregates and compares before/after trace sets by `METHOD ROUTE`,
 * detecting regressions (>10% slower or more anomalies) and improvements.
 */
export function diffTraceSets(
  baseRef: string,
  headRef: string,
  beforeTraces: Trace[],
  afterTraces: Trace[],
): GitCompareReport {
  const beforeGroups = groupTracesByRoute(beforeTraces);
  const afterGroups = groupTracesByRoute(afterTraces);

  const routeKeys = Array.from(
    new Set([...beforeGroups.keys(), ...afterGroups.keys()]),
  ).sort((a, b) => a.localeCompare(b));

  const rows: CompareRouteRow[] = [];
  const regressions: string[] = [];
  const improvements: string[] = [];

  let comparableBeforeSum = 0;
  let comparableAfterSum = 0;

  for (const route of routeKeys) {
    const beforeList = beforeGroups.get(route) ?? [];
    const afterList = afterGroups.get(route) ?? [];

    const beforeStats = summarizeGroup(beforeList);
    const afterStats = summarizeGroup(afterList);

    const deltaMs = round2(afterStats.avgMs - beforeStats.avgMs);
    const deltaPct =
      beforeStats.avgMs > 0
        ? round1(((afterStats.avgMs - beforeStats.avgMs) / beforeStats.avgMs) * 100)
        : 0;

    rows.push({
      route,
      beforeAvgMs: beforeStats.avgMs,
      afterAvgMs: afterStats.avgMs,
      deltaMs,
      deltaPct,
      beforeP95Ms: beforeStats.p95Ms,
      afterP95Ms: afterStats.p95Ms,
      beforeQueries: beforeStats.queries,
      afterQueries: afterStats.queries,
      anomaliesBefore: beforeStats.anomalies,
      anomaliesAfter: afterStats.anomalies,
    });

    if (beforeList.length > 0 && afterList.length > 0) {
      comparableBeforeSum += beforeStats.avgMs;
      comparableAfterSum += afterStats.avgMs;

      const isRegression =
        deltaPct > 10 || afterStats.anomalies > beforeStats.anomalies;
      const isImprovement =
        deltaPct < -10 || afterStats.anomalies < beforeStats.anomalies;

      if (isRegression) {
        regressions.push(route);
      } else if (isImprovement) {
        improvements.push(route);
      }
    }
  }

  const overallDeltaPct =
    comparableBeforeSum > 0
      ? round1(
          ((comparableAfterSum - comparableBeforeSum) / comparableBeforeSum) *
            100,
        )
      : 0;

  return {
    baseRef,
    headRef,
    routes: rows,
    overallDeltaPct,
    regressions,
    improvements,
    generatedAt: Date.now(),
  };
}

function formatSignedPct(pct: number): string {
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

/**
 * Formats a GitCompareReport as a monochrome CLI comparison table.
 */
export function formatCompareTable(report: GitCompareReport): string {
  const header = `NERVE Git Compare: ${report.baseRef} -> ${report.headRef}`;
  if (report.routes.length === 0) {
    return [header, 'No comparable routes captured.'].join('\n');
  }

  const headers = [
    'Route',
    'Before Avg',
    'After Avg',
    'Delta',
    'Before P95',
    'After P95',
    'Queries',
    'Anomalies',
  ];

  const rawRows = report.routes.map((r) => [
    r.route,
    `${r.beforeAvgMs.toFixed(1)}ms`,
    `${r.afterAvgMs.toFixed(1)}ms`,
    `${r.deltaMs >= 0 ? '+' : ''}${r.deltaMs.toFixed(1)}ms (${formatSignedPct(r.deltaPct)})`,
    `${r.beforeP95Ms.toFixed(1)}ms`,
    `${r.afterP95Ms.toFixed(1)}ms`,
    `${r.beforeQueries}->${r.afterQueries}`,
    `${r.anomaliesBefore}->${r.anomaliesAfter}`,
  ]);

  const widths = headers.map((col, idx) =>
    Math.max(col.length, ...rawRows.map((row) => row[idx]!.length)),
  );

  const formatRow = (cols: string[], rightAlignFrom = 1): string =>
    cols
      .map((cell, idx) =>
        idx >= rightAlignFrom
          ? cell.padStart(widths[idx]!)
          : cell.padEnd(widths[idx]!),
      )
      .join('  ');

  const divider = widths.map((w) => '-'.repeat(w)).join('  ');

  const lines = [
    header,
    '',
    formatRow(headers, 1),
    divider,
    ...rawRows.map((row) => formatRow(row, 1)),
    divider,
    `Overall Delta: ${formatSignedPct(report.overallDeltaPct)}`,
    `Regressions (${report.regressions.length}): ${
      report.regressions.length > 0 ? report.regressions.join(', ') : 'none'
    }`,
    `Improvements (${report.improvements.length}): ${
      report.improvements.length > 0 ? report.improvements.join(', ') : 'none'
    }`,
  ];

  return lines.join('\n');
}

function tokenizeCommand(template: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < template.length; i += 1) {
    const ch = template[i]!;
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }

  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

function resolveSpawnTarget(
  cmd: string,
  cmdArgs: string[],
  cwd: string,
): { bin: string; args: string[] } {
  if (cmd === 'node') {
    return { bin: process.execPath, args: cmdArgs };
  }

  if (process.platform === 'win32' && (cmd === 'npm' || cmd === 'npx')) {
    const nodeDir = path.dirname(process.execPath);
    const cliName = cmd === 'npm' ? 'npm-cli.js' : 'npx-cli.js';
    const candidate = path.join(nodeDir, 'node_modules', 'npm', 'bin', cliName);
    if (fs.existsSync(candidate)) {
      return { bin: process.execPath, args: [candidate, ...cmdArgs] };
    }
  }

  if (process.platform === 'win32' && !path.extname(cmd)) {
    const localBin = path.join(cwd, 'node_modules', '.bin', `${cmd}.exe`);
    if (fs.existsSync(localBin)) {
      return { bin: localBin, args: cmdArgs };
    }
  }

  return { bin: cmd, args: cmdArgs };
}

function runCommand(
  bin: string,
  args: string[],
  cwd: string,
): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });

    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr += String(chunk);
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      resolve({ code: code ?? 1, stderr });
    });
  });
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

function canConnectTcp(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function waitForPort(
  port: number,
  timeoutMs: number,
  isExited: () => boolean,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (isExited()) {
      throw new Error(`Target process exited before port ${port} became ready`);
    }
    if (await canConnectTcp(port)) {
      return;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for port ${port} after ${timeoutMs}ms`);
}

function parseEndpoint(raw: string): { method: string; path: string } {
  const trimmed = raw.trim();
  const spaceIdx = trimmed.indexOf(' ');
  if (spaceIdx > 0) {
    const maybeMethod = trimmed.slice(0, spaceIdx).toUpperCase();
    const rest = trimmed.slice(spaceIdx + 1).trim();
    if (/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(maybeMethod) && rest) {
      return {
        method: maybeMethod,
        path: rest.startsWith('/') ? rest : `/${rest}`,
      };
    }
  }
  return {
    method: 'GET',
    path: trimmed.startsWith('/') ? trimmed : `/${trimmed}`,
  };
}

async function terminateProcess(
  child: ReturnType<typeof spawn>,
): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }

  await new Promise<void>((resolve) => {
    const forceTimer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore kill error.
      }
    }, 1500);

    child.once('exit', () => {
      clearTimeout(forceTimer);
      resolve();
    });

    try {
      child.kill('SIGTERM');
    } catch {
      clearTimeout(forceTimer);
      resolve();
    }
  });
}

async function captureRefTraces(
  worktreeDir: string,
  startCmd: string,
  endpoints: string[],
  port: number,
  timeoutMs: number,
): Promise<Trace[]> {
  const tokens = tokenizeCommand(startCmd);
  if (tokens.length === 0) {
    throw new Error('startCmd must not be empty');
  }
  const [cmd, ...cmdArgs] = tokens;
  const target = resolveSpawnTarget(cmd!, cmdArgs, worktreeDir);

  const nervePort = await findFreePort();
  const proxyListenPort = await findFreePort();
  const proxyDashboardPort = await findFreePort();

  const preloadPath = path.resolve(__dirname, '../dist/preload.mjs');
  const hasPreload = fs.existsSync(preloadPath);
  const existingNodeOpts = (process.env.NODE_OPTIONS ?? '').trim();
  const preloadFlag = hasPreload
    ? `--import=${pathToFileURL(preloadPath).href}`
    : '';
  const nextNodeOpts = preloadFlag
    ? existingNodeOpts
      ? `${existingNodeOpts} ${preloadFlag}`
      : preloadFlag
    : existingNodeOpts;

  let exited = false;
  let spawnError: Error | null = null;
  const child = spawn(target.bin, target.args, {
    cwd: worktreeDir,
    shell: false,
    windowsHide: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      PORT: String(port),
      NERVE_PORT: String(nervePort),
      ...(nextNodeOpts ? { NODE_OPTIONS: nextNodeOpts } : {}),
    },
  });

  child.on('error', (err) => {
    spawnError = err;
    exited = true;
  });
  child.on('exit', () => {
    exited = true;
  });

  let proxy: NerveProxyHandle | null = null;
  try {
    await waitForPort(port, timeoutMs, () => exited);
    if (spawnError) {
      throw spawnError;
    }

    proxy = await startNerveProxy({
      targetUrl: `http://127.0.0.1:${port}`,
      listenPort: proxyListenPort,
      dashboardPort: proxyDashboardPort,
      host: '127.0.0.1',
      projectRoot: worktreeDir,
    });

    for (const rawEndpoint of endpoints) {
      const { method, path: endpointPath } = parseEndpoint(rawEndpoint);
      const url = `${proxy.proxyUrl}${endpointPath}`;
      const res = await fetch(url, { method });
      await res.arrayBuffer().catch(() => undefined);
    }

    // Prefer full runtime traces (DB queries + anomalies) if preload server is live.
    if (hasPreload) {
      try {
        const res = await fetch(`http://127.0.0.1:${nervePort}/api/traces`);
        if (res.ok) {
          const parsed = (await res.json()) as unknown;
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed as Trace[];
          }
        }
      } catch {
        // Fallback to proxy traces below.
      }
    }

    return proxy.store.list();
  } finally {
    await proxy?.close().catch(() => undefined);
    await terminateProcess(child);
  }
}

/**
 * Checks out temporary git worktrees for `baseRef` and `headRef`, starts the target
 * server in each, exercises the configured endpoints, and returns a route diff report.
 */
export async function runGitCompare(
  opts: GitCompareOptions,
): Promise<GitCompareReport> {
  const timeoutMs =
    opts.timeoutMs !== undefined &&
    Number.isFinite(opts.timeoutMs) &&
    opts.timeoutMs > 0
      ? Math.floor(opts.timeoutMs)
      : 20_000;

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nerve-compare-'));
  const baseDir = path.join(tempRoot, 'base');
  const headDir = path.join(tempRoot, 'head');

  try {
    const addBase = await runCommand(
      'git',
      ['worktree', 'add', '--detach', baseDir, opts.baseRef],
      opts.repoDir,
    );
    if (addBase.code !== 0) {
      throw new Error(
        `Failed to create worktree for ${opts.baseRef}: ${addBase.stderr.trim()}`,
      );
    }

    const addHead = await runCommand(
      'git',
      ['worktree', 'add', '--detach', headDir, opts.headRef],
      opts.repoDir,
    );
    if (addHead.code !== 0) {
      throw new Error(
        `Failed to create worktree for ${opts.headRef}: ${addHead.stderr.trim()}`,
      );
    }

    const basePort = opts.port ?? (await findFreePort());
    const beforeTraces = await captureRefTraces(
      baseDir,
      opts.startCmd,
      opts.endpoints,
      basePort,
      timeoutMs,
    );

    const headPort = opts.port ?? (await findFreePort());
    const afterTraces = await captureRefTraces(
      headDir,
      opts.startCmd,
      opts.endpoints,
      headPort,
      timeoutMs,
    );

    return diffTraceSets(opts.baseRef, opts.headRef, beforeTraces, afterTraces);
  } finally {
    await runCommand(
      'git',
      ['worktree', 'remove', '--force', baseDir],
      opts.repoDir,
    ).catch(() => undefined);
    await runCommand(
      'git',
      ['worktree', 'remove', '--force', headDir],
      opts.repoDir,
    ).catch(() => undefined);
    await runCommand('git', ['worktree', 'prune'], opts.repoDir).catch(
      () => undefined,
    );
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors on temp dir.
    }
  }
}
