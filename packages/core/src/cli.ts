import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Trace } from '@nerve-xray/shared';
import { runMcpBridge } from './mcp/bridge';
import { startNerveProxy } from './proxy';
import { getUiDir, startNerveServer } from './server';
import { TraceStore } from './store';
import { formatCompareTable, runGitCompare } from './compare';
import { detectProtocolKind, startDbWireProxy } from './db-proxy';
import { runNerveTop } from './tui';
import { NERVE_VERSION } from './version';

function printHelp(): void {
  console.log(
    [
      `nerve-xray v${NERVE_VERSION}`,
      '',
      'Usage:',
      '  nerve-xray run [--port <n>] [--open] [--watch] -- <cmd>       Zero-code Node/TS X-Ray preload runner',
      '  nerve-xray top [--port <n>] [--host <h>]                      Live terminal X-Ray monitor (TUI)',
      '  nerve-xray db-proxy --target <h:p> [--listen <n>]             Zero-code TCP DB wire sniffer (PG/Redis/MySQL)',
      '  nerve-xray compare --base <ref> --cmd <cmd> [--routes /a,/b]  Compare route latency & anomalies across Git refs',
      '  nerve-xray listen [--port <n>] [--open]                         Standalone OTLP + MCP + UI server (Python, Go, Rust, Java, PHP, .NET)',
      '  nerve-xray proxy --target <url> [--listen <n>] [--port <n>]     Zero-SDK transparent HTTP proxy for any backend language',
      '  nerve-xray check [--fail-on critical|warning] -- <cmd>          Run suite & fail CI if runtime anomalies fire',
      '  nerve-xray mcp [--port <n>]                                     Start stdio MCP bridge for AI agents',
      '  nerve-xray demo [--port <n>] [--open]                           Start the interactive demo app (repo only)',
      '  nerve-xray doctor [--port <n>]                                  Verify Node, ALS, UI bundle, preload, and ports',
      '  nerve-xray --version                                            Print CLI version',
      '  nerve-xray help                                                 Show this help message',
    ].join('\n'),
  );
}

interface ParsedFlags {
  port?: string;
  host?: string;
  listen?: string;
  target?: string;
  protocol?: 'postgres' | 'mysql' | 'redis';
  base?: string;
  head?: string;
  cmd?: string;
  routes?: string;
  failOn: 'critical' | 'warning';
  open: boolean;
  watch: boolean;
}

function parseFlags(args: string[]): ParsedFlags {
  let port: string | undefined;
  let host: string | undefined;
  let listen: string | undefined;
  let target: string | undefined;
  let protocol: 'postgres' | 'mysql' | 'redis' | undefined;
  let base: string | undefined;
  let head: string | undefined;
  let cmd: string | undefined;
  let routes: string | undefined;
  let failOn: 'critical' | 'warning' = 'critical';
  let open = false;
  let watch = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--open') {
      open = true;
    } else if (arg === '--watch' || arg === '-w') {
      watch = true;
    } else if (arg === '--port' && args[i + 1]) {
      port = args[i + 1];
      i += 1;
    } else if (arg && arg.startsWith('--port=')) {
      port = arg.slice('--port='.length);
    } else if (arg === '--host' && args[i + 1]) {
      host = args[i + 1];
      i += 1;
    } else if (arg && arg.startsWith('--host=')) {
      host = arg.slice('--host='.length);
    } else if (arg === '--listen' && args[i + 1]) {
      listen = args[i + 1];
      i += 1;
    } else if (arg && arg.startsWith('--listen=')) {
      listen = arg.slice('--listen='.length);
    } else if (arg === '--target' && args[i + 1]) {
      target = args[i + 1];
      i += 1;
    } else if (arg && arg.startsWith('--target=')) {
      target = arg.slice('--target='.length);
    } else if (arg === '--protocol' && args[i + 1]) {
      const p = args[i + 1];
      if (p === 'postgres' || p === 'mysql' || p === 'redis') protocol = p;
      i += 1;
    } else if (arg && arg.startsWith('--protocol=')) {
      const p = arg.slice('--protocol='.length);
      if (p === 'postgres' || p === 'mysql' || p === 'redis') protocol = p;
    } else if (arg === '--base' && args[i + 1]) {
      base = args[i + 1];
      i += 1;
    } else if (arg && arg.startsWith('--base=')) {
      base = arg.slice('--base='.length);
    } else if (arg === '--head' && args[i + 1]) {
      head = args[i + 1];
      i += 1;
    } else if (arg && arg.startsWith('--head=')) {
      head = arg.slice('--head='.length);
    } else if (arg === '--cmd' && args[i + 1]) {
      cmd = args[i + 1];
      i += 1;
    } else if (arg && arg.startsWith('--cmd=')) {
      cmd = arg.slice('--cmd='.length);
    } else if (arg === '--routes' && args[i + 1]) {
      routes = args[i + 1];
      i += 1;
    } else if (arg && arg.startsWith('--routes=')) {
      routes = arg.slice('--routes='.length);
    } else if (arg === '--fail-on' && args[i + 1]) {
      failOn = args[i + 1] === 'warning' ? 'warning' : 'critical';
      i += 1;
    } else if (arg && arg.startsWith('--fail-on=')) {
      failOn = arg.slice('--fail-on='.length) === 'warning' ? 'warning' : 'critical';
    }
  }
  return {
    port,
    host,
    listen,
    target,
    protocol,
    base,
    head,
    cmd,
    routes,
    failOn,
    open,
    watch,
  };
}

