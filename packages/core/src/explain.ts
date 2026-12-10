import type { SqlExplainResult } from '@nerve-xray/shared';

export interface ExplainSqlOptions {
  executor?: (
    explainSql: string,
  ) => Promise<{ engine: SqlExplainResult['engine']; rawPlan: unknown }>;
  engineHint?: SqlExplainResult['engine'];
}

const UNSAFE_SQL_ERROR =
  'Unsafe SQL: only single read-only SELECT queries can be explained';

const FORBIDDEN_KEYWORDS_RE =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|ATTACH|DETACH|PRAGMA|COPY|CALL|EXEC|EXECUTE|MERGE|REPLACE|VACUUM|REINDEX|INTO)\b/i;

const SQL_CLAUSE_KEYWORDS = new Set([
  'WHERE',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'OUTER',
  'CROSS',
  'NATURAL',
  'ON',
  'USING',
  'GROUP',
  'ORDER',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'UNION',
  'EXCEPT',
  'INTERSECT',
  'AS',
  'SET',
  'VALUES',
  'AND',
  'OR',
  'NOT',
  'NULL',
  'TRUE',
  'FALSE',
  'IS',
  'IN',
  'LIKE',
  'ILIKE',
  'BETWEEN',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
  'ASC',
  'DESC',
  'SELECT',
  'FROM',
  'DISTINCT',
  'EXISTS',
  'ANY',
  'ALL',
]);

/**
 * Masks simple single-quoted SQL string literals (without backslashes) so
 * literal values like `'delete'` do not trigger false-positive keyword checks,
 * while leaving unquoted clauses and backslash-escaped quotes intact for inspection.
 */
function maskSafeStringLiterals(sql: string): string {
  return sql.replace(/'(?:''|[^'\\])*'/g, "''");
}

/**
 * Strictly validates that `sql` is a single read-only `SELECT` or `WITH ... SELECT`
 * statement with no SQL comments, stacked statements, or mutating keywords.
 */
export function isSafeReadOnlySelect(sql: string): boolean {
  if (typeof sql !== 'string') return false;
  const trimmed = sql.trim();
  if (trimmed.length === 0) return false;

  // Reject SQL comments that can hide chained statements or obfuscate keywords.
  if (
    trimmed.includes('--') ||
    trimmed.includes('/*') ||
    trimmed.includes('*/')
  ) {
    return false;
  }

  // Allow at most one optional trailing semicolon.
  const body = trimmed.endsWith(';')
    ? trimmed.slice(0, -1).trimEnd()
    : trimmed;
  if (body.length === 0 || body.includes(';')) {
    return false;
  }

  const startsWithSelect = /^SELECT\s+\S/i.test(body);
  const startsWithWith = /^WITH\s+\S/i.test(body);
  if (!startsWithSelect && !startsWithWith) {
    return false;
  }

  const masked = maskSafeStringLiterals(body);

  if (startsWithWith && !/\bSELECT\s+\S/i.test(masked)) {
    return false;
  }

  if (FORBIDDEN_KEYWORDS_RE.test(masked)) {
    return false;
  }

  return true;
}

