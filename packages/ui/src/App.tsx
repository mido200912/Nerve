import { useEffect, useMemo } from 'react';
import type { Trace } from '@nerve-xray/shared';
import { AnomalyBanner } from './components/AnomalyBanner';
import { CircuitGraph } from './components/CircuitGraph';
import { CommandPalette } from './components/CommandPalette';
import { ConnectAIModal } from './components/ConnectAIModal';
import { DemoControlBar } from './components/DemoControlBar';
import { InspectorDrawer } from './components/InspectorDrawer';
import { ReplayDiffBanner } from './components/ReplayDiffBanner';
import { RouteStatsView } from './components/RouteStatsView';
import { TopBar } from './components/TopBar';
import { TraceFeed } from './components/TraceFeed';
import { WaterfallView } from './components/WaterfallView';
import { useTraceStore } from './store/useTraceStore';

export function App() {
  const traces = useTraceStore((s) => s.traces);
  const live = useTraceStore((s) => s.live);
  const selectedTraceId = useTraceStore((s) => s.selectedTraceId);
  const selection = useTraceStore((s) => s.selection);
  const view = useTraceStore((s) => s.view);
  const demoEndpoints = useTraceStore((s) => s.demoEndpoints);
  const commandPaletteOpen = useTraceStore((s) => s.commandPaletteOpen);
  const connectModalOpen = useTraceStore((s) => s.connectModalOpen);
  const setSelection = useTraceStore((s) => s.setSelection);
  const setView = useTraceStore((s) => s.setView);
  const selectTrace = useTraceStore((s) => s.selectTrace);
  const togglePaused = useTraceStore((s) => s.togglePaused);
  const setCommandPaletteOpen = useTraceStore((s) => s.setCommandPaletteOpen);
  const setConnectModalOpen = useTraceStore((s) => s.setConnectModalOpen);
  const triggerReplay = useTraceStore((s) => s.triggerReplay);
  const fireDemo = useTraceStore((s) => s.fireDemo);

  const { activeTrace, isLive } = useMemo(() => {
    if (!selectedTraceId) {
      return { activeTrace: null, isLive: false };
    }
    const completed = traces.find((t) => t.id === selectedTraceId);
    if (completed) {
      return { activeTrace: completed, isLive: false };
    }
    const liveEntry = live[selectedTraceId];
    if (liveEntry) {
      const dur = Math.max(
        1,
        ...liveEntry.spans.map((s) => s.endTime),
      );
      const synthetic: Trace = {
        id: liveEntry.id,
        method: liveEntry.method,
        route: liveEntry.route,
        statusCode: 200,
        startedAt: liveEntry.startedAt,
        durationMs: dur,
        status: 'ok',
        spans: liveEntry.spans,
        anomalies: [],
        metadata: { headers: {}, query: {} },
      };
      return { activeTrace: synthetic, isLive: true };
    }
    return { activeTrace: null, isLive: false };
  }, [traces, live, selectedTraceId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
        return;
      }

      if (event.key === 'Escape') {
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
          return;
        }
        if (connectModalOpen) {
          setConnectModalOpen(false);
          return;
        }
        if (selection) {
          setSelection(null);
        }
        return;
      }

      if (commandPaletteOpen || connectModalOpen) {
        return;
      }

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      const lower = event.key.toLowerCase();
      if (lower === 'c') {
        setView('circuit');
        return;
      }
      if (lower === 'w') {
        setView('waterfall');
        return;
      }
      if (lower === 'a') {
        setView('stats');
        return;
      }
      if (lower === 'r') {
        triggerReplay();
        return;
      }
      if (event.key === ' ') {
        event.preventDefault();
        togglePaused();
        return;
      }
      if ((lower === 'j' || event.key === 'ArrowDown') && traces.length > 0) {
        event.preventDefault();
        const curIdx = traces.findIndex((t) => t.id === selectedTraceId);
        const nextIdx = curIdx < 0 ? 0 : Math.min(traces.length - 1, curIdx + 1);
        const targetTrace = traces[nextIdx];
        if (targetTrace) selectTrace(targetTrace.id);
        return;
      }
      if ((lower === 'k' || event.key === 'ArrowUp') && traces.length > 0) {
        event.preventDefault();
        const curIdx = traces.findIndex((t) => t.id === selectedTraceId);
        const prevIdx = curIdx <= 0 ? 0 : curIdx - 1;
        const targetTrace = traces[prevIdx];
        if (targetTrace) selectTrace(targetTrace.id);
        return;
      }

      if (demoEndpoints.length > 0) {
        const idx = Number(event.key) - 1;
        if (idx >= 0 && idx < 6 && demoEndpoints[idx]) {
          void fireDemo(demoEndpoints[idx]!);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    commandPaletteOpen,
    connectModalOpen,
    demoEndpoints,
    fireDemo,
    selectTrace,
    selectedTraceId,
    selection,
    setCommandPaletteOpen,
    setConnectModalOpen,
    setSelection,
    setView,
    togglePaused,
    traces,
    triggerReplay,
  ]);

  return (
    <div className="h-screen w-screen flex flex-col bg-obsidian text-zinc-50 overflow-hidden">
      <TopBar />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <TraceFeed />

        <main className="flex-1 flex flex-col relative min-w-0 min-h-0 overflow-hidden">
          <ReplayDiffBanner />
          <AnomalyBanner trace={activeTrace} />

          <div className="flex-1 relative min-h-0 overflow-hidden">
            {view === 'circuit' ? (
              <CircuitGraph trace={activeTrace} isLive={isLive} />
            ) : view === 'waterfall' ? (
              <WaterfallView trace={activeTrace} />
            ) : (
              <RouteStatsView />
            )}

            <InspectorDrawer trace={activeTrace} />
            <DemoControlBar />
          </div>
        </main>
      </div>

      <ConnectAIModal />
      <CommandPalette />
    </div>
  );
}

export default App;
