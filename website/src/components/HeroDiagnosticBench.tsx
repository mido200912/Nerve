import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Activity,
  Check,
  Copy,
  Database,
  Globe,
  Play,
  RotateCcw,
  Terminal,
  Wrench,
} from 'lucide-react';
import { HERO_SCENARIOS, type ScenarioId } from '../data/heroScenarios';
import { CodeBlock } from './CodeBlock';

type BenchPhase = 'idle' | 'firing_fault' | 'faulted' | 'fixing_mcp' | 'verified';
type McpStep = 0 | 1 | 2 | 3;

const SPRING = { type: 'spring' as const, stiffness: 380, damping: 32 };

export function HeroDiagnosticBench() {
  const [scenarioId, setScenarioId] = useState<ScenarioId>('n_plus_one');
  const [phase, setPhase] = useState<BenchPhase>('idle');
  const [mcpStep, setMcpStep] = useState<McpStep>(0);
  const [displayMs, setDisplayMs] = useState<number>(0);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const timersRef = useRef<number[]>([]);
  const rafRef = useRef<number>(0);
  const hasAutoPlayedRef = useRef(false);

  const scenario = HERO_SCENARIOS[scenarioId];

  const clearScheduled = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    if (rafRef.current !== 0) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
  }, []);

  const animateLatency = useCallback((from: number, to: number, durationMs: number) => {
    if (rafRef.current !== 0) {
      window.cancelAnimationFrame(rafRef.current);
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      // ease-out cubic
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayMs(Number((from + (to - from) * eased).toFixed(1)));
      if (t < 1) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        rafRef.current = 0;
      }
    };
    rafRef.current = window.requestAnimationFrame(tick);
  }, []);

  const fireFaultTrace = useCallback(
    (targetScenarioId: ScenarioId = scenarioId) => {
      clearScheduled();
      const target = HERO_SCENARIOS[targetScenarioId];
      setMcpStep(0);
      setPhase('firing_fault');
      setDisplayMs(0);
      animateLatency(0, target.faultLatencyMs, 780);

      const t1 = window.setTimeout(() => {
        setPhase('faulted');
      }, 800);
      timersRef.current.push(t1);
    },
    [animateLatency, clearScheduled, scenarioId],
  );

  const runMcpFix = useCallback(() => {
    if (phase !== 'faulted') return;
    clearScheduled();
    setPhase('fixing_mcp');
    setMcpStep(1);

    const t1 = window.setTimeout(() => {
      setMcpStep(2);
    }, 620);

    const t2 = window.setTimeout(() => {
      setMcpStep(3);
      animateLatency(scenario.faultLatencyMs, scenario.verifiedLatencyMs, 640);
    }, 1580);

    const t3 = window.setTimeout(() => {
      setPhase('verified');
    }, 2250);

    timersRef.current.push(t1, t2, t3);
  }, [animateLatency, clearScheduled, phase, scenario]);

  const resetBench = useCallback(
    (nextId?: ScenarioId) => {
      clearScheduled();
      if (nextId) setScenarioId(nextId);
      setPhase('idle');
      setMcpStep(0);
      setDisplayMs(0);
    },
    [clearScheduled],
  );

  // Auto-play Step 1 gently once 800ms after mount
  useEffect(() => {
    if (hasAutoPlayedRef.current) return;
    hasAutoPlayedRef.current = true;
    const t = window.setTimeout(() => {
      fireFaultTrace('n_plus_one');
    }, 800);
    timersRef.current.push(t);
    return () => clearScheduled();
  }, [clearScheduled, fireFaultTrace]);

  const handleCopyDemoCmd = async () => {
    try {
      await navigator.clipboard.writeText('npx nerve-xray demo');
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const isFaultState = phase === 'firing_fault' || phase === 'faulted';
  const isVerifiedState = phase === 'verified';

  const statusTone = isVerifiedState
    ? 'text-emerald border-emerald/45 bg-emerald/10'
    : isFaultState
      ? 'text-crimson border-crimson/55 bg-crimson/10'
      : phase === 'fixing_mcp'
        ? 'text-amber border-amber/45 bg-amber/10'
        : 'text-ink-muted border-hairline bg-tray';

  const statusText =
    phase === 'idle'
      ? 'STANDBY'
      : phase === 'firing_fault'
        ? 'TRACING'
        : phase === 'faulted'
          ? scenario.anomalySeverity
          : phase === 'fixing_mcp'
            ? 'MCP AGENT'
            : 'VERIFIED';

  const edgeStroke = isVerifiedState
    ? '#10B981'
    : isFaultState
      ? '#C41E3A'
      : phase === 'fixing_mcp'
        ? '#F59E0B'
        : '#32323C';

  return (
    <div className="mx-auto max-w-[1320px] px-4 pb-16 pt-10 sm:px-6 lg:px-10 lg:pb-24 lg:pt-16">
      <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-10">
        {/* Left Editorial Anchor */}
        <div className="lg:col-span-5 lg:pt-3">
          <div className="inline-flex items-center gap-2 border border-hairline bg-surface px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider text-ink-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald" />
            <span>Runtime X-Ray · Node.js &amp; TypeScript</span>
          </div>

          <h1 className="mt-5 font-display text-4xl font-semibold leading-[1.03] tracking-tightest text-ink sm:text-5xl xl:text-[56px]">
            Watch your backend{' '}
            <span className="font-serif text-[1.08em] font-normal italic text-ink">
              fire.
            </span>{' '}
            Fix it before it ships.
          </h1>

          <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-ink-muted sm:text-base">
            Live runtime X-ray built on Node.js <code className="font-mono text-xs text-ink">AsyncLocalStorage</code>.
            Catch N+1 query storms, async waterfalls, and event-loop stalls automatically —
            then hand the offending line to your AI agent via MCP and replay-verify the fix.
          </p>

          {/* Primary Quick-Start Command CTA */}
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleCopyDemoCmd}
              className="group inline-flex items-center gap-3 border border-ink/25 bg-surface px-4 py-2.5 font-mono text-xs text-ink transition-all duration-150 hover:border-ink/60 hover:bg-tray active:scale-[0.97]"
            >
              <span className="text-emerald">$</span>
              <span>npx nerve-xray demo</span>
              <span className="border-l border-hairline pl-2.5 text-ink-muted group-hover:text-ink">
                {copiedCmd ? (
                  <Check className="h-3.5 w-3.5 text-emerald" strokeWidth={1.5} />
                ) : (
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                )}
              </span>
            </button>

            <a
              href="#mcp"
              className="inline-flex items-center gap-2 border border-hairline bg-transparent px-4 py-2.5 font-mono text-xs text-ink-muted transition-all duration-150 hover:border-ink-muted hover:text-ink active:scale-[0.97]"
            >
              <span>Inspect MCP Hub</span>
            </a>
          </div>

          {/* Factual Telemetry Strip */}
          <dl className="mt-8 grid grid-cols-3 border border-hairline bg-surface/60 font-mono">
            <div className="border-r border-hairline px-3 py-2.5">
              <dt className="text-[10px] uppercase tracking-wider text-ink-subtle">Runtime Deps</dt>
              <dd className="mt-0.5 text-xs text-ink tabular-nums">1 (ws only)</dd>
            </div>
            <div className="border-r border-hairline px-3 py-2.5">
              <dt className="text-[10px] uppercase tracking-wider text-ink-subtle">Attach Mode</dt>
              <dd className="mt-0.5 text-xs text-ink tabular-nums">0-line CLI</dd>
            </div>
            <div className="px-3 py-2.5">
              <dt className="text-[10px] uppercase tracking-wider text-ink-subtle">Local Port</dt>
              <dd className="mt-0.5 text-xs text-emerald tabular-nums">:4319 /mcp</dd>
            </div>
          </dl>
        </div>

        {/* Right Centerpiece: Playable Nerve Diagnostic Bench */}
        <div className="relative lg:col-span-7">
          <div className="relative border border-hairline bg-surface">
            {/* Blueprint crosshairs */}
            <span className="pointer-events-none absolute -left-[5px] -top-[9px] font-mono text-xs text-ink-subtle">
              +
            </span>
            <span className="pointer-events-none absolute -right-[5px] -top-[9px] font-mono text-xs text-ink-subtle">
              +
            </span>
            <span className="pointer-events-none absolute -bottom-[8px] -left-[5px] font-mono text-xs text-ink-subtle">
              +
            </span>
            <span className="pointer-events-none absolute -bottom-[8px] -right-[5px] font-mono text-xs text-ink-subtle">
              +
            </span>

            {/* Instrument Top Bezel */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-[#0B0B0E] px-3.5 py-2.5">
              <div className="flex items-center gap-2 font-mono text-[11px]">
                <Activity className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.5} />
                <span className="text-ink">DIAGNOSTIC BENCH</span>
                <span className="text-ink-subtle">·</span>
                <span className="text-ink-muted">127.0.0.1:4319</span>
              </div>

              {/* Scenario Switcher Tabs */}
              <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Diagnostic scenario">
                {(Object.keys(HERO_SCENARIOS) as ScenarioId[]).map((id) => {
                  const item = HERO_SCENARIOS[id];
                  const active = id === scenarioId;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => resetBench(id)}
                      className={`border px-2 py-1 font-mono text-[10px] transition-colors duration-150 active:scale-[0.97] ${
                        active
                          ? 'border-ink/40 bg-tray text-ink'
                          : 'border-hairline bg-transparent text-ink-muted hover:text-ink'
                      }`}
                    >
                      {item.tabLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bench Control & Telemetry Readout Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fireFaultTrace(scenarioId)}
                  disabled={phase === 'firing_fault' || phase === 'fixing_mcp'}
                  className="inline-flex items-center gap-1.5 border border-ink/35 bg-tray px-3 py-1.5 font-mono text-xs text-ink transition-all duration-150 hover:border-ink hover:bg-[#1E1E24] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Play className="h-3 w-3" strokeWidth={1.5} />
                  <span>
                    Fire {scenario.method} {scenario.route}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={runMcpFix}
                  disabled={phase !== 'faulted'}
                  className={`inline-flex items-center gap-1.5 border px-3 py-1.5 font-mono text-xs transition-all duration-150 active:scale-[0.97] ${
                    phase === 'faulted'
                      ? 'border-emerald/60 bg-emerald/15 text-emerald hover:bg-emerald/25'
                      : 'border-hairline bg-surface text-ink-subtle opacity-55 cursor-not-allowed'
                  }`}
                >
                  <Wrench className="h-3 w-3" strokeWidth={1.5} />
                  <span>Fix via MCP Agent</span>
                </button>

                <button
                  type="button"
                  onClick={() => resetBench()}
                  aria-label="Reset diagnostic bench"
                  className="inline-flex items-center gap-1 border border-hairline px-2.5 py-1.5 font-mono text-[11px] text-ink-muted transition-all duration-150 hover:border-ink-muted hover:text-ink active:scale-[0.97]"
                >
                  <RotateCcw className="h-3 w-3" strokeWidth={1.5} />
                  <span>Reset</span>
                </button>
              </div>

              {/* Numeric Latency + State LED */}
              <div className="flex items-center gap-2.5">
                <span className={`border px-2 py-0.5 font-mono text-[10px] tracking-wider ${statusTone}`}>
                  {statusText}
                </span>
                <div className="text-right font-mono tabular-nums">
                  <span
                    className={`text-lg font-semibold ${
                      isVerifiedState
                        ? 'text-emerald'
                        : isFaultState
                          ? 'text-crimson'
                          : phase === 'fixing_mcp'
                            ? 'text-amber'
                            : 'text-ink'
                    }`}
                  >
                    {displayMs.toFixed(1)}
                  </span>
                  <span className="ml-1 text-[11px] text-ink-muted">ms</span>
                </div>
              </div>
            </div>

            {/* Live Signal Circuit Diagram */}
            <div className="relative border-b border-hairline bg-[#09090C] px-4 py-5">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-4">
                {scenario.nodes.map((node, index) => {
                  const Icon =
                    node.kind === 'http'
                      ? Globe
                      : node.kind === 'handler'
                        ? Terminal
                        : Database;

                  const nodeBorder =
                    index === 2 && isFaultState
                      ? 'border-crimson/70 bg-crimson/[0.06]'
                      : isVerifiedState
                        ? 'border-emerald/55 bg-emerald/[0.05]'
                        : phase === 'fixing_mcp' && index === 1
                          ? 'border-amber/60 bg-amber/[0.06]'
                          : 'border-hairline bg-surface';

                  return (
                    <motion.div
                      key={`${scenario.id}-${node.id}`}
                      layout
                      transition={SPRING}
                      className={`relative border p-3 transition-colors duration-200 ${nodeBorder}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-ink">
                          <Icon className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.5} />
                          {node.label}
                        </span>
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isVerifiedState
                              ? 'bg-emerald'
                              : isFaultState && index >= 1
                                ? 'bg-crimson'
                                : phase === 'fixing_mcp'
                                  ? 'bg-amber'
                                  : 'bg-ink-subtle'
                          }`}
                        />
                      </div>
                      <p className="mt-1 truncate font-mono text-[10px] text-ink-muted">
                        {node.sublabel}
                      </p>

                      {/* Signal Trace Line below card on desktop */}
                      {index < 2 && (
                        <div className="pointer-events-none hidden md:block">
                          <svg
                            viewBox="0 0 24 12"
                            className="absolute -right-[17px] top-1/2 z-10 h-3 w-4 -translate-y-1/2"
                            aria-hidden="true"
                          >
                            <line
                              x1="0"
                              y1="6"
                              x2="24"
                              y2="6"
                              stroke={edgeStroke}
                              strokeWidth="1.5"
                            />
                            {(phase === 'firing_fault' || phase === 'verified') && (
                              <motion.circle
                                r="2.2"
                                cy="6"
                                fill={isVerifiedState ? '#10B981' : '#C41E3A'}
                                initial={{ cx: 2 }}
                                animate={{ cx: 22 }}
                                transition={{
                                  duration: 0.45,
                                  repeat: phase === 'firing_fault' ? Infinity : 1,
                                  ease: 'linear',
                                }}
                              />
                            )}
                          </svg>
                        </div>
                      )}
                    </motion.div>
                  );
                })}
              </div>

              {/* Io / Execution Detail Caption */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                <span className="text-ink-muted">
                  {isVerifiedState
                    ? scenario.verifiedIoLabel
                    : isFaultState
                      ? scenario.faultIoLabel
                      : `Target span: ${scenario.sourceFile}`}
                </span>
                <span className="text-ink-subtle tabular-nums">
                  {isVerifiedState ? scenario.verifiedMetricLabel : scenario.faultMetricLabel}
                </span>
              </div>
            </div>

            {/* Diagnostic Status Banner / Verified Replay Diff / MCP Console */}
            <div className="p-4">
              <AnimatePresence mode="wait">
                {phase === 'idle' && (
                  <motion.div
                    key="idle-banner"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={SPRING}
                    className="flex items-center justify-between border border-hairline bg-[#0B0B0E] px-3 py-2.5 font-mono text-xs text-ink-muted"
                  >
                    <span>Ready to capture live AsyncLocalStorage trace for {scenario.route}.</span>
                    <span className="hidden text-ink-subtle sm:inline">Click Fire to trace</span>
                  </motion.div>
                )}

                {isFaultState && (
                  <motion.div
                    key="fault-banner"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={SPRING}
                    className="flex flex-wrap items-center justify-between gap-2 border border-crimson/55 bg-crimson/10 px-3 py-2.5 font-mono text-xs"
                  >
                    <div className="flex items-center gap-2 text-ink">
                      <span className="h-2 w-2 rounded-full bg-crimson" />
                      <span>{scenario.anomalyHeadline}</span>
                    </div>
                    <span className="text-[11px] text-crimson tabular-nums">
                      {scenario.sourceFile}
                    </span>
                  </motion.div>
                )}

                {(phase === 'fixing_mcp' || phase === 'verified') && (
                  <motion.div
                    key="mcp-console"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={SPRING}
                    className="space-y-3"
                  >
                    {phase === 'verified' && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border border-emerald/55 bg-emerald/10 px-3 py-2.5 font-mono text-xs text-emerald tabular-nums">
                        <span className="font-medium">
                          {scenario.faultLatencyMs.toFixed(1)}ms {'->'}{' '}
                          {scenario.verifiedLatencyMs.toFixed(1)}ms ({scenario.deltaPercent} faster)
                        </span>
                        <span className="text-ink">
                          {scenario.faultMetricLabel} {'->'} {scenario.verifiedMetricLabel} · 0 Anomalies
                        </span>
                      </div>
                    )}

                    {/* Compact Live MCP Agent Console */}
                    <div className="border border-hairline bg-[#08080A]">
                      <div className="flex items-center justify-between border-b border-hairline bg-[#0D0D11] px-3 py-1.5 font-mono text-[10px] text-ink-muted">
                        <span>MCP AGENT CONSOLE · POST /mcp (JSON-RPC 2.0)</span>
                        <span className={phase === 'verified' ? 'text-emerald' : 'text-amber'}>
                          {phase === 'verified' ? '3/3 TOOLS COMPLETE' : `STEP ${mcpStep}/3 RUNNING`}
                        </span>
                      </div>

                      <div className="space-y-2 p-3 font-mono text-[11px]">
                        <div className="flex items-center justify-between text-ink-muted">
                          <span>
                            1. <span className="text-ink">nerve_get_latest_anomalies</span>()
                          </span>
                          <span className="text-emerald tabular-nums">
                            {scenario.anomalyCode} · {scenario.savingsBadge}
                          </span>
                        </div>

                        {mcpStep >= 2 && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-ink-muted">
                              <span>
                                2. <span className="text-ink">nerve_read_span_source</span>(
                                {scenario.spanId}) {'->'} patch applied
                              </span>
                              <span className="text-ink-subtle">{scenario.sourceFile}</span>
                            </div>
                            <CodeBlock
                              code={scenario.mcpCalls.diffSnippet}
                              lang="diff"
                              copyable={false}
                              compact
                            />
                          </div>
                        )}

                        {mcpStep >= 3 && (
                          <div className="flex items-center justify-between pt-1 text-ink-muted">
                            <span>
                              3. <span className="text-ink">nerve_replay_and_verify</span>(
                              {scenario.traceId})
                            </span>
                            <span className="text-emerald tabular-nums">
                              TraceDiff: resolved [{scenario.anomalyCode}]
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
