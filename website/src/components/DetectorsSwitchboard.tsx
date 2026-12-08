import { useState } from 'react';
import { motion } from 'framer-motion';
import { DETECTORS, type DetectorId } from '../data/detectors';

const SPRING = { type: 'spring' as const, stiffness: 380, damping: 32 };

export function DetectorsSwitchboard() {
  const [selectedId, setSelectedId] = useState<DetectorId>('N_PLUS_ONE');
  const active = DETECTORS.find((d) => d.id === selectedId) ?? DETECTORS[0];

  const barToneClass = (tone: 'neutral' | 'crimson' | 'amber' | 'emerald') => {
    switch (tone) {
      case 'crimson':
        return 'border-crimson/70 bg-crimson/25 text-ink';
      case 'amber':
        return 'border-amber/70 bg-amber/20 text-ink';
      case 'emerald':
        return 'border-emerald/70 bg-emerald/20 text-ink';
      default:
        return 'border-hairline bg-tray text-ink-muted';
    }
  };

  return (
    <div className="mx-auto max-w-[1320px] border-t border-hairline px-4 py-16 sm:px-6 lg:px-10 lg:py-24">
      <div className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
        <span className="text-crimson">[014ms – 428ms]</span> · SECTION 02 / DIAGNOSTIC SWITCHBOARD
      </div>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <h2 className="font-display text-3xl font-semibold tracking-tightest text-ink sm:text-4xl">
          Every root cause surfaced with deterministic thresholds.
        </h2>
        <p className="font-mono text-xs text-ink-muted">
          Source: <span className="text-ink">packages/core/src/analyzer.ts</span>
        </p>
      </div>

      <div className="mt-8 grid grid-cols-1 border border-hairline bg-surface lg:grid-cols-12">
        {/* Left: 6 Interactive Hardware Switchboard Rows */}
        <div
          role="tablist"
          aria-label="Anomaly detectors"
          className="divide-y divide-hairline border-b border-hairline lg:col-span-5 lg:border-b-0 lg:border-r"
        >
          {DETECTORS.map((detector, index) => {
            const isSelected = detector.id === active.id;
            const dotColor = detector.severity.startsWith('CRITICAL')
              ? 'bg-crimson'
              : 'bg-amber';

            return (
              <button
                key={detector.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedId(detector.id)}
                className={`group flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors duration-150 ${
                  isSelected ? 'bg-[#15151A]' : 'bg-surface hover:bg-[#121216]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 font-mono text-xs">
                    <span className="text-ink-subtle tabular-nums">
                      0{index + 1}
                    </span>
                    <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
                    <span className={isSelected ? 'font-semibold text-ink' : 'text-ink-muted group-hover:text-ink'}>
                      {detector.code}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">{detector.threshold}</p>
                </div>

                <span
                  className={`shrink-0 border px-1.5 py-0.5 font-mono text-[10px] ${
                    isSelected
                      ? 'border-ink/35 bg-tray text-ink'
                      : 'border-hairline text-ink-subtle'
                  }`}
                >
                  {isSelected ? 'ACTIVE' : 'INSPECT'}
                </span>
              </button>
            );
          })}
        </div>

        {/* Right: Precision Mini-Oscilloscope / Span Waterfall Visualizer */}
        <div className="flex flex-col justify-between bg-[#09090C] p-5 lg:col-span-7 lg:p-6">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
              <div>
                <div className="font-mono text-xs font-semibold text-ink">
                  {active.label} <span className="text-ink-subtle">({active.code})</span>
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-ink-muted">
                  {active.sourceRule}
                </div>
              </div>
              <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                <span className="border border-hairline bg-surface px-2 py-1 text-ink-muted">
                  Trace {active.totalMs}ms
                </span>
                <span className="border border-crimson/45 bg-crimson/10 px-2 py-1 text-crimson">
                  Est. Delta -{active.savingsMs}
                  {active.mode === 'heap' ? 'MB' : 'ms'}
                </span>
              </div>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-ink-muted">{active.summary}</p>

            {/* Visualization Surface */}
            <div className="mt-5 border border-hairline bg-[#08080A] p-4">
              <div className="mb-3 flex items-center justify-between font-mono text-[10px] text-ink-subtle">
                <span>CAPTURE SAMPLE · {active.routeExample}</span>
                <span>0ms — {active.totalMs}ms</span>
              </div>

              {active.mode === 'bars' && active.bars && (
                <div className="space-y-2">
                  {active.bars.map((bar) => (
                    <div key={bar.id} className="grid grid-cols-12 items-center gap-2 font-mono text-[11px]">
                      <div className="col-span-4 truncate text-ink-muted">{bar.label}</div>
                      <div className="col-span-6 relative h-5 bg-[#111115]">
                        <motion.div
                          key={`${active.id}-${bar.id}`}
                          initial={{ scaleX: 0.25, opacity: 0.4 }}
                          animate={{ scaleX: 1, opacity: 1 }}
                          transition={SPRING}
                          style={{
                            left: `${bar.startPct}%`,
                            width: `${bar.widthPct}%`,
                            transformOrigin: 'left',
                          }}
                          className={`absolute bottom-0.5 top-0.5 border ${barToneClass(bar.tone)}`}
                        />
                      </div>
                      <div className="col-span-2 text-right text-ink-muted tabular-nums">
                        {bar.durationMs}ms
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {active.mode === 'waveform' && active.samples && (
                <div className="space-y-2">
                  <svg viewBox="0 0 480 120" className="h-32 w-full" aria-label="Event loop lag waveform">
                    <line x1="0" y1="32" x2="480" y2="32" stroke="#C41E3A" strokeDasharray="3 3" strokeOpacity="0.55" />
                    <line x1="0" y1="78" x2="480" y2="78" stroke="#F59E0B" strokeDasharray="3 3" strokeOpacity="0.45" />
                    <text x="4" y="26" fill="#C41E3A" fontSize="9" fontFamily="JetBrains Mono">
                      CRIT &gt;= 150ms
                    </text>
                    <text x="4" y="72" fill="#F59E0B" fontSize="9" fontFamily="JetBrains Mono">
                      WARN &gt;= 50ms
                    </text>
                    <motion.polyline
                      key={active.id}
                      initial={{ opacity: 0.3 }}
                      animate={{ opacity: 1 }}
                      transition={SPRING}
                      fill="none"
                      stroke="#C41E3A"
                      strokeWidth="2"
                      points={active.samples
                        .map((val, idx) => {
                          const x = (idx / (active.samples!.length - 1)) * 472 + 4;
                          const y = 110 - Math.min(100, (val / 200) * 100);
                          return `${x},${y}`;
                        })
                        .join(' ')}
                    />
                  </svg>
                </div>
              )}

              {active.mode === 'heap' && active.samples && (
                <div className="space-y-2">
                  <svg viewBox="0 0 480 120" className="h-32 w-full" aria-label="Heap delta curve">
                    <line x1="0" y1="36" x2="480" y2="36" stroke="#C41E3A" strokeDasharray="3 3" strokeOpacity="0.55" />
                    <text x="4" y="30" fill="#C41E3A" fontSize="9" fontFamily="JetBrains Mono">
                      CRIT +80MB HEAP DELTA
                    </text>
                    <motion.polyline
                      key={active.id}
                      initial={{ opacity: 0.3 }}
                      animate={{ opacity: 1 }}
                      transition={SPRING}
                      fill="none"
                      stroke="#F59E0B"
                      strokeWidth="2"
                      points={active.samples
                        .map((val, idx) => {
                          const x = (idx / (active.samples!.length - 1)) * 472 + 4;
                          const y = 112 - Math.min(100, (val / 120) * 100);
                          return `${x},${y}`;
                        })
                        .join(' ')}
                    />
                  </svg>
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3 font-mono text-xs">
            <span className="text-ink-subtle">RECOMMENDED FIX</span>
            <span className="text-emerald">{active.remediation}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
