import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  ExternalLink,
  Gauge,
  Loader2,
  RotateCcw,
  Terminal,
  X,
} from 'lucide-react';
import type {
  Anomaly,
  SourceLocation,
  Span,
  SqlExplainResult,
  SupportedAIAgent,
  Trace,
} from '@nerve-xray/shared';
import { useTraceStore } from '../store/useTraceStore';
import {
  AI_AGENTS,
  buildAiCliCommand,
  buildAiFixPrompt,
  buildBulkAiFixPrompt,
} from '../utils/aiPromptGen';
import { copyToClipboard } from '../utils/clipboard';
import { formatMs } from '../utils/format';
import { tokenizeSql, type SqlTokenType } from '../utils/highlightSql';
import {
  EDITORS,
  openInEditorRemote,
  type EditorId,
} from '../utils/ideLink';
import { anomalyBadge, anomalyTone, spanTone } from '../utils/tone';
import { KindIcon } from './KindIcon';

const SQL_TOKEN_CLASS: Record<SqlTokenType, string> = {
  kw: 'text-sky-300 font-semibold',
  str: 'text-amber-300',
  num: 'text-emerald-300',
  param: 'text-red-300 font-semibold',
  punct: 'text-zinc-400',
  ident: 'text-zinc-100',
};

function SqlExplainSection({ sql }: { sql: string }) {
  const [loading, setLoading] = useState(false);
  const [explain, setExplain] = useState<SqlExplainResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<string | null>(null);

  const runExplain = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql }),
      });
      const data = (await res.json()) as SqlExplainResult & { error?: string };
      if (!res.ok || data.error) {
        setError(data.error ?? `Explain failed (HTTP ${res.status})`);
      } else {
        setExplain(data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Explain request failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
          SQL Query
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void runExplain()}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-line bg-zinc-900 hover:bg-zinc-800 text-[10px] font-mono text-zinc-200 transition-colors"
        >
          {loading ? (
            <Loader2 className="w-3 h-3 animate-spin" strokeWidth={1.5} />
          ) : (
            <Gauge className="w-3 h-3 text-amber-400" strokeWidth={1.5} />
          )}
          <span>Explain SQL</span>
        </button>
      </div>
      <SqlPreview sql={sql} />
      {error && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] font-mono text-amber-200">
          {error}
        </div>
      )}
      {explain && (
        <div className="rounded-lg border border-line bg-charcoal p-2.5 space-y-2 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-zinc-300">{explain.planSummary}</span>
            <span
              className={`font-mono text-[10px] uppercase px-1.5 py-0.5 rounded border shrink-0 ${
                explain.fullTableScan
                  ? 'bg-crimson/15 text-red-300 border-crimson/40'
                  : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
              }`}
            >
              {explain.fullTableScan ? 'Full Scan' : 'Indexed'}
            </span>
          </div>
          {explain.notes.length > 0 && (
            <ul className="space-y-0.5 text-zinc-400 list-disc pl-4">
              {explain.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
          {explain.suggestedIndexes.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-400">
                Suggested Index DDL
              </div>
              {explain.suggestedIndexes.map((ddl) => (
                <div
                  key={ddl}
                  className="flex items-center justify-between gap-2 rounded bg-obsidian border border-line px-2 py-1.5 font-mono text-[10px] text-emerald-300"
                >
                  <span className="break-all">{ddl}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      if (await copyToClipboard(ddl)) {
                        setCopiedIdx(ddl);
                        window.setTimeout(() => setCopiedIdx(null), 1500);
                      }
                    }}
                    className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 shrink-0"
                    title="Copy index DDL"
                  >
                    {copiedIdx === ddl ? (
                      <Check className="w-3 h-3 text-emerald-400" strokeWidth={2} />
                    ) : (
                      <Copy className="w-3 h-3" strokeWidth={1.5} />
                    )}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SqlPreview({ sql }: { sql: string }) {
  const tokens = tokenizeSql(sql);
  return (
    <pre className="font-mono text-xs leading-relaxed bg-obsidian border border-line rounded-lg p-3 overflow-x-auto whitespace-pre-wrap break-all">
      {tokens.map((tok, i) => (
        <span key={i} className={SQL_TOKEN_CLASS[tok.type]}>
          {tok.text}
        </span>
      ))}
    </pre>
  );
}

function OpenInEditorButton({ source }: { source: SourceLocation }) {
  const editor = useTraceStore((s) => s.editor);
  const customEditorCommand = useTraceStore((s) => s.customEditorCommand);
  const setEditor = useTraceStore((s) => s.setEditor);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const label = EDITORS.find((e) => e.id === editor)?.label ?? 'VS Code';

  const openEditor = async () => {
    const res = await openInEditorRemote({
      ide: editor,
      filePath: source.filePath,
      line: source.line,
      column: source.column,
      customCommand: customEditorCommand,
    });
    if (res.ok) {
      setStatusToast(`Opened in ${label}`);
    } else if (res.error) {
      setStatusToast(res.error);
    } else {
      setStatusToast('Opening via protocol...');
    }
    window.setTimeout(() => setStatusToast(null), 2200);
  };

  return (
    <div className="space-y-1.5">
      <div className="inline-flex items-stretch rounded-lg border border-line bg-zinc-900 overflow-hidden">
        <button
          type="button"
          onClick={() => void openEditor()}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-800 transition-colors active:scale-[0.98]"
        >
          <ExternalLink className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.5} />
          <span>Open in {label}</span>
        </button>
        <select
          aria-label="Choose editor"
          value={editor}
          onChange={(e) => setEditor(e.target.value as EditorId)}
          className="bg-zinc-950 border-l border-line px-1.5 py-1 text-[11px] text-zinc-400 focus:outline-none hover:text-zinc-200"
        >
          {EDITORS.map((ed) => (
            <option key={ed.id} value={ed.id}>
              {ed.label}
            </option>
          ))}
        </select>
      </div>
      {statusToast && (
        <div className="font-mono text-[10px] text-emerald-300">{statusToast}</div>
      )}
    </div>
  );
}

function AnomalyDiagnosticCard({
  trace,
  anomaly,
  onSelectSpan,
}: {
  trace: Trace;
  anomaly: Anomaly;
  onSelectSpan: (spanId: string) => void;
}) {
  const projectRoot = useTraceStore((s) => s.projectRoot);
  const aiAgent = useTraceStore((s) => s.aiAgent);
  const setAiAgent = useTraceStore((s) => s.setAiAgent);
  const replayTrace = useTraceStore((s) => s.replayTrace);
  const replayingTraceId = useTraceStore((s) => s.replayingTraceId);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);

  const tone = anomalyTone(anomaly);
  const source =
    anomaly.source ??
    anomaly.affectedSpanIds
      .map((id) => trace.spans.find((s) => s.id === id)?.source)
      .find((s): s is SourceLocation => Boolean(s));

  const selectedAgentMeta = AI_AGENTS.find((a) => a.id === aiAgent) ?? AI_AGENTS[0]!;
  const cliCommand = buildAiCliCommand(aiAgent, trace, anomaly);

  const handleCopyPrompt = async () => {
    const prompt = buildAiFixPrompt(trace, anomaly, {
      projectRoot,
      agent: aiAgent,
    });
    const ok = await copyToClipboard(prompt);
    if (ok) {
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1600);
    }
  };

  const handleCopyCli = async () => {
    if (!cliCommand) return;
    const ok = await copyToClipboard(cliCommand);
    if (ok) {
      setCopiedCli(true);
      window.setTimeout(() => setCopiedCli(false), 1600);
    }
  };

  return (
    <div
      className={`rounded-xl border p-3.5 space-y-3 ${
        tone === 'critical'
          ? 'bg-crimson/10 border-crimson/45'
          : 'bg-amber-500/10 border-amber-500/40'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle
            className={`w-4 h-4 shrink-0 ${
              tone === 'critical' ? 'text-red-400' : 'text-amber-400'
            }`}
            strokeWidth={1.5}
          />
          <span
            className={`font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border ${
              tone === 'critical'
                ? 'bg-crimson/20 text-red-200 border-crimson/50'
                : 'bg-amber-500/15 text-amber-200 border-amber-500/40'
            }`}
          >
            {anomaly.severity} · {anomalyBadge(anomaly, trace)}
          </span>
        </div>
        {anomaly.estimatedSavingsMs > 0 && (
          <div className="font-mono text-xs font-semibold text-emerald-400 shrink-0">
            Estimated Savings: -{formatMs(anomaly.estimatedSavingsMs)}
          </div>
        )}
      </div>

      <div className="space-y-1">
        <h4 className="text-xs font-semibold text-zinc-100">{anomaly.title}</h4>
        <p className="text-xs text-zinc-300 leading-relaxed">{anomaly.description}</p>
      </div>

      <div className="bg-obsidian/80 border border-line rounded-lg p-2.5 space-y-1">
        <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
          Suggested Fix
        </div>
        <p className="text-xs text-zinc-200 leading-relaxed">{anomaly.suggestedFix}</p>
      </div>

      {anomaly.affectedSpanIds.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
            Affected Spans ({anomaly.affectedSpanIds.length})
          </div>
          <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
            {anomaly.affectedSpanIds.map((sid) => {
              const sp = trace.spans.find((s) => s.id === sid);
              if (!sp) return null;
              return (
                <button
                  key={sid}
                  type="button"
                  onClick={() => onSelectSpan(sid)}
                  className="w-full text-left flex items-center justify-between gap-2 px-2 py-1 rounded bg-obsidian/70 hover:bg-zinc-900 border border-line/70 text-[11px] font-mono transition-colors"
                >
                  <span className="truncate text-zinc-200">{sp.name}</span>
                  <span className="text-zinc-400 shrink-0">{formatMs(sp.durationMs)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Editor + Replay row */}
      <div className="flex items-start justify-between flex-wrap gap-2 pt-1">
        {source && <OpenInEditorButton source={source} />}

        {trace.replayable && (
          <button
            type="button"
            disabled={Boolean(replayingTraceId)}
            onClick={() => void replayTrace(trace.id)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-xs font-medium text-emerald-200 transition-all duration-150 active:scale-[0.97] disabled:opacity-60"
          >
            {replayingTraceId === trace.id ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
            ) : (
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
            )}
            <span>Replay &amp; Compare</span>
          </button>
        )}
      </div>

      {/* Send to AI Split Action */}
      <div className="rounded-lg border border-line bg-obsidian/75 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Send to AI
          </span>
          <select
            aria-label="Target AI agent"
            value={aiAgent}
            onChange={(e) => setAiAgent(e.target.value as SupportedAIAgent)}
            className="bg-zinc-900 border border-line rounded-md px-2 py-0.5 text-[11px] text-zinc-200 focus:outline-none"
          >
            {AI_AGENTS.map((ag) => (
              <option key={ag.id} value={ag.id}>
                {ag.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleCopyPrompt()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold transition-all duration-150 active:scale-[0.97]"
          >
            {copiedPrompt ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={2} />
                <span>Copied AI Fix Prompt</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Copy Prompt</span>
              </>
            )}
          </button>

          {selectedAgentMeta.isCli && cliCommand && (
            <button
              type="button"
              onClick={() => void handleCopyCli()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-line text-xs font-medium text-zinc-100 transition-all duration-150 active:scale-[0.97]"
            >
              {copiedCli ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" strokeWidth={2} />
                  <span>Copied CLI Command</span>
                </>
              ) : (
                <>
                  <Terminal className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.5} />
                  <span>Copy CLI Command</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function SourceBlock({ source }: { source: SourceLocation }) {
  return (
    <div className="rounded-xl border border-line bg-charcoal/80 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-400 min-w-0">
          <Code2 className="w-3.5 h-3.5 text-zinc-500 shrink-0" strokeWidth={1.5} />
          <span className="truncate text-zinc-200">
            {source.displayPath}:{source.line}:{source.column}
          </span>
        </div>
        {source.functionName && (
          <span className="font-mono text-[10px] text-zinc-500 shrink-0">
            {source.functionName}()
          </span>
        )}
      </div>
      <OpenInEditorButton source={source} />
    </div>
  );
}

export function InspectorDrawer({ trace }: { trace: Trace | null }) {
  const selection = useTraceStore((s) => s.selection);
  const setSelection = useTraceStore((s) => s.setSelection);
  const projectRoot = useTraceStore((s) => s.projectRoot);
  const replayTrace = useTraceStore((s) => s.replayTrace);
  const replayingTraceId = useTraceStore((s) => s.replayingTraceId);
  const runStressReplay = useTraceStore((s) => s.runStressReplay);
  const stressRunningTraceId = useTraceStore((s) => s.stressRunningTraceId);
  const stressResult = useTraceStore((s) => s.stressResult);
  const stressError = useTraceStore((s) => s.stressError);
  const [copiedAllTrace, setCopiedAllTrace] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [metaTab, setMetaTab] = useState<'overview' | 'anomalies' | 'headers'>('overview');

  const isOpen = Boolean(trace && selection);

  if (!isOpen || !trace || !selection) {
    return null;
  }

  const selectSpan = (id: string) => setSelection({ type: 'span', id });
  const totalMs = Math.max(trace.durationMs, 0.1);

  const renderSpanDetail = (span: Span) => {
    const tone = spanTone(span, trace.anomalies);
    const relatedAnomalies = trace.anomalies.filter((a) =>
      a.affectedSpanIds.includes(span.id),
    );
    const sql =
      typeof span.attributes['db.statement'] === 'string'
        ? span.attributes['db.statement']
        : null;
    const httpUrl =
      typeof span.attributes['http.url'] === 'string'
        ? span.attributes['http.url']
        : null;
    const httpMethod =
      typeof span.attributes['http.method'] === 'string'
        ? span.attributes['http.method']
        : null;

    const attrEntries = Object.entries(span.attributes);

    return (
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-zinc-900 border border-line flex items-center justify-center text-zinc-200 shrink-0 mt-0.5">
              <KindIcon kind={span.kind} className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-mono text-xs font-semibold text-zinc-100 break-all">
                {span.name}
              </h3>
              <div className="mt-1 flex items-center gap-2">
                <span className="font-mono text-[10px] uppercase text-zinc-500">
                  {span.kind}
                </span>
                <span
                  className={`font-mono text-[10px] uppercase px-1.5 py-0.5 rounded border ${
                    tone === 'critical'
                      ? 'bg-crimson/15 text-red-300 border-crimson/40'
                      : tone === 'warning'
                        ? 'bg-amber-500/10 text-amber-300 border-amber-500/40'
                        : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  }`}
                >
                  {span.status}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-lg bg-charcoal border border-line p-2.5">
            <div className="text-[10px] text-zinc-500 uppercase font-mono">Start</div>
            <div className="font-mono text-xs text-zinc-100 mt-0.5">
              +{formatMs(span.startTime)}
            </div>
          </div>
          <div className="rounded-lg bg-charcoal border border-line p-2.5">
            <div className="text-[10px] text-zinc-500 uppercase font-mono">Duration</div>
            <div className="font-mono text-xs text-zinc-100 mt-0.5">
              {formatMs(span.durationMs)}
            </div>
          </div>
          <div className="rounded-lg bg-charcoal border border-line p-2.5">
            <div className="text-[10px] text-zinc-500 uppercase font-mono">Share</div>
            <div className="font-mono text-xs text-zinc-100 mt-0.5">
              {Math.min(100, Math.round((span.durationMs / totalMs) * 100))}%
            </div>
          </div>
        </div>

        {span.source && <SourceBlock source={span.source} />}

        {sql && <SqlExplainSection key={sql} sql={sql} />}

        {httpUrl && (
          <div className="space-y-1.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
              Outgoing Request
            </div>
            <div className="font-mono text-xs bg-obsidian border border-line rounded-lg p-2.5 break-all text-zinc-200">
              <span className="text-emerald-400 font-semibold mr-2">
                {httpMethod ?? 'GET'}
              </span>
              {httpUrl}
            </div>
          </div>
        )}

        {span.error && (
          <div className="space-y-1.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-red-400">
              Error Stack
            </div>
            <div className="rounded-lg border border-crimson/50 bg-crimson/10 p-3 space-y-2">
              <div className="font-mono text-xs font-semibold text-red-200">
                {span.error.name}: {span.error.message}
              </div>
              <pre className="font-mono text-[10px] leading-relaxed overflow-x-auto whitespace-pre-wrap break-all">
                {span.error.stack.split(/\r?\n/).map((line, idx) => {
                  const isUser =
                    line.includes('at ') &&
                    !line.includes('node_modules') &&
                    !line.includes('node:internal');
                  return (
                    <div
                      key={idx}
                      className={isUser ? 'text-zinc-100 font-medium' : 'text-zinc-500'}
                    >
                      {line}
                    </div>
                  );
                })}
              </pre>
            </div>
          </div>
        )}

        {attrEntries.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
              Attributes
            </div>
            <div className="rounded-lg border border-line bg-charcoal divide-y divide-line/60">
              {attrEntries.map(([k, v]) => (
                <div
                  key={k}
                  className="px-2.5 py-1.5 flex items-start justify-between gap-3 text-[11px] font-mono"
                >
                  <span className="text-zinc-500 shrink-0">{k}</span>
                  <span className="text-zinc-200 text-right break-all">
                    {v === null ? 'null' : String(v)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {relatedAnomalies.map((a) => (
          <AnomalyDiagnosticCard
            key={a.id}
            trace={trace}
            anomaly={a}
            onSelectSpan={selectSpan}
          />
        ))}
      </div>
    );
  };

  const renderContent = () => {
    if (selection.type === 'span') {
      const span = trace.spans.find((s) => s.id === selection.id);
      if (!span) {
        return <p className="text-xs text-zinc-500">Span not found in trace.</p>;
      }
      return renderSpanDetail(span);
    }

    if (selection.type === 'group') {
      const anomaly = trace.anomalies.find((a) => a.id === selection.anomalyId);
      const members = selection.spanIds
        .map((id) => trace.spans.find((s) => s.id === id))
        .filter((s): s is Span => Boolean(s));

      return (
        <div className="space-y-4">
          {anomaly && (
            <AnomalyDiagnosticCard
              trace={trace}
              anomaly={anomaly}
              onSelectSpan={selectSpan}
            />
          )}
          <div className="space-y-1.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
              Grouped Queries ({members.length})
            </div>
            <div className="space-y-1.5">
              {members.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => selectSpan(m.id)}
                  className="w-full text-left p-2.5 rounded-lg bg-charcoal hover:bg-zinc-900 border border-line flex items-center justify-between gap-2 transition-colors"
                >
                  <span className="font-mono text-[11px] text-zinc-200 truncate">
                    {String(m.attributes['db.statement'] ?? m.name)}
                  </span>
                  <span className="font-mono text-[11px] text-red-300 shrink-0">
                    {formatMs(m.durationMs)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      );
    }

    if (selection.type === 'anomaly') {
      const anomaly = trace.anomalies.find((a) => a.id === selection.id);
      if (!anomaly) {
        return <p className="text-xs text-zinc-500">Anomaly not found.</p>;
      }
      return (
        <AnomalyDiagnosticCard
          trace={trace}
          anomaly={anomaly}
          onSelectSpan={selectSpan}
        />
      );
    }

    const headerEntries = Object.entries(trace.metadata.headers);
    const queryEntries = Object.entries(trace.metadata.query);
    const curlTarget = (() => {
      const host = trace.metadata.headers['host'] || '127.0.0.1:4319';
      const qs =
        queryEntries.length > 0
          ? `?${queryEntries
              .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
              .join('&')}`
          : '';
      return `curl -i -X ${trace.method} "http://${host}${trace.route}${qs}"`;
    })();

    return (
      <div className="space-y-4">
        <div className="rounded-xl bg-charcoal border border-line panel-rim p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold text-zinc-100 truncate">
              {trace.method} {trace.route}
            </span>
            <span className="font-mono text-xs text-zinc-300 shrink-0">
              HTTP {trace.statusCode}
            </span>
          </div>
          <div className="text-xs text-zinc-400 font-mono">
            {formatMs(trace.durationMs)} · {trace.spans.length} spans
            {trace.runtime &&
              ` · ${trace.runtime.eventLoopMaxLagMs.toFixed(1)}ms lag · ${trace.runtime.heapDeltaMb >= 0 ? '+' : ''}${trace.runtime.heapDeltaMb} MB`}
            {typeof trace.responseBytes === 'number' &&
              trace.responseBytes > 0 &&
              ` · ${(trace.responseBytes / 1024).toFixed(1)} KB`}
            {typeof trace.llmTokens === 'number' &&
              trace.llmTokens > 0 &&
              ` · ${trace.llmTokens} tok${typeof trace.llmCostUsd === 'number' ? ` ($${trace.llmCostUsd.toFixed(4)})` : ''}`}
          </div>
          <div className="flex items-center flex-wrap gap-2">
            {trace.replayable && (
              <>
                <button
                  type="button"
                  disabled={Boolean(replayingTraceId) || Boolean(stressRunningTraceId)}
                  onClick={() => void replayTrace(trace.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-xs font-medium text-emerald-200 transition-colors duration-150 active:scale-[0.97]"
                >
                  {replayingTraceId === trace.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                  )}
                  <span>Replay &amp; Compare</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(replayingTraceId) || Boolean(stressRunningTraceId)}
                  onClick={() => void runStressReplay(trace.id, 25)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-medium text-amber-200 transition-colors duration-150 active:scale-[0.97]"
                >
                  {stressRunningTraceId === trace.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <Gauge className="w-3.5 h-3.5" strokeWidth={1.5} />
                  )}
                  <span>Stress &times;25</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={async () => {
                if (await copyToClipboard(curlTarget)) {
                  setCopiedCurl(true);
                  window.setTimeout(() => setCopiedCurl(false), 1600);
                }
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-obsidian hover:bg-surface border border-line text-xs font-mono text-zinc-300 transition-colors active:scale-[0.97]"
            >
              {copiedCurl ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" strokeWidth={2} />
              ) : (
                <Terminal className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
              )}
              <span>{copiedCurl ? 'Copied cURL' : 'Copy cURL'}</span>
            </button>

            {trace.anomalies.length >= 2 && (
              <button
                type="button"
                onClick={async () => {
                  const prompt = buildBulkAiFixPrompt([trace], {
                    projectRoot,
                    scopeLabel: `${trace.method} ${trace.route}`,
                  });
                  const ok = await copyToClipboard(prompt);
                  if (ok) {
                    setCopiedAllTrace(true);
                    window.setTimeout(() => setCopiedAllTrace(false), 1600);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold transition-colors duration-150 active:scale-[0.97]"
              >
                {copiedAllTrace ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={2} />
                    <span>Copied All ({trace.anomalies.length})</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Copy All {trace.anomalies.length} Issues Prompt</span>
                  </>
                )}
              </button>
            )}
          </div>

          {stressError && (
            <div className="rounded-lg border border-crimson/40 bg-crimson/10 px-2.5 py-1.5 text-[11px] font-mono text-red-200">
              {stressError}
            </div>
          )}

          {stressResult && stressResult.baselineTraceId === trace.id && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-1.5 font-mono text-[11px]">
              <div className="flex items-center justify-between text-amber-200 font-semibold">
                <span>
                  Stress &times;{stressResult.concurrency} ({stressResult.successCount}/
                  {stressResult.totalRequests} ok)
                </span>
                <span>{stressResult.throughputRps.toFixed(1)} req/s</span>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-zinc-300 text-[10px]">
                <span>p50: {formatMs(stressResult.p50Ms)}</span>
                <span>p95: {formatMs(stressResult.p95Ms)}</span>
                <span>p99: {formatMs(stressResult.p99Ms)}</span>
                <span>max: {formatMs(stressResult.maxMs)}</span>
              </div>
              {stressResult.breakingPointConcurrency !== undefined && (
                <div className="text-[10px] text-red-300">
                  Breaking point detected at concurrency {stressResult.breakingPointConcurrency}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Segmented tabs inside Trace Metadata */}
        <div className="grid grid-cols-3 gap-1 bg-obsidian border border-line rounded-lg p-0.5 text-[11px] font-medium">
          <button
            type="button"
            onClick={() => setMetaTab('overview')}
            className={`py-1 rounded-md transition-colors ${
              metaTab === 'overview'
                ? 'bg-surface text-zinc-100 panel-rim'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            Overview
          </button>
          <button
            type="button"
            onClick={() => setMetaTab('anomalies')}
            className={`py-1 rounded-md transition-colors ${
              metaTab === 'anomalies'
                ? 'bg-surface text-zinc-100 panel-rim'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            Issues ({trace.anomalies.length})
          </button>
          <button
            type="button"
            onClick={() => setMetaTab('headers')}
            className={`py-1 rounded-md transition-colors ${
              metaTab === 'headers'
                ? 'bg-surface text-zinc-100 panel-rim'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            Headers ({headerEntries.length + queryEntries.length})
          </button>
        </div>

        {metaTab === 'overview' && (
          <div className="space-y-3">
            <div className="rounded-lg border border-line bg-charcoal divide-y divide-line/60 text-[11px] font-mono">
              <div className="px-2.5 py-1.5 flex justify-between gap-2">
                <span className="text-zinc-500">Trace ID</span>
                <span className="text-zinc-200 truncate">{trace.id}</span>
              </div>
              {trace.traceparent && (
                <div className="px-2.5 py-1.5 flex justify-between gap-2">
                  <span className="text-zinc-500">traceparent</span>
                  <span className="text-zinc-200 truncate">{trace.traceparent}</span>
                </div>
              )}
              {trace.parentTraceId && (
                <div className="px-2.5 py-1.5 flex justify-between gap-2">
                  <span className="text-zinc-500">Parent Trace</span>
                  <span className="text-zinc-200 truncate">{trace.parentTraceId}</span>
                </div>
              )}
            </div>
            {trace.anomalies.slice(0, 2).map((a) => (
              <AnomalyDiagnosticCard
                key={a.id}
                trace={trace}
                anomaly={a}
                onSelectSpan={selectSpan}
              />
            ))}
          </div>
        )}

        {metaTab === 'anomalies' && (
          <div className="space-y-3">
            {trace.anomalies.length === 0 ? (
              <p className="text-xs text-emerald-400 font-mono py-4 text-center">
                Zero anomalies detected on this request.
              </p>
            ) : (
              trace.anomalies.map((a) => (
                <AnomalyDiagnosticCard
                  key={a.id}
                  trace={trace}
                  anomaly={a}
                  onSelectSpan={selectSpan}
                />
              ))
            )}
          </div>
        )}

        {metaTab === 'headers' && (
          <div className="space-y-3">
            {headerEntries.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                  Request Headers (Redacted)
                </div>
                <div className="rounded-lg border border-line bg-charcoal divide-y divide-line/60">
                  {headerEntries.map(([k, v]) => (
                    <div
                      key={k}
                      className="px-2.5 py-1.5 flex items-start justify-between gap-3 text-[11px] font-mono"
                    >
                      <span className="text-zinc-500 shrink-0">{k}</span>
                      <span className="text-zinc-200 text-right break-all">{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {queryEntries.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                  Query Parameters
                </div>
                <div className="rounded-lg border border-line bg-charcoal divide-y divide-line/60">
                  {queryEntries.map(([k, v]) => (
                    <div
                      key={k}
                      className="px-2.5 py-1.5 flex items-start justify-between gap-3 text-[11px] font-mono"
                    >
                      <span className="text-zinc-500 shrink-0">{k}</span>
                      <span className="text-zinc-200 text-right break-all">{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="absolute top-0 right-0 bottom-0 z-30 w-[430px] max-w-full glass-hud border-l border-line flex flex-col animate-drawer-in">
      <div className="h-11 shrink-0 px-4 border-b border-line flex items-center justify-between">
        <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">
          {selection.type === 'span'
            ? 'Span Inspector'
            : selection.type === 'group'
              ? 'N+1 Storm Inspector'
              : selection.type === 'anomaly'
                ? 'Anomaly Diagnosis'
                : 'Trace Metadata'}
        </span>
        <button
          type="button"
          aria-label="Close inspector"
          onClick={() => setSelection(null)}
          className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 transition-colors"
        >
          <X className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4">{renderContent()}</div>
    </aside>
  );
}
