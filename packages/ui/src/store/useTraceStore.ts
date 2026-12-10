import { create } from 'zustand';
import type {
  Span,
  StressReplayResult,
  SupportedAIAgent,
  Trace,
  TraceDiff,
  WatchReplayEvent,
  WSMessage,
} from '@nerve-xray/shared';
import type { EditorId } from '../utils/ideLink';

export interface LiveTrace {
  id: string;
  method: string;
  route: string;
  startedAt: number;
  spans: Span[];
}

export type InspectorSelection =
  | { type: 'span'; id: string }
  | { type: 'group'; spanIds: string[]; anomalyId: string }
  | { type: 'anomaly'; id: string }
  | { type: 'trace' }
  | null;

const MAX_TRACES = 300;
const EDITOR_STORAGE_KEY = 'nerve.editor';
const CUSTOM_EDITOR_STORAGE_KEY = 'nerve.customEditor';
const AI_AGENT_STORAGE_KEY = 'nerve.aiAgent';

const VALID_EDITORS: Set<string> = new Set([
  'antigravity',
  'vscode',
  'cursor',
  'windsurf',
  'zed',
  'webstorm',
  'custom',
]);

const VALID_AI_AGENTS: Set<string> = new Set([
  'antigravity',
  'opencode',
  'claude-code',
  'gemini-cli',
  'cursor',
  'windsurf',
]);

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, val: string): void {
  try {
    window.localStorage.setItem(key, val);
  } catch {
    // Ignore storage errors.
  }
}

function readStoredEditor(): EditorId {
  const val = readStorage(EDITOR_STORAGE_KEY);
  return val && VALID_EDITORS.has(val) ? (val as EditorId) : 'vscode';
}

function readStoredCustomEditor(): string {
  return readStorage(CUSTOM_EDITOR_STORAGE_KEY) ?? 'code --goto {file}:{line}:{col}';
}

function readStoredAiAgent(): SupportedAIAgent {
  const val = readStorage(AI_AGENT_STORAGE_KEY);
  return val && VALID_AI_AGENTS.has(val)
    ? (val as SupportedAIAgent)
    : 'antigravity';
}

export type FeedFilter = 'all' | 'anomalies' | 'errors' | 'slow';

export interface TraceState {
  connection: 'connecting' | 'open' | 'closed';
  traces: Trace[];
  live: Record<string, LiveTrace>;
  selectedTraceId: string | null;
  selection: InspectorSelection;
  view: 'circuit' | 'waterfall' | 'stats';
  paused: boolean;
  pending: Trace[];
  followLatest: boolean;
  anomaliesOnly: boolean;
  feedFilter: FeedFilter;
  search: string;
  editor: EditorId;
  customEditorCommand: string;
  aiAgent: SupportedAIAgent;
  connectModalOpen: boolean;
  commandPaletteOpen: boolean;
  runtimeHealth: { eventLoopLagMs: number; heapUsedMb: number };
  replayDiff: TraceDiff | null;
  replayingTraceId: string | null;
  replayError: string | null;
  stressResult: StressReplayResult | null;
  stressRunningTraceId: string | null;
  stressError: string | null;
  lastAutoReplay: WatchReplayEvent | null;
  groupNPlusOne: boolean;
  projectRoot: string;
  demoEndpoints: string[];
  replayToken: number;

  setConnection: (connection: 'connecting' | 'open' | 'closed') => void;
  handleMessage: (msg: WSMessage) => void;
  selectTrace: (traceId: string | null) => void;
  setSelection: (selection: InspectorSelection) => void;
  setView: (view: 'circuit' | 'waterfall' | 'stats') => void;
  togglePaused: () => void;
  setFollowLatest: (follow: boolean) => void;
  setAnomaliesOnly: (only: boolean) => void;
  setFeedFilter: (filter: FeedFilter) => void;
  setSearch: (search: string) => void;
  setEditor: (editor: EditorId) => void;
  setCustomEditorCommand: (cmd: string) => void;
  setAiAgent: (agent: SupportedAIAgent) => void;
  setConnectModalOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  clearReplayDiff: () => void;
  clearStressResult: () => void;
  replayTrace: (traceId: string) => Promise<void>;
  runStressReplay: (traceId: string, concurrency?: number) => Promise<void>;
  importTraces: (incoming: Trace[]) => number;
  toggleGroupNPlusOne: () => void;
  triggerReplay: () => void;
  clearTraces: () => Promise<void>;
  fireDemo: (url: string) => Promise<void>;
}

