import net from 'node:net';

export type DbWireProtocol = 'postgres' | 'mysql' | 'redis';

export interface DbWireQueryEntry {
  protocol: DbWireProtocol;
  query: string;
  durationMs: number;
  timestamp: number;
}

export interface StartDbWireProxyOptions {
  listenPort: number;
  targetHost: string;
  targetPort: number;
  protocol?: DbWireProtocol;
  onQuery?: (entry: DbWireQueryEntry) => void;
}

export interface DbWireProxyHandle {
  port: number;
  protocol: DbWireProtocol;
  close: () => Promise<void>;
  getCapturedQueries: () => DbWireQueryEntry[];
}

const MAX_CAPTURED_QUERIES = 500;
const MAX_FORMATTED_COMMAND_LEN = 256;

const PG_FRONTEND_MESSAGE_TAGS = new Set<number>([
  0x51, // 'Q' Simple Query
  0x50, // 'P' Parse
  0x42, // 'B' Bind
  0x45, // 'E' Execute
  0x44, // 'D' Describe
  0x43, // 'C' Close
  0x53, // 'S' Sync
  0x48, // 'H' Flush
  0x46, // 'F' FunctionCall
  0x70, // 'p' PasswordMessage / SASL
  0x58, // 'X' Terminate
  0x64, // 'd' CopyData
  0x63, // 'c' CopyDone
  0x66, // 'f' CopyFail
]);

/**
 * Safely parses PostgreSQL v3 frontend wire messages from a TCP chunk,
 * extracting SQL from `'Q'` (Simple Query) and `'P'` (Extended Parse) packets.
 * Never throws on truncated, startup, or non-PostgreSQL buffers.
 */
export function parsePostgresWireQueries(chunk: Buffer): string[] {
  if (!Buffer.isBuffer(chunk) || chunk.length < 5) {
    return [];
  }

  const queries: string[] = [];
  let offset = 0;

  try {
    while (offset + 5 <= chunk.length) {
      const tag = chunk[offset];
      if (!PG_FRONTEND_MESSAGE_TAGS.has(tag)) {
        break;
      }

      const len = chunk.readInt32BE(offset + 1);
      if (len < 4 || offset + 1 + len > chunk.length) {
        break;
      }

      const payloadStart = offset + 5;
      const payloadEnd = offset + 1 + len;
      const payload = chunk.subarray(payloadStart, payloadEnd);

      if (tag === 0x51) {
        // 'Q': int32 len + cstring query
        const nul = payload.indexOf(0);
        const rawSql = payload
          .subarray(0, nul === -1 ? payload.length : nul)
          .toString('utf8')
          .trim();
        if (rawSql.length > 0) {
          queries.push(rawSql);
        }
      } else if (tag === 0x50) {
        // 'P': int32 len + cstring stmtName + cstring query + int16 paramCount + ...
        const stmtEnd = payload.indexOf(0);
        if (stmtEnd !== -1 && stmtEnd + 1 < payload.length) {
          const sqlEnd = payload.indexOf(0, stmtEnd + 1);
          const rawSql = payload
            .subarray(stmtEnd + 1, sqlEnd === -1 ? payload.length : sqlEnd)
            .toString('utf8')
            .trim();
          if (rawSql.length > 0) {
            queries.push(rawSql);
          }
        }
      }

      offset = payloadEnd;
    }
  } catch {
    return queries;
  }

  return queries;
}

function formatRedisCommand(args: string[]): string | null {
  if (args.length === 0) return null;
  const cmd = args[0].trim().toUpperCase();
  if (!cmd) return null;

  if (cmd === 'AUTH') {
    return 'AUTH [REDACTED]';
  }

  if (cmd === 'HELLO') {
    const authIdx = args.findIndex((a, i) => i > 0 && a.toUpperCase() === 'AUTH');
    if (authIdx !== -1) {
      const prefix = [cmd, ...args.slice(1, authIdx + 1), '[REDACTED]'];
      return prefix.join(' ');
    }
  }

  const joined = [cmd, ...args.slice(1)].join(' ');
  if (joined.length > MAX_FORMATTED_COMMAND_LEN) {
    return `${joined.slice(0, MAX_FORMATTED_COMMAND_LEN - 3)}...`;
  }
  return joined;
}

function isPrintableAsciiSlice(buf: Buffer, start: number, end: number): boolean {
  if (end <= start) return false;
  for (let i = start; i < end; i++) {
    const b = buf[i];
    if (b < 0x20 || b > 0x7e) {
      return false;
    }
  }
  return true;
}

/**
 * Safely parses Redis RESP array commands (`*N\r\n$len\r\nARG\r\n...`) and
 * inline commands from a TCP chunk, redacting secrets after `AUTH`.
 * Never throws on truncated or non-RESP buffers.
 */
