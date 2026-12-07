import { create } from 'zustand';
import type { Span, Trace, WSMessage } from '@nerve-xray/shared';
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

function readStoredEditor(): EditorId {
  try {
    const val = window.localStorage.getItem(EDITOR_STORAGE_KEY);
    if (val === 'vscode' || val === 'cursor' || val === 'windsurf' || val === 'webstorm') {
      return val;
    }
  } catch {
    // Ignore storage access errors.
  }
  return 'vscode';
}

function writeStoredEditor(editor: EditorId): void {
  try {
    window.localStorage.setItem(EDITOR_STORAGE_KEY, editor);
  } catch {
    // Ignore storage access errors.
  }
}

export interface TraceState {
  connection: 'connecting' | 'open' | 'closed';
  traces: Trace[];
  live: Record<string, LiveTrace>;
  selectedTraceId: string | null;
  selection: InspectorSelection;
  view: 'circuit' | 'waterfall';
  paused: boolean;
  pending: Trace[];
  followLatest: boolean;
  anomaliesOnly: boolean;
  search: string;
  editor: EditorId;
  groupNPlusOne: boolean;
  projectRoot: string;
  demoEndpoints: string[];
  replayToken: number;

  setConnection: (connection: 'connecting' | 'open' | 'closed') => void;
  handleMessage: (msg: WSMessage) => void;
  selectTrace: (traceId: string | null) => void;
  setSelection: (selection: InspectorSelection) => void;
  setView: (view: 'circuit' | 'waterfall') => void;
  togglePaused: () => void;
  setFollowLatest: (follow: boolean) => void;
  setAnomaliesOnly: (only: boolean) => void;
  setSearch: (search: string) => void;
  setEditor: (editor: EditorId) => void;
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
  search: '',
  editor: typeof window !== 'undefined' ? readStoredEditor() : 'vscode',
  groupNPlusOne: true,
  projectRoot: '',
  demoEndpoints: [],
  replayToken: 0,

  setConnection: (connection) => set({ connection }),

  handleMessage: (msg) => {
    set((state) => {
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

        case 'TRACES_CLEARED': {
          return {
            traces: [],
            live: {},
            pending: [],
            selectedTraceId: null,
            selection: null,
          };
        }
      }
    });
  },

  selectTrace: (traceId) =>
    set((state) => ({
      selectedTraceId: traceId,
      selection: null,
      followLatest: false,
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
  setAnomaliesOnly: (anomaliesOnly) => set({ anomaliesOnly }),
  setSearch: (search) => set({ search }),
  setEditor: (editor) => {
    writeStoredEditor(editor);
    set({ editor });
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
    });
  },

  fireDemo: async (url) => {
    const state = get();
    if (state.paused) {
      state.togglePaused();
    }
    set({ followLatest: true });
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
