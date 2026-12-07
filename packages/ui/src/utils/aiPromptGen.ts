import type { Anomaly, Span, Trace } from '@nerve-xray/shared';
import { formatMs } from './format';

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
  }
}

export function buildAiFixPrompt(
  trace: Trace,
  anomaly: Anomaly,
  opts?: { projectRoot?: string },
): string {
  const affectedSpans = anomaly.affectedSpanIds
    .map((id) => trace.spans.find((s) => s.id === id))
    .filter((s): s is Span => Boolean(s));

  const primarySource = anomaly.source ?? affectedSpans[0]?.source;
  const locLine = primarySource
    ? `${primarySource.displayPath}:${primarySource.line}:${primarySource.column} (${primarySource.filePath})`
    : 'unknown source location';

  const lines: string[] = [
    `# Fix ${anomaly.type} in ${trace.method} ${trace.route}`,
    '',
    '## Context',
    `- **Route:** \`${trace.method} ${trace.route}\` (HTTP ${trace.statusCode}, total ${formatMs(trace.durationMs)})`,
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
    'Provide a minimal, clean diff that resolves this issue while preserving the existing API response shape.',
  );

  return lines.join('\n');
}
