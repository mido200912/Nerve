import type { Anomaly, SourceLocation, Span, SupportedAIAgent, Trace } from '@nerve-xray/shared';
import { formatMs } from './format';

export const AI_AGENTS: Array<{ id: SupportedAIAgent; label: string; isCli: boolean }> = [
  { id: 'antigravity', label: 'Antigravity', isCli: false },
  { id: 'opencode', label: 'OpenCode CLI', isCli: true },
  { id: 'claude-code', label: 'Claude Code CLI', isCli: true },
  { id: 'gemini-cli', label: 'Gemini CLI', isCli: true },
  { id: 'cursor', label: 'Cursor / Windsurf Chat', isCli: false },
];

export interface CollectedIssue {
  key: string;
  trace: Trace;
  anomaly: Anomaly;
  source?: SourceLocation;
  affectedSpans: Span[];
  occurrences: number;
}

function taskChecklistFor(anomaly: Anomaly): string[] {
  switch (anomaly.type) {
    case 'N_PLUS_ONE':
      return [
        '- Identify the loop issuing repeated identical queries per parent item.',
        '- Replace the per-item query with a single batched `WHERE id IN (...)` query, a SQL `JOIN`, or a request-scoped DataLoader.',
        '- Map results back by foreign key in memory.',
      ];
    case 'WATERFALL':
      return [
        '- Identify independent `await` I/O calls running sequentially under the same handler.',
        '- Launch them concurrently using `Promise.all([...])` (or `Promise.allSettled` if partial failure is acceptable).',
        '- Keep dependent steps awaited only after their prerequisite resolves.',
      ];
    case 'SLOW_SPAN':
      return [
        '- Inspect the slow operation, add appropriate caching or timeouts, and verify upstream indexes/payload sizes.',
        '- Move non-critical work off the critical request path if possible.',
      ];
    case 'DUPLICATE_FETCH':
      return [
        '- Deduplicate or memoize identical in-flight requests within the request lifecycle.',
        '- Reuse the shared promise/result across helpers instead of issuing multiple network calls.',
      ];
    case 'UNHANDLED_ERROR':
      return [
        '- Guard nullable/empty query or API results before accessing nested properties.',
        '- Handle expected failure modes explicitly with structured error handling and appropriate status codes.',
      ];
    case 'EVENT_LOOP_BLOCK':
      return [
        '- Move synchronous CPU-intensive computation off the main Node.js event loop.',
        '- Use `worker_threads`, streaming transforms, or periodic async yielding so concurrent requests are not stalled.',
      ];
    case 'MEMORY_SPIKE':
      return [
        '- Avoid buffering unbounded arrays, strings, or payloads in memory during a single request.',
        '- Switch to streaming/pagination and ensure in-memory caches have strict size bounds.',
      ];
    case 'LLM_STORM':
      return [
        '- Merge sequential LLM prompts into fewer calls, batch items, or parallelize independent calls with `Promise.all`.',
        '- Add semantic/response caching to avoid duplicate model invocations inside one request.',
      ];
    case 'EXPENSIVE_LLM':
      return [
        '- Trim system/context prompt tokens or switch routine steps to a smaller/faster model tier.',
        '- Enforce `max_tokens` limits and cache repeated prompt templates.',
      ];
    case 'OVERFETCH_PAYLOAD':
      return [
        '- Replace `SELECT *` with explicit column projections and add cursor/limit pagination.',
        '- Strip heavy unused nested fields before serializing JSON responses.',
      ];
  }
}

function getAffectedSpans(trace: Trace, anomaly: Anomaly): Span[] {
  return anomaly.affectedSpanIds
    .map((id) => trace.spans.find((s) => s.id === id))
    .filter((s): s is Span => Boolean(s));
}

function resolvePrimarySource(
  anomaly: Anomaly,
  affectedSpans: Span[],
): SourceLocation | undefined {
  return anomaly.source ?? affectedSpans.find((s) => Boolean(s.source))?.source;
}

export function buildAiCliCommand(
  agent: SupportedAIAgent,
  trace: Trace,
  anomaly: Anomaly,
): string | null {
  const affectedSpans = getAffectedSpans(trace, anomaly);
  const src = resolvePrimarySource(anomaly, affectedSpans);
  const loc = src ? `${src.displayPath}:${src.line}` : trace.route;
  const instruction = `Use Nerve MCP to inspect trace ${trace.id} and fix the ${anomaly.type} anomaly at ${loc}, then call nerve_replay_and_verify to confirm the fix.`;

  switch (agent) {
    case 'opencode':
      return `opencode run "${instruction}"`;
    case 'claude-code':
      return `claude "${instruction}"`;
    case 'gemini-cli':
      return `gemini "${instruction}"`;
    case 'antigravity':
    case 'cursor':
    case 'windsurf':
      return null;
  }
}

