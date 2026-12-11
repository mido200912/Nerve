import { useMemo, useState } from 'react';
import { Check, Copy, Database, ShieldAlert, Sparkles } from 'lucide-react';

interface PresetQuery {
  id: string;
  label: string;
  sql: string;
}

const SQL_PRESETS: PresetQuery[] = [
  {
    id: 'n1',
    label: 'Unindexed WHERE + SELECT *',
    sql: 'SELECT * FROM order_items WHERE order_id = 1042 ORDER BY created_at DESC;',
  },
  {
    id: 'like',
    label: 'Leading wildcard LIKE',
    sql: "SELECT id, name, sku FROM products WHERE title LIKE '%adapter%' OR category_id = 9;",
  },
  {
    id: 'drop',
    label: 'Blocked mutation check',
    sql: 'SELECT * FROM users; DROP TABLE users;',
  },
];

function isSafeReadOnlySelect(sql: string): boolean {
  const trimmed = sql.trim();
  if (!trimmed) return false;
  if (/--|\/\*/.test(trimmed)) return false;
  const withoutTrailing = trimmed.replace(/;\s*$/, '');
  if (withoutTrailing.includes(';')) return false;
  if (!/^(select|with)\b/i.test(withoutTrailing)) return false;
  if (
    /\b(insert|update|delete|drop|alter|truncate|create|grant|revoke|attach|detach|pragma|copy|call|exec|execute|merge|replace|vacuum|reindex)\b/i.test(
      withoutTrailing,
    )
  ) {
    return false;
  }
  return true;
}

