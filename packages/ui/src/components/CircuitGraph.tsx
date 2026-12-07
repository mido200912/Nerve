import { useEffect, useMemo, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeMouseHandler,
} from '@xyflow/react';
import { Layers, Loader2, Play, Radio, RotateCcw } from 'lucide-react';
import type { Trace } from '@nerve-xray/shared';
import { ReplayContext } from '../context/ReplayContext';
import { useTraceStore } from '../store/useTraceStore';
import { formatMs } from '../utils/format';
import { buildGraph, type CircuitFlowNode } from '../utils/graphBuilder';
import { traceTone } from '../utils/tone';
import { CircuitNode } from './CircuitNode';
import { PulseEdge } from './PulseEdge';

const nodeTypes = {
  circuit: CircuitNode,
};

const edgeTypes = {
  pulse: PulseEdge,
};

function CircuitCanvasInner({
  trace,
  isLive,
}: {
  trace: Trace;
  isLive: boolean;
}) {
  const { fitView } = useReactFlow();
  const groupNPlusOne = useTraceStore((s) => s.groupNPlusOne);
  const toggleGroupNPlusOne = useTraceStore((s) => s.toggleGroupNPlusOne);
  const replayToken = useTraceStore((s) => s.replayToken);
  const triggerReplay = useTraceStore((s) => s.triggerReplay);
  const replayTrace = useTraceStore((s) => s.replayTrace);
  const replayingTraceId = useTraceStore((s) => s.replayingTraceId);
  const setSelection = useTraceStore((s) => s.setSelection);
  const selection = useTraceStore((s) => s.selection);

  const [replayStartedAt, setReplayStartedAt] = useState(() => performance.now());

  useEffect(() => {
    setReplayStartedAt(performance.now());
  }, [replayToken, trace.id]);

  const { nodes, edges } = useMemo(
    () => buildGraph(trace, { groupNPlusOne, live: isLive }),
    [trace, groupNPlusOne, isLive],
  );

  const styledNodes = useMemo(
    () =>
      nodes.map((node) => {
        let isSelected = false;
        if (selection?.type === 'span' && node.data.spanId === selection.id) {
          isSelected = true;
        } else if (
          selection?.type === 'group' &&
          node.data.role === 'group' &&
          node.data.anomalyIds.includes(selection.anomalyId)
        ) {
          isSelected = true;
        } else if (
          selection?.type === 'trace' &&
          (node.data.role === 'client' || node.data.role === 'response')
        ) {
          isSelected = true;
        }
        return { ...node, selected: isSelected };
      }),
    [nodes, selection],
  );

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      fitView({ padding: 0.18, duration: 450, maxZoom: 1.1 });
    });
    return () => cancelAnimationFrame(raf);
  }, [fitView, trace.id, nodes.length, groupNPlusOne]);

  const scale = useMemo(() => {
    const dur = Math.max(trace.durationMs, 1);
    const target = Math.min(5200, Math.max(1600, dur * 4));
    return target / dur;
  }, [trace.durationMs]);

  const replayValue = useMemo(
    () => ({
      token: replayToken,
      startedAt: replayStartedAt,
      scale,
    }),
    [replayToken, replayStartedAt, scale],
  );

  const handleNodeClick: NodeMouseHandler<CircuitFlowNode> = (_event, node) => {
    if (node.data.role === 'span' && node.data.spanId) {
      setSelection({ type: 'span', id: node.data.spanId });
    } else if (node.data.role === 'group' && node.data.spanIds) {
      setSelection({
        type: 'group',
        spanIds: node.data.spanIds,
        anomalyId: node.data.anomalyIds[0] ?? '',
      });
    } else {
      setSelection({ type: 'trace' });
    }
  };

  const hasNPlusOne = trace.anomalies.some((a) => a.type === 'N_PLUS_ONE');
  const tone = traceTone(trace);

  return (
    <ReplayContext.Provider value={replayValue}>
      <div className="relative w-full h-full">
        {/* Hidden glow filter defs */}
        <svg width="0" height="0" className="absolute pointer-events-none" aria-hidden="true">
          <defs>
            <filter id="nerve-glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
        </svg>

        {/* Floating toolbar */}
        <div className="absolute top-3 left-3 z-10 flex items-center gap-2 bg-zinc-950/80 backdrop-blur-md border border-line rounded-xl px-3 py-1.5 shadow-lg">
          <span className="font-mono text-xs font-semibold text-zinc-100">
            {trace.method} {trace.route}
          </span>
          <span
            className={`font-mono text-[11px] px-1.5 py-0.5 rounded border ${
              tone === 'critical'
                ? 'text-red-300 bg-crimson/15 border-crimson/40'
                : tone === 'warning'
                  ? 'text-amber-300 bg-amber-500/10 border-amber-500/30'
                  : 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
            }`}
          >
            {isLive ? 'LIVE' : trace.statusCode}
          </span>
          <span className="font-mono text-xs text-zinc-400">
            {formatMs(trace.durationMs)}
          </span>

          <div className="h-3.5 w-px bg-line mx-1" />

          <button
            type="button"
            onClick={triggerReplay}
            className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-line text-xs text-zinc-200 transition-all duration-150 active:scale-[0.97]"
          >
            <Play className="w-3 h-3" strokeWidth={1.5} />
            Replay Signal
          </button>

          {!isLive && trace.replayable && (
            <button
              type="button"
              disabled={Boolean(replayingTraceId)}
              onClick={() => void replayTrace(trace.id)}
              className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/35 text-xs text-emerald-200 transition-all duration-150 active:scale-[0.97] disabled:opacity-60"
            >
              {replayingTraceId === trace.id ? (
                <Loader2 className="w-3 h-3 animate-spin" strokeWidth={1.5} />
              ) : (
                <RotateCcw className="w-3 h-3" strokeWidth={1.5} />
              )}
              <span>Replay &amp; Compare</span>
            </button>
          )}

          {hasNPlusOne && (
            <button
              type="button"
              onClick={toggleGroupNPlusOne}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-xs transition-all duration-150 active:scale-[0.97] ${
                groupNPlusOne
                  ? 'bg-crimson/15 border-crimson/40 text-red-200'
                  : 'bg-zinc-900 border-line text-zinc-300 hover:bg-zinc-800'
              }`}
            >
              <Layers className="w-3 h-3" strokeWidth={1.5} />
              {groupNPlusOne ? 'Group N+1: On' : 'Group N+1: Off'}
            </button>
          )}
        </div>

        <ReactFlow
          colorMode="dark"
          nodes={styledNodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          onNodeClick={handleNodeClick}
          fitView
          proOptions={{ hideAttribution: false }}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="#18181B" />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </ReplayContext.Provider>
  );
}

export function CircuitGraph({
  trace,
  isLive,
}: {
  trace: Trace | null;
  isLive: boolean;
}) {
  const hasDemo = useTraceStore((s) => s.demoEndpoints.length > 0);

  if (!trace) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-obsidian relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-60 pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(#18181B 1.2px, transparent 1.2px)',
            backgroundSize: '22px 22px',
          }}
        />
        <div className="relative z-10 text-center space-y-2.5 max-w-md px-6">
          <div className="w-11 h-11 rounded-2xl bg-charcoal border border-line mx-auto flex items-center justify-center text-zinc-400">
            <Radio className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <h2 className="text-sm font-medium text-zinc-200">Waiting for signal</h2>
          <p className="text-xs text-zinc-500 leading-relaxed">
            {hasDemo
              ? 'Fire a scenario from the bar below or send an HTTP request to your instrumented backend to illuminate the live execution circuit.'
              : 'Send an HTTP request to your instrumented Node.js backend to illuminate the live execution circuit in real time.'}
          </p>
          {!hasDemo && (
            <pre className="font-mono text-[11px] text-zinc-400 bg-charcoal/80 border border-line rounded-lg px-3 py-2 inline-block">
              npx nerve-xray run -- npm run dev
            </pre>
          )}
        </div>
      </div>
    );
  }

  return (
    <ReactFlowProvider>
      <CircuitCanvasInner trace={trace} isLive={isLive} />
    </ReactFlowProvider>
  );
}
