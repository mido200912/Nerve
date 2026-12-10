import { useMemo, useState } from 'react';
import { Check, Copy, Radio, Search } from 'lucide-react';
import type { Trace } from '@nerve-xray/shared';
import { useShallow } from 'zustand/react/shallow';
import { useNow } from '../hooks/useNow';
import { useTraceStore, type FeedFilter } from '../store/useTraceStore';
import { buildBulkAiFixPrompt, collectUniqueIssues } from '../utils/aiPromptGen';
import { copyToClipboard } from '../utils/clipboard';
import { formatMs, relativeTime } from '../utils/format';
import { anomalyBadge, anomalyTone, traceTone } from '../utils/tone';

const METHOD_BADGE: Record<string, string> = {
  GET: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
  POST: 'text-sky-400 bg-sky-500/10 border-sky-500/20',
  PUT: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
  PATCH: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
  DELETE: 'text-red-400 bg-red-500/10 border-red-500/20',
  TASK: 'text-zinc-300 bg-zinc-800 border-zinc-700',
};

function LatencySparklineStrip({ traces }: { traces: Trace[] }) {
  const recent = useMemo(() => [...traces.slice(0, 32)].reverse(), [traces]);
  if (recent.length < 2) return null;

  const w = 260;
  const h = 28;
  const padY = 4;
  const maxDur = Math.max(...recent.map((t) => t.durationMs), 10);

  const coords = recent.map((t, i) => {
    const x = (i / Math.max(1, recent.length - 1)) * w;
    const norm = Math.min(1, t.durationMs / maxDur);
    const y = h - padY - norm * (h - padY * 2);
    return { x, y, trace: t, tone: traceTone(t) };
  });

  const points = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const avgMs =
    recent.reduce((sum, t) => sum + t.durationMs, 0) / Math.max(1, recent.length);

  return (
    <div className="px-3 pt-2.5 pb-2 border-b border-line bg-obsidian/45">
      <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500 mb-1">
        <span>Latency pulse ({recent.length})</span>
        <span>
          avg {formatMs(avgMs)} · max {formatMs(maxDur)}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-7 overflow-visible"
        aria-hidden="true"
      >
        <polyline
          fill="none"
          stroke="#3f3f46"
          strokeWidth="1.25"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={points}
        />
        {coords.map((c) => {
          const dotColor =
            c.tone === 'critical'
              ? '#ef4444'
              : c.tone === 'warning'
                ? '#f59e0b'
                : '#10b981';
          return (
            <circle
              key={c.trace.id}
              cx={c.x}
              cy={c.y}
              r={c.tone === 'critical' ? 2.4 : 1.7}
              fill={dotColor}
            />
          );
        })}
      </svg>
    </div>
  );
}