function explainSqlHeuristic(sql: string): {
  safe: boolean;
  fullTableScan: boolean;
  summary: string;
  notes: string[];
  indexes: string[];
} {
  if (!isSafeReadOnlySelect(sql)) {
    return {
      safe: false,
      fullTableScan: false,
      summary: 'Blocked by safety guard: only single read-only SELECT or WITH queries are permitted.',
      notes: [
        'Statements with mutating DDL/DML keywords, comments, or chained semicolons are rejected before touching any database.',
      ],
      indexes: [],
    };
  }

  const fromMatch = /\bfrom\s+["`[]?([a-zA-Z_][a-zA-Z0-9_]*)["`\]]?/i.exec(sql);
  const table = fromMatch?.[1] ?? 'target_table';
  const whereMatch = /\bwhere\s+([\s\S]+?)(?:\border\s+by\b|\bgroup\s+by\b|\blimit\b|$)/i.exec(sql);
  const orderMatch = /\border\s+by\s+([\s\S]+?)(?:\blimit\b|$)/i.exec(sql);

  const whereCols: string[] = [];
  if (whereMatch?.[1]) {
    const colMatches = whereMatch[1].matchAll(/\b(?:[a-zA-Z_][a-zA-Z0-9_]*\.)?([a-zA-Z_][a-zA-Z0-9_]*)\s*(?:=|in\b|like\b|>|<|>=|<=)/gi);
    for (const m of colMatches) {
      const col = m[1]!;
      if (!whereCols.includes(col) && !/^(and|or|not|null|true|false)$/i.test(col)) {
        whereCols.push(col);
      }
    }
  }
  if (orderMatch?.[1]) {
    const orderCol = /\b(?:[a-zA-Z_][a-zA-Z0-9_]*\.)?([a-zA-Z_][a-zA-Z0-9_]*)/i.exec(orderMatch[1]);
    if (orderCol?.[1] && !whereCols.includes(orderCol[1])) {
      whereCols.push(orderCol[1]);
    }
  }

  const hasSelectStar = /\bselect\s+\*/i.test(sql);
  const hasLeadingLike = /\blike\s+'%[^']*'/i.test(sql);
  const hasOr = /\bor\b/i.test(whereMatch?.[1] ?? '');
  const missingWhere = !whereMatch;
  const fullTableScan = hasSelectStar || missingWhere || hasLeadingLike || whereCols.length > 0;

  const notes: string[] = [];
  if (hasSelectStar) {
    notes.push('SELECT * overfetches every column; project only the columns returned by the handler.');
  }
  if (missingWhere) {
    notes.push('Missing WHERE predicate forces a sequential scan across the entire relation.');
  }
  if (hasLeadingLike) {
    notes.push("Leading wildcard LIKE '%...' cannot use standard B-tree indexes; consider pg_trgm GIN indexing.");
  }
  if (hasOr) {
    notes.push('OR conditions across distinct columns often prevent single B-tree index usage; evaluate UNION ALL.');
  }
  if (notes.length === 0) {
    notes.push('Filtered SELECT with constrained predicates detected.');
  }

  const indexes: string[] = [];
  if (whereCols.length > 0 && !hasLeadingLike) {
    const colsJoined = whereCols.slice(0, 3).join(', ');
    const idxName = `idx_${table}_${whereCols.slice(0, 3).join('_')}`.toLowerCase();
    indexes.push(`CREATE INDEX CONCURRENTLY ${idxName} ON ${table} (${colsJoined});`);
  }

  return {
    safe: true,
    fullTableScan,
    summary: fullTableScan
      ? `Sequential scan risk on "${table}" (${whereCols.length > 0 ? `filtered on ${whereCols.join(', ')}` : 'unbounded scan'})`
      : `Bounded lookup on "${table}"`,
    notes,
    indexes,
  };
}

export function SqlAndIdeSection() {
  const [sql, setSql] = useState(SQL_PRESETS[0]!.sql);
  const [copiedDdl, setCopiedDdl] = useState(false);
  const [ideNotice, setIdeNotice] = useState<string | null>(null);

  const analysis = useMemo(() => explainSqlHeuristic(sql), [sql]);

  const handleCopyDdl = async (ddl: string) => {
    try {
      await navigator.clipboard.writeText(ddl);
      setCopiedDdl(true);
      window.setTimeout(() => setCopiedDdl(false), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <section id="sql-ide" className="mx-auto max-w-[1280px] px-4 py-20 sm:px-6 lg:px-10 lg:py-24">
      <div className="max-w-[740px]">
        <h2 className="font-display text-3xl font-semibold tracking-tightest text-ink sm:text-5xl">
          Fix SQL plans and inspect anomalies inside your editor.
        </h2>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
          Run read-only query analysis directly in your terminal or browser, and surface live bottlenecks right above the offending line in VS Code, Cursor, or Antigravity.
        </p>
      </div>

      <div className="mt-12 grid grid-cols-1 gap-10 border-t border-hairline pt-10 lg:grid-cols-12 lg:gap-0">
        {/* Left: Interactive SQL Explain Playground */}
        <div className="min-w-0 space-y-4 lg:col-span-6 lg:border-r lg:border-hairline lg:pr-10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-ink">
              <Database className="h-3.5 w-3.5 text-amber" strokeWidth={1.5} />
              <span>Interactive SQL EXPLAIN analyzer</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SQL_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setSql(preset.sql)}
                  className={`rounded-md px-2.5 py-1 font-mono text-[11px] transition-colors ${
                    sql === preset.sql
                      ? 'bg-elevated text-ink ring-1 ring-hairline-strong'
                      : 'text-ink-muted hover:bg-stage hover:text-ink'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <textarea
            value={sql}
            onChange={(e) => setSql(e.target.value)}
            rows={3}
            spellCheck={false}
            aria-label="SQL query to analyze"
            className="w-full resize-none rounded-lg border border-hairline-strong bg-codebg p-3.5 font-mono text-xs leading-relaxed text-ink focus:border-ink-muted focus:outline-none"
          />

          <div className="space-y-3 border-t border-hairline pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs text-ink">{analysis.summary}</span>
              {!analysis.safe ? (
                <span className="inline-flex items-center gap-1 rounded bg-crimson/15 px-2 py-0.5 font-mono text-[11px] text-crimson ring-1 ring-crimson/40">
                  <ShieldAlert className="h-3 w-3" strokeWidth={1.5} />
                  Rejected
                </span>
              ) : (
                <span
                  className={`rounded px-2 py-0.5 font-mono text-[11px] ring-1 ${
                    analysis.fullTableScan
                      ? 'bg-amber/15 text-amber ring-amber/40'
                      : 'bg-emerald/15 text-emerald ring-emerald/40'
                  }`}
                >
                  {analysis.fullTableScan ? 'Full table scan' : 'Indexed lookup'}
                </span>
              )}
            </div>

            <ul className="space-y-1 text-xs leading-relaxed text-ink-muted">
              {analysis.notes.map((n, i) => (
                <li key={i}>- {n}</li>
              ))}
            </ul>

            {analysis.indexes.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="font-mono text-[11px] text-emerald">
                  Suggested index DDL
                </div>
                {analysis.indexes.map((ddl) => (
                  <div
                    key={ddl}
                    className="flex items-center justify-between gap-3 rounded-lg border border-hairline bg-codebg px-3 py-2 font-mono text-[11px] text-emerald"
                  >
                    <span className="break-all">{ddl}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyDdl(ddl)}
                      className="shrink-0 text-ink-muted transition-colors hover:text-ink"
                      aria-label="Copy CREATE INDEX DDL"
                    >
                      {copiedDdl ? (
                        <Check className="h-3.5 w-3.5 text-emerald" strokeWidth={1.75} />
                      ) : (
                        <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Authentic Inline CodeLens IDE Preview */}
        <div className="min-w-0 space-y-4 lg:col-span-6 lg:pl-10">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-ink">
            <span>Zero-dependency IDE CodeLens extension</span>
            <span className="font-mono text-[11px] text-ink-subtle">
              packages/vscode-extension
            </span>
          </div>

          <div className="overflow-hidden rounded-lg border border-hairline-strong bg-codebg">
            {/* Editor Tab Header */}
            <div className="flex items-center justify-between border-b border-hairline bg-stage px-3.5 py-2 font-mono text-[11px]">
              <span className="text-ink">src/routes/orders.ts</span>
              <span className="text-ink-subtle">TypeScript</span>
            </div>

            {/* Editor Body */}
            <div className="overflow-x-auto px-4 py-3.5 font-mono text-[12px] leading-[1.65] tabular-nums">
              <div className="text-ink-muted">
                <span className="mr-4 inline-block w-5 text-right text-ink-subtle">38</span>
                <span>const orders = await db.query(&apos;SELECT * FROM orders WHERE user_id = $1&apos;, [id]);</span>
              </div>
              <div className="text-ink-muted">
                <span className="mr-4 inline-block w-5 text-right text-ink-subtle">39</span>
                <span>for (const order of orders) &#123;</span>
              </div>

              {/* Real Inline CodeLens Line */}
              <div className="my-0.5 flex flex-wrap items-center gap-2 pl-9 text-[11px] text-ink-subtle">
                <span className="text-crimson font-medium">
                  Nerve: N_PLUS_ONE (-396ms est.)
                </span>
                <span>|</span>
                <button
                  type="button"
                  onClick={() => {
                    setIdeNotice('Opening http://localhost:4319 focused on trace tr_94f8e1a2');
                    window.setTimeout(() => setIdeNotice(null), 2600);
                  }}
                  className="underline decoration-dotted underline-offset-2 transition-colors hover:text-ink"
                >
                  Open X-Ray
                </button>
                <span>|</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard
                      ?.writeText(
                        'Batch loop query in src/routes/orders.ts:40 using SELECT * FROM order_items WHERE order_id = ANY($1).',
                      )
                      .catch(() => {});
                    setIdeNotice('Copied surgical AI fix prompt to clipboard');
                    window.setTimeout(() => setIdeNotice(null), 2600);
                  }}
                  className="underline decoration-dotted underline-offset-2 transition-colors hover:text-ink"
                >
                  Copy AI Fix
                </button>
              </div>

              <div className="relative rounded bg-crimson/10 px-1 text-ink">
                <span className="mr-3 inline-block w-5 text-right text-crimson">40</span>
                <span className="underline decoration-crimson decoration-wavy underline-offset-4">
                  &nbsp;&nbsp;order.items = await db.query(&apos;SELECT * FROM order_items WHERE order_id = $1&apos;, [order.id]);
                </span>
              </div>
              <div className="text-ink-muted">
                <span className="mr-4 inline-block w-5 text-right text-ink-subtle">41</span>
                <span>&#125;</span>
              </div>
              <div className="text-ink-muted">
                <span className="mr-4 inline-block w-5 text-right text-ink-subtle">42</span>
                <span>return res.json(&#123; orders &#125;);</span>
              </div>
            </div>

            {ideNotice && (
              <div className="border-t border-hairline bg-emerald/10 px-3.5 py-1.5 font-mono text-[11px] text-emerald flex items-center gap-1.5">
                <Sparkles className="h-3 w-3 shrink-0" strokeWidth={1.5} />
                <span>{ideNotice}</span>
              </div>
            )}

            {/* Editor Status Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-stage px-3.5 py-1.5 font-mono text-[10.5px] text-ink-muted">
              <span className="text-crimson">Nerve: 1.4ms lag | 1 critical issue</span>
              <span>Ln 40, Col 22 | localhost:4319 connected</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
