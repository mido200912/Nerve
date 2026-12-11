import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Command, Copy, Gauge, Play, RotateCcw, Zap } from 'lucide-react';
import { HERO_SCENARIOS, type ScenarioId } from '../data/heroScenarios';
import { CodeBlock } from './CodeBlock';
import { HeroFiberCanvas, type CanvasBenchPhase } from './HeroFiberCanvas';

const SPRING = { type: 'spring' as const, stiffness: 380, damping: 32 };

export interface ExternalTrigger {
  scenarioId: ScenarioId;
  nonce: number;
}

interface HeroStageProps {
  externalTrigger?: ExternalTrigger | null;
  onOpenPalette: () => void;
}

const STREAM_ORDER: ScenarioId[] = [
  'n_plus_one',
  'waterfall',
  'llm_storm',
  'event_loop',
  'unhandled_error',
];

export function HeroStage({ externalTrigger, onOpenPalette }: HeroStageProps) {
  const [scenarioId, setScenarioId] = useState<ScenarioId>('n_plus_one');
  const [phase, setPhase] = useState<CanvasBenchPhase>('idle');
  const [sweepProgress, setSweepProgress] = useState(0);
  const [mcpStep, setMcpStep] = useState<0 | 1 | 2 | 3>(0);
  const [stressOpen, setStressOpen] = useState(false);
  const [displayMs, setDisplayMs] = useState(0);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const timersRef = useRef<number[]>([]);
  const rafNumberRef = useRef<number>(0);
  const sweepRafRef = useRef<number>(0);
  const autoFiredRef = useRef(false);

  const scenario = HERO_SCENARIOS[scenarioId];

  const clearAllAnimations = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
    if (rafNumberRef.current !== 0) {
      window.cancelAnimationFrame(rafNumberRef.current);
      rafNumberRef.current = 0;
    }
    if (sweepRafRef.current !== 0) {
      window.cancelAnimationFrame(sweepRafRef.current);
      sweepRafRef.current = 0;
    }
  }, []);

  const animateLatency = useCallback((from: number, to: number, duration: number) => {
    if (rafNumberRef.current !== 0) window.cancelAnimationFrame(rafNumberRef.current);
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplayMs(Number((from + (to - from) * eased).toFixed(1)));
      if (p < 1) {
        rafNumberRef.current = window.requestAnimationFrame(tick);
      } else {
        rafNumberRef.current = 0;
      }
    };
    rafNumberRef.current = window.requestAnimationFrame(tick);
  }, []);

  const animateLaserSweep = useCallback((duration: number) => {
    if (sweepRafRef.current !== 0) window.cancelAnimationFrame(sweepRafRef.current);
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 2.2);
      setSweepProgress(eased);
      if (p < 1) {
        sweepRafRef.current = window.requestAnimationFrame(tick);
      } else {
        sweepRafRef.current = 0;
      }
    };
    sweepRafRef.current = window.requestAnimationFrame(tick);
  }, []);

  const fireRequest = useCallback(
    (targetId: ScenarioId = scenarioId) => {
      clearAllAnimations();
      setScenarioId(targetId);
      const target = HERO_SCENARIOS[targetId];
      setMcpStep(0);
      setStressOpen(false);
      setSweepProgress(0);
      setPhase('firing');
      animateLatency(0, target.faultLatencyMs, 760);

      const t = window.setTimeout(() => {
        setPhase('faulted');
      }, 780);
      timersRef.current.push(t);
    },
    [animateLatency, clearAllAnimations, scenarioId],
  );

  const fixViaMcp = useCallback(() => {
    if (phase !== 'faulted') return;
    clearAllAnimations();
    setPhase('fixing');
    setMcpStep(1);
    setSweepProgress(0);

    const t1 = window.setTimeout(() => {
      setMcpStep(2);
    }, 500);

    const t2 = window.setTimeout(() => {
      setMcpStep(3);
      animateLaserSweep(920);
      animateLatency(scenario.faultLatencyMs, scenario.verifiedLatencyMs, 880);
    }, 1080);

    const t3 = window.setTimeout(() => {
      setPhase('verified');
    }, 2060);

    timersRef.current.push(t1, t2, t3);
  }, [animateLaserSweep, animateLatency, clearAllAnimations, phase, scenario]);

  const resetStage = useCallback(
    (nextId?: ScenarioId) => {
      clearAllAnimations();
      if (nextId) setScenarioId(nextId);
      setPhase('idle');
      setMcpStep(0);
      setSweepProgress(0);
      setDisplayMs(0);
    },
    [clearAllAnimations],
  );

  useEffect(() => {
    if (autoFiredRef.current) return;
    autoFiredRef.current = true;
    const t = window.setTimeout(() => {
      fireRequest('n_plus_one');
    }, 550);
    timersRef.current.push(t);
    return () => clearAllAnimations();
  }, [clearAllAnimations, fireRequest]);

  // Triggered from Cmd+K palette
  useEffect(() => {
    if (!externalTrigger) return;
    fireRequest(externalTrigger.scenarioId);
  }, [externalTrigger, fireRequest]);

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText('npx nerve-xray run -- npm run dev');
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  const isFaultGlow = phase === 'firing' || phase === 'faulted';
  const readoutTone =
    phase === 'verified'
      ? 'text-emerald'
      : isFaultGlow
        ? scenario.faultTone === 'amber'
          ? 'text-amber'
          : 'text-crimson'
        : phase === 'fixing'
          ? 'text-emerald'
          : 'text-ink';

  return (
    <div className="mx-auto max-w-[1280px] px-4 pb-20 pt-10 sm:px-6 sm:pt-14 lg:px-10 lg:pb-24 lg:pt-16">
      {/* Left-aligned Engineering Hero */}
      <div className="grid grid-cols-1 items-end gap-8 border-b border-hairline pb-10 lg:grid-cols-12 lg:gap-10">
        <div className="lg:col-span-8">
          <h1
            className="font-display font-semibold leading-[0.98] tracking-tightest text-ink"
            style={{ fontSize: 'clamp(2.65rem, 5.6vw, 4.9rem)' }}
          >
            Your backend{' '}
            <span className="whitespace-nowrap">
              has a{' '}
              <span className="font-serif font-normal italic text-crimson">pulse.</span>
            </span>
            <span className="block text-ink-muted">
              Most tools only show the autopsy.
            </span>
          </h1>
        </div>

        <div className="space-y-4 lg:col-span-4 lg:pb-1">
          <p className="text-[15px] leading-relaxed text-ink-muted">
            Zero-code runtime tracing for Node.js, plus OTLP and HTTP proxy support for
            Python, Go, Rust, and Java. Inspect on port 4319 and verify fixes via MCP.
          </p>

          <button
            type="button"
            onClick={handleCopyCommand}
            className="specular-rim group flex w-full items-center justify-between gap-3 rounded-xl bg-stage px-4 py-3 text-left font-mono text-xs text-ink transition-colors hover:bg-elevated active:scale-[0.98]"
          >
            <span className="truncate">
              <span className="mr-2 text-crimson">$</span>
              npx nerve-xray run -- npm run dev
            </span>
            <span className="shrink-0 text-ink-muted group-hover:text-ink">
              {copiedCmd ? (
                <Check className="h-3.5 w-3.5 text-emerald" strokeWidth={1.5} />
              ) : (
                <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
              )}
            </span>
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-ink-subtle">
            <span>Single dep (ws), no Docker, port 4319</span>
            <button
              type="button"
              onClick={onOpenPalette}
              className="inline-flex items-center gap-1 text-ink-muted transition-colors hover:text-ink"
            >
              <Command className="h-3 w-3" strokeWidth={1.5} />
              <span>K Actions</span>
            </button>
          </div>
        </div>
      </div>

      {/* Split Live Pulse Stage: Left Request Stream + Right Fiber Canvas & Stack Frame */}
      <div className="mt-8 specular-rim overflow-hidden rounded-2xl bg-stage">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left Rail: Selectable Live HTTP Request Stream */}
          <div className="border-b border-hairline lg:col-span-4 lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between border-b border-hairline px-5 py-3 text-xs">
              <span className="font-medium text-ink">Incoming requests</span>
              <span className="font-mono text-[11px] text-ink-subtle tabular-nums">:4319/ws</span>
            </div>

            <div className="divide-y divide-hairline">
              {STREAM_ORDER.map((id) => {
                const item = HERO_SCENARIOS[id];
                const isSelected = id === scenarioId;
                const isResolved = isSelected && phase === 'verified';
                const status = isResolved ? item.verifiedStatusCode : item.faultStatusCode;
                const latency = isResolved ? item.verifiedLatencyMs : item.faultLatencyMs;
                const statusTone =
                  isResolved
                    ? 'text-emerald'
                    : item.faultTone === 'amber'
                      ? 'text-amber'
                      : 'text-crimson';

                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => fireRequest(id)}
                    className={`group relative flex w-full items-start justify-between gap-3 px-5 py-4 text-left transition-colors ${
                      isSelected ? 'bg-elevated/90' : 'hover:bg-elevated/45'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`absolute bottom-2 left-0 top-2 w-[2px] ${
                        isSelected
                          ? isResolved
                            ? 'bg-emerald'
                            : 'bg-crimson'
                          : 'bg-transparent'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 font-mono text-xs">
                        <span className={statusTone}>{status}</span>
                        <span className="truncate font-medium text-ink">
                          {item.method} {item.route}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-ink-muted">
                        {isResolved ? `Resolved (${item.verifiedMetricLabel})` : item.tabLabel}
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                      <div className={statusTone}>{latency.toFixed(1)}ms</div>
                      <div className="mt-0.5 text-[10px] text-ink-subtle">
                        {isResolved ? '0 issues' : item.anomalyCode}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Stage: Fiber-Optic Canvas + Stack Trace + Actions */}
          <div className="flex flex-col justify-between lg:col-span-8">
            {/* Stage Controls Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fireRequest(scenarioId)}
                  disabled={phase === 'firing' || phase === 'fixing'}
                  className="inline-flex items-center gap-1.5 rounded-full bg-elevated px-3.5 py-1.5 font-mono text-xs text-ink ring-1 ring-hairline-strong transition-colors hover:bg-void active:scale-[0.97] disabled:opacity-45"
                >
                  <Play className="h-3 w-3" strokeWidth={1.5} />
                  <span>Replay Trace</span>
                </button>

                <button
                  type="button"
                  onClick={fixViaMcp}
                  disabled={phase !== 'faulted'}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-mono text-xs transition-all active:scale-[0.97] ${
                    phase === 'faulted'
                      ? 'bg-emerald/15 text-emerald ring-1 ring-emerald/60 hover:bg-emerald/25'
                      : 'cursor-not-allowed bg-elevated/50 text-ink-subtle ring-1 ring-hairline'
                  }`}
                >
                  <Zap className="h-3 w-3" strokeWidth={1.5} />
                  <span>Run MCP Fix &amp; Replay</span>
                </button>

                <button
                  type="button"
                  onClick={() => setStressOpen((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-mono text-xs transition-colors active:scale-[0.97] ${
                    stressOpen
                      ? 'bg-amber/15 text-amber ring-1 ring-amber/60'
                      : 'bg-elevated text-ink-muted ring-1 ring-hairline hover:text-ink'
                  }`}
                >
                  <Gauge className="h-3 w-3" strokeWidth={1.5} />
                  <span>Stress &times;25</span>
                </button>

                <button
                  type="button"
                  onClick={() => resetStage()}
                  aria-label="Reset topology"
                  className="rounded-full p-1.5 text-ink-muted transition-colors hover:bg-elevated hover:text-ink active:scale-[0.97]"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              </div>

              <div className="flex items-baseline gap-1 font-mono tabular-nums">
                <span className={`text-2xl font-semibold ${readoutTone}`}>
                  {displayMs.toFixed(1)}
                </span>
                <span className="text-xs text-ink-muted">ms</span>
              </div>
            </div>

            {/* 60fps HTML5 Canvas Topology */}
            <HeroFiberCanvas
              scenario={scenario}
              phase={phase}
              sweepProgress={sweepProgress}
            />

            {/* Stress x25 Interactive Burst Telemetry Strip */}
            {stressOpen && (() => {
              const sData = phase === 'verified' ? scenario.stressAfter : scenario.stressBefore;
              const clean = phase === 'verified';
              return (
                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-hairline bg-elevated/55 px-5 py-2.5 font-mono text-[11px] tabular-nums">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className={clean ? 'text-emerald' : 'text-amber'}>
                      Stress &times;{sData.concurrency} ({clean ? 'after fix' : 'baseline'})
                    </span>
                    <span className="text-ink-muted">
                      p50 <span className="text-ink">{sData.p50Ms}ms</span>
                    </span>
                    <span className="text-ink-muted">
                      p95 <span className={clean ? 'text-emerald' : 'text-crimson'}>{sData.p95Ms}ms</span>
                    </span>
                    <span className="text-ink-muted">
                      p99 <span className="text-ink">{sData.p99Ms}ms</span>
                    </span>
                    <span className="text-ink-muted">
                      Throughput <span className="text-ink">{sData.rps.toFixed(1)} req/s</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={sData.errorCount > 0 ? 'text-crimson' : 'text-emerald'}>
                      {sData.errorCount} / {sData.concurrency} errors
                    </span>
                    {sData.breakingPoint !== undefined && !clean && (
                      <span className="text-crimson">
                        Breaking point at {sData.breakingPoint} concurrent
                      </span>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Captured Origin Stack Frame Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-codebg px-5 py-3 font-mono text-[11px]">
              <span className="text-ink-muted">
                Frame <span className="text-ink">{scenario.stackFrame}</span>
              </span>
              <span
                className={
                  phase === 'verified'
                    ? 'text-emerald'
                    : isFaultGlow
                      ? scenario.faultTone === 'amber'
                        ? 'text-amber'
                        : 'text-crimson'
                      : 'text-ink-subtle'
                }
              >
                {phase === 'verified'
                  ? `Verified: ${scenario.mcpCalls.replaySummary}`
                  : isFaultGlow
                    ? `${scenario.anomalyHeadline} (${scenario.savingsBadge})`
                    : 'Select a request on the left to trace'}
              </span>
            </div>
          </div>
        </div>

        {/* Expandable Spacious MCP Self-Healing Drawer (Zero clipping!) */}
        <AnimatePresence>
          {(phase === 'fixing' || phase === 'verified') && (
            <motion.div
              key="mcp-drawer"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={SPRING}
              className="overflow-hidden border-t border-hairline bg-void/70"
            >
              <div className="grid grid-cols-1 gap-6 p-5 sm:p-6 lg:grid-cols-12 lg:items-start">
                <div className="space-y-3 font-mono text-xs lg:col-span-5">
                  <div className="flex items-center justify-between text-[11px] text-emerald">
                    <span>
                      {phase === 'verified'
                        ? 'MCP replay verification passed'
                        : `Executing MCP tools (${mcpStep}/3)`}
                    </span>
                    <span className="text-ink-subtle">{scenario.traceId}</span>
                  </div>

                  <div className="rounded-lg bg-stage p-3.5 ring-1 ring-hairline">
                    <div className="text-ink-subtle">nerve_get_latest_anomalies()</div>
                    <div className="mt-1 text-ink">{scenario.mcpCalls.anomalySummary}</div>
                  </div>

                  {mcpStep >= 2 && (
                    <div className="rounded-lg bg-stage p-3.5 ring-1 ring-hairline">
                      <div className="text-ink-subtle">
                        nerve_read_span_source({scenario.spanId})
                      </div>
                      <div className="mt-1 text-ink-muted">
                        Loaded exact source around <span className="text-ink">{scenario.sourceFile}</span>
                      </div>
                    </div>
                  )}

                  {mcpStep >= 3 && (
                    <div className="rounded-lg bg-emerald/10 p-3.5 ring-1 ring-emerald/35">
                      <div className="text-emerald">
                        nerve_replay_and_verify({scenario.traceId})
                      </div>
                      <div className="mt-1 text-ink tabular-nums">
                        {scenario.mcpCalls.replaySummary}
                      </div>
                    </div>
                  )}
                </div>

                <div className="min-w-0 lg:col-span-7">
                  <CodeBlock
                    code={scenario.mcpCalls.diffSnippet}
                    lang="diff"
                    label={`${scenario.sourceFile.split(':')[0]} (unified diff)`}
                    badge={phase === 'verified' ? 'Verified' : 'Applying'}
                    compact
                  />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