function resolvePreloadPath(): string {
  const pkgRoot = path.resolve(__dirname, '..');
  const mjsPath = path.join(pkgRoot, 'dist', 'preload.mjs');
  if (fs.existsSync(mjsPath)) {
    return mjsPath;
  }
  const cjsPath = path.join(pkgRoot, 'dist', 'preload.cjs');
  if (fs.existsSync(cjsPath)) {
    return cjsPath;
  }
  throw new Error(`Preload bundle missing at ${mjsPath}. Run npm run build first.`);
}

function resolveSpawnTarget(
  cmd: string,
  cmdArgs: string[],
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
    const localBin = path.join(process.cwd(), 'node_modules', '.bin', `${cmd}.exe`);
    if (fs.existsSync(localBin)) {
      return { bin: localBin, args: cmdArgs };
    }
  }

  return { bin: cmd, args: cmdArgs };
}

function runZeroCode(rawArgs: string[]): void {
  const sepIdx = rawArgs.indexOf('--');
  let flagArgs: string[];
  let cmdParts: string[];

  if (sepIdx >= 0) {
    flagArgs = rawArgs.slice(0, sepIdx);
    cmdParts = rawArgs.slice(sepIdx + 1);
  } else {
    let splitAt = 0;
    while (splitAt < rawArgs.length) {
      const tok = rawArgs[splitAt]!;
      if (tok === '--open' || tok === '--watch' || tok === '-w') {
        splitAt += 1;
      } else if (tok === '--port') {
        splitAt += 2;
      } else if (tok.startsWith('--port=')) {
        splitAt += 1;
      } else {
        break;
      }
    }
    flagArgs = rawArgs.slice(0, splitAt);
    cmdParts = rawArgs.slice(splitAt);
  }

  if (cmdParts.length === 0) {
    console.error('Missing target command. Example: nerve-xray run -- node server.js');
    process.exit(1);
  }

  const flags = parseFlags(flagArgs);
  const port = Number(flags.port ?? process.env.NERVE_PORT ?? 4319);
  const preloadPath = resolvePreloadPath();
  const preloadUrl = pathToFileURL(preloadPath).href;

  const existingNodeOpts = (process.env.NODE_OPTIONS ?? '').trim();
  const importFlag = `--import=${preloadUrl}`;
  const nextNodeOpts = existingNodeOpts
    ? `${existingNodeOpts} ${importFlag}`
    : importFlag;

  console.log('');
  console.log(`  NERVE  zero-code x-ray  v${NERVE_VERSION}`);
  console.log(`  Dashboard   http://localhost:${port}`);
  console.log(`  Command     ${cmdParts.join(' ')}`);
  console.log('');

  const [cmd, ...cmdArgs] = cmdParts;
  const target = resolveSpawnTarget(cmd!, cmdArgs);

  const child = spawn(target.bin, target.args, {
    cwd: process.cwd(),
    stdio: 'inherit',
    shell: false,
    env: {
      ...process.env,
      NODE_OPTIONS: nextNodeOpts,
      NERVE_PORT: String(port),
      ...(flags.open ? { NERVE_OPEN: '1' } : {}),
      ...(flags.watch ? { NERVE_WATCH: '1' } : {}),
    },
  });

  child.on('error', (err) => {
    console.error(`Failed to launch "${cmd}": ${err.message}`);
    process.exit(1);
  });

  const forwardSignal = (sig: NodeJS.Signals) => {
    if (!child.killed) {
      child.kill(sig);
    }
  };
  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));

  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });
}

