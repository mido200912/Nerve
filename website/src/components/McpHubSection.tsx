import { useState } from 'react';
import { CodeBlock } from './CodeBlock';
import {
  MCP_CLIENT_SETUPS,
  MCP_TOOL_PREVIEWS,
  SUPPORTED_IDES,
  type McpClientSetup,
} from '../data/mcpData';

export function McpHubSection() {
  const [selectedTool, setSelectedTool] = useState(MCP_TOOL_PREVIEWS[0].name);
  const [selectedClient, setSelectedClient] =
    useState<McpClientSetup['id']>('antigravity');

  const activeTool =
    MCP_TOOL_PREVIEWS.find((t) => t.name === selectedTool) ?? MCP_TOOL_PREVIEWS[0];
  const activeClient =
    MCP_CLIENT_SETUPS.find((c) => c.id === selectedClient) ?? MCP_CLIENT_SETUPS[0];

  return (
    <div className="mx-auto max-w-[1320px] border-t border-hairline px-4 py-16 sm:px-6 lg:px-10 lg:py-24">
      <div className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
        <span className="text-emerald">[MCP]</span> · SECTION 03 / UNIVERSAL MCP HUB &amp; IDE JUMP
      </div>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <h2 className="font-display text-3xl font-semibold tracking-tightest text-ink sm:text-4xl">
          AI agents debug live runtime traces and replay-verify their own fixes.
        </h2>
        <span className="border border-hairline bg-surface px-2.5 py-1 font-mono text-[11px] text-ink-muted tabular-nums">
          HTTP POST :4319/mcp · stdio bridge
        </span>
      </div>

      {/* Main Split: Tools Inspector (Left) + Universal Setup Generator (Right) */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: 6 Real MCP Tools Inspector */}
        <div className="border border-hairline bg-surface lg:col-span-7">
          <div className="flex items-center justify-between border-b border-hairline bg-[#0B0B0E] px-4 py-2.5 font-mono text-xs">
            <span className="text-ink">MCP TOOLS INSPECTOR (6 REGISTERED TOOLS)</span>
            <span className="text-ink-subtle">JSON-RPC 2.0</span>
          </div>

          {/* Tool Selector Strip */}
          <div
            role="tablist"
            aria-label="Nerve MCP tools"
            className="grid grid-cols-1 divide-y divide-hairline border-b border-hairline sm:grid-cols-2 sm:divide-y-0"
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
                  className={`border-b border-hairline px-3.5 py-2.5 text-left transition-colors duration-150 sm:odd:border-r ${
                    active ? 'bg-[#16161B]' : 'bg-surface hover:bg-[#121216]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[11.5px]">
                    <span className={active ? 'font-semibold text-emerald' : 'text-ink'}>
                      {tool.name}
                    </span>
                    {active && <span className="h-1.5 w-1.5 rounded-full bg-emerald" />}
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-ink-muted">{tool.tagline}</p>
                </button>
              );
            })}
          </div>

          {/* Active Tool Request / Response Payloads */}
          <div className="space-y-3 p-4">
            <p className="text-xs leading-relaxed text-ink-muted">{activeTool.description}</p>
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              <CodeBlock
                code={activeTool.requestJson}
                lang="json"
                label="request"
                compact
              />
              <CodeBlock
                code={activeTool.responseJson}
                lang="json"
                label="response"
                compact
              />
            </div>
          </div>
        </div>

        {/* Right: Universal Setup Generator */}
        <div className="flex flex-col justify-between border border-hairline bg-surface lg:col-span-5">
          <div>
            <div className="flex items-center justify-between border-b border-hairline bg-[#0B0B0E] px-4 py-2.5 font-mono text-xs">
              <span className="text-ink">UNIVERSAL MCP SETUP GENERATOR</span>
              <span className="text-emerald">READY</span>
            </div>

            {/* Client Switcher */}
            <div
              role="tablist"
              aria-label="MCP client setup"
              className="flex flex-wrap gap-1 border-b border-hairline bg-[#0B0B0E] px-3 py-2.5"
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
                    className={`border px-2.5 py-1 font-mono text-[11px] transition-colors duration-150 active:scale-[0.97] ${
                      active
                        ? 'border-emerald/55 bg-emerald/10 text-emerald'
                        : 'border-hairline bg-surface text-ink-muted hover:text-ink'
                    }`}
                  >
                    {client.label}
                  </button>
                );
              })}
            </div>

            <div className="space-y-3 p-4">
              <div className="font-mono text-[11px] text-ink-muted">
                Transport: <span className="text-ink">{activeClient.transport}</span>
              </div>

              <CodeBlock
                code={activeClient.snippet}
                lang={activeClient.lang}
                label={activeClient.fileHint}
                badge={activeClient.label}
              />

              <div className="border border-hairline bg-[#0B0B0E] p-3 font-mono text-[11px] text-ink-muted">
                <div className="text-ink">Direct HTTP Discovery</div>
                <div className="mt-1">
                  Run <span className="text-emerald">GET http://127.0.0.1:4319/mcp/info</span> while
                  Nerve is running to fetch live client snippets bound to your active port.
                </div>
              </div>
            </div>
          </div>

          {/* Supported IDEs Monochrome Strip */}
          <div className="border-t border-hairline bg-[#0B0B0E] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-wider text-ink-subtle">
              <span>One-click IDE jump (file:line:col)</span>
              <span>spawn(..., {'{ shell: false }'})</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {SUPPORTED_IDES.map((ide) => (
                <span
                  key={ide}
                  className="border border-hairline bg-surface px-2 py-0.5 font-mono text-[11px] text-ink-muted"
                >
                  {ide}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