export function buildAiFixPrompt(
  trace: Trace,
  anomaly: Anomaly,
  opts?: { projectRoot?: string; agent?: SupportedAIAgent },
): string {
  const affectedSpans = getAffectedSpans(trace, anomaly);
  const primarySource = resolvePrimarySource(anomaly, affectedSpans);
  const locLine = primarySource
    ? `${primarySource.displayPath}:${primarySource.line}:${primarySource.column} (${primarySource.filePath})`
    : 'unknown source location';

  const lines: string[] = [
    `# Fix ${anomaly.type} in ${trace.method} ${trace.route}`,
    '',
    '## Context',
    `- **Route:** \`${trace.method} ${trace.route}\` (HTTP ${trace.statusCode}, total ${formatMs(trace.durationMs)})`,
    `- **Trace ID:** \`${trace.id}\``,
    `- **Anomaly:** ${anomaly.type} (${anomaly.severity.toUpperCase()}) — ${anomaly.title}`,
    `- **Estimated Savings:** -${formatMs(anomaly.estimatedSavingsMs)}`,
    `- **Source Location:** \`${locLine}\``,
  ];

  if (opts?.projectRoot) {
    lines.push(`- **Project Root:** \`${opts.projectRoot}\``);
  }

  lines.push('', '## Diagnosis', anomaly.description, '', '## Evidence');

  if (affectedSpans.length > 0) {
    lines.push('| Kind | Operation | Start | Duration |', '| --- | --- | ---: | ---: |');
    for (const s of affectedSpans.slice(0, 20)) {
      lines.push(
        `| ${s.kind} | \`${s.name.replace(/\|/g, '\\|')}\` | +${formatMs(s.startTime)} | ${formatMs(s.durationMs)} |`,
      );
    }
    if (affectedSpans.length > 20) {
      lines.push(`| ... | +${affectedSpans.length - 20} more spans | | |`);
    }
    lines.push('');
  }

  const dbSample = affectedSpans.find(
    (s) => s.kind === 'db' && typeof s.attributes['db.statement'] === 'string',
  );
  if (dbSample) {
    lines.push(
      '```sql',
      String(dbSample.attributes['db.statement']),
      '```',
      '',
    );
  } else {
    const httpUrls = affectedSpans
      .filter((s) => s.kind === 'http-out')
      .map((s) => {
        const method = String(s.attributes['http.method'] ?? 'GET');
        const url = String(s.attributes['http.url'] ?? s.name);
        return `${method} ${url}`;
      });
    if (httpUrls.length > 0) {
      lines.push('```text', ...httpUrls.slice(0, 10), '```', '');
    }
  }

  const errSpan = affectedSpans.find((s) => s.error);
  if (errSpan?.error) {
    const excerpt = errSpan.error.stack.split(/\r?\n/).slice(0, 12).join('\n');
    lines.push('### Error Stack Excerpt', '```text', excerpt, '```', '');
  }

  lines.push(
    '## Recommended Fix',
    anomaly.suggestedFix,
    '',
    '## Tasks',
    ...taskChecklistFor(anomaly),
    '',
    'If Nerve MCP is connected, call `nerve_replay_and_verify` with traceId `' +
      trace.id +
      '` after editing to verify the fix.',
    'Provide a minimal, clean diff that resolves this issue while preserving the existing API response shape.',
  );

  return lines.join('\n');
}