export function parseRedisRespCommands(chunk: Buffer): string[] {
  if (!Buffer.isBuffer(chunk) || chunk.length === 0) {
    return [];
  }

  const commands: string[] = [];
  let offset = 0;

  try {
    while (offset < chunk.length) {
      // Skip stray CR/LF separators between frames.
      while (
        offset < chunk.length &&
        (chunk[offset] === 0x0d || chunk[offset] === 0x0a)
      ) {
        offset++;
      }
      if (offset >= chunk.length) break;

      if (chunk[offset] === 0x2a) {
        // RESP Array: *N\r\n$len\r\nARG\r\n...
        const headerEnd = chunk.indexOf('\r\n', offset + 1);
        if (headerEnd === -1) break;

        const argcStr = chunk
          .subarray(offset + 1, headerEnd)
          .toString('ascii')
          .trim();
        if (!/^\d+$/.test(argcStr)) break;
        const argc = Number.parseInt(argcStr, 10);
        if (!Number.isFinite(argc) || argc <= 0 || argc > 1024) break;

        let pos = headerEnd + 2;
        const args: string[] = [];
        let valid = true;

        for (let i = 0; i < argc; i++) {
          if (pos >= chunk.length || chunk[pos] !== 0x24 /* '$' */) {
            valid = false;
            break;
          }
          const lenEnd = chunk.indexOf('\r\n', pos + 1);
          if (lenEnd === -1) {
            valid = false;
            break;
          }
          const lenStr = chunk
            .subarray(pos + 1, lenEnd)
            .toString('ascii')
            .trim();
          if (!/^-?\d+$/.test(lenStr)) {
            valid = false;
            break;
          }
          const bulkLen = Number.parseInt(lenStr, 10);
          if (!Number.isFinite(bulkLen) || bulkLen < -1 || bulkLen > 16 * 1024 * 1024) {
            valid = false;
            break;
          }

          const dataStart = lenEnd + 2;
          if (bulkLen === -1) {
            args.push('nil');
            pos = dataStart;
            continue;
          }

          if (dataStart + bulkLen + 2 > chunk.length) {
            valid = false;
            break;
          }
          if (
            chunk[dataStart + bulkLen] !== 0x0d ||
            chunk[dataStart + bulkLen + 1] !== 0x0a
          ) {
            valid = false;
            break;
          }

          args.push(
            chunk.subarray(dataStart, dataStart + bulkLen).toString('utf8'),
          );
          pos = dataStart + bulkLen + 2;
        }

        if (!valid) break;

        const formatted = formatRedisCommand(args);
        if (formatted) {
          commands.push(formatted);
        }
        offset = pos;
      } else {
        // Inline RESP command terminated by \r\n or \n (exclude protocol prefixes + - : $).
        const firstByte = chunk[offset];
        if (
          firstByte === 0x2b || // '+'
          firstByte === 0x2d || // '-'
          firstByte === 0x3a || // ':'
          firstByte === 0x24 // '$'
        ) {
          break;
        }

        const lfIdx = chunk.indexOf(0x0a, offset);
        if (lfIdx === -1) break;

        const lineEnd =
          lfIdx > offset && chunk[lfIdx - 1] === 0x0d ? lfIdx - 1 : lfIdx;
        if (!isPrintableAsciiSlice(chunk, offset, lineEnd)) {
          break;
        }

        const line = chunk.subarray(offset, lineEnd).toString('utf8').trim();
        if (line.length > 0) {
          const parts = line.split(/\s+/);
          const formatted = formatRedisCommand(parts);
          if (formatted) {
            commands.push(formatted);
          }
        }
        offset = lfIdx + 1;
      }
    }
  } catch {
    return commands;
  }

  return commands;
}

/**
 * Safely parses MySQL `COM_QUERY` (`0x03`) and `COM_STMT_PREPARE` (`0x16`)
 * packets from a client TCP chunk. Never throws on truncated or invalid buffers.
 */
export function parseMysqlWireQueries(chunk: Buffer): string[] {
  if (!Buffer.isBuffer(chunk) || chunk.length < 5) {
    return [];
  }

  const queries: string[] = [];
  let offset = 0;

  try {
    while (offset + 4 <= chunk.length) {
      const payloadLen =
        chunk[offset] |
        (chunk[offset + 1] << 8) |
        (chunk[offset + 2] << 16);
      if (payloadLen <= 0 || offset + 4 + payloadLen > chunk.length) {
        break;
      }

      const commandByte = chunk[offset + 4];
      if ((commandByte === 0x03 || commandByte === 0x16) && payloadLen > 1) {
        const sql = chunk
          .subarray(offset + 5, offset + 4 + payloadLen)
          .toString('utf8')
          .replace(/\0+$/, '')
          .trim();
        if (sql.length > 0) {
          queries.push(sql);
        }
      }

      offset += 4 + payloadLen;
    }
  } catch {
    return queries;
  }

  return queries;
}