function cleanIdentifier(raw: string): string {
  return raw.replace(/^[`"\[]|[`"\]]$/g, '').trim();
}

function sanitizeIndexPart(ident: string): string {
  return ident.replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
}

function extractClauseBody(sql: string, clauseRegex: RegExp): string | null {
  const match = clauseRegex.exec(sql);
  return match && match[1] ? match[1].trim() : null;
}

function addColumnCandidate(
  tableColumns: Map<string, string[]>,
  aliasToTable: Map<string, string>,
  primaryTable: string | null,
  rawAlias: string | undefined,
  rawCol: string | undefined,
): void {
  if (!rawCol) return;
  const col = cleanIdentifier(rawCol);
  if (!col || SQL_CLAUSE_KEYWORDS.has(col.toUpperCase()) || /^\d+$/.test(col)) {
    return;
  }

  let table = primaryTable;
  if (rawAlias) {
    const aliasClean = cleanIdentifier(rawAlias).toLowerCase();
    table = aliasToTable.get(aliasClean) ?? primaryTable;
  }
  if (!table) return;

  let list = tableColumns.get(table);
  if (!list) {
    list = [];
    tableColumns.set(table, list);
  }
  if (!list.includes(col) && list.length < 4) {
    list.push(col);
  }
}

/**
 * Analyzes SQL structure heuristically to detect potential full table scans
 * and generate concrete `CREATE INDEX` suggestions and optimization notes.
 */
export function heuristicExplainSql(sql: string): SqlExplainResult {
  const normalized = sql.trim().replace(/;+\s*$/, '');
  const masked = maskSafeStringLiterals(normalized);

  const aliasToTable = new Map<string, string>();
  const tables: string[] = [];
  let primaryTable: string | null = null;

  const fromMatch =
    /\bFROM\s+([`"\[]?[a-zA-Z_][\w.$]*[`"\]]?)(?:\s+(?:AS\s+)?([a-zA-Z_]\w*))?/i.exec(
      masked,
    );
  if (fromMatch && fromMatch[1]) {
    primaryTable = cleanIdentifier(fromMatch[1]);
    tables.push(primaryTable);
    aliasToTable.set(primaryTable.toLowerCase(), primaryTable);
    const shortName = primaryTable.split('.').pop();
    if (shortName) {
      aliasToTable.set(shortName.toLowerCase(), primaryTable);
    }
    if (
      fromMatch[2] &&
      !SQL_CLAUSE_KEYWORDS.has(fromMatch[2].toUpperCase())
    ) {
      aliasToTable.set(fromMatch[2].toLowerCase(), primaryTable);
    }
  }

  const joinRegex =
    /\bJOIN\s+([`"\[]?[a-zA-Z_][\w.$]*[`"\]]?)(?:\s+(?:AS\s+)?([a-zA-Z_]\w*))?/gi;
  let joinMatch: RegExpExecArray | null;
  while ((joinMatch = joinRegex.exec(masked)) !== null) {
    const joinedTable = cleanIdentifier(joinMatch[1]);
    if (!tables.includes(joinedTable)) {
      tables.push(joinedTable);
    }
    aliasToTable.set(joinedTable.toLowerCase(), joinedTable);
    const shortName = joinedTable.split('.').pop();
    if (shortName) {
      aliasToTable.set(shortName.toLowerCase(), joinedTable);
    }
    if (
      joinMatch[2] &&
      !SQL_CLAUSE_KEYWORDS.has(joinMatch[2].toUpperCase())
    ) {
      aliasToTable.set(joinMatch[2].toLowerCase(), joinedTable);
    }
  }

  const hasSelectStar = /\bSELECT\s+(?:DISTINCT\s+)?(?:\*|\w+\.\*)/i.test(
    masked,
  );
  const whereBody = extractClauseBody(
    masked,
    /\bWHERE\s+([\s\S]+?)(?=\b(?:GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT|OFFSET|UNION|EXCEPT|INTERSECT)\b|$)/i,
  );
  const hasWhere = whereBody !== null && whereBody.length > 0;
  const hasLeadingWildcardLike = /\bLIKE\s+'%/i.test(normalized);
  const hasOrInWhere = whereBody ? /\bOR\b/i.test(whereBody) : false;

  const groupByBody = extractClauseBody(
    masked,
    /\bGROUP\s+BY\s+([\s\S]+?)(?=\b(?:HAVING|ORDER\s+BY|LIMIT|OFFSET|UNION|EXCEPT|INTERSECT)\b|$)/i,
  );
  const orderByBody = extractClauseBody(
    masked,
    /\bORDER\s+BY\s+([\s\S]+?)(?=\b(?:LIMIT|OFFSET|UNION|EXCEPT|INTERSECT)\b|$)/i,
  );

  const tableColumns = new Map<string, string[]>();

  if (whereBody) {
    const condRegex =
      /(?:([a-zA-Z_]\w*)\.)?([a-zA-Z_]\w*)\s*(?:=|!=|<>|>=|<=|>|<|\bIN\s*\(|\bIS\s+(?:NOT\s+)?NULL\b|\bBETWEEN\b)/gi;
    let condMatch: RegExpExecArray | null;
    while ((condMatch = condRegex.exec(whereBody)) !== null) {
      addColumnCandidate(
        tableColumns,
        aliasToTable,
        primaryTable,
        condMatch[1],
        condMatch[2],
      );
    }

    const prefixLikeRegex =
      /(?:([a-zA-Z_]\w*)\.)?([a-zA-Z_]\w*)\s+(?:I?LIKE)\s+'/gi;
    let likeMatch: RegExpExecArray | null;
    while ((likeMatch = prefixLikeRegex.exec(normalized)) !== null) {
      // Skip leading wildcard LIKE '%...' since B-tree index cannot satisfy it.
      const afterQuote = normalized.slice(
        likeMatch.index + likeMatch[0].length,
      );
      if (!afterQuote.startsWith('%')) {
        addColumnCandidate(
          tableColumns,
          aliasToTable,
          primaryTable,
          likeMatch[1],
          likeMatch[2],
        );
      }
    }
  }

  const joinOnMatches: string[] = [];
  const joinOnRegex =
    /\bON\s+([\s\S]+?)(?=\b(?:JOIN|INNER|LEFT|RIGHT|FULL|CROSS|WHERE|GROUP\s+BY|ORDER\s+BY|LIMIT|OFFSET)\b|$)/gi;
  let onMatch: RegExpExecArray | null;
  while ((onMatch = joinOnRegex.exec(masked)) !== null) {
    joinOnMatches.push(onMatch[1]);
    const eqRegex =
      /(?:([a-zA-Z_]\w*)\.)?([a-zA-Z_]\w*)\s*=\s*(?:([a-zA-Z_]\w*)\.)?([a-zA-Z_]\w*)/gi;
    let eqMatch: RegExpExecArray | null;
    while ((eqMatch = eqRegex.exec(onMatch[1])) !== null) {
      addColumnCandidate(
        tableColumns,
        aliasToTable,
        primaryTable,
        eqMatch[1],
        eqMatch[2],
      );
      addColumnCandidate(
        tableColumns,
        aliasToTable,
        primaryTable,
        eqMatch[3],
        eqMatch[4],
      );
    }
  }

  if (groupByBody) {
    for (const part of groupByBody.split(',')) {
      const colMatch = /^\s*(?:([a-zA-Z_]\w*)\.)?([a-zA-Z_]\w*)\s*$/.exec(
        part,
      );
      if (colMatch) {
        addColumnCandidate(
          tableColumns,
          aliasToTable,
          primaryTable,
          colMatch[1],
          colMatch[2],
        );
      }
    }
  }

  if (orderByBody) {
    for (const part of orderByBody.split(',')) {
      const colMatch =
        /^\s*(?:([a-zA-Z_]\w*)\.)?([a-zA-Z_]\w*)(?:\s+(?:ASC|DESC))?(?:\s+NULLS\s+(?:FIRST|LAST))?\s*$/i.exec(
          part,
        );
      if (colMatch) {
        addColumnCandidate(
          tableColumns,
          aliasToTable,
          primaryTable,
          colMatch[1],
          colMatch[2],
        );
      }
    }
  }

  const suggestedIndexes: string[] = [];
  for (const [table, cols] of tableColumns.entries()) {
    if (cols.length === 0) continue;
    const idxName = `idx_${sanitizeIndexPart(table)}_${cols.map(sanitizeIndexPart).join('_')}`;
    const stmt = `CREATE INDEX ${idxName} ON ${table} (${cols.join(', ')});`;
    if (!suggestedIndexes.includes(stmt)) {
      suggestedIndexes.push(stmt);
    }
  }

  const fullTableScan = hasSelectStar || !hasWhere || hasLeadingWildcardLike;

  const notes: string[] = [];
  if (hasSelectStar) {
    notes.push(
      'Avoid SELECT * — project only needed columns to reduce I/O and allow covering index scans.',
    );
  }
  if (!hasWhere) {
    notes.push(
      'Missing WHERE clause will scan the full table; add a selective filter or LIMIT.',
    );
  }
  if (hasLeadingWildcardLike) {
    notes.push(
      "Leading wildcard in LIKE '%...' prevents standard B-tree index usage; consider trigram or full-text search.",
    );
  }
  if (hasOrInWhere) {
    notes.push(
      'OR condition in WHERE can defeat single-index lookups; consider UNION ALL or separate indexed predicates.',
    );
  }
  if (orderByBody) {
    notes.push(
      'ORDER BY detected — include sort columns at the tail of a composite index to avoid an explicit sort.',
    );
  }
  if (groupByBody) {
    notes.push(
      'GROUP BY detected — indexing grouping columns can speed up aggregation.',
    );
  }
  if (joinOnMatches.length > 0) {
    notes.push(
      'JOIN detected — verify foreign-key and join columns are indexed on both tables.',
    );
  }
  if (notes.length === 0) {
    notes.push(
      'Query has selective predicates and avoids obvious full-scan SQL anti-patterns.',
    );
  }

  const targetDesc = primaryTable ? ` on ${primaryTable}` : '';
  const planSummary = fullTableScan
    ? `Heuristic warning: potential full table scan${targetDesc}`
    : `Heuristic index-friendly plan${targetDesc}`;

  return {
    sql,
    engine: 'heuristic',
    planSummary,
    fullTableScan,
    suggestedIndexes,
    notes,
    rawPlan: {
      mode: 'heuristic',
      primaryTable,
      tables,
      hasSelectStar,
      hasWhere,
      hasLeadingWildcardLike,
      hasOrInWhere,
      hasOrderBy: Boolean(orderByBody),
      hasGroupBy: Boolean(groupByBody),
      joinCount: joinOnMatches.length,
    },
  };
}

interface ParsedLivePlan {
  planSummary: string;
  fullTableScan: boolean;
  estimatedRows?: number;
  executionTimeMs?: number;
  notes: string[];
}

function parsePostgresRawPlan(rawPlan: unknown): ParsedLivePlan {
  let rootObj: Record<string, unknown> | null = null;
  let parsed = rawPlan;
  if (typeof rawPlan === 'string') {
    try {
      parsed = JSON.parse(rawPlan);
    } catch {
      parsed = rawPlan;
    }
  }

  if (Array.isArray(parsed) && parsed.length > 0 && isRecord(parsed[0])) {
    rootObj = parsed[0];
  } else if (isRecord(parsed)) {
    rootObj = parsed;
  }

  if (!rootObj) {
    return parseGenericRawPlan(rawPlan);
  }

  const rootPlan = isRecord(rootObj['Plan']) ? rootObj['Plan'] : rootObj;
  const executionTimeMs =
    typeof rootObj['Execution Time'] === 'number'
      ? rootObj['Execution Time']
      : typeof rootPlan['Actual Total Time'] === 'number'
        ? rootPlan['Actual Total Time']
        : undefined;
  const estimatedRows =
    typeof rootPlan['Plan Rows'] === 'number'
      ? rootPlan['Plan Rows']
      : undefined;

  const summaries: string[] = [];
  let fullTableScan = false;
  const notes: string[] = [];

  const visit = (node: Record<string, unknown>): void => {
    const nodeType =
      typeof node['Node Type'] === 'string' ? node['Node Type'] : '';
    const rel =
      typeof node['Relation Name'] === 'string' ? node['Relation Name'] : '';
    const rows =
      typeof node['Plan Rows'] === 'number' ? node['Plan Rows'] : undefined;

    if (nodeType) {
      const label = rel ? `${nodeType} on ${rel}` : nodeType;
      summaries.push(rows !== undefined ? `${label} (est. ${rows} rows)` : label);
    }

    if (/\bSeq Scan\b/i.test(nodeType) || /\bSCAN\b/i.test(nodeType)) {
      fullTableScan = true;
      notes.push(
        `Postgres planner chose ${nodeType}${rel ? ` on ${rel}` : ''}; an index may eliminate this sequential scan.`,
      );
    }

    const children = node['Plans'];
    if (Array.isArray(children)) {
      for (const child of children) {
        if (isRecord(child)) visit(child);
      }
    }
  };

  visit(rootPlan);

  return {
    planSummary:
      summaries.length > 0
        ? summaries.join(' -> ')
        : 'Postgres EXPLAIN (FORMAT JSON) plan captured',
    fullTableScan,
    estimatedRows,
    executionTimeMs,
    notes,
  };
}

function parseSqliteRawPlan(rawPlan: unknown): ParsedLivePlan {
  const details: string[] = [];

  if (typeof rawPlan === 'string') {
    for (const line of rawPlan.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) details.push(trimmed);
    }
  } else if (Array.isArray(rawPlan)) {
    for (const item of rawPlan) {
      if (typeof item === 'string') {
        if (item.trim()) details.push(item.trim());
      } else if (isRecord(item)) {
        const detail = item['detail'] ?? item['DETAIL'] ?? item['plan'];
        if (typeof detail === 'string' && detail.trim()) {
          details.push(detail.trim());
        }
      }
    }
  } else if (isRecord(rawPlan)) {
    const detail = rawPlan['detail'] ?? rawPlan['DETAIL'];
    if (typeof detail === 'string' && detail.trim()) {
      details.push(detail.trim());
    }
  }

  let fullTableScan = false;
  const notes: string[] = [];
  for (const line of details) {
    if (
      /\bSCAN(?:\s+TABLE)?\b/i.test(line) &&
      !/\bUSING\s+(?:COVERING\s+)?INDEX\b/i.test(line)
    ) {
      fullTableScan = true;
      notes.push(`SQLite reported full table scan: ${line}`);
    }
  }

  return {
    planSummary:
      details.length > 0
        ? details.join(' | ')
        : 'SQLite EXPLAIN QUERY PLAN captured',
    fullTableScan,
    notes,
  };
}

function parseMysqlRawPlan(rawPlan: unknown): ParsedLivePlan {
  let parsed = rawPlan;
  if (typeof rawPlan === 'string') {
    try {
      parsed = JSON.parse(rawPlan);
    } catch {
      parsed = rawPlan;
    }
  }

  let fullTableScan = false;
  let estimatedRows: number | undefined;
  let executionTimeMs: number | undefined;
  const summaries: string[] = [];
  const notes: string[] = [];

  const visit = (val: unknown): void => {
    if (Array.isArray(val)) {
      for (const item of val) visit(item);
      return;
    }
    if (!isRecord(val)) return;

    if (typeof val['EXPLAIN'] === 'string') {
      try {
        visit(JSON.parse(val['EXPLAIN']));
        return;
      } catch {
        // ignore unparseable nested string
      }
    }

    const accessType =
      typeof val['access_type'] === 'string'
        ? val['access_type']
        : typeof val['type'] === 'string'
          ? val['type']
          : undefined;
    const tableName =
      typeof val['table_name'] === 'string'
        ? val['table_name']
        : typeof val['table'] === 'string'
          ? val['table']
          : undefined;
    const rows =
      typeof val['rows_examined_per_scan'] === 'number'
        ? val['rows_examined_per_scan']
        : typeof val['rows'] === 'number'
          ? val['rows']
          : undefined;

    if (rows !== undefined && estimatedRows === undefined) {
      estimatedRows = rows;
    }
    if (
      typeof val['executionTimeMs'] === 'number' &&
      executionTimeMs === undefined
    ) {
      executionTimeMs = val['executionTimeMs'];
    }

    if (accessType) {
      const desc = tableName
        ? `${tableName}: ${accessType}`
        : `access_type=${accessType}`;
      summaries.push(rows !== undefined ? `${desc} (${rows} rows)` : desc);
      if (accessType.toUpperCase() === 'ALL') {
        fullTableScan = true;
        notes.push(
          `MySQL reported access_type=ALL${tableName ? ` on ${tableName}` : ''} (full table scan).`,
        );
      }
    }

    for (const child of Object.values(val)) {
      if (typeof child === 'object' && child !== null) {
        visit(child);
      }
    }
  };

  visit(parsed);

  if (summaries.length === 0) {
    return parseGenericRawPlan(rawPlan);
  }

  return {
    planSummary: summaries.join(' -> '),
    fullTableScan,
    estimatedRows,
    executionTimeMs,
    notes,
  };
}

function parseGenericRawPlan(rawPlan: unknown): ParsedLivePlan {
  let text = '';
  if (typeof rawPlan === 'string') {
    text = rawPlan;
  } else {
    try {
      text = JSON.stringify(rawPlan) ?? '';
    } catch {
      text = String(rawPlan);
    }
  }
  const fullTableScan =
    /\b(?:Seq Scan|SCAN TABLE|SCAN\s+\w+)\b/i.test(text) ||
    /"(?:access_type|type)"\s*:\s*"ALL"/i.test(text);

  return {
    planSummary: text.slice(0, 240) || 'EXPLAIN plan captured',
    fullTableScan,
    notes: fullTableScan
      ? ['Live EXPLAIN plan indicates a sequential/full table scan.']
      : [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function buildExplainStatement(
  cleanSql: string,
  engineHint?: SqlExplainResult['engine'],
): string {
  switch (engineHint) {
    case 'sqlite':
      return `EXPLAIN QUERY PLAN ${cleanSql}`;
    case 'mysql':
      return `EXPLAIN FORMAT=JSON ${cleanSql}`;
    case 'postgres':
    default:
      return `EXPLAIN (FORMAT JSON) ${cleanSql}`;
  }
}

/**
 * Safely explains a single read-only `SELECT` (or `WITH ... SELECT`) query,
 * optionally delegating to a live database `EXPLAIN` executor and combining
 * live plan insights with heuristic index recommendations.
 */
export async function explainSqlQuery(
  sql: string,
  opts?: ExplainSqlOptions,
): Promise<SqlExplainResult> {
  if (!isSafeReadOnlySelect(sql)) {
    throw new Error(UNSAFE_SQL_ERROR);
  }

  const heuristic = heuristicExplainSql(sql);

  if (!opts?.executor) {
    return heuristic;
  }

  const cleanSql = sql.trim().replace(/;+\s*$/, '');
  const explainSql = buildExplainStatement(cleanSql, opts.engineHint);

  try {
    const executed = await opts.executor(explainSql);
    if (executed.engine === 'heuristic') {
      return {
        ...heuristic,
        rawPlan: executed.rawPlan ?? heuristic.rawPlan,
      };
    }

    let parsed: ParsedLivePlan;
    if (executed.engine === 'postgres') {
      parsed = parsePostgresRawPlan(executed.rawPlan);
    } else if (executed.engine === 'sqlite') {
      parsed = parseSqliteRawPlan(executed.rawPlan);
    } else if (executed.engine === 'mysql') {
      parsed = parseMysqlRawPlan(executed.rawPlan);
    } else {
      parsed = parseGenericRawPlan(executed.rawPlan);
    }

    const mergedNotes = Array.from(
      new Set([...parsed.notes, ...heuristic.notes]),
    );

    return {
      sql,
      engine: executed.engine,
      planSummary: parsed.planSummary,
      fullTableScan: parsed.fullTableScan,
      estimatedRows: parsed.estimatedRows,
      executionTimeMs: parsed.executionTimeMs,
      suggestedIndexes: heuristic.suggestedIndexes,
      notes: mergedNotes,
      rawPlan: executed.rawPlan,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    return {
      ...heuristic,
      notes: [
        `Live EXPLAIN executor failed (${errMsg}); fell back to heuristic analysis.`,
        ...heuristic.notes,
      ],
    };
  }
}
