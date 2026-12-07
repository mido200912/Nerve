import {
  getContext,
  runWithContext,
  startSpan,
  type SpanHandle,
} from '../context';
import { redactDeep } from '../redactor';

const DB_INSTRUMENTED = Symbol.for('nerve-xray.dbInstrumented');

function collapseSql(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 3))}...`;
}

function extractRowCount(result: unknown): number | undefined {
  if (Array.isArray(result)) {
    return result.length;
  }
  if (result !== null && typeof result === 'object') {
    const obj = result as Record<string, unknown>;
    if (typeof obj.rowCount === 'number') {
      return obj.rowCount;
    }
    if (Array.isArray(obj.rows)) {
      return obj.rows.length;
    }
    if (typeof obj.changes === 'number') {
      return obj.changes;
    }
  }
  return undefined;
}

function buildDbAttributes(
  sql: string,
  opts?: { system?: string; params?: unknown[] },
): Record<string, string | number | boolean | null> {
  const attrs: Record<string, string | number | boolean | null> = {
    'db.statement': truncate(sql, 4000),
  };
  if (opts?.system) {
    attrs['db.system'] = opts.system;
  }
  if (opts?.params && opts.params.length > 0) {
    try {
      const safe = JSON.stringify(redactDeep(opts.params));
      attrs['db.params'] = truncate(safe, 500);
    } catch {
      attrs['db.params'] = '[unserializable]';
    }
  }
  return attrs;
}

export function traceQuery<T>(
  sql: string,
  fn: () => T | Promise<T>,
  opts?: { system?: string; params?: unknown[]; name?: string },
): Promise<T> {
  const ctx = getContext();
  if (!ctx || ctx.trace.finished) {
    return Promise.resolve().then(fn);
  }

  let handle: SpanHandle | null = null;
  try {
    const clean = collapseSql(sql);
    const spanName = opts?.name ?? truncate(clean || 'db.query', 120);
    handle = startSpan(spanName, 'db', buildDbAttributes(sql, opts));
  } catch {
    handle = null;
  }

  const run = (): T | Promise<T> => {
    if (!handle) return fn();
    return runWithContext({ trace: handle.trace, spanId: handle.id }, fn);
  };

  let rawResult: T | Promise<T>;
  try {
    rawResult = run();
  } catch (err) {
    handle?.end('error', undefined, err);
    return Promise.reject(err);
  }

  return Promise.resolve(rawResult).then(
    (res) => {
      try {
        const rows = extractRowCount(res);
        handle?.end('ok', rows !== undefined ? { 'db.rows': rows } : undefined);
      } catch {
        handle?.end('ok');
      }
      return res;
    },
    (err: unknown) => {
      handle?.end('error', undefined, err);
      throw err;
    },
  );
}

function traceQuerySync<T>(
  sql: string,
  fn: () => T,
  opts?: { system?: string; params?: unknown[]; name?: string },
): T {
  const ctx = getContext();
  if (!ctx || ctx.trace.finished) {
    return fn();
  }

  let handle: SpanHandle | null = null;
  try {
    const clean = collapseSql(sql);
    const spanName = opts?.name ?? truncate(clean || 'db.query', 120);
    handle = startSpan(spanName, 'db', buildDbAttributes(sql, opts));
  } catch {
    handle = null;
  }

  try {
    const res = handle
      ? runWithContext({ trace: handle.trace, spanId: handle.id }, fn)
      : fn();
    try {
      const rows = extractRowCount(res);
      handle?.end('ok', rows !== undefined ? { 'db.rows': rows } : undefined);
    } catch {
      handle?.end('ok');
    }
    return res;
  } catch (err) {
    handle?.end('error', undefined, err);
    throw err;
  }
}

// boundary: pg Client/Pool structural wrapper accepts variadic query signatures
export function instrumentPg<T extends { query: (...args: any[]) => unknown }>(
  client: T,
): T {
  const tagged = client as Record<symbol, unknown>;
  if (tagged[DB_INSTRUMENTED]) return client;
  tagged[DB_INSTRUMENTED] = true;

  const origQuery = client.query;
  // boundary: preserves pg overloaded query(text, values?, callback?) signature
  client.query = function nervePgQuery(this: unknown, ...args: any[]): unknown {
    const ctx = getContext();
    if (!ctx || ctx.trace.finished) {
      return origQuery.apply(this, args);
    }

    const first = args[0];
    const sql =
      typeof first === 'string'
        ? first
        : first && typeof first === 'object' && typeof first.text === 'string'
          ? first.text
          : 'pg.query';
    const params = Array.isArray(args[1])
      ? (args[1] as unknown[])
      : first && typeof first === 'object' && Array.isArray(first.values)
        ? (first.values as unknown[])
        : undefined;

    const lastIdx = args.length - 1;
    const maybeCb = lastIdx >= 0 ? args[lastIdx] : undefined;

    if (typeof maybeCb === 'function') {
      let handle: SpanHandle | null = null;
      try {
        handle = startSpan(
          truncate(collapseSql(sql), 120),
          'db',
          buildDbAttributes(sql, { system: 'postgresql', params }),
        );
      } catch {
        handle = null;
      }

      if (!handle) {
        return origQuery.apply(this, args);
      }
      const spanHandle = handle;
      const wrappedArgs = [...args];
      // boundary: callback args forwarded verbatim to user callback
      wrappedArgs[lastIdx] = function nervePgCb(err: unknown, result: unknown) {
        if (err) {
          spanHandle.end('error', undefined, err);
        } else {
          const rows = extractRowCount(result);
          spanHandle.end(
            'ok',
            rows !== undefined ? { 'db.rows': rows } : undefined,
          );
        }
        return (maybeCb as (...cbArgs: unknown[]) => unknown)(err, result);
      };
      return origQuery.apply(this, wrappedArgs);
    }

    return traceQuery(sql, () => origQuery.apply(this, args) as Promise<unknown>, {
      system: 'postgresql',
      params,
    });
  };

  return client;
}

// boundary: Prisma $extends query extension hook
export function instrumentPrisma<T>(client: T): T {
  const obj = client as Record<string, unknown> & Record<symbol, unknown>;
  if (!obj || typeof obj.$extends !== 'function') {
    return client;
  }
  if (obj[DB_INSTRUMENTED]) return client;

  const extended = (
    obj.$extends as (ext: Record<string, unknown>) => T
  )({
    name: 'nerve-xray',
    query: {
      $allModels: {
        // boundary: Prisma $allOperations receives dynamic model/operation/args/query
        async $allOperations(ctxArgs: {
          model?: string;
          operation: string;
          args: unknown;
          query: (args: unknown) => Promise<unknown>;
        }) {
          const model = ctxArgs.model ?? 'Prisma';
          const name = `prisma.${model}.${ctxArgs.operation}`;
          let safeArgs = '';
          try {
            safeArgs = JSON.stringify(redactDeep(ctxArgs.args));
          } catch {
            safeArgs = '[unserializable]';
          }
          const statement = truncate(`${model}.${ctxArgs.operation}(${safeArgs})`, 500);
          return traceQuery(statement, () => ctxArgs.query(ctxArgs.args), {
            system: 'prisma',
            name,
          });
        },
      },
    },
  });

  (extended as Record<symbol, unknown>)[DB_INSTRUMENTED] = true;
  return extended;
}

// boundary: better-sqlite3 / node:sqlite structural wrapper
export function instrumentSqlite<T>(db: T): T {
  const obj = db as Record<string, unknown> & Record<symbol, unknown>;
  if (!obj || typeof obj.prepare !== 'function') return db;
  if (obj[DB_INSTRUMENTED]) return db;
  obj[DB_INSTRUMENTED] = true;

  const origPrepare = obj.prepare as (sql: string, ...rest: unknown[]) => Record<string, unknown>;
  obj.prepare = function nerveSqlitePrepare(
    this: unknown,
    sql: string,
    ...rest: unknown[]
  ) {
    const stmt = origPrepare.apply(this, [sql, ...rest]);
    if (stmt && typeof stmt === 'object') {
      for (const methodName of ['run', 'get', 'all', 'iterate'] as const) {
        const origFn = stmt[methodName];
        if (typeof origFn === 'function') {
          stmt[methodName] = function nerveStmtMethod(
            this: unknown,
            ...params: unknown[]
          ) {
            return traceQuerySync(
              sql,
              () => (origFn as (...p: unknown[]) => unknown).apply(this, params),
              { system: 'sqlite', params },
            );
          };
        }
      }
    }
    return stmt;
  };

  if (typeof obj.exec === 'function') {
    const origExec = obj.exec as (sql: string) => unknown;
    obj.exec = function nerveSqliteExec(this: unknown, sql: string) {
      return traceQuerySync(sql, () => origExec.call(this, sql), {
        system: 'sqlite',
      });
    };
  }

  return db;
}

/**
 * Instrument the underlying database driver passed to `drizzle(...)`.
 */
export function instrumentDrizzle<T>(driver: T): T {
  const obj = driver as Record<string, unknown> | null | undefined;
  if (!obj || typeof obj !== 'object') return driver;
  if (typeof obj.query === 'function') {
    // boundary: delegates to pg-compatible driver wrapper
    return instrumentPg(driver as unknown as { query: (...args: any[]) => unknown }) as unknown as T;
  }
  if (typeof obj.prepare === 'function') {
    return instrumentSqlite(driver);
  }
  return driver;
}
