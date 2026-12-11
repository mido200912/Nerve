import { useEffect, useState } from 'react';
import { Check, Copy, Pause, Play, Terminal } from 'lucide-react';

type TerminalTabId = 'top' | 'db-proxy' | 'compare';

interface TabSpec {
  id: TerminalTabId;
  cmd: string;
  label: string;
  summary: string;
}

const TABS: TabSpec[] = [
  {
    id: 'top',
    cmd: 'npx nerve-xray top --port 4319',
    label: 'Live top TUI',
    summary: 'ANSI terminal monitor polling event-loop lag, V8 heap, p95 routes, and live traces.',
  },
  {
    id: 'db-proxy',
    cmd: 'npx nerve-xray db-proxy --target 127.0.0.1:5432 --listen 6432',
    label: 'Wire DB proxy',
    summary: 'Zero-code TCP sniffer for PostgreSQL v3, Redis RESP (AUTH redacted), and MySQL.',
  },
  {
    id: 'compare',
    cmd: 'npx nerve-xray compare --base main --head HEAD --cmd "node server.js" --routes /api/orders,/api/checkout',
    label: 'Git ref diff',
    summary: 'Spawns isolated git worktrees to benchmark route latency, SQL counts, and regressions.',
  },
];

const DB_WIRE_STREAM = [
  { proto: 'PG', ms: '1.2ms', query: 'SELECT id, status, total FROM orders WHERE user_id = $1 LIMIT 20', warn: false },
  { proto: 'REDIS', ms: '0.4ms', query: 'AUTH [REDACTED]', warn: false },
  { proto: 'REDIS', ms: '0.6ms', query: 'HGETALL session:usr_8412a', warn: false },
  { proto: 'PG', ms: '44.8ms', query: 'SELECT * FROM order_items WHERE order_id = 1041', warn: true },
  { proto: 'PG', ms: '46.1ms', query: 'SELECT * FROM order_items WHERE order_id = 1042', warn: true },
  { proto: 'PG', ms: '41.9ms', query: 'SELECT * FROM order_items WHERE order_id = 1043', warn: true },
  { proto: 'PG', ms: '189.4ms', query: "SELECT * FROM products WHERE title LIKE '%cable%' ORDER BY created_at DESC", warn: true },
  { proto: 'MYSQL', ms: '2.1ms', query: 'SELECT id, email FROM users WHERE id = 42 LIMIT 1', warn: false },
];