/**
 * Detects the database wire protocol from an explicit hint or standard port
 * (`5432` -> `postgres`, `6379` -> `redis`, `3306` -> `mysql`, fallback `postgres`).
 */
export function detectProtocolKind(
  targetPort: number,
  hint?: DbWireProtocol,
): DbWireProtocol {
  if (hint === 'postgres' || hint === 'mysql' || hint === 'redis') {
    return hint;
  }
  if (targetPort === 5432) return 'postgres';
  if (targetPort === 6379) return 'redis';
  if (targetPort === 3306) return 'mysql';
  return 'postgres';
}

function parseChunkForProtocol(
  protocol: DbWireProtocol,
  chunk: Buffer,
): string[] {
  switch (protocol) {
    case 'postgres':
      return parsePostgresWireQueries(chunk);
    case 'redis':
      return parseRedisRespCommands(chunk);
    case 'mysql':
      return parseMysqlWireQueries(chunk);
  }
}

/**
 * Starts a transparent TCP wire-protocol proxy that forwards `client <-> upstream`
 * sockets while inspecting queries, measuring first-response latency, and keeping
 * a bounded ring of up to 500 captured queries.
 */
export async function startDbWireProxy(
  opts: StartDbWireProxyOptions,
): Promise<DbWireProxyHandle> {
  const protocol = detectProtocolKind(opts.targetPort, opts.protocol);
  const captured: DbWireQueryEntry[] = [];
  const activeSockets = new Set<net.Socket>();

  const recordEntry = (entry: DbWireQueryEntry): void => {
    captured.push(entry);
    if (captured.length > MAX_CAPTURED_QUERIES) {
      captured.splice(0, captured.length - MAX_CAPTURED_QUERIES);
    }
    if (opts.onQuery) {
      try {
        opts.onQuery(entry);
      } catch {
        // Never allow observer errors to disrupt proxying.
      }
    }
  };

  const server = net.createServer((clientSocket) => {
    activeSockets.add(clientSocket);

    const upstreamSocket = net.createConnection({
      host: opts.targetHost,
      port: opts.targetPort,
    });
    activeSockets.add(upstreamSocket);

    const pending: Array<{
      query: string;
      startNs: bigint;
      timestamp: number;
    }> = [];

    const flushPending = (): void => {
      if (pending.length === 0) return;
      const nowNs = process.hrtime.bigint();
      const batch = pending.splice(0, pending.length);
      for (const item of batch) {
        const durationMs = Math.max(
          0,
          Number(nowNs - item.startNs) / 1_000_000,
        );
        recordEntry({
          protocol,
          query: item.query,
          durationMs,
          timestamp: item.timestamp,
        });
      }
    };

    clientSocket.on('data', (chunk: Buffer) => {
      try {
        const parsed = parseChunkForProtocol(protocol, chunk);
        if (parsed.length > 0) {
          const startNs = process.hrtime.bigint();
          const timestamp = Date.now();
          for (const query of parsed) {
            pending.push({ query, startNs, timestamp });
          }
        }
      } catch {
        // Ignore parser errors to preserve transparent forwarding.
      }

      if (!upstreamSocket.destroyed) {
        upstreamSocket.write(chunk);
      }
    });

    upstreamSocket.on('data', (chunk: Buffer) => {
      flushPending();
      if (!clientSocket.destroyed) {
        clientSocket.write(chunk);
      }
    });

    const teardown = (): void => {
      activeSockets.delete(clientSocket);
      activeSockets.delete(upstreamSocket);
      if (!clientSocket.destroyed) clientSocket.destroy();
      if (!upstreamSocket.destroyed) upstreamSocket.destroy();
    };

    clientSocket.on('error', teardown);
    upstreamSocket.on('error', teardown);

    clientSocket.on('end', () => {
      if (!upstreamSocket.destroyed) {
        upstreamSocket.end();
      }
    });

    upstreamSocket.on('end', () => {
      flushPending();
      if (!clientSocket.destroyed) {
        clientSocket.end();
      }
    });

    clientSocket.on('close', () => {
      activeSockets.delete(clientSocket);
      if (!upstreamSocket.destroyed) upstreamSocket.destroy();
    });

    upstreamSocket.on('close', () => {
      activeSockets.delete(upstreamSocket);
      flushPending();
      if (!clientSocket.destroyed) clientSocket.destroy();
    });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(opts.listenPort, '127.0.0.1');
  });

  // Prevent unhandled error events after startup.
  server.on('error', () => {
    // Socket-level errors are handled per connection.
  });

  const addr = server.address();
  const boundPort =
    typeof addr === 'object' && addr !== null ? addr.port : opts.listenPort;

  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    for (const sock of activeSockets) {
      if (!sock.destroyed) {
        sock.destroy();
      }
    }
    activeSockets.clear();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  };

  return {
    port: boundPort,
    protocol,
    close,
    getCapturedQueries: () => captured.slice(),
  };
}
