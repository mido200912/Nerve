import { useState } from 'react';
import { Check, CheckCircle2, Copy, Cpu, Loader2, Sparkles, Terminal, X } from 'lucide-react';
import { useTraceStore } from '../store/useTraceStore';

type ClientTab = 'antigravity' | 'opencode' | 'claude' | 'gemini' | 'cursor';

const TABS: Array<{ id: ClientTab; label: string }> = [
  { id: 'antigravity', label: 'Google Antigravity' },
  { id: 'opencode', label: 'OpenCode' },
  { id: 'claude', label: 'Claude Code' },
  { id: 'gemini', label: 'Gemini CLI' },
  { id: 'cursor', label: 'Cursor & Windsurf' },
];

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below.
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

function CopyBlock({
  label,
  code,
}: {
  label: string;
  code: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyText(code);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
          {label}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-line text-[11px] font-medium text-zinc-200 transition-all duration-150 active:scale-[0.97]"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-400" strokeWidth={2} />
              <span className="text-emerald-300">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" strokeWidth={1.5} />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="font-mono text-[11px] leading-relaxed bg-obsidian border border-line rounded-xl p-3.5 text-zinc-200 overflow-x-auto whitespace-pre">
        {code}
      </pre>
    </div>
  );
}

export function ConnectAIModal() {
  const open = useTraceStore((s) => s.connectModalOpen);
  const setOpen = useTraceStore((s) => s.setConnectModalOpen);
  const [tab, setTab] = useState<ClientTab>('antigravity');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    endpoint?: string;
    tools?: string[];
    error?: string;
  } | null>(null);

  if (!open) return null;

  const port =
    typeof window !== 'undefined' && window.location.port && window.location.port !== '5173'
      ? window.location.port
      : '4319';

  const antigravityJson = JSON.stringify(
    {
      mcpServers: {
        nerve: {
          command: 'npx',
          args: ['-y', 'nerve-xray', 'mcp', '--port', port],
        },
      },
    },
    null,
    2,
  );

  const opencodeJson = JSON.stringify(
    {
      mcp: {
        nerve: {
          type: 'local',
          command: ['npx', '-y', 'nerve-xray', 'mcp', '--port', port],
        },
      },
    },
    null,
    2,
  );

  const claudeCmd = `claude mcp add nerve -- npx -y nerve-xray mcp --port ${port}`;
  const claudeJson = antigravityJson;
  const geminiJson = antigravityJson;
  const cursorJson = antigravityJson;

  const handleTestMcp = async () => {
    setTesting(true);
    try {
      const res = await fetch('/mcp/info');
      const data = (await res.json()) as {
        ok?: boolean;
        httpEndpoint?: string;
        tools?: string[];
      };
      if (res.ok && data.ok) {
        setTestResult({
          ok: true,
          endpoint: data.httpEndpoint,
          tools: data.tools ?? [],
        });
      } else {
        setTestResult({ ok: false, error: `HTTP ${res.status}` });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        error: err instanceof Error ? err.message : 'Request failed',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-charcoal/95 backdrop-blur-xl border border-line shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Sparkles className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                Connect AI Agents via MCP
              </h2>
              <p className="text-[11px] text-zinc-400">
                Let your coding agent inspect traces, read offending lines, and replay to verify fixes autonomously.
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close MCP modal"
            onClick={() => setOpen(false)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 transition-colors"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Client Tabs */}
        <div className="px-5 pt-3 border-b border-line flex items-center gap-1 overflow-x-auto bg-obsidian/40">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-2 text-xs font-medium border-b-2 whitespace-nowrap transition-colors ${
                tab === t.id
                  ? 'border-emerald-400 text-zinc-50'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {tab === 'antigravity' && (
            <>
              <CopyBlock
                label="Antigravity MCP Configuration (mcp_config.json)"
                code={antigravityJson}
              />
              <div className="rounded-xl bg-obsidian/70 border border-line p-3 text-xs text-zinc-300 flex items-start gap-2.5">
                <Terminal className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                <div>
                  After adding Nerve to MCP Servers, ask Antigravity:{' '}
                  <code className="font-mono text-zinc-100 bg-zinc-900 px-1.5 py-0.5 rounded">
                    &quot;Check Nerve anomalies, fix them, and replay to verify&quot;
                  </code>
                </div>
              </div>
            </>
          )}

          {tab === 'opencode' && (
            <>
              <CopyBlock label="opencode.json" code={opencodeJson} />
              <CopyBlock
                label="CLI Usage Snippet"
                code={`opencode run "Use Nerve MCP to inspect latest anomalies, fix the root cause, and call nerve_replay_and_verify"`}
              />
            </>
          )}

          {tab === 'claude' && (
            <>
              <CopyBlock label="One-Line CLI Registration" code={claudeCmd} />
              <CopyBlock label="Or .mcp.json / settings.json" code={claudeJson} />
            </>
          )}

          {tab === 'gemini' && (
            <>
              <CopyBlock label="~/.gemini/settings.json" code={geminiJson} />
              <CopyBlock
                label="CLI Usage"
                code={`gemini "Inspect Nerve MCP anomalies, apply the fix, and verify with nerve_replay_and_verify"`}
              />
            </>
          )}

          {tab === 'cursor' && (
            <>
              <CopyBlock
                label=".cursor/mcp.json (or Windsurf mcp_config.json)"
                code={cursorJson}
              />
              <p className="text-xs text-zinc-400">
                Also supports HTTP JSON-RPC directly at{' '}
                <code className="font-mono text-zinc-200">
                  http://127.0.0.1:{port}/mcp
                </code>
                .
              </p>
            </>
          )}

          {/* Live MCP Test Row */}
          <div className="pt-2 border-t border-line flex items-center justify-between gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => void handleTestMcp()}
              disabled={testing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-line text-xs font-medium text-zinc-100 transition-all duration-150 active:scale-[0.97]"
            >
              {testing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-400" strokeWidth={1.5} />
              ) : (
                <Cpu className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.5} />
              )}
              <span>Test MCP Endpoint</span>
            </button>

            {testResult && testResult.ok && (
              <div className="flex items-center gap-2 text-xs text-emerald-300 font-mono">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.75} />
                <span>
                  Verified ({testResult.tools?.length ?? 5} tools active on{' '}
                  {testResult.endpoint})
                </span>
              </div>
            )}

            {testResult && !testResult.ok && (
              <div className="text-xs text-red-300 font-mono">
                MCP check failed: {testResult.error}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
