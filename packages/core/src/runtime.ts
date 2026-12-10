import { spawn } from 'node:child_process';
import fs from 'node:fs';
import type { NerveConfig } from '@nerve-xray/shared';
import { DEFAULT_SLOW_THRESHOLD_MS } from './analyzer';
import { installFetchCollector } from './collectors/fetch';
import { installHttpCollector } from './collectors/http';
import { configureContextHooks } from './context';
import { onNerveEvent } from './events';
import { startNerveServer, type NerveServerHandle } from './server';
import { configureStack } from './stack';
import { TraceStore } from './store';
import { NERVE_VERSION } from './version';
import { startAutoReplayWatcher, type AutoReplayWatcherHandle } from './watcher';

export interface ResolvedNerveConfig {
  port: number;
  host: string;
  autoOpen: boolean;
  enabled: boolean;
  server: boolean;
  maxTraces: number;
  slowThresholdMs: number;
  projectRoot: string;
  demoMode: boolean;
  demoEndpoints?: string[];
  captureFetch: boolean;
  captureHttp: boolean;
  captureSource: boolean;
  ignorePaths: Array<string | RegExp>;
  stackIgnore: Array<string | RegExp>;
  silent: boolean;
  watchAutoReplay: boolean;
}

export interface NerveRuntime {
  config: ResolvedNerveConfig;
  store: TraceStore;
  serverPromise: Promise<NerveServerHandle | null> | null;
  serverHandle: NerveServerHandle | null;
  watcherHandle?: AutoReplayWatcherHandle | null;
  bannerPrinted: boolean;
}

const RUNTIME_KEY = Symbol.for('nerve-xray.runtime');

function resolveConfig(config?: NerveConfig): ResolvedNerveConfig {
  const defaultEnabled =
    process.env.NODE_ENV !== 'production' &&
    process.env.NERVE_DISABLED !== '1';

  return {
    port: config?.port ?? 4319,
    host: config?.host ?? '127.0.0.1',
    autoOpen: config?.autoOpen ?? false,
    enabled: config?.enabled ?? defaultEnabled,
    server: config?.server ?? true,
    maxTraces: config?.maxTraces ?? 300,
    slowThresholdMs: config?.slowThresholdMs ?? DEFAULT_SLOW_THRESHOLD_MS,
    projectRoot: config?.projectRoot ?? process.cwd(),
    demoMode: config?.demoMode ?? false,
    demoEndpoints: config?.demoEndpoints ? [...config.demoEndpoints] : undefined,
    captureFetch: config?.captureFetch ?? true,
    captureHttp: config?.captureHttp ?? true,
    captureSource: config?.captureSource ?? true,
    ignorePaths: config?.ignorePaths ? [...config.ignorePaths] : ['/favicon.ico'],
    stackIgnore: config?.stackIgnore ? [...config.stackIgnore] : [],
    silent: config?.silent ?? false,
    watchAutoReplay:
      config?.watchAutoReplay ?? process.env.NERVE_WATCH === '1',
  };
}

function openBrowserUrl(url: string): void {
  try {
    if (process.platform === 'win32') {
      const child = spawn('cmd', ['/c', 'start', '""', url], {
        windowsHide: true,
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
    } else if (process.platform === 'darwin') {
      const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    } else {
      const child = spawn('xdg-open', [url], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
    }
  } catch {
    // Never throw on browser open failure.
  }
}

function printBanner(
  url: string,
  requestedPort: number,
  actualPort: number,
  demoMode: boolean,
): void {
  const useAnsi = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
  const dim = useAnsi ? '\x1b[2m' : '';
  const bold = useAnsi ? '\x1b[1m' : '';
  const reset = useAnsi ? '\x1b[0m' : '';

  const lines = [
    '',
    `  ${bold}NERVE${reset}  ${dim}live runtime x-ray  v${NERVE_VERSION}${reset}`,
    `  ${dim}Dashboard${reset}   ${url}`,
    `  ${dim}Mode${reset}        ${demoMode ? 'demo' : 'dev'}`,
  ];
  if (actualPort !== requestedPort) {
    lines.push(
      `  ${dim}Notice${reset}      Port ${requestedPort} was busy; bound to ${actualPort}`,
    );
  }
  lines.push('');
  console.log(lines.join('\n'));
}

export function ensureRuntime(config?: NerveConfig): NerveRuntime {
  const g = globalThis as Record<symbol, NerveRuntime | undefined>;
  const existing = g[RUNTIME_KEY];
  if (existing) {
    return existing;
  }

  const resolved = resolveConfig(config);
  const store = new TraceStore(resolved.maxTraces);

  configureStack({
    projectRoot: resolved.projectRoot,
    stackIgnore: resolved.stackIgnore,
  });

  configureContextHooks({
    store,
    slowThresholdMs: resolved.slowThresholdMs,
    captureSource: resolved.captureSource,
    demoMode: resolved.demoMode,
  });

  const runtime: NerveRuntime = {
    config: resolved,
    store,
    serverPromise: null,
    serverHandle: null,
    bannerPrinted: false,
  };
  g[RUNTIME_KEY] = runtime;

  if (resolved.enabled) {
    const checkFile = process.env.NERVE_CHECK_FILE;
    if (checkFile) {
      onNerveEvent((msg) => {
        if (msg.type === 'TRACE_COMPLETE') {
          try {
            fs.appendFileSync(checkFile, `${JSON.stringify(msg.trace)}\n`, 'utf8');
          } catch {
            // fail-safe
          }
        }
      });
    }
    if (resolved.captureFetch) {
      installFetchCollector();
    }
    if (resolved.captureHttp) {
      installHttpCollector();
    }
    if (resolved.server && !checkFile) {
      runtime.serverPromise = startNerveServer({
        port: resolved.port,
        host: resolved.host,
        store,
        getInit: () => ({
          traces: store.list(),
          projectRoot: resolved.projectRoot,
          ...(resolved.demoEndpoints
            ? { demoEndpoints: resolved.demoEndpoints }
            : {}),
        }),
      }).then((handle) => {
        runtime.serverHandle = handle;
        if (handle) {
          if (!resolved.silent && !runtime.bannerPrinted) {
            runtime.bannerPrinted = true;
            printBanner(
              handle.url,
              resolved.port,
              handle.port,
              resolved.demoMode,
            );
          }
          if (resolved.autoOpen) {
            openBrowserUrl(handle.url);
          }
        }
        return handle;
      });
    }
    if (resolved.watchAutoReplay && !checkFile && resolved.server) {
      runtime.watcherHandle = startAutoReplayWatcher({
        projectRoot: resolved.projectRoot,
        store,
      });
    }
  }

  return runtime;
}

export async function startNerve(
  config?: NerveConfig,
): Promise<{ url: string | null }> {
  const runtime = ensureRuntime(config);
  if (!runtime.serverPromise) {
    return { url: null };
  }
  const handle = await runtime.serverPromise;
  return { url: handle?.url ?? null };
}

export async function stopNerve(): Promise<void> {
  const g = globalThis as Record<symbol, NerveRuntime | undefined>;
  const runtime = g[RUNTIME_KEY];
  if (!runtime) return;

  if (runtime.watcherHandle) {
    runtime.watcherHandle.close();
    runtime.watcherHandle = null;
  }
  if (runtime.serverPromise) {
    const handle = await runtime.serverPromise;
    if (handle) {
      await handle.close();
    }
  }
  delete g[RUNTIME_KEY];
}
