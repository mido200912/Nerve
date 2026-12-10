import { useState } from 'react';
import { AlertTriangle, ArrowRight, Check, Copy } from 'lucide-react';
import type { Trace } from '@nerve-xray/shared';
import { useTraceStore } from '../store/useTraceStore';
import { buildBulkAiFixPrompt } from '../utils/aiPromptGen';
import { copyToClipboard } from '../utils/clipboard';
import { formatMs } from '../utils/format';
import { anomalyTone } from '../utils/tone';

export function AnomalyBanner({ trace }: { trace: Trace | null }) {
  const setSelection = useTraceStore((s) => s.setSelection);
  const projectRoot = useTraceStore((s) => s.projectRoot);
  const [copied, setCopied] = useState(false);

  if (!trace || trace.anomalies.length === 0) {
    return null;
  }

  const sorted = [...trace.anomalies].sort((a, b) => {
    const at = anomalyTone(a) === 'critical' ? 0 : 1;
    const bt = anomalyTone(b) === 'critical' ? 0 : 1;
    return at - bt;
  });

  const top = sorted[0]!;
  const tone = anomalyTone(top);
  const more = sorted.length - 1;

  const handleCopyTraceIssues = async () => {
    const prompt = buildBulkAiFixPrompt([trace], {
      projectRoot,
      scopeLabel: `${trace.method} ${trace.route}`,
    });
    const ok = await copyToClipboard(prompt);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <div
      className={`shrink-0 border-b px-4 py-2 panel-rim flex items-center justify-between gap-3 ${
        tone === 'critical'
          ? 'bg-crimson/10 border-crimson/40'
          : 'bg-amber-500/10 border-amber-500/35'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <AlertTriangle
          className={`w-4 h-4 shrink-0 ${
            tone === 'critical' ? 'text-red-400' : 'text-amber-400'
          }`}
          strokeWidth={1.5}
        />
        <span className="text-xs font-medium text-zinc-100 truncate">
          {top.title}
        </span>
        {top.estimatedSavingsMs > 0 && (
          <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-obsidian/70 border border-line text-emerald-400 shrink-0">
            save -{formatMs(top.estimatedSavingsMs)}
          </span>
        )}
        {more > 0 && (
          <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-zinc-900 border border-line text-zinc-300 shrink-0">
            +{more} more
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {trace.anomalies.length >= 2 && (
          <button
            type="button"
            onClick={() => void handleCopyTraceIssues()}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold transition-colors duration-150 active:scale-[0.97]"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={2} />
                <span>Copied All ({trace.anomalies.length})</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Copy All ({trace.anomalies.length})</span>
              </>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => setSelection({ type: 'anomaly', id: top.id })}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium shrink-0 transition-colors duration-150 active:scale-[0.97] ${
            tone === 'critical'
              ? 'bg-crimson/20 border-crimson/50 text-red-100 hover:bg-crimson/30'
              : 'bg-amber-500/15 border-amber-500/40 text-amber-100 hover:bg-amber-500/25'
          }`}
        >
          <span>Inspect</span>
          <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}
