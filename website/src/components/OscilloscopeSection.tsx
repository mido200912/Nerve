import { useState } from 'react';
import { DETECTORS, type DetectorId } from '../data/detectors';
import { DetectorOscilloscopeCanvas } from './DetectorOscilloscopeCanvas';

export function OscilloscopeSection() {
  const [selectedId, setSelectedId] = useState<DetectorId>('N_PLUS_ONE');
  const active = DETECTORS.find((d) => d.id === selectedId) ?? DETECTORS[0];

  const deltaLabel =
    active.unit === 'MB'
      ? `-${active.savingsMs}MB`
      : active.unit === 'USD'
        ? `-$${(active.savingsMs / 1000).toFixed(3)}/req`
        : `-${active.savingsMs}ms`;

  return (
    <div className="mx-auto max-w-[1280px] border-t border-hairline px-4 py-20 sm:px-6 lg:px-10 lg:py-24">
      <div className="max-w-[740px]">
        <h2 className="font-display text-3xl font-semibold tracking-tightest text-ink sm:text-5xl">
          Ten detectors on every completed trace.
        </h2>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
          Deterministic analyzers run in-memory when each request finishes, checking SQL patterns, async overlap, LLM token spend, payload bloat, V8 heap delta, and main-thread lag.
        </p>
      </div>

      {/* Open Asymmetric Split (no rounded card wrapping) */}
      <div className="mt-10 grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-12">
        <div
          role="tablist"
          aria-label="Runtime anomaly detectors"
          className="max-h-[460px] divide-y divide-hairline overflow-y-auto border-y border-hairline lg:col-span-5"
        >
          {DETECTORS.map((detector) => {
            const isSelected = detector.id === active.id;
            const dotTone = detector.severity === 'critical' ? 'bg-crimson' : 'bg-amber';

            return (
              <button
                key={detector.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedId(detector.id)}
                className={`group relative flex w-full items-center justify-between gap-3 py-3.5 pl-4 pr-3 text-left transition-colors duration-150 ${
                  isSelected ? 'bg-stage' : 'hover:bg-stage/50'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute bottom-2 left-0 top-2 w-[2px] transition-opacity duration-150 ${
                    isSelected
                      ? 'bg-crimson opacity-100'
                      : 'bg-ink/25 opacity-0 group-hover:opacity-40'
                  }`}
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-display text-sm font-medium transition-colors ${
                        isSelected ? 'text-ink' : 'text-ink-muted group-hover:text-ink'
                      }`}
                    >
                      {detector.label}
                    </span>
                    <span className="font-mono text-[10.5px] text-ink-subtle">
                      {detector.code}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-ink-subtle">
                    {detector.threshold}
                  </p>
                </div>

                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotTone}`} />
              </button>
            );
          })}
        </div>

        {/* Sticky Oscilloscope Bench */}
        <div className="flex flex-col justify-between border border-hairline-strong bg-stage p-6 sm:p-7 rounded-xl lg:sticky lg:top-24 lg:col-span-7">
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
                  Est. delta {deltaLabel}
                </span>
              </div>
            </div>

            <DetectorOscilloscopeCanvas detectorId={active.id} />

            <p className="mt-5 text-[15px] leading-relaxed text-ink-muted">
              {active.summary}
            </p>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 border-t border-hairline pt-5 font-mono text-xs sm:grid-cols-2">
            <div>
              <div className="text-[11px] text-ink-subtle">Trigger condition</div>
              <div className="mt-1 text-ink">{active.sourceRule}</div>
            </div>
            <div>
              <div className="text-[11px] text-ink-subtle">Remediation</div>
              <div className="mt-1 text-emerald">{active.remediation}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
