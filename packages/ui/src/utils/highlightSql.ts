export type SqlTokenType = 'kw' | 'str' | 'num' | 'param' | 'punct' | 'ident';

export interface SqlToken {
  text: string;
  type: SqlTokenType;
}

const SQL_KEYWORDS = new Set([
  'SELECT',
  'FROM',
  'WHERE',
  'AND',
  'OR',
  'NOT',
  'IN',
  'IS',
  'NULL',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'OUTER',
  'ON',
  'AS',
  'ORDER',
  'BY',
  'GROUP',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'INSERT',
  'INTO',
  'VALUES',
  'UPDATE',
  'SET',
  'DELETE',
  'CREATE',
  'TABLE',
  'ASC',
  'DESC',
  'DISTINCT',
  'COUNT',
  'SUM',
  'AVG',
  'MIN',
  'MAX',
]);

const TOKEN_RE = /('(?:[^']|'')*')|(\$\d+|\?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_.]*)|([(),.;=*<>!]+)|(\s+)/g;

export function tokenizeSql(sql: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  let match: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;

  while ((match = TOKEN_RE.exec(sql)) !== null) {
    if (match[1] !== undefined) {
      tokens.push({ text: match[1], type: 'str' });
    } else if (match[2] !== undefined) {
      tokens.push({ text: match[2], type: 'param' });
    } else if (match[3] !== undefined) {
      tokens.push({ text: match[3], type: 'num' });
    } else if (match[4] !== undefined) {
      const word = match[4];
      tokens.push({
        text: word,
        type: SQL_KEYWORDS.has(word.toUpperCase()) ? 'kw' : 'ident',
      });
    } else if (match[5] !== undefined) {
      tokens.push({ text: match[5], type: 'punct' });
    } else if (match[6] !== undefined) {
      tokens.push({ text: match[6], type: 'ident' });
    }
  }

  return tokens;
}