export const useTraceStore = create<TraceState>()((set, get) => ({
  connection: 'connecting',
  traces: [],
  live: {},
  selectedTraceId: null,
  selection: null,
  view: 'circuit',
  paused: false,
  pending: [],
  followLatest: true,
  anomaliesOnly: false,
  feedFilter: 'all',
  search: '',
  editor: typeof window !== 'undefined' ? readStoredEditor() : 'vscode',
  customEditorCommand:
    typeof window !== 'undefined'
      ? readStoredCustomEditor()
      : 'code --goto {file}:{line}:{col}',
  aiAgent: typeof window !== 'undefined' ? readStoredAiAgent() : 'antigravity',
  connectModalOpen: false,
  commandPaletteOpen: false,
  runtimeHealth: { eventLoopLagMs: 0, heapUsedMb: 0 },
  replayDiff: null,
  replayingTraceId: null,
  replayError: null,
  stressResult: null,
  stressRunningTraceId: null,
  stressError: null,
  lastAutoReplay: null,
  groupNPlusOne: true,
  projectRoot: '',
  demoEndpoints: [],
  replayToken: 0,

  setConnection: (connection) => set({ connection }),

  handleMessage: (msg) => {
    set((state): Partial<TraceState> => {
      switch (msg.type) {
        case 'INIT': {
          const newestFirst = [...msg.traces].reverse().slice(0, MAX_TRACES);
          const nextSelected =
            state.selectedTraceId && newestFirst.some((t) => t.id === state.selectedTraceId)
              ? state.selectedTraceId
              : newestFirst[0]?.id ?? null;
          return {
            traces: newestFirst,
            live: {},
            pending: [],
            projectRoot: msg.projectRoot,
            demoEndpoints: msg.demoEndpoints ?? [],
            selectedTraceId: nextSelected,
            replayToken: state.replayToken + 1,
          };
        }

        case 'TRACE_START': {
          const nextLive = {
            ...state.live,
            [msg.traceId]: {
              id: msg.traceId,
              method: msg.method,
              route: msg.route,
              startedAt: msg.startedAt,
              spans: [],
            },
          };
          const shouldSelect = state.followLatest && !state.paused;
          return {
            live: nextLive,
            ...(shouldSelect ? { selectedTraceId: msg.traceId, selection: null } : {}),
          };
        }

        case 'SPAN_EMIT': {
          const existing = state.live[msg.traceId];
          if (!existing) return {};
          return {
            live: {
              ...state.live,
              [msg.traceId]: {
                ...existing,
                spans: [...existing.spans, msg.span],
              },
            },
          };
        }

        case 'TRACE_COMPLETE': {
          const nextLive = { ...state.live };
          delete nextLive[msg.trace.id];

          if (state.paused) {
            const nextPending = [msg.trace, ...state.pending].slice(0, MAX_TRACES);
            return { live: nextLive, pending: nextPending };
          }

          const deduped = state.traces.filter((t) => t.id !== msg.trace.id);
          const nextTraces = [msg.trace, ...deduped].slice(0, MAX_TRACES);
          const shouldSelect =
            state.followLatest ||
            state.selectedTraceId === msg.trace.id ||
            state.selectedTraceId === null;

          return {
            live: nextLive,
            traces: nextTraces,
            ...(shouldSelect
              ? {
                  selectedTraceId: msg.trace.id,
                  selection: null,
                  replayToken: state.replayToken + 1,
                }
              : {}),
          };
        }

        case 'REPLAY_RESULT': {
          const deduped = state.traces.filter((t) => t.id !== msg.replayedTrace.id);
          const nextTraces = [msg.replayedTrace, ...deduped].slice(0, MAX_TRACES);
          return {
            traces: nextTraces,
            replayDiff: msg.diff,
            replayingTraceId: null,
            replayError: null,
            selectedTraceId: msg.replayedTrace.id,
            replayToken: state.replayToken + 1,
          };
        }

        case 'RUNTIME_HEALTH': {
          return {
            runtimeHealth: {
              eventLoopLagMs: msg.eventLoopLagMs,
              heapUsedMb: msg.heapUsedMb,
            },
          };
        }

        case 'STRESS_RESULT': {
          return {
            stressResult: msg.result,
            stressRunningTraceId: null,
            stressError: null,
          };
        }

        case 'AUTO_REPLAY': {
          return {
            lastAutoReplay: msg.event,
            replayDiff: msg.event.diff,
          };
        }

        case 'TRACES_CLEARED': {
          return {
            traces: [],
            live: {},
            pending: [],
            selectedTraceId: null,
            selection: null,
            replayDiff: null,
            replayError: null,
            stressResult: null,
            stressError: null,
          };
        }
      }
      return {};
    });
  },

  selectTrace: (traceId) =>
    set((state) => ({
      selectedTraceId: traceId,
      selection: null,
      followLatest: false,
      stressResult: null,
      stressError: null,
      replayToken: state.replayToken + 1,
    })),

  setSelection: (selection) => set({ selection }),

  setView: (view) => set({ view }),

  togglePaused: () =>
    set((state) => {
      if (!state.paused) {
        return { paused: true };
      }
      if (state.pending.length === 0) {
        return { paused: false };
      }
      const pendingIds = new Set(state.pending.map((t) => t.id));
      const merged = [
        ...state.pending,
        ...state.traces.filter((t) => !pendingIds.has(t.id)),
      ].slice(0, MAX_TRACES);

      const newestId = merged[0]?.id ?? state.selectedTraceId;
      return {
        paused: false,
        pending: [],
        traces: merged,
        ...(state.followLatest && newestId
          ? {
              selectedTraceId: newestId,
              selection: null,
              replayToken: state.replayToken + 1,
            }
          : {}),
      };
    }),

  setFollowLatest: (followLatest) => set({ followLatest }),
  setAnomaliesOnly: (anomaliesOnly) =>
    set({ anomaliesOnly, feedFilter: anomaliesOnly ? 'anomalies' : 'all' }),
  setFeedFilter: (feedFilter) =>
    set({ feedFilter, anomaliesOnly: feedFilter === 'anomalies' }),
  setSearch: (search) => set({ search }),
  setEditor: (editor) => {
    writeStorage(EDITOR_STORAGE_KEY, editor);
    set({ editor });
  },
  setCustomEditorCommand: (customEditorCommand) => {
    writeStorage(CUSTOM_EDITOR_STORAGE_KEY, customEditorCommand);
    set({ customEditorCommand });
  },
  setAiAgent: (aiAgent) => {
    writeStorage(AI_AGENT_STORAGE_KEY, aiAgent);
    set({ aiAgent });
  },
  setConnectModalOpen: (connectModalOpen) => set({ connectModalOpen }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  clearReplayDiff: () => set({ replayDiff: null, replayError: null }),
  clearStressResult: () => set({ stressResult: null, stressError: null }),

  runStressReplay: async (traceId, concurrency = 25) => {
    set({ stressRunningTraceId: traceId, stressError: null });
    try {
      const res = await fetch(`/api/traces/${encodeURIComponent(traceId)}/stress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ concurrency, requests: concurrency }),
      });
      const data = (await res.json()) as StressReplayResult & { error?: string };
      if (!res.ok || data.error) {
        set({
          stressRunningTraceId: null,
          stressError: data.error ?? `Stress replay failed (HTTP ${res.status})`,
        });
        return;
      }
      set({
        stressResult: data,
        stressRunningTraceId: null,
        stressError: null,
      });
    } catch (err) {
      set({
        stressRunningTraceId: null,
        stressError: err instanceof Error ? err.message : 'Stress replay failed',
      });
    }
  },

  importTraces: (incoming) => {
    const valid = incoming.filter(
      (t): t is Trace =>
        Boolean(t) &&
        typeof t.id === 'string' &&
        typeof t.method === 'string' &&
        typeof t.route === 'string' &&
        Array.isArray(t.spans),
    );
    if (valid.length === 0) return 0;

    set((state) => {
      const validIds = new Set(valid.map((t) => t.id));
      const merged = [
        ...valid,
        ...state.traces.filter((t) => !validIds.has(t.id)),
      ].slice(0, MAX_TRACES);

      return {
        traces: merged,
        selectedTraceId: valid[0]!.id,
        selection: null,
        followLatest: false,
        replayToken: state.replayToken + 1,
      };
    });
    return valid.length;
  },

  replayTrace: async (traceId) => {
    const state = get();
    if (state.paused) {
      state.togglePaused();
    }
    set({ replayingTraceId: traceId, replayError: null, followLatest: true });
    try {
      const res = await fetch(`/api/traces/${encodeURIComponent(traceId)}/replay`, {
        method: 'POST',
      });
      const data = (await res.json()) as {
        diff?: TraceDiff;
        replayedTrace?: Trace;
        error?: string;
      };
      if (!res.ok || !data.diff || !data.replayedTrace) {
        set({
          replayingTraceId: null,
          replayError: data.error ?? `Replay failed (HTTP ${res.status})`,
        });
        return;
      }
      const replayed = data.replayedTrace;
      set((s) => {
        const deduped = s.traces.filter((t) => t.id !== replayed.id);
        return {
          traces: [replayed, ...deduped].slice(0, MAX_TRACES),
          replayDiff: data.diff!,
          replayingTraceId: null,
          replayError: null,
          selectedTraceId: replayed.id,
          replayToken: s.replayToken + 1,
        };
      });
    } catch (err) {
      set({
        replayingTraceId: null,
        replayError: err instanceof Error ? err.message : 'Replay request failed',
      });
    }
  },

  toggleGroupNPlusOne: () =>
    set((state) => ({ groupNPlusOne: !state.groupNPlusOne })),
  triggerReplay: () =>
    set((state) => ({ replayToken: state.replayToken + 1 })),

  clearTraces: async () => {
    try {
      await fetch('/__nerve/api/traces', { method: 'DELETE' });
    } catch {
      // Ignore network errors on clear.
    }
    set({
      traces: [],
      live: {},
      pending: [],
      selectedTraceId: null,
      selection: null,
      replayDiff: null,
      replayError: null,
      stressResult: null,
      stressError: null,
    });
  },

  fireDemo: async (url) => {
    const state = get();
    if (state.paused) {
      state.togglePaused();
    }
    set({ followLatest: true, replayDiff: null, replayError: null });
    try {
      await fetch(url, { mode: 'no-cors', cache: 'no-store' });
    } catch {
      // Ignore transient demo errors.
    }
  },
}));

let wsInitialized = false;

export function connectNerve(): void {
  if (typeof window === 'undefined' || wsInitialized) return;
  wsInitialized = true;

  let attempt = 0;
  let socket: WebSocket | null = null;
  let timer: number | undefined;

  const connect = () => {
    const store = useTraceStore.getState();
    store.setConnection('connecting');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/__nerve/ws`;

    try {
      socket = new WebSocket(wsUrl);
    } catch {
      scheduleReconnect();
      return;
    }

    socket.onopen = () => {
      attempt = 0;
      useTraceStore.getState().setConnection('open');
    };

    socket.onmessage = (event) => {
      try {
        const parsed = JSON.parse(String(event.data)) as WSMessage;
        useTraceStore.getState().handleMessage(parsed);
      } catch {
        // Ignore malformed messages.
      }
    };

    socket.onclose = () => {
      useTraceStore.getState().setConnection('closed');
      scheduleReconnect();
    };

    socket.onerror = () => {
      socket?.close();
    };
  };

  const scheduleReconnect = () => {
    if (timer !== undefined) {
      window.clearTimeout(timer);
    }
    const base = Math.min(8000, 500 * 2 ** attempt);
    const jitter = Math.round(Math.random() * 250);
    attempt = Math.min(attempt + 1, 6);
    timer = window.setTimeout(connect, base + jitter);
  };

  connect();
}
