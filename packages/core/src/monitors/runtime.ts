import {
  monitorEventLoopDelay,
  performance,
  type IntervalHistogram,
} from 'node:perf_hooks';
import type { RuntimeMetrics } from '@nerve-xray/shared';

export interface RuntimeSampleHandle {
  startHeapUsed: number;
  maxLagMs: number;
  startedAt: number;
}

interface MonitorState {
  histogram: IntervalHistogram;
  active: Set<RuntimeSampleHandle>;
  timer: NodeJS.Timeout | null;
  lastBeatAt: number;
  lastLagMs: number;
}

const MONITOR_KEY = Symbol.for('nerve-xray.runtimeMonitor');
const SAMPLE_INTERVAL_MS = 15;
const RESOLUTION_MS = 10;

function getMonitorState(): MonitorState {
  const g = globalThis as Record<symbol, MonitorState | undefined>;
  let state = g[MONITOR_KEY];
  if (!state) {
    const histogram = monitorEventLoopDelay({ resolution: RESOLUTION_MS });
    histogram.enable();
    state = {
      histogram,
      active: new Set<RuntimeSampleHandle>(),
      timer: null,
      lastBeatAt: performance.now(),
      lastLagMs: 0,
    };
    g[MONITOR_KEY] = state;
  }
  return state;
}

function readHistogramMaxMs(histogram: IntervalHistogram): number {
  const rawNs = histogram.max;
  if (!Number.isFinite(rawNs) || rawNs <= 0 || rawNs > 1e14) {
    return 0;
  }
  return rawNs / 1e6;
}

function sampleNow(state: MonitorState): void {
  const now = performance.now();
  const beatGapMs = Math.max(0, now - state.lastBeatAt - SAMPLE_INTERVAL_MS);
  const histLagMs = readHistogramMaxMs(state.histogram);
  state.histogram.reset();

  const observedLag = Math.max(histLagMs, beatGapMs);
  state.lastLagMs = observedLag;
  state.lastBeatAt = now;

  for (const handle of state.active) {
    if (observedLag > handle.maxLagMs) {
      handle.maxLagMs = observedLag;
    }
  }
}

function ensureTimer(state: MonitorState): void {
  if (state.timer) return;
  state.lastBeatAt = performance.now();
  state.timer = setInterval(() => {
    sampleNow(state);
  }, SAMPLE_INTERVAL_MS);
  state.timer.unref();
}

function maybeStopTimer(state: MonitorState): void {
  if (state.active.size > 0 || !state.timer) return;
  clearInterval(state.timer);
  state.timer = null;
}

export function beginRuntimeSample(): RuntimeSampleHandle {
  const state = getMonitorState();
  const handle: RuntimeSampleHandle = {
    startHeapUsed: process.memoryUsage().heapUsed,
    maxLagMs: 0,
    startedAt: performance.now(),
  };
  state.active.add(handle);
  ensureTimer(state);
  return handle;
}

export function endRuntimeSample(handle: RuntimeSampleHandle): RuntimeMetrics {
  const state = getMonitorState();
  const now = performance.now();
  const histLagMs = readHistogramMaxMs(state.histogram);
  state.histogram.reset();

  // Also capture synchronous blocking within the current turn where timers haven't fired yet.
  const referenceBeat = Math.max(state.lastBeatAt, handle.startedAt);
  const turnBlockMs = Math.max(0, now - referenceBeat - SAMPLE_INTERVAL_MS);
  const finalLag = Math.max(handle.maxLagMs, histLagMs, turnBlockMs);

  state.lastLagMs = finalLag;
  state.lastBeatAt = now;
  state.active.delete(handle);
  maybeStopTimer(state);

  const endHeap = process.memoryUsage().heapUsed;
  const heapDeltaMb = (endHeap - handle.startHeapUsed) / (1024 * 1024);

  return {
    eventLoopMaxLagMs: Math.round(Math.max(0, finalLag) * 10) / 10,
    heapDeltaMb: Math.round(heapDeltaMb * 100) / 100,
  };
}

export function getCurrentRuntimeHealth(): {
  eventLoopLagMs: number;
  heapUsedMb: number;
} {
  const state = getMonitorState();
  const histLagMs = readHistogramMaxMs(state.histogram);
  const now = performance.now();
  const beatGap =
    state.timer !== null
      ? Math.max(0, now - state.lastBeatAt - SAMPLE_INTERVAL_MS)
      : 0;
  const lag = Math.max(histLagMs, beatGap, state.active.size > 0 ? state.lastLagMs : histLagMs);
  state.histogram.reset();
  state.lastBeatAt = now;

  const heapUsedMb = process.memoryUsage().heapUsed / (1024 * 1024);
  return {
    eventLoopLagMs: Math.round(Math.max(0, lag) * 10) / 10,
    heapUsedMb: Math.round(heapUsedMb * 10) / 10,
  };
}