function runDemo(args: string[]): void {
  const flags = parseFlags(args);
  const demoDir = path.resolve(__dirname, '../../../examples/demo-app');
  const serverEntry = path.join(demoDir, 'src', 'server.ts');

  if (!fs.existsSync(serverEntry)) {
    console.error('Demo app is only included in the source monorepo.');
    console.error('');
    console.error('To instrument your own app with zero code changes:');
    console.error('  nerve-xray run -- npm run dev');
    console.error('');
    console.error('Or integrate in 2 lines:');
    console.error("  import { nerve } from 'nerve-xray';");
    console.error('  app.use(nerve({ port: 4319 }));');
    process.exit(1);
  }

  let tsxArgs: string[];
  try {
    const tsxCli = require.resolve('tsx/cli', {
      paths: [demoDir, __dirname, process.cwd()],
    });
    tsxArgs = [tsxCli, 'src/server.ts'];
  } catch {
    tsxArgs = ['--import', 'tsx', 'src/server.ts'];
  }

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...(flags.port ? { NERVE_PORT: flags.port } : {}),
    ...(flags.open ? { NERVE_OPEN: '1' } : {}),
  };

  const child = spawn(process.execPath, tsxArgs, {
    cwd: demoDir,
    stdio: 'inherit',
    env,
  });

  const forwardSignal = (sig: NodeJS.Signals) => {
    if (!child.killed) {
      child.kill(sig);
    }
  };
  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));

  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });
}

async function checkAlsPropagation(): Promise<boolean> {
  const als = new AsyncLocalStorage<{ id: string }>();
  return als.run({ id: 'ok' }, async () => {
    await Promise.resolve();
    const afterTimer = await new Promise<string | undefined>((resolve) => {
      setTimeout(() => resolve(als.getStore()?.id), 5);
    });
    const afterAll = await Promise.all([
      Promise.resolve().then(() => als.getStore()?.id),
      new Promise<string | undefined>((resolve) =>
        setTimeout(() => resolve(als.getStore()?.id), 5),
      ),
    ]);
    return (
      afterTimer === 'ok' &&
      afterAll[0] === 'ok' &&
      afterAll[1] === 'ok'
    );
  });
}

function checkPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port, '127.0.0.1');
  });
}

