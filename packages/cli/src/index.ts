#!/usr/bin/env node
import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { getUiDir, NERVE_VERSION } from 'nerve-xray';

function printHelp(): void {
  console.log(
    [
      `nerve-xray v${NERVE_VERSION}`,
      '',
      'Usage:',
      '  nerve-xray demo [--port <n>] [--open]   Start the interactive demo app & dashboard',
      '  nerve-xray doctor [--port <n>]          Verify Node, AsyncLocalStorage, UI bundle, and ports',
      '  nerve-xray --version                    Print CLI version',
      '  nerve-xray help                         Show this help message',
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

function runDemo(args: string[]): void {
  const flags = parseFlags(args);
  const demoDir = path.resolve(__dirname, '../../../examples/demo-app');
  const serverEntry = path.join(demoDir, 'src', 'server.ts');

  if (!fs.existsSync(serverEntry)) {
    console.error('Demo app not found in this installation.');
    console.error('');
    console.error('Integrate Nerve directly into your Express app in 2 lines:');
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

  // 1. Node version >= 18.18
  const [majStr, minStr] = process.versions.node.split('.');
  const maj = Number(majStr);
  const min = Number(minStr);
  const nodeOk = maj > 18 || (maj === 18 && min >= 18);
  rows.push({
    name: 'Node.js >= 18.18',
    ok: nodeOk,
    detail: `v${process.versions.node}`,
  });

  // 2. AsyncLocalStorage propagation
  const alsOk = await checkAlsPropagation();
  rows.push({
    name: 'AsyncLocalStorage',
    ok: alsOk,
    detail: alsOk ? 'await + setTimeout + Promise.all' : 'propagation failed',
  });

  // 3. globalThis.fetch
  const fetchOk = typeof globalThis.fetch === 'function';
  rows.push({
    name: 'globalThis.fetch',
    ok: fetchOk,
    detail: fetchOk ? 'available' : 'missing',
  });

  // 4. nerve-xray resolvable
  rows.push({
    name: 'nerve-xray package',
    ok: Boolean(NERVE_VERSION),
    detail: `v${NERVE_VERSION}`,
  });

  // 5. UI bundle
  const uiIndex = path.join(getUiDir(), 'index.html');
  const uiOk = fs.existsSync(uiIndex);
  rows.push({
    name: 'UI bundle',
    ok: uiOk,
    detail: uiOk ? uiIndex : `missing (${uiIndex})`,
  });

  // 6. Port availability
  const portFree = await checkPortFree(port);
  rows.push({
    name: `Port ${port}`,
    ok: portFree,
    detail: portFree ? 'free on 127.0.0.1' : 'in use (will auto-increment)',
  });

  // 7. ws package resolvable
  let wsOk = false;
  let wsDetail = 'not resolvable';
  try {
    const wsPath = require.resolve('ws', {
      paths: [__dirname, path.resolve(__dirname, '../../core')],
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

  // 8. Platform
  rows.push({
    name: 'Platform',
    ok: true,
    detail: `${process.platform} (${process.arch})`,
  });

  // 9. Stack capture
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

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);

  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    printHelp();
    return;
  }

  if (cmd === '--version' || cmd === '-v') {
    console.log(NERVE_VERSION);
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

void main();
