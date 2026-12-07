import moduleApi from 'node:module';
import { withSpan } from '../context';
import { instrumentPg, traceQuery } from './db';

const AUTO_DB_KEY = Symbol.for('nerve-xray.autoDbPatched');
const WRAPPED_PROTO_KEY = Symbol.for('nerve-xray.protoWrapped');

function patchPgExports(exportsObj: unknown): void {
  try {
    if (!exportsObj || typeof exportsObj !== 'object') return;
    const pgMod = exportsObj as Record<string, unknown>;
    for (const clsName of ['Client', 'Pool'] as const) {
      const Ctor = pgMod[clsName] as { prototype?: Record<string, unknown> } | undefined;
      if (Ctor?.prototype && typeof Ctor.prototype.query === 'function') {
        // boundary: pg prototype structural wrapper
        instrumentPg(Ctor.prototype as unknown as { query: (...args: any[]) => unknown });
      }
    }
  } catch {
    // Fail-safe isolation.
  }
}

function wrapMysqlProto(proto: Record<string, unknown> | undefined): void {
  if (!proto) return;
  const tagged = proto as Record<symbol, unknown>;
  if (tagged[WRAPPED_PROTO_KEY]) return;
  tagged[WRAPPED_PROTO_KEY] = true;

  for (const methodName of ['query', 'execute'] as const) {
    const orig = proto[methodName];
    if (typeof orig !== 'function') continue;
    // boundary: mysql2 variadic query/execute signature
    proto[methodName] = function nerveMysqlQuery(this: unknown, ...args: any[]): unknown {
      const first = args[0];
      const sql =
        typeof first === 'string'
          ? first
          : first && typeof first === 'object' && typeof first.sql === 'string'
            ? first.sql
            : `mysql.${methodName}`;
      const lastIdx = args.length - 1;
      if (lastIdx >= 0 && typeof args[lastIdx] === 'function') {
        const origCb = args[lastIdx] as (...cbArgs: unknown[]) => unknown;
        return new Promise((resolve, reject) => {
          void traceQuery(
            sql,
            () =>
              new Promise((innerRes, innerRej) => {
                const nextArgs = [...args];
                nextArgs[lastIdx] = (err: unknown, rows: unknown, fields: unknown) => {
                  if (err) innerRej(err);
                  else innerRes(rows);
                  origCb(err, rows, fields);
                };
                (orig as (...a: unknown[]) => unknown).apply(this, nextArgs);
              }),
            { system: 'mysql' },
          ).then(resolve, reject);
        });
      }
      return traceQuery(
        sql,
        () => (orig as (...a: unknown[]) => Promise<unknown>).apply(this, args),
        { system: 'mysql' },
      );
    };
  }
}

function patchMysqlExports(exportsObj: unknown): void {
  try {
    if (!exportsObj || typeof exportsObj !== 'object') return;
    const mod = exportsObj as Record<string, unknown>;
    for (const clsName of ['Connection', 'Pool', 'PromiseConnection', 'PromisePool'] as const) {
      const Ctor = mod[clsName] as { prototype?: Record<string, unknown> } | undefined;
      if (Ctor?.prototype) {
        wrapMysqlProto(Ctor.prototype);
      }
    }
  } catch {
    // Fail-safe isolation.
  }
}

function patchIoredisExports(exportsObj: unknown): void {
  try {
    const Ctor = (
      typeof exportsObj === 'function'
        ? exportsObj
        : (exportsObj as Record<string, unknown> | null)?.Redis ??
          (exportsObj as Record<string, unknown> | null)?.default
    ) as { prototype?: Record<string, unknown> } | undefined;

    const proto = Ctor?.prototype;
    if (!proto) return;
    const tagged = proto as Record<symbol, unknown>;
    if (tagged[WRAPPED_PROTO_KEY]) return;
    tagged[WRAPPED_PROTO_KEY] = true;

    const origSend = proto.sendCommand;
    if (typeof origSend !== 'function') return;
    // boundary: ioredis sendCommand wrapper
    proto.sendCommand = function nerveRedisCmd(this: unknown, command: any, ...rest: unknown[]) {
      const cmdName =
        command && typeof command.name === 'string'
          ? command.name.toUpperCase()
          : 'CMD';
      return withSpan(
        `redis ${cmdName}`,
        'cache',
        () => (origSend as (...a: unknown[]) => unknown).apply(this, [command, ...rest]) as Promise<unknown>,
        { 'db.system': 'redis', 'db.operation': cmdName },
      );
    };
  } catch {
    // Fail-safe isolation.
  }
}

function patchMongooseExports(exportsObj: unknown): void {
  try {
    if (!exportsObj || typeof exportsObj !== 'object') return;
    const mod = exportsObj as { Query?: { prototype?: Record<string, unknown> } };
    const proto = mod.Query?.prototype;
    if (!proto) return;
    const tagged = proto as Record<symbol, unknown>;
    if (tagged[WRAPPED_PROTO_KEY]) return;
    tagged[WRAPPED_PROTO_KEY] = true;

    const origExec = proto.exec;
    if (typeof origExec !== 'function') return;
    proto.exec = function nerveMongooseExec(this: { op?: string; model?: { modelName?: string } }, ...args: unknown[]) {
      const model = this.model?.modelName ?? 'Model';
      const op = this.op ?? 'exec';
      return traceQuery(
        `${model}.${op}()`,
        () => (origExec as (...a: unknown[]) => Promise<unknown>).apply(this, args),
        { system: 'mongodb', name: `mongoose.${model}.${op}` },
      );
    };
  } catch {
    // Fail-safe isolation.
  }
}

export function installAutoDbCollectors(): void {
  try {
    const g = globalThis as Record<symbol, unknown>;
    if (g[AUTO_DB_KEY]) return;
    g[AUTO_DB_KEY] = true;

    // boundary: Module._load internal CJS hook for zero-code DB instrumentation
    const modInternal = moduleApi as unknown as {
      _load?: (request: string, parent: unknown, isMain: boolean) => unknown;
    };
    if (typeof modInternal._load !== 'function') return;

    const origLoad = modInternal._load;
    modInternal._load = function nerveModuleLoad(
      this: unknown,
      request: string,
      parent: unknown,
      isMain: boolean,
    ): unknown {
      const loaded = origLoad.call(this, request, parent, isMain);
      try {
        if (request === 'pg') {
          patchPgExports(loaded);
        } else if (request === 'mysql2' || request === 'mysql2/promise') {
          patchMysqlExports(loaded);
        } else if (request === 'ioredis') {
          patchIoredisExports(loaded);
        } else if (request === 'mongoose') {
          patchMongooseExports(loaded);
        }
      } catch {
        // Never fail host require().
      }
      return loaded;
    };
  } catch {
    // Fail-safe isolation.
  }
}
