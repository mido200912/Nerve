import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, Check, Copy, Play, RotateCcw, Zap } from 'lucide-react';
import { HERO_SCENARIOS, type ScenarioId } from '../data/heroScenarios';
import { CodeBlock } from './CodeBlock';
import { HeroFiberCanvas, type CanvasBenchPhase } from './HeroFiberCanvas';

const SPRING = { type: 'spring' as const, stiffness: 380, damping: 32 };

export function HeroStage() {
  const [scenarioId, setScenarioId] = useState<ScenarioId>('n_plus_one');
  const [phase, setPhase] = useState<CanvasBenchPhase>('idle');
  const [sweepProgress, setSweepProgress] = useState(0);
  const [mcpStep, setMcpStep] = useState<0 | 1 | 2 | 3>(0);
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
      const target = HERO_SCENARIOS[targetId];
      setMcpStep(0);
      setSweepProgress(0);
      setPhase('firing');
      animateLatency(0, target.faultLatencyMs, 820);

      const t = window.setTimeout(() => {
        setPhase('faulted');
      }, 840);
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
    }, 520);

    const t2 = window.setTimeout(() => {
      setMcpStep(3);
      animateLaserSweep(960);
      animateLatency(scenario.faultLatencyMs, scenario.verifiedLatencyMs, 920);
    }, 1150);

    const t3 = window.setTimeout(() => {
      setPhase('verified');
    }, 2180);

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

  // Gracefully auto-fire 600ms after first page load
  useEffect(() => {
    if (autoFiredRef.current) return;
    autoFiredRef.current = true;
    const t = window.setTimeout(() => {
      fireRequest('n_plus_one');
    }, 600);
    timersRef.current.push(t);
    return () => clearAllAnimations();
  }, [clearAllAnimations, fireRequest]);

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText('npx nerve-xray run -- npm run dev');
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  // Controlled studio radial ambient backlight behind stage
  const isFaultGlow = phase === 'firing' || phase === 'faulted';
  const ambientRadial =
    phase === 'verified'
      ? 'radial-gradient(ellipse 68% 54% at 50% 42%, rgba(16, 185, 129, 0.20), transparent 72%)'
      : isFaultGlow
        ? scenario.faultTone === 'amber'
          ? 'radial-gradient(ellipse 68% 54% at 50% 42%, rgba(245, 158, 11, 0.22), transparent 72%)'
          : 'radial-gradient(ellipse 68% 54% at 50% 42%, rgba(196, 30, 58, 0.24), transparent 72%)'
        : 'radial-gradient(ellipse 64% 50% at 50% 42%, rgba(244, 244, 240, 0.08), transparent 72%)';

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
    <div className="relative overflow-hidden pb-20 pt-14 sm:pt-20 lg:pb-28 lg:pt-24">
      <div className="mx-auto max-w-[1260px] px-4 sm:px-6 lg:px-10">
        {/* Centered Monumental Editorial Core */}
        <div className="mx-auto max-w-[860px] text-center">
          <div className="inline-flex items-center gap-2.5 rounded-full bg-white/[0.04] px-3.5 py-1 font-mono text-[11px] uppercase tracking-[0.12em] text-ink-muted ring-1 ring-white/[0.08]">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald shadow-[0_0_8px_#10B981]" />
            <span>Open Source · Node.js Runtime Instrument · v2.0</span>
          </div>

          <h1
            className="text-metallic mt-6 font-display font-semibold leading-[0.98] tracking-tightest"
            style={{ fontSize: 'clamp(3.0rem, 6.6vw, 5.75rem)' }}
          >
            See your backend{' '}
            <span
              className="font-serif font-normal italic"
              style={{ WebkitTextFillColor: '#F4F4F0' }}
            >
              nervous system
            </span>{' '}
            fire live.
          </h1>

          <p className="mx-auto mt-6 max-w-[620px] text-base leading-relaxed text-ink-muted sm:text-[17px]">
            Zero-code runtime X-Ray for Node.js. Catch N+1 storms, async waterfalls, and
            event-loop freezes in real time—then let your AI agent patch and replay-verify
            via MCP.
          </p>

          {/* Floating Hardware Command Dock */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
            <button
              type="button"
              onClick={handleCopyCommand}
              className="specular-rim group inline-flex items-center gap-3 rounded-full bg-[#101016] px-5 py-3 font-mono text-xs text-ink shadow-[0_14px_34px_-12px_rgba(0,0,0,0.85)] transition-all duration-150 hover:bg-[#16161F] active:scale-[0.97] sm:text-[13px]"
            >
              <span className="text-emerald">$</span>
              <span>npx nerve-xray run -- npm run dev</span>
              <span className="border-l border-white/[0.1] pl-3 text-ink-muted group-hover:text-ink">
                {copiedCmd ? (
                  <Check className="h-3.5 w-3.5 text-emerald" strokeWidth={1.5} />
                ) : (
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                )}
              </span>
            </button>

            <a
              href="#xray-lens"
              className="inline-flex items-center gap-2 rounded-full px-4 py-3 font-mono text-xs text-ink-muted transition-colors duration-150 hover:text-ink"
            >
              <span>Try Interactive Demo</span>
              <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.5} />
            </a>
          </div>
        </div>

        {/* Widescreen Volumetric Fiber-Optic Stage */}
        <div className="relative mx-auto mt-14 max-w-[1180px]">
          {/* State-Reactive Optical Studio Backlight */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-10 -inset-y-8 transition-all duration-700"
            style={{ background: ambientRadial }}
          />

          <div className="specular-rim relative overflow-hidden rounded-2xl bg-[#0B0B0F]/95 shadow-[0_32px_90px_-24px_rgba(0,0,0,0.95)] backdrop-blur-xl">
            {/* Stage Top Control Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] px-5 py-4 sm:px-6">
              {/* Scenario Pills */}
              <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Hero fiber scenarios">
                {(Object.keys(HERO_SCENARIOS) as ScenarioId[]).map((id) => {
                  const item = HERO_SCENARIOS[id];
                  const active = id === scenarioId;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => resetStage(id)}
                      className={`rounded-full px-3 py-1.5 font-mono text-[11px] transition-all duration-150 active:scale-[0.97] ${
                        active
                          ? 'bg-white/[0.11] text-ink ring-1 ring-white/[0.16]'
                          : 'text-ink-muted hover:bg-white/[0.04] hover:text-ink'
                      }`}
                    >
                      {item.tabLabel}
                    </button>
                  );
                })}
              </div>

              {/* Action Controls + Giant Live Latency Readout */}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => fireRequest(scenarioId)}
                  disabled={phase === 'firing' || phase === 'fixing'}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 font-mono text-xs text-ink ring-1 ring-white/[0.14] transition-all duration-150 hover:bg-white/[0.14] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Play className="h-3 w-3" strokeWidth={1.5} />
                  <span>Fire Request</span>
                </button>

                <button
                  type="button"
                  onClick={fixViaMcp}
                  disabled={phase !== 'faulted'}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-mono text-xs transition-all duration-150 active:scale-[0.97] ${
                    phase === 'faulted'
                      ? 'animate-pulse bg-emerald/20 text-emerald ring-1 ring-emerald/60 hover:bg-emerald/30'
                      : 'bg-white/[0.03] text-ink-subtle ring-1 ring-white/[0.06] cursor-not-allowed'
                  }`}
                >
                  <Zap className="h-3 w-3" strokeWidth={1.5} />
                  <span>Fix via MCP Agent</span>
                </button>

                <button
                  type="button"
                  onClick={() => resetStage()}
                  aria-label="Reset stage"
                  className="rounded-full p-1.5 text-ink-muted transition-colors hover:bg-white/[0.06] hover:text-ink active:scale-[0.97]"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>

                <div className="ml-1 flex items-baseline gap-1 pl-2 font-mono tabular-nums">
                  <span className={`text-2xl font-semibold sm:text-[26px] ${readoutTone}`}>
                    {displayMs.toFixed(1)}
                  </span>
                  <span className="text-xs text-ink-muted">ms</span>
                </div>
              </div>
            </div>

            {/* 60fps HTML5 Fiber-Optic Canvas Stage */}
            <HeroFiberCanvas
              scenario={scenario}
              phase={phase}
              sweepProgress={sweepProgress}
            />

            {/* Spacious Status Whisper / Expandable MCP Telemetry Drawer */}
            <div className="border-t border-white/[0.06] bg-[#08080C]/90 px-5 py-4 sm:px-6">
              <AnimatePresence mode="wait">
                {phase === 'idle' && (
                  <motion.div
                    key="idle"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={SPRING}
                    className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-ink-muted"
                  >
                    <span>
                      Instrument armed on <span className="text-ink">127.0.0.1:4319</span> — ready
                      to fire <span className="text-ink">{scenario.route}</span>
                    </span>
                    <span className="text-ink-subtle">Auto-tracing via AsyncLocalStorage</span>
                  </motion.div>
                )}

                {isFaultGlow && (
                  <motion.div
                    key="fault"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={SPRING}
                    className="flex flex-wrap items-center justify-between gap-3 font-mono text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          scenario.faultTone === 'amber' ? 'bg-amber' : 'bg-crimson'
                        }`}
                      />
                      <span className="text-ink">{scenario.anomalyHeadline}</span>
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span
                        className={
                          scenario.faultTone === 'amber' ? 'text-amber' : 'text-crimson'
                        }
                      >
                        {scenario.savingsBadge}
                      </span>
                      <span className="text-ink-muted">{scenario.sourceFile}</span>
                    </div>
                  </motion.div>
                )}

                {(phase === 'fixing' || phase === 'verified') && (
                  <motion.div
                    key="mcp-drawer"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={SPRING}
                    className="space-y-4"
                  >
                    {/* Header Summary Line */}
                    <div className="flex flex-wrap items-center justify-between gap-3 font-mono text-xs">
                      <span className="text-emerald">
                        {phase === 'verified'
                          ? `VERIFIED REPLAY DIFF · ${scenario.mcpCalls.replaySummary}`
                          : `MCP AGENT LOOP (${mcpStep}/3) · POST http://127.0.0.1:4319/mcp`}
                      </span>
                      <span className="text-ink-muted tabular-nums">
                        {scenario.traceId} · {scenario.sourceFile}
                      </span>
                    </div>

                    {/* Full-width Spacious Unclipped Drawer Grid */}
                    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
                      <div className="space-y-2.5 font-mono text-xs lg:col-span-5">
                        <div className="rounded-lg bg-[#111117] px-4 py-3">
                          <div className="text-ink-subtle">01 · nerve_get_latest_anomalies()</div>
                          <div className="mt-1 text-ink">{scenario.mcpCalls.anomalySummary}</div>
                        </div>

                        {mcpStep >= 2 && (
                          <div className="rounded-lg bg-[#111117] px-4 py-3">
                            <div className="text-ink-subtle">
                              02 · nerve_read_span_source({scenario.spanId})
                            </div>
                            <div className="mt-1 text-ink-muted">
                              Read exact AST frame at <span className="text-ink">{scenario.sourceFile}</span>
                            </div>
                          </div>
                        )}

                        {mcpStep >= 3 && (
                          <div className="rounded-lg bg-emerald/10 px-4 py-3 ring-1 ring-emerald/30">
                            <div className="text-emerald">
                              03 · nerve_replay_and_verify({scenario.traceId})
                            </div>
                            <div className="mt-1 text-ink tabular-nums">
                              {scenario.faultLatencyMs.toFixed(1)}ms {'->'}{' '}
                              <span className="text-emerald">
                                {scenario.verifiedLatencyMs.toFixed(1)}ms
                              </span>{' '}
                              ({scenario.deltaPercent})
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 lg:col-span-7">
                        <CodeBlock
                          code={scenario.mcpCalls.diffSnippet}
                          lang="diff"
                          label={`${scenario.sourceFile.split(':')[0]} · Unified Patch`}
                          badge={phase === 'verified' ? 'Verified on replay' : 'Patching'}
                          compact
                        />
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
