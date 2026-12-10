import { ArrowLeftRight, CheckCircle2, Loader2, X } from 'lucide-react';
import { useTraceStore } from '../store/useTraceStore';
import { formatMs } from '../utils/format';

export function ReplayDiffBanner() {
  const replayDiff = useTraceStore((s) => s.replayDiff);
  const replayingTraceId = useTraceStore((s) => s.replayingTraceId);
  const replayError = useTraceStore((s) => s.replayError);
  const selectedTraceId = useTraceStore((s) => s.selectedTraceId);
  const selectTrace = useTraceStore((s) => s.selectTrace);
  const clearReplayDiff = useTraceStore((s) => s.clearReplayDiff);

  if (replayingTraceId) {
    return (
      <div className="shrink-0 border-b border-line bg-charcoal/90 px-4 py-2 flex items-center gap-2.5 text-xs text-zinc-200">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" strokeWidth={1.75} />
        <span>Replaying captured request and computing before/after performance diff...</span>
      </div>
    );
  }

  if (replayError) {
    return (
      <div className="shrink-0 border-b border-crimson/40 bg-crimson/10 px-4 py-2 flex items-center justify-between gap-3 text-xs text-red-200">
        <span>Replay failed: {replayError}</span>
        <button
          type="button"
          onClick={clearReplayDiff}
          className="p-1 rounded hover:bg-zinc-900 text-zinc-400 hover:text-zinc-100"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>
      </div>
    );
  }

  if (!replayDiff) return null;

  const faster = replayDiff.durationDeltaMs <= 0;
  const absPct = Math.abs(replayDiff.durationDeltaPct).toFixed(1);
  const viewingBefore = selectedTraceId === replayDiff.baselineTraceId;

  return (
    <div className="shrink-0 border-b border-line bg-charcoal/95 panel-rim backdrop-blur-md px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.75} />
          <span>Replay Comparison</span>
        </div>

        {/* Latency delta */}
        <div className="flex items-center gap-1.5 font-mono text-xs bg-charcoal border border-line rounded-lg px-2.5 py-1">
          <span className="text-zinc-400">{formatMs(replayDiff.durationBeforeMs)}</span>
          <span className="text-zinc-600">-&gt;</span>
          <span className="text-zinc-100 font-semibold">
            {formatMs(replayDiff.durationAfterMs)}
          </span>
          <span
            className={`ml-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
              faster
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : 'bg-crimson/15 text-red-300 border border-crimson/40'
            }`}
          >
            {faster ? `-${absPct}% faster` : `+${absPct}% slower`}
          </span>
        </div>

        {/* DB query delta */}
        <div className="font-mono text-[11px] text-zinc-300 bg-charcoal border border-line rounded-lg px-2 py-1">
          DB Queries:{' '}
          <span className="text-zinc-400">{replayDiff.dbQueriesBefore}</span>
          <span className="text-zinc-600 mx-1">-&gt;</span>
          <span className="text-zinc-100 font-semibold">
            {replayDiff.dbQueriesAfter}
          </span>
        </div>

        {/* Anomalies delta */}
        <div className="font-mono text-[11px] text-zinc-300 bg-charcoal border border-line rounded-lg px-2 py-1">
          Anomalies:{' '}
          <span className="text-zinc-400">{replayDiff.anomaliesBefore}</span>
          <span className="text-zinc-600 mx-1">-&gt;</span>
          <span
            className={`font-semibold ${
              replayDiff.anomaliesAfter === 0 ? 'text-emerald-400' : 'text-amber-300'
            }`}
          >
            {replayDiff.anomaliesAfter === 0
              ? '0 Resolved'
              : `${replayDiff.anomaliesAfter} Active`}
          </span>
        </div>

        {replayDiff.resolvedAnomalyTypes.length > 0 && (
          <span className="font-mono text-[10px] text-emerald-300">
            Fixed: {replayDiff.resolvedAnomalyTypes.join(', ')}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() =>
            selectTrace(
              viewingBefore
                ? replayDiff.replayedTraceId
                : replayDiff.baselineTraceId,
            )
          }
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-line text-xs font-medium text-zinc-200 transition-all duration-150 active:scale-[0.97]"
        >
          <ArrowLeftRight className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.5} />
          <span>{viewingBefore ? 'Viewing: Before (Switch to After)' : 'Viewing: After (Switch to Before)'}</span>
        </button>

        <button
          type="button"
          aria-label="Dismiss replay comparison"
          onClick={clearReplayDiff}
          className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}
