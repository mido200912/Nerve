import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const demoDir = path.join(root, 'examples', 'demo-app');
const cliBin = path.join(root, 'packages', 'cli', 'dist', 'index.js');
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

async function postMcp(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

const DEMO_PORT = 3130;
const NERVE_PORT = 4419;
const PRELOAD_NERVE_PORT = 4439;

async function verifyZeroCodeRunner() {
  const inlineScript = `
    const http = require('node:http');
    const srv = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    srv.listen(0, '127.0.0.1', async () => {
      const port = srv.address().port;
      await fetch('http://127.0.0.1:' + port + '/hello');
      const tracesRes = await fetch('http://127.0.0.1:${PRELOAD_NERVE_PORT}/__nerve/api/traces');
      const traces = await tracesRes.json();
      const hit = traces.find((t) => t.route === '/hello');
      console.log(JSON.stringify({ zeroCodeTraceOk: Boolean(hit) }));
      process.exitCode = hit ? 0 : 1;
      srv.close();
    });
  `;

  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [cliBin, 'run', '--port', String(PRELOAD_NERVE_PORT), '--', 'node', '-e', inlineScript],
      {
        cwd: root,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr?.on('data', (d) => {
      stderr += d.toString();
    });

    const timer = setTimeout(() => {
      killTree(child);
      resolve({ ok: false, detail: `Timed out: ${stdout} ${stderr}` });
    }, 15000);

    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({
        ok: code === 0 && stdout.includes('"zeroCodeTraceOk":true'),
        detail: `exit=${code} stdout=${stdout.trim()} stderr=${stderr.trim()}`,
      });
    });
  });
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
      PORT: String(DEMO_PORT),
      NERVE_PORT: String(NERVE_PORT),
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
    const healthy = await waitForHealth(`http://127.0.0.1:${NERVE_PORT}/__nerve/api/health`, 20000);
    if (!assert(healthy, 'Nerve server health check', logs)) {
      process.exitCode = 1;
      return;
    }

    // Trigger all 6 demo endpoints sequentially
    await fetch(`http://127.0.0.1:${DEMO_PORT}/api/fast`, {
      headers: { Authorization: 'Bearer demo-secret' },
    });
    await fetch(`http://127.0.0.1:${DEMO_PORT}/api/n-plus-one`);
    await fetch(`http://127.0.0.1:${DEMO_PORT}/api/waterfall`);
    await fetch(`http://127.0.0.1:${DEMO_PORT}/api/slow-external`);
    await fetch(`http://127.0.0.1:${DEMO_PORT}/api/crash`);
    await fetch(`http://127.0.0.1:${DEMO_PORT}/api/cpu-block`);

    await new Promise((r) => setTimeout(r, 250));

    const tracesRes = await fetch(`http://127.0.0.1:${NERVE_PORT}/__nerve/api/traces`);
    const traces = await tracesRes.json();

    const byRoute = (route) => traces.find((t) => t.route === route);

    const fast = byRoute('/api/fast');
    allPassed &&= assert(
      Boolean(fast) &&
        fast.anomalies.length === 0 &&
        fast.metadata?.headers?.authorization === '[REDACTED]' &&
        fast.route === '/api/fast' &&
        Boolean(fast.replayable),
      '/api/fast clean trace + header redaction + replayable',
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

    const cpu = byRoute('/api/cpu-block');
    const cpuAnom = cpu?.anomalies?.find((a) => a.type === 'EVENT_LOOP_BLOCK');
    allPassed &&= assert(
      Boolean(cpuAnom) && (cpu?.runtime?.eventLoopMaxLagMs ?? 0) >= 50,
      '/api/cpu-block detects EVENT_LOOP_BLOCK via perf_hooks monitor',
      JSON.stringify({ runtime: cpu?.runtime, anomalies: cpu?.anomalies }),
    );

    // Replay & Diff check
    const replayRes = await fetch(
      `http://127.0.0.1:${NERVE_PORT}/api/traces/${encodeURIComponent(fast.id)}/replay`,
      { method: 'POST' },
    );
    const replayPayload = await replayRes.json();
    allPassed &&= assert(
      replayRes.ok &&
        replayPayload?.diff?.baselineTraceId === fast.id &&
        replayPayload?.replayedTrace?.replayOf === fast.id,
      'POST /api/traces/:id/replay returns valid TraceDiff and replayedTrace',
      JSON.stringify(replayPayload),
    );

    // MCP HTTP + info check
    const mcpInfoRes = await fetch(`http://127.0.0.1:${NERVE_PORT}/mcp/info`);
    const mcpInfo = await mcpInfoRes.json();
    allPassed &&= assert(
      mcpInfoRes.ok && mcpInfo.ok && mcpInfo.tools?.length === 8,
      'GET /mcp/info lists 8 MCP tools and client configs',
      JSON.stringify(mcpInfo),
    );

    const mcpInit = await postMcp(`http://127.0.0.1:${NERVE_PORT}/mcp`, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
    });
    const mcpList = await postMcp(`http://127.0.0.1:${NERVE_PORT}/mcp`, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    });
    const mcpTracesCall = await postMcp(`http://127.0.0.1:${NERVE_PORT}/mcp`, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'nerve_list_traces', arguments: { limit: 10 } },
    });
    const mcpAnomCall = await postMcp(`http://127.0.0.1:${NERVE_PORT}/mcp`, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'nerve_get_latest_anomalies', arguments: { severity: 'all' } },
    });
    const mcpReplayCall = await postMcp(`http://127.0.0.1:${NERVE_PORT}/mcp`, {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'nerve_replay_and_verify', arguments: { traceId: fast.id } },
    });
    const mcpStatsCall = await postMcp(`http://127.0.0.1:${NERVE_PORT}/mcp`, {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'nerve_get_route_stats', arguments: { sortBy: 'p95' } },
    });
    const mcpExplainCall = await postMcp(`http://127.0.0.1:${NERVE_PORT}/mcp`, {
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'nerve_explain_query',
        arguments: { sql: 'SELECT * FROM order_items WHERE order_id = 101' },
      },
    });
    const mcpStressCall = await postMcp(`http://127.0.0.1:${NERVE_PORT}/mcp`, {
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: {
        name: 'nerve_stress_replay',
        arguments: { traceId: fast.id, concurrency: 5, requests: 5 },
      },
    });

    allPassed &&= assert(
      mcpInit?.result?.protocolVersion === '2024-11-05' &&
        mcpList?.result?.tools?.length === 8 &&
        !mcpTracesCall?.result?.isError &&
        !mcpAnomCall?.result?.isError &&
        !mcpReplayCall?.result?.isError &&
        !mcpStatsCall?.result?.isError &&
        !mcpExplainCall?.result?.isError &&
        !mcpStressCall?.result?.isError,
      'POST /mcp handles initialize, tools/list (8 tools), and tools/call (including explain & stress)',
      JSON.stringify({ mcpInit, mcpList, mcpReplayCall, mcpStatsCall, mcpExplainCall, mcpStressCall }),
    );

    const uiHtml = await (await fetch(`http://127.0.0.1:${NERVE_PORT}/`)).text();
    allPassed &&= assert(
      uiHtml.includes('id="root"'),
      'GET / serves built UI bundle with #root',
    );

    if (typeof globalThis.WebSocket === 'function') {
      const initMsg = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('WS timeout')), 5000);
        const ws = new globalThis.WebSocket(`ws://127.0.0.1:${NERVE_PORT}/__nerve/ws`);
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
          initMsg.demoEndpoints.length === 6,
        'WebSocket INIT delivers 6 demoEndpoints',
        JSON.stringify(initMsg.demoEndpoints),
      );
    }

    const preloadCheck = await verifyZeroCodeRunner();
    allPassed &&= assert(
      preloadCheck.ok,
      'nerve-xray run -- node -e ... auto-instruments HTTP server via preload',
      preloadCheck.detail,
    );

    process.exitCode = allPassed ? 0 : 1;
  } finally {
    killTree(child);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