async function runDoctor(args: string[]): Promise<void> {
  const flags = parseFlags(args);
  const port = Number(flags.port ?? 4319);

  interface CheckRow {
    name: string;
    ok: boolean;
    detail: string;
  }

  const rows: CheckRow[] = [];

  const [majStr, minStr] = process.versions.node.split('.');
  const maj = Number(majStr);
  const min = Number(minStr);
  const nodeOk = maj > 18 || (maj === 18 && min >= 18);
  rows.push({
    name: 'Node.js >= 18.18',
    ok: nodeOk,
    detail: `v${process.versions.node}`,
  });

  const alsOk = await checkAlsPropagation();
  rows.push({
    name: 'AsyncLocalStorage',
    ok: alsOk,
    detail: alsOk ? 'await + setTimeout + Promise.all' : 'propagation failed',
  });

  const fetchOk = typeof globalThis.fetch === 'function';
  rows.push({
    name: 'globalThis.fetch',
    ok: fetchOk,
    detail: fetchOk ? 'available' : 'missing',
  });

  rows.push({
    name: 'nerve-xray package',
    ok: Boolean(NERVE_VERSION),
    detail: `v${NERVE_VERSION}`,
  });

  const uiIndex = path.join(getUiDir(), 'index.html');
  const uiOk = fs.existsSync(uiIndex);
  rows.push({
    name: 'UI bundle',
    ok: uiOk,
    detail: uiOk ? uiIndex : `missing (${uiIndex})`,
  });

  let preloadOk = false;
  let preloadDetail = 'missing';
  try {
    preloadDetail = resolvePreloadPath();
    preloadOk = fs.existsSync(preloadDetail);
  } catch {
    preloadOk = false;
  }
  rows.push({
    name: 'Preload hook',
    ok: preloadOk,
    detail: preloadDetail,
  });

  const portFree = await checkPortFree(port);
  rows.push({
    name: `Port ${port}`,
    ok: portFree,
    detail: portFree ? 'free on 127.0.0.1' : 'in use (will auto-increment)',
  });

  let wsOk = false;
  let wsDetail = 'not resolvable';
  try {
    const wsPath = require.resolve('ws', {
      paths: [__dirname, path.resolve(__dirname, '..')],
    });
    wsOk = Boolean(wsPath);
    wsDetail = 'resolved';
  } catch {
    wsOk = false;
  }
  rows.push({
    name: 'ws WebSocket',
    ok: wsOk,
    detail: wsDetail,
  });

  rows.push({
    name: 'Platform',
    ok: true,
    detail: `${process.platform} (${process.arch})`,
  });

  const sampleStack = new Error().stack ?? '';
  const stackOk = sampleStack.includes('at ') && sampleStack.split('\n').length >= 2;
  rows.push({
    name: 'Stack capture',
    ok: stackOk,
    detail: stackOk ? 'V8 stack frames normalized' : 'unavailable',
  });

  const maxName = Math.max(...rows.map((r) => r.name.length));
  console.log('');
  console.log(`Nerve Doctor (v${NERVE_VERSION})`);
  console.log('-'.repeat(64));
  for (const row of rows) {
    const status = row.ok ? 'PASS' : 'FAIL';
    console.log(
      `  [${status}]  ${row.name.padEnd(maxName + 2)} ${row.detail}`,
    );
  }
  console.log('');

  const criticalFailures = rows.filter(
    (r) => !r.ok && !r.name.startsWith('Port '),
  );
  if (criticalFailures.length > 0) {
    process.exit(1);
  }
}