export function collectUniqueIssues(traces: Trace[]): CollectedIssue[] {
  const sortedTraces = [...traces].sort((a, b) => b.startedAt - a.startedAt);
  const byKey = new Map<string, CollectedIssue>();

  for (const trace of sortedTraces) {
    for (const anomaly of trace.anomalies) {
      const affectedSpans = getAffectedSpans(trace, anomaly);
      const source = resolvePrimarySource(anomaly, affectedSpans);
      const sourceId = source ? `${source.displayPath}:${source.line}` : anomaly.title;
      const key = `${trace.method} ${trace.route}|${anomaly.type}|${sourceId}`;

      const existing = byKey.get(key);
      if (existing) {
        existing.occurrences += 1;
        continue;
      }

      byKey.set(key, {
        key,
        trace,
        anomaly,
        source,
        affectedSpans,
        occurrences: 1,
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    const sevA = a.anomaly.severity === 'critical' ? 0 : 1;
    const sevB = b.anomaly.severity === 'critical' ? 0 : 1;
    if (sevA !== sevB) return sevA - sevB;
    return b.anomaly.estimatedSavingsMs - a.anomaly.estimatedSavingsMs;
  });
}

export function buildBulkAiFixPrompt(
  traces: Trace[],
  opts?: { projectRoot?: string; scopeLabel?: string },
): string {
  const issues = collectUniqueIssues(traces);
  if (issues.length === 0) {
    return '# No Runtime Issues Detected\n\nAll inspected traces are clean.';
  }

  const criticalCount = issues.filter((i) => i.anomaly.severity === 'critical').length;
  const warningCount = issues.length - criticalCount;
  const totalSavingsMs = issues.reduce((acc, i) => acc + i.anomaly.estimatedSavingsMs, 0);

  const lines: string[] = [
    `# Fix ${issues.length} Runtime ${issues.length === 1 ? 'Issue' : 'Issues'}${opts?.scopeLabel ? ` (${opts.scopeLabel})` : ''}`,
    '',
    '## Executive Summary',
    `- **Unique Issues:** ${issues.length} (${criticalCount} critical, ${warningCount} warning)`,
    `- **Estimated Total Savings:** -${formatMs(totalSavingsMs)}`,
  ];

  if (opts?.projectRoot) {
    lines.push(`- **Project Root:** \`${opts.projectRoot}\``);
  }

  lines.push(
    '',
    '| # | Severity | Route | Type | Source | Est. Savings | Seen |',
    '| ---: | --- | --- | --- | --- | ---: | ---: |',
  );

  issues.forEach((item, idx) => {
    const srcText = item.source
      ? `\`${item.source.displayPath}:${item.source.line}\``
      : 'unknown';
    const savingsText =
      item.anomaly.estimatedSavingsMs > 0
        ? `-${formatMs(item.anomaly.estimatedSavingsMs)}`
        : '—';
    lines.push(
      `| ${idx + 1} | ${item.anomaly.severity.toUpperCase()} | \`${item.trace.method} ${item.trace.route}\` | ${item.anomaly.type} | ${srcText} | ${savingsText} | ${item.occurrences}x |`,
    );
  });

  const replayIds: string[] = [];
  const seenReplay = new Set<string>();

  issues.forEach((item, idx) => {
    const { trace, anomaly, source, affectedSpans } = item;
    if (!seenReplay.has(trace.id)) {
      seenReplay.add(trace.id);
      replayIds.push(trace.id);
    }

    const locLine = source
      ? `${source.displayPath}:${source.line}:${source.column} (${source.filePath})`
      : 'unknown source location';

    lines.push(
      '',
      `## ${idx + 1}. [${anomaly.severity.toUpperCase()}] ${anomaly.type} — ${trace.method} ${trace.route}`,
      `- **Title:** ${anomaly.title}`,
      `- **Trace ID:** \`${trace.id}\` (HTTP ${trace.statusCode}, ${formatMs(trace.durationMs)}, seen ${item.occurrences}x)`,
      `- **Source Location:** \`${locLine}\``,
      `- **Estimated Savings:** -${formatMs(anomaly.estimatedSavingsMs)}`,
      '',
      '**Diagnosis:** ' + anomaly.description,
    );

    const dbSample = affectedSpans.find(
      (s) => s.kind === 'db' && typeof s.attributes['db.statement'] === 'string',
    );
    if (dbSample) {
      lines.push('', '```sql', String(dbSample.attributes['db.statement']), '```');
    } else {
      const httpUrls = affectedSpans
        .filter((s) => s.kind === 'http-out')
        .map((s) => {
          const method = String(s.attributes['http.method'] ?? 'GET');
          const url = String(s.attributes['http.url'] ?? s.name);
          return `${method} ${url}`;
        });
      if (httpUrls.length > 0) {
        lines.push('', '```text', ...httpUrls.slice(0, 6), '```');
      }
    }

    const errSpan = affectedSpans.find((s) => s.error);
    if (errSpan?.error) {
      const excerpt = errSpan.error.stack.split(/\r?\n/).slice(0, 10).join('\n');
      lines.push('', '**Error Stack Excerpt:**', '```text', excerpt, '```');
    }

    lines.push(
      '',
      '**Recommended Fix:** ' + anomaly.suggestedFix,
      '',
      '**Tasks:**',
      ...taskChecklistFor(anomaly),
    );
  });

  lines.push(
    '',
    '## Verification',
    'After fixing all issues above, preserve each endpoint\'s existing API response shape and provide minimal, clean diffs.',
    `If Nerve MCP is connected, verify your fixes by calling \`nerve_replay_and_verify\` for these trace IDs: ${replayIds.map((id) => `\`${id}\``).join(', ')}.`,
  );

  return lines.join('\n');
}
