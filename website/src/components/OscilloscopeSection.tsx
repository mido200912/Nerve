import { useState } from 'react';
import { DETECTORS, type DetectorId } from '../data/detectors';
import { DetectorOscilloscopeCanvas } from './DetectorOscilloscopeCanvas';

export function OscilloscopeSection() {
  const [selectedId, setSelectedId] = useState<DetectorId>('N_PLUS_ONE');
  const active = DETECTORS.find((d) => d.id === selectedId) ?? DETECTORS[0];

  return (
    <div className="mx-auto max-w-[1260px] px-4 py-20 sm:px-6 lg:px-10 lg:py-28">
      <div className="max-w-[740px]">
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-muted">
          Deterministic Detectors · packages/core/src/analyzer.ts
        </div>
        <h2 className="text-metallic mt-3 font-display text-3xl font-semibold tracking-tightest sm:text-5xl">
          Six runtime signatures tuned to real production failure modes.
        </h2>
      </div>

      {/* Spacious 2-Column Oscilloscope Console (Zero nested box soup) */}
      <div className="mt-12 grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-12">
        {/* Left Editorial Selector Rail */}
        <div
          role="tablist"
          aria-label="Runtime anomaly detectors"
          className="divide-y divide-white/[0.06] border-y border-white/[0.06] lg:col-span-5"
        >
          {DETECTORS.map((detector, index) => {
            const isSelected = detector.id === active.id;
            const dotTone = detector.severity.startsWith('CRITICAL')
              ? 'bg-crimson'
              : 'bg-amber';

            return (
              <button
                key={detector.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedId(detector.id)}
                className={`group relative flex w-full items-start gap-4 py-4 pl-4 pr-3 text-left transition-colors duration-150 ${
                  isSelected ? 'bg-white/[0.03]' : 'hover:bg-white/[0.015]'
                }`}
              >
                {/* Crisp left active light bar */}
                <span
                  aria-hidden="true"
                  className={`absolute bottom-2 left-0 top-2 w-[2px] transition-opacity duration-150 ${
                    isSelected ? 'bg-crimson opacity-100' : 'bg-white/30 opacity-0 group-hover:opacity-40'
                  }`}
                />

                <span className="pt-0.5 font-mono text-xs text-ink-subtle tabular-nums">
                  0{index + 1}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-display text-base font-medium transition-colors ${
                        isSelected ? 'text-ink' : 'text-ink-muted group-hover:text-ink'
                      }`}
                    >
                      {detector.label}
                    </span>
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotTone}`} />
                  </div>
                  <p className="mt-0.5 font-mono text-[11.5px] text-ink-subtle">
                    {detector.threshold}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Right Stage: Live HTML5 Canvas Oscilloscope & Unclipped Engineering Readout */}
        <div className="specular-rim flex flex-col justify-between rounded-2xl bg-[#0B0B0F] p-6 shadow-[0_28px_70px_-24px_rgba(0,0,0,0.9)] lg:col-span-7 sm:p-7">
          <div>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-mono text-xs text-crimson">{active.code}</div>
                <h3 className="mt-0.5 font-display text-xl font-semibold text-ink">
                  {active.label}
                </h3>
              </div>

              <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
                <span className="text-ink-muted">Trace {active.totalMs}ms</span>
                <span className="rounded-full bg-crimson/15 px-3 py-1 text-crimson ring-1 ring-crimson/40">
                  Est. Delta -{active.savingsMs}
                  {active.mode === 'heap' ? 'MB' : 'ms'}
                </span>
              </div>
            </div>

            <DetectorOscilloscopeCanvas detectorId={active.id} />

            <p className="mt-5 text-[15px] leading-relaxed text-ink-muted">
              {active.summary}
            </p>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 border-t border-white/[0.06] pt-5 font-mono text-xs sm:grid-cols-2">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-ink-subtle">
                Trigger Logic
              </div>
              <div className="mt-1 text-ink">{active.sourceRule}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-ink-subtle">
                Fix Pattern
              </div>
              <div className="mt-1 text-emerald">{active.remediation}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