async function runListen(args: string[]): Promise<void> {
  const flags = parseFlags(args);
  const requestedPort = Number(flags.port ?? process.env.NERVE_PORT ?? 4319);
  const store = new TraceStore(300);

  const handle = await startNerveServer({
    port: Number.isFinite(requestedPort) && requestedPort > 0 ? requestedPort : 4319,
    host: '127.0.0.1',
    store,
    getInit: () => ({
      traces: store.list(),
      projectRoot: process.cwd(),
    }),
  });

  if (!handle) {
    console.error('Failed to start Nerve OTLP listener.');
    process.exit(1);
  }

  console.log('');
  console.log(`  NERVE  universal OTLP + MCP listener  v${NERVE_VERSION}`);
  console.log(`  Dashboard     ${handle.url}`);
  console.log(`  OTLP HTTP     http://127.0.0.1:${handle.port}/v1/traces`);
  console.log(`  HTTP MCP      http://127.0.0.1:${handle.port}/mcp`);
  console.log('');
  console.log('  Connect any language (Python, Go, Rust, Java, PHP, .NET):');
  console.log(`    OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:${handle.port}`);
  console.log('    OTEL_EXPORTER_OTLP_PROTOCOL=http/json');
  console.log('');

  const keepAlive = setInterval(() => {}, 60_000);
  const shutdown = async () => {
    clearInterval(keepAlive);
    await handle.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

async function runProxyCmd(args: string[]): Promise<void> {
  const flags = parseFlags(args);
  const targetUrl = flags.target;
  if (!targetUrl) {
    console.error('Missing --target <url>. Example: nerve-xray proxy --target http://127.0.0.1:8000');
    process.exit(1);
  }

  try {
    new URL(targetUrl);
  } catch {
    console.error(`Invalid --target URL: ${targetUrl}`);
    process.exit(1);
  }

  const listenPort = Number(flags.listen ?? 4320);
  const dashboardPort = Number(flags.port ?? process.env.NERVE_PORT ?? 4319);

  const proxy = await startNerveProxy({
    targetUrl,
    listenPort: Number.isFinite(listenPort) && listenPort > 0 ? listenPort : 4320,
    dashboardPort: Number.isFinite(dashboardPort) && dashboardPort > 0 ? dashboardPort : 4319,
    projectRoot: process.cwd(),
  });

  console.log('');
  console.log(`  NERVE  transparent HTTP proxy  v${NERVE_VERSION}`);
  console.log(`  Proxy Listen  ${proxy.proxyUrl} -> ${proxy.targetUrl}`);
  if (proxy.dashboardUrl) {
    console.log(`  Dashboard     ${proxy.dashboardUrl}`);
  }
  console.log('');

  const keepAlive = setInterval(() => {}, 60_000);
  const shutdown = async () => {
    clearInterval(keepAlive);
    await proxy.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

async function runCheckCmd(rawArgs: string[]): Promise<void> {
  const sepIdx = rawArgs.indexOf('--');
  let flagArgs: string[];
  let cmdParts: string[];

  if (sepIdx >= 0) {
    flagArgs = rawArgs.slice(0, sepIdx);
    cmdParts = rawArgs.slice(sepIdx + 1);
  } else {
    let splitAt = 0;
    while (splitAt < rawArgs.length) {
      const tok = rawArgs[splitAt]!;
      if (tok === '--open') {
        splitAt += 1;
      } else if (tok === '--port' || tok === '--fail-on') {
        splitAt += 2;
      } else if (tok.startsWith('--port=') || tok.startsWith('--fail-on=')) {
        splitAt += 1;
      } else {
        break;
      }
    }
    flagArgs = rawArgs.slice(0, splitAt);
    cmdParts = rawArgs.slice(splitAt);
  }

  if (cmdParts.length === 0) {
    console.error('Missing target command. Example: nerve-xray check -- node test.js');
    process.exit(1);
  }

  const flags = parseFlags(flagArgs);
  const failOn = flags.failOn;
  const checkFile = path.join(
    os.tmpdir(),
    `nerve-check-${process.pid}-${Date.now()}.jsonl`,
  );

  const store = new TraceStore(500);
  const otlpPort = Number(flags.port ?? 0) || 4419;
  const collectorHandle = await startNerveServer({
    port: otlpPort,
    host: '127.0.0.1',
    store,
    getInit: () => ({
      traces: store.list(),
      projectRoot: process.cwd(),
    }),
  });

  const preloadPath = resolvePreloadPath();
  const preloadUrl = pathToFileURL(preloadPath).href;
  const existingNodeOpts = (process.env.NODE_OPTIONS ?? '').trim();
  const importFlag = `--import=${preloadUrl}`;
  const nextNodeOpts = existingNodeOpts ? `${existingNodeOpts} ${importFlag}` : importFlag;

  const [cmd, ...cmdArgs] = cmdParts;
  const target = resolveSpawnTarget(cmd!, cmdArgs);

  const exitCode = await new Promise<number>((resolve) => {
    const child = spawn(target.bin, target.args, {
      cwd: process.cwd(),
      stdio: 'inherit',
      shell: false,
      env: {
        ...process.env,
        NODE_OPTIONS: nextNodeOpts,
        NERVE_CHECK_FILE: checkFile,
        ...(collectorHandle
          ? {
              OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${collectorHandle.port}`,
              OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
            }
          : {}),
      },
    });
    child.on('error', (err) => {
      console.error(`Failed to launch "${cmd}": ${err.message}`);
      resolve(1);
    });
    child.on('exit', (code) => resolve(code ?? 0));
  });

  const collected: Trace[] = [...store.list()];
  try {
    if (fs.existsSync(checkFile)) {
      const lines = fs
        .readFileSync(checkFile, 'utf8')
        .split(/\r?\n/)
        .filter((l) => l.trim().length > 0);
      for (const line of lines) {
        try {
          collected.push(JSON.parse(line) as Trace);
        } catch {
          // ignore malformed line
        }
      }
      fs.unlinkSync(checkFile);
    }
  } catch {
    // ignore cleanup issues
  }

  await collectorHandle?.close();

  const findings = collected.flatMap((t) =>
    t.anomalies.map((a) => ({ trace: t, anomaly: a })),
  );
  const failing = findings.filter(({ anomaly }) =>
    failOn === 'warning' ? true : anomaly.severity === 'critical',
  );

  console.log('');
  console.log(
    `Nerve Check (v${NERVE_VERSION}) — ${collected.length} trace(s) inspected, ${findings.length} anomaly(ies), fail-on=${failOn}`,
  );
  if (findings.length > 0) {
    console.log('-'.repeat(72));
    for (const { trace, anomaly } of findings) {
      const loc = anomaly.source?.displayPath
        ? ` @ ${anomaly.source.displayPath}:${anomaly.source.line}`
        : '';
      console.log(
        `  [${anomaly.severity.toUpperCase()}] ${anomaly.type} — ${trace.method} ${trace.route} (${trace.durationMs}ms)${loc}`,
      );
    }
  }
  console.log('');

  if (exitCode !== 0) {
    process.exit(exitCode);
  }
  if (failing.length > 0) {
    console.error(
      `Nerve Check failed: ${failing.length} ${failOn === 'warning' ? 'warning/critical' : 'critical'} runtime anomaly(ies) detected.`,
    );
    process.exit(1);
  }
}

async function runTopCmd(args: string[]): Promise<void> {
  const flags = parseFlags(args);
  const port = Number(flags.port ?? process.env.NERVE_PORT ?? 4319);
  const host = flags.host ?? '127.0.0.1';
  await runNerveTop({
    host,
    port: Number.isFinite(port) && port > 0 ? port : 4319,
  });
}

async function runDbProxyCmd(args: string[]): Promise<void> {
  const flags = parseFlags(args);
  const rawTarget = flags.target ?? '127.0.0.1:5432';
  const parts = rawTarget.split(':');
  const targetHost = parts[0] || '127.0.0.1';
  const targetPort = Number(parts[1] ?? 5432);
  const listenPort = Number(flags.listen ?? targetPort + 1000);
  const protocol = detectProtocolKind(targetPort, flags.protocol);

  const handle = await startDbWireProxy({
    listenPort,
    targetHost,
    targetPort,
    protocol,
    onQuery: (entry) => {
      console.log(
        `[${entry.protocol.toUpperCase()}] ${entry.durationMs.toFixed(1)}ms  ${entry.query}`,
      );
    },
  });

  console.log('');
  console.log(`  NERVE  db-wire-proxy  v${NERVE_VERSION}`);
  console.log(`  Protocol    ${handle.protocol}`);
  console.log(`  Listening   127.0.0.1:${handle.port} -> ${targetHost}:${targetPort}`);
  console.log('');

  const shutdown = async () => {
    await handle.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

async function runCompareCmd(args: string[]): Promise<void> {
  const flags = parseFlags(args);
  if (!flags.base || !flags.cmd) {
    console.error(
      'Missing --base or --cmd. Example: nerve-xray compare --base HEAD~1 --head HEAD --cmd "node server.js" --routes /api/orders',
    );
    process.exit(1);
  }
  const endpoints = (flags.routes ?? '/')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const port = flags.port ? Number(flags.port) : undefined;
  const report = await runGitCompare({
    repoDir: process.cwd(),
    baseRef: flags.base,
    headRef: flags.head ?? 'HEAD',
    startCmd: flags.cmd,
    endpoints: endpoints.length > 0 ? endpoints : ['/'],
    port,
  });
  console.log(formatCompareTable(report));
}

export async function runCli(argv: string[]): Promise<void> {
  const [cmd, ...rest] = argv;

  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    printHelp();
    return;
  }

  if (cmd === '--version' || cmd === '-v') {
    console.log(NERVE_VERSION);
    return;
  }

  if (cmd === 'run') {
    runZeroCode(rest);
    return;
  }

  if (cmd === 'top') {
    await runTopCmd(rest);
    return;
  }

  if (cmd === 'db-proxy') {
    await runDbProxyCmd(rest);
    return;
  }

  if (cmd === 'compare') {
    await runCompareCmd(rest);
    return;
  }

  if (cmd === 'listen') {
    await runListen(rest);
    return;
  }

  if (cmd === 'proxy') {
    await runProxyCmd(rest);
    return;
  }

  if (cmd === 'check') {
    await runCheckCmd(rest);
    return;
  }

  if (cmd === 'mcp') {
    const flags = parseFlags(rest);
    const port = Number(flags.port ?? process.env.NERVE_PORT ?? 4319);
    runMcpBridge(Number.isFinite(port) && port > 0 ? port : 4319);
    return;
  }

  if (cmd === 'demo') {
    runDemo(rest);
    return;
  }

  if (cmd === 'doctor') {
    await runDoctor(rest);
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exit(1);
}
