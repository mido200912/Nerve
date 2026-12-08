import { useState } from 'react';
import { CodeBlock } from './CodeBlock';
import {
  MCP_CLIENT_SETUPS,
  MCP_TOOL_PREVIEWS,
  SUPPORTED_IDES,
  type McpClientSetup,
} from '../data/mcpData';

const LOOP_STEPS = [
  {
    step: '01',
    title: 'Detect Anomaly',
    detail: 'Analyzer flags N+1, Waterfall, or Loop Stall live in RAM.',
  },
  {
    step: '02',
    title: 'AI Reads Span + Source via MCP',
    detail: 'Agent calls nerve_read_span_source for exact AST context.',
  },
  {
    step: '03',
    title: 'Agent Patches Code',
    detail: 'Replaces loop queries or serial awaits with minimal diff.',
  },
  {
    step: '04',
    title: 'Auto-Replay & Diff Verify',
    detail: 'nerve_replay_and_verify proves -94.4% drop & 0 anomalies.',
  },
];

export function McpSelfHealingSection() {
  const [viewMode, setViewMode] = useState<'configs' | 'tools'>('configs');
  const [selectedClient, setSelectedClient] =
    useState<McpClientSetup['id']>('antigravity');
  const [selectedTool, setSelectedTool] = useState(MCP_TOOL_PREVIEWS[0].name);

  const activeClient =
    MCP_CLIENT_SETUPS.find((c) => c.id === selectedClient) ?? MCP_CLIENT_SETUPS[0];
  const activeTool =
    MCP_TOOL_PREVIEWS.find((t) => t.name === selectedTool) ?? MCP_TOOL_PREVIEWS[0];

  return (
    <div className="mx-auto max-w-[1260px] px-4 py-20 sm:px-6 lg:px-10 lg:py-28">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-[740px]">
          <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-emerald">
            Autonomous MCP Self-Healing Loop · Port 4319
          </div>
          <h2 className="text-metallic mt-3 font-display text-3xl font-semibold tracking-tightest sm:text-5xl">
            Hand your AI agent live runtime truth, then verify its patch.
          </h2>
        </div>

        {/* Clean Configs / MCP Tools Switcher */}
        <div className="flex rounded-full bg-white/[0.04] p-1 font-mono text-xs ring-1 ring-white/[0.08]">
          <button
            type="button"
            onClick={() => setViewMode('configs')}
            className={`rounded-full px-4 py-1.5 transition-colors active:scale-[0.97] ${
              viewMode === 'configs' ? 'bg-white/[0.12] text-ink' : 'text-ink-muted hover:text-ink'
            }`}
          >
            Agent Setup (6)
          </button>
          <button
            type="button"
            onClick={() => setViewMode('tools')}
            className={`rounded-full px-4 py-1.5 transition-colors active:scale-[0.97] ${
              viewMode === 'tools' ? 'bg-white/[0.12] text-ink' : 'text-ink-muted hover:text-ink'
            }`}
          >
            Live MCP Tools (5)
          </button>
        </div>
      </div>

      {/* 1. Autonomous 4-Step Self-Healing Fiber-Optic Strip (no nested box soup) */}
      <div className="relative mt-12 grid grid-cols-1 gap-6 border-y border-white/[0.06] py-7 md:grid-cols-4 md:gap-8">
        {LOOP_STEPS.map((item, idx) => (
          <div key={item.step} className="relative flex flex-col">
            <div className="flex items-center gap-2.5 font-mono text-xs">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald/15 text-[11px] text-emerald ring-1 ring-emerald/45 tabular-nums">
                {item.step}
              </span>
              <span className="font-medium text-ink">{item.title}</span>
            </div>
            <p className="mt-2.5 text-sm leading-relaxed text-ink-muted">{item.detail}</p>

            {/* Subtle horizontal optical connector on desktop */}
            {idx < LOOP_STEPS.length - 1 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-4 top-3 hidden h-px w-6 bg-gradient-to-r from-emerald/55 to-transparent md:block"
              />
            )}
          </div>
        ))}
      </div>

      {/* 2. Interactive Universal Setup Switchboard / Live MCP Tools */}
      <div className="mt-10">
        {viewMode === 'configs' ? (
          <div className="space-y-6">
            {/* 6 Agent Pill Selector */}
            <div
              role="tablist"
              aria-label="Supported MCP agents"
              className="flex flex-wrap gap-2"
            >
              {MCP_CLIENT_SETUPS.map((client) => {
                const active = client.id === activeClient.id;
                return (
                  <button
                    key={client.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedClient(client.id)}
                    className={`rounded-full px-4 py-2 font-mono text-xs transition-all duration-150 active:scale-[0.97] ${
                      active
                        ? 'bg-emerald/15 text-emerald ring-1 ring-emerald/55'
                        : 'bg-[#0B0B0F] text-ink-muted ring-1 ring-white/[0.08] hover:text-ink'
                    }`}
                  >
                    {client.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
              <div className="min-w-0 lg:col-span-8">
                <CodeBlock
                  code={activeClient.snippet}
                  lang={activeClient.lang}
                  label={activeClient.fileHint}
                  badge={activeClient.label}
                />
              </div>

              <div className="space-y-4 py-2 font-mono text-xs lg:col-span-4">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-ink-subtle">
                    Transport Bridge
                  </div>
                  <div className="mt-1 text-ink">{activeClient.transport}</div>
                </div>
                <div className="border-t border-white/[0.06] pt-4">
                  <div className="text-[10px] uppercase tracking-wider text-ink-subtle">
                    Zero-Restart HTTP Discovery
                  </div>
                  <p className="mt-1 text-ink-muted leading-relaxed">
                    Query <span className="text-emerald">GET http://127.0.0.1:4319/mcp/info</span>{' '}
                    or post JSON-RPC 2.0 directly to <span className="text-ink">/mcp</span>.
                  </p>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            {/* Tool Selector List */}
            <div
              role="tablist"
              aria-label="Live MCP tools"
              className="divide-y divide-white/[0.06] border-y border-white/[0.06] lg:col-span-4"
            >
              {MCP_TOOL_PREVIEWS.map((tool) => {
                const active = tool.name === activeTool.name;
                return (
                  <button
                    key={tool.name}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedTool(tool.name)}
                    className={`block w-full px-3 py-3.5 text-left transition-colors ${
                      active ? 'bg-white/[0.04]' : 'hover:bg-white/[0.02]'
                    }`}
                  >
                    <div
                      className={`font-mono text-xs font-medium ${
                        active ? 'text-emerald' : 'text-ink'
                      }`}
                    >
                      {tool.name}
                    </div>
                    <div className="mt-0.5 text-xs text-ink-muted">{tool.tagline}</div>
                  </button>
                );
              })}
            </div>

            {/* Unclipped Request + Response JSON-RPC Payloads */}
            <div className="min-w-0 space-y-4 lg:col-span-8">
              <p className="text-sm leading-relaxed text-ink-muted">{activeTool.description}</p>
              <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                <CodeBlock
                  code={activeTool.requestJson}
                  lang="json"
                  label="JSON-RPC Request"
                  compact
                />
                <CodeBlock
                  code={activeTool.responseJson}
                  lang="json"
                  label="JSON-RPC Response"
                  compact
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. Universal Hybrid IDE Typographic Ribbon */}
      <div className="mt-12 flex flex-col justify-between gap-4 border-t border-white/[0.06] pt-6 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-xs text-ink-muted">
          {SUPPORTED_IDES.map((ide, idx) => (
            <span key={ide} className="inline-flex items-center gap-4">
              <span className="text-ink">{ide}</span>
              {idx < SUPPORTED_IDES.length - 1 && (
                <span className="text-ink-subtle">·</span>
              )}
            </span>
          ))}
        </div>
        <div className="font-mono text-[11px] text-ink-subtle">
          Hybrid CLI (--goto) + URI fallback · spawn shell: false
        </div>
      </div>
    </div>
  );
}
