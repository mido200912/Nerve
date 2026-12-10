import fs from 'node:fs';
import path from 'node:path';
import type { Trace, TraceDiff, WatchReplayEvent } from '@nerve-xray/shared';
import { emitNerve } from './events.js';
import { replayTrace } from './replay.js';
import type { TraceStore } from './store.js';

const DEFAULT_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.py',
  '.go',
  '.rs',
  '.java',
  '.rb',
  '.php',
];

const IGNORED_SEGMENTS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
]);

export interface AutoReplayWatcherOptions {
  projectRoot: string;
  store: TraceStore;
  debounceMs?: number;
  extensions?: string[];
  onReplay?: (event: WatchReplayEvent) => void;
  replayFn?: (
    traceId: string,
    store: TraceStore,
  ) => Promise<{ diff: TraceDiff; replayedTrace: Trace }>;
}

export interface AutoReplayWatcherHandle {
  close: () => void;
}

function normalizeRelativePath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\/+/, '');
}

function isIgnoredPath(normalizedPath: string): boolean {
  const segments = normalizedPath.split('/');
  for (const seg of segments) {
    if (IGNORED_SEGMENTS.has(seg)) {
      return true;
    }
  }
  return false;
}

function normalizeExtensions(extensions?: string[]): Set<string> {
  const raw = extensions ?? DEFAULT_EXTENSIONS;
  const out = new Set<string>();
  for (const ext of raw) {
    const trimmed = ext.trim().toLowerCase();
    if (!trimmed) continue;
    out.add(trimmed.startsWith('.') ? trimmed : `.${trimmed}`);
  }
  return out;
}

function findLatestReplayableTrace(store: TraceStore): Trace | undefined {
  const traces = store.list();
  for (let i = traces.length - 1; i >= 0; i -= 1) {
    const candidate = traces[i];
    if (!candidate) continue;
    if (candidate.replayable === false) continue;
    if (store.getReplaySnapshot(candidate.id)) {
      return candidate;
    }
  }
  return undefined;
}

/**
 * Watches project source files and debounces automatic replays of the latest
 * replayable trace on edit, emitting AUTO_REPLAY events over the Nerve bus.
 */
export function startAutoReplayWatcher(
  opts: AutoReplayWatcherOptions,
): AutoReplayWatcherHandle {
  const debounceMs =
    opts.debounceMs !== undefined &&
    Number.isFinite(opts.debounceMs) &&
    opts.debounceMs >= 0
      ? Math.floor(opts.debounceMs)
      : 350;

  const allowedExtensions = normalizeExtensions(opts.extensions);
  const runReplay = opts.replayFn ?? replayTrace;

  let closed = false;
  let inFlight = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingFile = '';
  let watcher: fs.FSWatcher | null = null;

  const executeReplay = async (changedFile: string): Promise<void> => {
    if (closed || inFlight) return;

    const target = findLatestReplayableTrace(opts.store);
    if (!target) return;

    inFlight = true;
    try {
      const { diff, replayedTrace } = await runReplay(target.id, opts.store);
      if (closed) return;

      const event: WatchReplayEvent = {
        changedFile,
        replayedTraceId: replayedTrace.id,
        diff,
        triggeredAt: Date.now(),
      };

      emitNerve({ type: 'AUTO_REPLAY', event });
      try {
        opts.onReplay?.(event);
      } catch {
        // Isolate user callback errors from watcher lifecycle.
      }
    } catch {
      // Never crash host process if replay fails during a transient edit.
    } finally {
      inFlight = false;
    }
  };

  const scheduleReplay = (changedFile: string): void => {
    if (closed) return;
    pendingFile = changedFile;
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      const fileToReport = pendingFile;
      void executeReplay(fileToReport);
    }, debounceMs);
  };

  const handleFsEvent = (_eventType: string, filename: string | Buffer | null): void => {
    if (closed || !filename) return;
    const rawName = typeof filename === 'string' ? filename : filename.toString('utf8');
    const normalized = normalizeRelativePath(rawName);
    if (!normalized || isIgnoredPath(normalized)) return;

    if (allowedExtensions.size > 0) {
      const ext = path.posix.extname(normalized).toLowerCase();
      if (!ext || !allowedExtensions.has(ext)) {
        return;
      }
    }

    scheduleReplay(normalized);
  };

  let watchRoot = opts.projectRoot;
  try {
    watchRoot = fs.realpathSync.native(opts.projectRoot);
  } catch {
    watchRoot = path.resolve(opts.projectRoot);
  }

  try {
    watcher = fs.watch(watchRoot, { recursive: true }, handleFsEvent);
    watcher.on('error', () => {
      // Fail-safe: swallow async watcher errors so host remains stable.
    });
  } catch {
    watcher = null;
  }

  return {
    close() {
      closed = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (watcher) {
        try {
          watcher.close();
        } catch {
          // Ignore close errors.
        }
        watcher = null;
      }
    },
  };
}
