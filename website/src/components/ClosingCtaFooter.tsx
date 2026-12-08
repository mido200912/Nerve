import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { CodeBlock } from './CodeBlock';
import { useXRay } from '../context/XRayContext';

const QUICKSTART_TABS = [
  {
    id: 'demo',
    label: 'Run Built-In Demo',
    badge: 'Try in 3 seconds',
    lang: 'bash' as const,
    code: `# Starts seeded demo backend + live dashboard on http://localhost:4319
npx nerve-xray demo`,
  },
  {
    id: 'wrap',
    label: 'Wrap Existing App',
    badge: 'Zero code changes',
    lang: 'bash' as const,
    code: `# Preloads HTTP, fetch, pg, mysql2, ioredis & mongoose hooks cleanly
npx nerve-xray run -- npm run dev`,
  },
  {
    id: 'install',
    label: 'Install Middleware',
    badge: 'Explicit Express / HTTP',
    lang: 'bash' as const,
    code: `npm install -D nerve-xray

# Verify Node runtime hooks & IDE binaries
npx nerve-xray doctor`,
  },
];

export function ClosingCtaFooter() {
  const [tabId, setTabId] = useState<'demo' | 'wrap' | 'install'>('demo');
  const { toggleXRay, xrayEnabled } = useXRay();
  const activeTab = QUICKSTART_TABS.find((t) => t.id === tabId) ?? QUICKSTART_TABS[0];

  return (
    <div className="mx-auto max-w-[1320px] border-t border-hairline px-4 pb-14 pt-16 sm:px-6 lg:px-10 lg:pt-24">
      <div className="border border-hairline bg-surface p-6 sm:p-8 lg:p-10">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-5">
            <div className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
              <span className="text-emerald">[SHIP]</span> · SECTION 05 / QUICK START
            </div>
            <h2 className="mt-2 font-display text-3xl font-semibold tracking-tightest text-ink sm:text-4xl">
              Run it against your backend right now.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-ink-muted">
              No cloud account, no API keys, no container stack. Open port 4319 locally and see
              every query, waterfall, and event-loop stall as requests fire.
            </p>
          </div>

          <div className="lg:col-span-7">
            <div
              role="tablist"
              aria-label="Quick start commands"
              className="flex flex-wrap border border-b-0 border-hairline bg-[#0B0B0E]"
            >
              {QUICKSTART_TABS.map((tab) => {
                const active = tab.id === activeTab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTabId(tab.id as typeof tabId)}
                    className={`border-r border-hairline px-3.5 py-2 font-mono text-xs transition-colors duration-150 ${
                      active
                        ? 'bg-tray text-emerald'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <CodeBlock
              code={activeTab.code}
              lang={activeTab.lang}
              label={activeTab.label}
              badge={activeTab.badge}
            />
          </div>
        </div>
      </div>

      {/* Minimal Architectural Footer */}
      <footer className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-hairline pt-6 font-mono text-xs text-ink-muted sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-ink">NERVE // nerve-xray v2.0.0</span>
          <span className="text-ink-subtle">·</span>
          <span>MIT License</span>
          <span className="text-ink-subtle">·</span>
          <button
            type="button"
            onClick={toggleXRay}
            className="text-ink-muted underline decoration-hairline underline-offset-4 transition-colors hover:text-emerald"
          >
            Tip: Press [X] anywhere to inspect this page {xrayEnabled ? '(Active)' : ''}
          </button>
        </div>

        <div className="flex items-center gap-5">
          <a
            href="https://github.com/mido200912/Nerve"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 transition-colors hover:text-ink"
          >
            <span>GitHub</span>
            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
          </a>
          <a
            href="https://www.npmjs.com/package/nerve-xray"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 transition-colors hover:text-ink"
          >
            <span>npm</span>
            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
          </a>
        </div>
      </footer>
    </div>
  );
}