export function TerminalWorkbenchSection() {
  const [activeTab, setActiveTab] = useState<TerminalTabId>('top');
  const [paused, setPaused] = useState(false);
  const [tick, setTick] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => {
      setTick((t) => (t + 1) % 1000);
    }, 1150);
    return () => window.clearInterval(id);
  }, [paused]);

  const tabMeta = TABS.find((t) => t.id === activeTab) ?? TABS[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(tabMeta.cmd);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  const liveLag = (1.4 + Math.sin(tick * 0.9) * 0.6 + (tick % 7 === 0 ? 11.2 : 0)).toFixed(1);
  const liveHeap = (42.8 + (tick % 5) * 0.7).toFixed(1);
  const ordersP95 = (418 + Math.sin(tick * 0.7) * 24).toFixed(1);
  const visibleWireCount = 4 + ((tick % 5) + 1);
  const wireSlice = DB_WIRE_STREAM.slice(0, Math.min(DB_WIRE_STREAM.length, visibleWireCount));

  return (
    <section
      id="terminal"
      className="border-y border-hairline bg-stage/65 py-16 sm:py-20"
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-10">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-[660px]">
            <h2 className="font-display text-3xl font-semibold tracking-tightest text-ink sm:text-5xl">
              Built for terminals, wire proxies, and CI diffs.
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
              {tabMeta.summary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 rounded-full bg-elevated p-1 font-mono text-xs ring-1 ring-hairline">
            {TABS.map((tab) => {
              const active = tab.id === activeTab;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-full px-3.5 py-1.5 transition-colors active:scale-[0.97] ${
                    active
                      ? 'bg-void text-ink ring-1 ring-hairline-strong'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Full-width Monochrome Terminal Window */}
        <div className="mt-8 overflow-hidden rounded-xl border border-hairline-strong bg-[#070709] text-[#EAEAE6] shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#0D0D11] px-4 py-2.5 font-mono text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <Terminal className="h-3.5 w-3.5 shrink-0 text-[#8E8E9E]" strokeWidth={1.5} />
              <span className="truncate text-[#F4F4F0]">
                <span className="mr-2 text-[#D91E36]">$</span>
                {tabMeta.cmd}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {(activeTab === 'top' || activeTab === 'db-proxy') && (
                <button
                  type="button"
                  onClick={() => setPaused((p) => !p)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-[#B8B8C4] transition-colors hover:text-white"
                >
                  {paused ? (
                    <>
                      <Play className="h-3 w-3" strokeWidth={1.5} />
                      <span>Resume</span>
                    </>
                  ) : (
                    <>
                      <Pause className="h-3 w-3" strokeWidth={1.5} />
                      <span>Pause</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-[#B8B8C4] transition-colors hover:text-white"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-[#10B981]" strokeWidth={1.75} />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" strokeWidth={1.5} />
                    <span>Copy command</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto p-5 font-mono text-xs leading-relaxed tabular-nums">
            {activeTab === 'top' && (
              <div className="min-w-[680px] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-3">
                  <div>
                    <span className="font-semibold text-white">NERVE TOP</span>
                    <span className="ml-3 text-[#7E7E8C]">http://127.0.0.1:4319</span>
                  </div>
                  <div className="flex items-center gap-5 text-[11px]">
                    <span>
                      Event-loop lag:{' '}
                      <span className={Number(liveLag) > 10 ? 'text-[#F59E0B]' : 'text-[#10B981]'}>
                        {liveLag}ms
                      </span>
                    </span>
                    <span>
                      V8 heap: <span className="text-white">{liveHeap} MB</span>
                    </span>
                    <span>
                      Buffered: <span className="text-white">148 / 300</span>
                    </span>
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-[11px] text-[#7E7E8C]">Slowest routes</div>
                  <table className="w-full text-left text-[11.5px]">
                    <thead>
                      <tr className="border-b border-white/10 text-[#7E7E8C]">
                        <th className="py-1.5 pr-4 font-normal">Route</th>
                        <th className="py-1.5 px-3 text-right font-normal">Calls</th>
                        <th className="py-1.5 px-3 text-right font-normal">Avg</th>
                        <th className="py-1.5 px-3 text-right font-normal">p95</th>
                        <th className="py-1.5 px-3 text-right font-normal">Err%</th>
                        <th className="py-1.5 pl-3 font-normal">Anomalies</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      <tr>
                        <td className="py-1.5 pr-4 text-white">POST /api/chat</td>
                        <td className="py-1.5 px-3 text-right text-[#B8B8C4]">18</td>
                        <td className="py-1.5 px-3 text-right text-[#B8B8C4]">1940.0ms</td>
                        <td className="py-1.5 px-3 text-right text-[#D91E36]">2840.0ms</td>
                        <td className="py-1.5 px-3 text-right text-[#7E7E8C]">0.0%</td>
                        <td className="py-1.5 pl-3 text-[#D91E36]">LLM_STORM, EXPENSIVE_LLM</td>
                      </tr>
                      <tr>
                        <td className="py-1.5 pr-4 text-white">GET /api/orders</td>
                        <td className="py-1.5 px-3 text-right text-[#B8B8C4]">64</td>
                        <td className="py-1.5 px-3 text-right text-[#B8B8C4]">312.4ms</td>
                        <td className="py-1.5 px-3 text-right text-[#D91E36]">{ordersP95}ms</td>
                        <td className="py-1.5 px-3 text-right text-[#7E7E8C]">0.0%</td>
                        <td className="py-1.5 pl-3 text-[#D91E36]">N_PLUS_ONE, OVERFETCH_PAYLOAD</td>
                      </tr>
                      <tr>
                        <td className="py-1.5 pr-4 text-white">GET /api/checkout</td>
                        <td className="py-1.5 px-3 text-right text-[#B8B8C4]">42</td>
                        <td className="py-1.5 px-3 text-right text-[#B8B8C4]">390.2ms</td>
                        <td className="py-1.5 px-3 text-right text-[#F59E0B]">542.0ms</td>
                        <td className="py-1.5 px-3 text-right text-[#7E7E8C]">0.0%</td>
                        <td className="py-1.5 pl-3 text-[#F59E0B]">WATERFALL</td>
                      </tr>
                      <tr>
                        <td className="py-1.5 pr-4 text-white">GET /api/health</td>
                        <td className="py-1.5 px-3 text-right text-[#B8B8C4]">24</td>
                        <td className="py-1.5 px-3 text-right text-[#B8B8C4]">2.8ms</td>
                        <td className="py-1.5 px-3 text-right text-[#10B981]">4.1ms</td>
                        <td className="py-1.5 px-3 text-right text-[#7E7E8C]">0.0%</td>
                        <td className="py-1.5 pl-3 text-[#10B981]">clean</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'db-proxy' && (
              <div className="min-w-[680px] space-y-2">
                <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2 text-[11px] text-[#7E7E8C]">
                  <span>NERVE db-wire-proxy v2.2.0 listening on 127.0.0.1:6432 -&gt; 127.0.0.1:5432</span>
                  <span className="text-[#10B981]">secrets redacted in-flight</span>
                </div>
                {wireSlice.map((entry, idx) => (
                  <div key={`${entry.query}-${idx}`} className="flex items-baseline gap-4">
                    <span className="w-12 shrink-0 text-[#7E7E8C]">[{entry.proto}]</span>
                    <span
                      className={`w-16 shrink-0 text-right ${
                        entry.warn ? 'text-[#F59E0B]' : 'text-[#10B981]'
                      }`}
                    >
                      {entry.ms}
                    </span>
                    <span className={entry.warn ? 'text-white' : 'text-[#B8B8C4]'}>
                      {entry.query}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {activeTab === 'compare' && (
              <div className="min-w-[680px] space-y-3">
                <div className="border-b border-white/10 pb-2 text-[11px] text-[#B8B8C4]">
                  Comparing worktrees <span className="text-white">main</span> -&gt;{' '}
                  <span className="text-[#10B981]">HEAD (fix/batch-orders)</span>
                </div>
                <table className="w-full text-left text-[11.5px]">
                  <thead>
                    <tr className="border-b border-white/10 text-[#7E7E8C]">
                      <th className="py-1.5 pr-4 font-normal">Route</th>
                      <th className="py-1.5 px-3 text-right font-normal">Before Avg</th>
                      <th className="py-1.5 px-3 text-right font-normal">After Avg</th>
                      <th className="py-1.5 px-3 text-right font-normal">Delta</th>
                      <th className="py-1.5 px-3 text-right font-normal">DB Queries</th>
                      <th className="py-1.5 pl-3 text-right font-normal">Anomalies</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    <tr>
                      <td className="py-1.5 pr-4 text-white">GET /api/orders</td>
                      <td className="py-1.5 px-3 text-right text-[#B8B8C4]">428.4ms</td>
                      <td className="py-1.5 px-3 text-right text-white">24.1ms</td>
                      <td className="py-1.5 px-3 text-right text-[#10B981]">-94.4%</td>
                      <td className="py-1.5 px-3 text-right text-[#10B981]">13 -&gt; 2</td>
                      <td className="py-1.5 pl-3 text-right text-[#10B981]">1 -&gt; 0</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-4 text-white">GET /api/checkout</td>
                      <td className="py-1.5 px-3 text-right text-[#B8B8C4]">542.0ms</td>
                      <td className="py-1.5 px-3 text-right text-white">156.2ms</td>
                      <td className="py-1.5 px-3 text-right text-[#10B981]">-71.2%</td>
                      <td className="py-1.5 px-3 text-right text-[#B8B8C4]">2 -&gt; 2</td>
                      <td className="py-1.5 pl-3 text-right text-[#10B981]">1 -&gt; 0</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-4 text-white">POST /api/search</td>
                      <td className="py-1.5 px-3 text-right text-[#B8B8C4]">41.0ms</td>
                      <td className="py-1.5 px-3 text-right text-white">68.5ms</td>
                      <td className="py-1.5 px-3 text-right text-[#D91E36]">+67.1% regression</td>
                      <td className="py-1.5 px-3 text-right text-[#D91E36]">1 -&gt; 3</td>
                      <td className="py-1.5 pl-3 text-right text-[#D91E36]">0 -&gt; 1</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
