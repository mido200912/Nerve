import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const demoDir = path.join(root, 'examples', 'demo-app');
const require = createRequire(import.meta.url);

function killTree(child) {
  if (!child || child.pid === undefined) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], {
      stdio: 'ignore',
    });
  } else {
    try {
      child.kill('SIGTERM');
    } catch {
      // Ignore.
    }
  }
}

async function waitForHealth(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      // Retry.
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function assert(cond, label, detail = '') {
  if (cond) {
    console.log(`PASS  ${label}`);
    return true;
  }
  console.error(`FAIL  ${label}${detail ? ` -> ${detail}` : ''}`);
  return false;
}

async function main() {
  let tsxArgs;
  try {
    const tsxCli = require.resolve('tsx/cli', { paths: [demoDir, root] });
    tsxArgs = [tsxCli, 'src/server.ts'];
  } catch {
    tsxArgs = ['--import', 'tsx', 'src/server.ts'];
  }

  const child = spawn(process.execPath, tsxArgs, {
    cwd: demoDir,
    env: {
      ...process.env,
      PORT: '3030',
      NERVE_PORT: '4319',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let logs = '';
  child.stdout?.on('data', (d) => {
    logs += d.toString();
  });
  child.stderr?.on('data', (d) => {
    logs += d.toString();
  });

  let allPassed = true;
  try {
    const healthy = await waitForHealth('http://127.0.0.1:4319/__nerve/api/health', 20000);
    if (!assert(healthy, 'Nerve server health check', logs)) {
      process.exitCode = 1;
      return;
    }

    // Trigger all 5 endpoints sequentially
    await fetch('http://127.0.0.1:3030/api/fast', {
      headers: { Authorization: 'Bearer demo-secret' },
    });
    await fetch('http://127.0.0.1:3030/api/n-plus-one');
    await fetch('http://127.0.0.1:3030/api/waterfall');
    await fetch('http://127.0.0.1:3030/api/slow-external');
    await fetch('http://127.0.0.1:3030/api/crash');

    // Small settle delay for async finish handlers
    await new Promise((r) => setTimeout(r, 250));

    const tracesRes = await fetch('http://127.0.0.1:4319/__nerve/api/traces');
    const traces = await tracesRes.json();

    const byRoute = (route) => traces.find((t) => t.route === route);

    const fast = byRoute('/api/fast');
    allPassed &&= assert(
      Boolean(fast) &&
        fast.anomalies.length === 0 &&
        fast.metadata?.headers?.authorization === '[REDACTED]' &&
        fast.route === '/api/fast',
      '/api/fast clean trace + header redaction',
      JSON.stringify(fast?.anomalies ?? []),
    );

    const n1 = byRoute('/api/n-plus-one');
    const n1Anom = n1?.anomalies?.find((a) => a.type === 'N_PLUS_ONE');
    allPassed &&= assert(
      Boolean(n1Anom) &&
        n1Anom.affectedSpanIds.length === 12 &&
        n1Anom.source?.displayPath === 'src/server.ts',
      '/api/n-plus-one detects 12-query N+1 storm pointing to src/server.ts',
      JSON.stringify(n1Anom ?? n1?.anomalies),
    );

    const wf = byRoute('/api/waterfall');
    const wfAnom = wf?.anomalies?.find((a) => a.type === 'WATERFALL');
    const wfHasN1 = wf?.anomalies?.some((a) => a.type === 'N_PLUS_ONE');
    allPassed &&= assert(
      Boolean(wfAnom) && !wfHasN1,
      '/api/waterfall detects WATERFALL and no N_PLUS_ONE',
      JSON.stringify(wf?.anomalies),
    );

    const slowExt = byRoute('/api/slow-external');
    const hasSlow = slowExt?.anomalies?.some((a) => a.type === 'SLOW_SPAN');
    const hasDup = slowExt?.anomalies?.some((a) => a.type === 'DUPLICATE_FETCH');
    allPassed &&= assert(
      Boolean(hasSlow && hasDup),
      '/api/slow-external detects both SLOW_SPAN and DUPLICATE_FETCH',
      JSON.stringify(slowExt?.anomalies),
    );

    const crash = byRoute('/api/crash');
    const crashAnom = crash?.anomalies?.find((a) => a.type === 'UNHANDLED_ERROR');
    allPassed &&= assert(
      Boolean(crash) &&
        crash.statusCode === 500 &&
        Boolean(crashAnom) &&
        crashAnom.source?.displayPath === 'src/server.ts',
      '/api/crash captures 500 and UNHANDLED_ERROR pointing to src/server.ts',
      JSON.stringify(crashAnom ?? crash),
    );

    const uiHtml = await (await fetch('http://127.0.0.1:4319/')).text();
    allPassed &&= assert(
      uiHtml.includes('id="root"'),
      'GET / serves built UI bundle with #root',
    );

    if (typeof globalThis.WebSocket === 'function') {
      const initMsg = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('WS timeout')), 5000);
        const ws = new globalThis.WebSocket('ws://127.0.0.1:4319/__nerve/ws');
        ws.onmessage = (ev) => {
          clearTimeout(timer);
          try {
            const msg = JSON.parse(String(ev.data));
            ws.close();
            resolve(msg);
          } catch (err) {
            reject(err);
          }
        };
        ws.onerror = (err) => {
          clearTimeout(timer);
          reject(err);
        };
      });
      allPassed &&= assert(
        initMsg.type === 'INIT' &&
          Array.isArray(initMsg.demoEndpoints) &&
          initMsg.demoEndpoints.length === 5,
        'WebSocket INIT delivers 5 demoEndpoints',
        JSON.stringify(initMsg.demoEndpoints),
      );
    }

    process.exitCode = allPassed ? 0 : 1;
  } finally {
    killTree(child);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