export function TraceFeed() {
  const now = useNow(1000);
  const traces = useTraceStore((s) => s.traces);
  const liveList = useTraceStore(useShallow((s) => Object.values(s.live)));
  const selectedTraceId = useTraceStore((s) => s.selectedTraceId);
  const search = useTraceStore((s) => s.search);
  const feedFilter = useTraceStore((s) => s.feedFilter);
  const projectRoot = useTraceStore((s) => s.projectRoot);
  const setSearch = useTraceStore((s) => s.setSearch);
  const setFeedFilter = useTraceStore((s) => s.setFeedFilter);
  const selectTrace = useTraceStore((s) => s.selectTrace);
  const hasDemo = useTraceStore((s) => s.demoEndpoints.length > 0);
  const [copiedAll, setCopiedAll] = useState(false);

  const uniqueIssues = useMemo(() => collectUniqueIssues(traces), [traces]);
  const issueCount = uniqueIssues.length;

  const counts = useMemo(() => {
    let issues = 0;
    let errors = 0;
    let slow = 0;
    for (const t of traces) {
      if (t.anomalies.length > 0 || t.statusCode >= 500) issues += 1;
      if (t.statusCode >= 500 || t.status === 'error') errors += 1;
      if (t.durationMs >= 200) slow += 1;
    }
    return { all: traces.length, anomalies: issues, errors, slow };
  }, [traces]);

  const maxDurationMs = useMemo(
    () => Math.max(...traces.map((t) => t.durationMs), 1),
    [traces],
  );

  const handleCopyAllIssues = async () => {
    const prompt = buildBulkAiFixPrompt(traces, {
      projectRoot,
      scopeLabel: 'All Buffered Traces',
    });
    const ok = await copyToClipboard(prompt);
    if (ok) {
      setCopiedAll(true);
      window.setTimeout(() => setCopiedAll(false), 1600);
    }
  };

  const query = search.trim().toLowerCase();

  const filteredTraces = traces.filter((t) => {
    if (feedFilter === 'anomalies' && t.anomalies.length === 0 && t.statusCode < 500) {
      return false;
    }
    if (feedFilter === 'errors' && t.statusCode < 500 && t.status !== 'error') {
      return false;
    }
    if (feedFilter === 'slow' && t.durationMs < 200) {
      return false;
    }
    if (!query) return true;
    if (t.method.toLowerCase().includes(query)) return true;
    if (t.route.toLowerCase().includes(query)) return true;
    if (String(t.statusCode).includes(query)) return true;
    return t.anomalies.some(
      (a) =>
        a.type.toLowerCase().includes(query) ||
        a.title.toLowerCase().includes(query),
    );
  });

  const filteredLive = liveList.filter((l) => {
    if (feedFilter !== 'all') return false;
    if (!query) return true;
    return (
      l.method.toLowerCase().includes(query) ||
      l.route.toLowerCase().includes(query)
    );
  });

  const filterTabs: Array<{ id: FeedFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'anomalies', label: 'Issues', count: counts.anomalies },
    { id: 'errors', label: '5xx', count: counts.errors },
    { id: 'slow', label: 'Slow', count: counts.slow },
  ];

  return (
    <aside className="w-[308px] shrink-0 border-r border-line bg-charcoal flex flex-col min-h-0">
      <LatencySparklineStrip traces={traces} />

      {/* Search + Segmented Filter Strip */}
      <div className="p-3 border-b border-line space-y-2">
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            strokeWidth={1.5}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter route, status, anomaly..."
            className="w-full bg-obsidian border border-line rounded-lg pl-8 pr-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors"
          />
        </div>

        <div className="grid grid-cols-4 gap-1 bg-obsidian border border-line rounded-lg p-0.5">
          {filterTabs.map((tab) => {
            const active = feedFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFeedFilter(tab.id)}
                className={`flex items-center justify-center gap-1 py-1 px-1 rounded-md text-[10px] font-medium transition-colors ${
                  active
                    ? tab.id === 'anomalies' || tab.id === 'errors'
                      ? 'bg-crimson/20 text-red-200'
                      : 'bg-surface text-zinc-100 panel-rim'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <span>{tab.label}</span>
                {tab.count > 0 && (
                  <span className="font-mono text-[9px] opacity-75">{tab.count}</span>
                )}
              </button>
            );
          })}
        </div>

        {issueCount > 0 && (
          <button
            type="button"
            onClick={() => void handleCopyAllIssues()}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold transition-colors active:scale-[0.98]"
          >
            <span className="flex items-center gap-1.5">
              {copiedAll ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={2} />
                  <span>Copied All ({issueCount})</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Copy All Issues ({issueCount})</span>
                </>
              )}
            </span>
            <span className="font-mono text-[10px] text-zinc-600">AI</span>
          </button>
        )}
      </div>

      {/* Trace list */}
      <div className="flex-1 overflow-y-auto divide-y divide-line/60">
        {filteredLive.map((item) => {
          const isSelected = selectedTraceId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTrace(item.id)}
              className={`w-full text-left px-3 py-2.5 relative transition-colors hover:bg-surface/60 animate-feed-in ${
                isSelected ? 'bg-surface' : ''
              }`}
            >
              {isSelected && (
                <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-emerald-400" />
              )}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping-soft shrink-0" />
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded border ${
                      METHOD_BADGE[item.method] ?? METHOD_BADGE.TASK
                    }`}
                  >
                    {item.method}
                  </span>
                  <span className="font-mono text-xs text-zinc-100 truncate">
                    {item.route}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-emerald-400 shrink-0">
                  live
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-zinc-500">
                <span>{item.spans.length} spans</span>
                <span>{relativeTime(item.startedAt, now)}</span>
              </div>
            </button>
          );
        })}

        {filteredTraces.map((trace) => {
          const isSelected = selectedTraceId === trace.id;
          const tone = traceTone(trace);
          const barColor =
            tone === 'critical'
              ? 'bg-crimson'
              : tone === 'warning'
                ? 'bg-amber-500'
                : 'bg-emerald-400';
          const durColor =
            tone === 'critical'
              ? 'text-red-400'
              : tone === 'warning'
                ? 'text-amber-400'
                : 'text-emerald-400';
          const heatPct = Math.max(
            3,
            Math.min(100, Math.round((trace.durationMs / maxDurationMs) * 100)),
          );

          return (
            <button
              key={trace.id}
              type="button"
              onClick={() => selectTrace(trace.id)}
              className={`w-full text-left px-3 py-2.5 relative transition-colors hover:bg-surface/65 animate-feed-in ${
                isSelected ? 'bg-surface' : ''
              }`}
            >
              {isSelected && (
                <span
                  className={`absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r ${barColor}`}
                />
              )}

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded border shrink-0 ${
                      METHOD_BADGE[trace.method] ?? METHOD_BADGE.TASK
                    }`}
                  >
                    {trace.method}
                  </span>
                  <span className="font-mono text-xs text-zinc-100 truncate">
                    {trace.route}
                  </span>
                </div>
                <span className={`font-mono text-xs font-medium shrink-0 ${durColor}`}>
                  {formatMs(trace.durationMs)}
                </span>
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1 flex-wrap min-w-0">
                  <span
                    className={`font-mono text-[10px] ${
                      trace.statusCode >= 500
                        ? 'text-red-400'
                        : trace.statusCode >= 400
                          ? 'text-amber-400'
                          : 'text-zinc-500'
                    }`}
                  >
                    {trace.statusCode}
                  </span>
                  {trace.anomalies.slice(0, 2).map((a) => {
                    const aTone = anomalyTone(a);
                    return (
                      <span
                        key={a.id}
                        className={`font-mono text-[10px] px-1.5 py-px rounded border ${
                          aTone === 'critical'
                            ? 'text-red-300 bg-crimson/15 border-crimson/40'
                            : 'text-amber-300 bg-amber-500/10 border-amber-500/30'
                        }`}
                      >
                        {anomalyBadge(a, trace)}
                      </span>
                    );
                  })}
                  {trace.anomalies.length > 2 && (
                    <span className="font-mono text-[10px] text-zinc-500">
                      +{trace.anomalies.length - 2}
                    </span>
                  )}
                  {typeof trace.llmCostUsd === 'number' && trace.llmCostUsd > 0 && (
                    <span className="font-mono text-[9px] px-1 py-px rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
                      ${trace.llmCostUsd.toFixed(4)}
                    </span>
                  )}
                  {typeof trace.responseBytes === 'number' &&
                    trace.responseBytes >= 65536 && (
                      <span className="font-mono text-[9px] text-zinc-400">
                        {Math.round(trace.responseBytes / 1024)}KB
                      </span>
                    )}
                </div>

                <span className="text-zinc-500 text-[10px] shrink-0">
                  {relativeTime(trace.startedAt, now)}
                </span>
              </div>

              {/* Relative latency heat hairline */}
              <div
                className={`absolute bottom-0 left-0 h-[1.5px] opacity-35 ${barColor}`}
                style={{ width: `${heatPct}%` }}
              />
            </button>
          );
        })}

        {filteredLive.length === 0 && filteredTraces.length === 0 && (
          <div className="p-6 text-center space-y-3">
            <div className="w-9 h-9 rounded-xl bg-surface border border-line mx-auto flex items-center justify-center text-zinc-500">
              <Radio className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-medium text-zinc-300">
                {traces.length === 0 ? 'Listening for requests' : 'No matching traces'}
              </p>
              <p className="text-[11px] text-zinc-500 leading-relaxed">
                {traces.length === 0
                  ? hasDemo
                    ? 'Send traffic to your instrumented server or trigger a scenario below.'
                    : 'Send traffic to your Node.js server instrumented with Nerve.'
                  : 'Try switching filter tabs or clearing the search box.'}
              </p>
            </div>
            {traces.length === 0 && (
              <pre className="text-left font-mono text-[10px] text-zinc-400 bg-obsidian border border-line rounded-lg p-2.5 overflow-x-auto">
                {'app.use(nerve())\n// or: npx nerve-xray run -- node app.js'}
              </pre>
            )}
          </div>
        )}
      </div>

      {/* Footer with keyboard hints */}
      <div className="px-3 py-2 border-t border-line bg-obsidian/50 flex items-center justify-between text-[10px] text-zinc-500 font-mono">
        <span>j/k nav · Space pause</span>
        <span>{traces.length} / 300</span>
      </div>
    </aside>
  );
}
