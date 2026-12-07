import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runMcpBridge } from './mcp/bridge';
import { getUiDir } from './server';
import { NERVE_VERSION } from './version';

function printHelp(): void {
  console.log(
    [
      `nerve-xray v${NERVE_VERSION}`,
      '',
      'Usage:',
      '  nerve-xray run [--port <n>] [--open] -- <cmd> [args...]   Zero-code X-Ray preload runner',
      '  nerve-xray mcp [--port <n>]                               Start stdio MCP bridge for AI agents',
      '  nerve-xray demo [--port <n>] [--open]                     Start the interactive demo app (repo only)',
      '  nerve-xray doctor [--port <n>]                            Verify Node, ALS, UI bundle, preload, and ports',
      '  nerve-xray --version                                      Print CLI version',
      '  nerve-xray help                                           Show this help message',
    ].join('\n'),
  );
}

function parseFlags(args: string[]): { port?: string; open: boolean } {
  let port: string | undefined;
  let open = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--open') {
      open = true;
    } else if (arg === '--port' && args[i + 1]) {
      port = args[i + 1];
      i += 1;
    } else if (arg && arg.startsWith('--port=')) {
      port = arg.slice('--port='.length);
    }
  }
  return { port, open };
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
      if (tok === '--open') {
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
