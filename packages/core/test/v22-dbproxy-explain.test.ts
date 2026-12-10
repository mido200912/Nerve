import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  detectProtocolKind,
  parseMysqlWireQueries,
  parsePostgresWireQueries,
  parseRedisRespCommands,
  startDbWireProxy,
  type DbWireQueryEntry,
} from '../src/db-proxy.js';
import {
  explainSqlQuery,
  heuristicExplainSql,
  isSafeReadOnlySelect,
} from '../src/explain.js';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

function buildPgSimpleQueryPacket(sql: string): Buffer {
  const sqlBuf = Buffer.from(`${sql}\0`, 'utf8');
  const len = 4 + sqlBuf.length;
  const pkt = Buffer.allocUnsafe(1 + len);
  pkt.write('Q', 0, 'ascii');
  pkt.writeInt32BE(len, 1);
  sqlBuf.copy(pkt, 5);
  return pkt;
}

function buildPgParsePacket(stmtName: string, sql: string): Buffer {
  const stmtBuf = Buffer.from(`${stmtName}\0`, 'utf8');
  const sqlBuf = Buffer.from(`${sql}\0`, 'utf8');
  const paramCountBuf = Buffer.alloc(2); // 0 parameters
  const len = 4 + stmtBuf.length + sqlBuf.length + paramCountBuf.length;
  const pkt = Buffer.allocUnsafe(1 + len);
  pkt.write('P', 0, 'ascii');
  pkt.writeInt32BE(len, 1);
  let offset = 5;
  stmtBuf.copy(pkt, offset);
  offset += stmtBuf.length;
  sqlBuf.copy(pkt, offset);
  offset += sqlBuf.length;
  paramCountBuf.copy(pkt, offset);
  return pkt;
}

function buildPgBindOrSyncPacket(tag: 'B' | 'E' | 'S'): Buffer {
  const pkt = Buffer.alloc(5);
  pkt.write(tag, 0, 'ascii');
  pkt.writeInt32BE(4, 1);
  return pkt;
}

function buildMysqlComQueryPacket(sql: string, seq = 0): Buffer {
  const sqlBuf = Buffer.from(sql, 'utf8');
  const payloadLen = 1 + sqlBuf.length;
  const pkt = Buffer.allocUnsafe(4 + payloadLen);
  pkt[0] = payloadLen & 0xff;
  pkt[1] = (payloadLen >> 8) & 0xff;
  pkt[2] = (payloadLen >> 16) & 0xff;
  pkt[3] = seq & 0xff;
  pkt[4] = 0x03; // COM_QUERY
  sqlBuf.copy(pkt, 5);
  return pkt;
}

function buildRespArray(args: string[]): Buffer {
  const parts: string[] = [`*${args.length}\r\n`];
  for (const arg of args) {
    const byteLen = Buffer.byteLength(arg, 'utf8');
    parts.push(`$${byteLen}\r\n${arg}\r\n`);
  }
  return Buffer.from(parts.join(''), 'utf8');
}

describe('v2.2 SQL Explain & Safety Guard', () => {
  it('allows single read-only SELECT and WITH...SELECT statements', () => {
    expect(isSafeReadOnlySelect('SELECT id, email FROM users WHERE id = 1')).toBe(true);
    expect(
      isSafeReadOnlySelect('  SELECT id FROM orders WHERE status = \'delete\';  '),
    ).toBe(true);
    expect(
      isSafeReadOnlySelect(
        'WITH recent AS (SELECT id, user_id FROM orders WHERE created_at > \'2026-01-01\') SELECT * FROM recent;',
      ),
    ).toBe(true);
    expect(isSafeReadOnlySelect('SELECT created_at, updated_at FROM users')).toBe(true);
  });

  it('rejects mutating statements, stacked queries, comments, and admin commands', () => {
    const unsafeQueries = [
      '',
      '   ',
      'DROP TABLE users',
      'INSERT INTO users (name) VALUES (\'alice\')',
      'UPDATE users SET role = \'admin\'',
      'DELETE FROM users WHERE id = 1',
      'ALTER TABLE users ADD COLUMN x TEXT',
      'TRUNCATE TABLE users',
      'CREATE TABLE evil (id INT)',
      'GRANT ALL ON users TO public',
      'REVOKE ALL ON users FROM public',
      'ATTACH DATABASE \'/tmp/x.db\' AS x',
      'PRAGMA table_info(users)',
      'COPY users TO \'/tmp/users.csv\'',
      'CALL my_proc()',
      'EXEC sp_executesql',
      'SELECT 1; SELECT 2',
      'SELECT * FROM users; DROP TABLE users;',
      'SELECT * FROM users;;',
      'SELECT * FROM users -- bypass',
      'SELECT * FROM users /* comment */',
      'WITH deleted AS (DELETE FROM users RETURNING *) SELECT * FROM deleted',
      'SELECT * INTO backup_users FROM users',
    ];

    for (const q of unsafeQueries) {
      expect(isSafeReadOnlySelect(q)).toBe(false);
    }
  });

  it('produces heuristic full-scan warnings and CREATE INDEX suggestions', () => {
    const result = heuristicExplainSql(
      "SELECT * FROM orders o JOIN users u ON o.user_id = u.id WHERE o.status = 'pending' OR o.email LIKE '%@example.com' ORDER BY o.created_at DESC",
    );

    expect(result.engine).toBe('heuristic');
    expect(result.fullTableScan).toBe(true);
    expect(result.suggestedIndexes).toContain(
      'CREATE INDEX idx_orders_status_user_id_created_at ON orders (status, user_id, created_at);',
    );
    expect(result.suggestedIndexes).toContain(
      'CREATE INDEX idx_users_id ON users (id);',
    );
    expect(result.notes.some((n) => n.includes('SELECT *'))).toBe(true);
    expect(result.notes.some((n) => n.includes("LIKE '%...'"))).toBe(true);
    expect(result.notes.some((n) => n.includes('OR condition'))).toBe(true);
    expect(result.notes.some((n) => n.includes('ORDER BY'))).toBe(true);

    const noWhere = heuristicExplainSql('SELECT id FROM orders');
    expect(noWhere.fullTableScan).toBe(true);
    expect(noWhere.notes.some((n) => n.includes('Missing WHERE'))).toBe(true);

    const selective = heuristicExplainSql(
      'SELECT id, status FROM orders WHERE user_id = 42 GROUP BY status',
    );
    expect(selective.fullTableScan).toBe(false);
    expect(selective.suggestedIndexes).toContain(
      'CREATE INDEX idx_orders_user_id_status ON orders (user_id, status);',
    );
  });

  it('rejects unsafe SQL in explainSqlQuery', async () => {
    await expect(
      explainSqlQuery('SELECT 1; DROP TABLE users;'),
    ).rejects.toThrow(
      'Unsafe SQL: only single read-only SELECT queries can be explained',
    );
  });

  it('executes and parses Postgres EXPLAIN (FORMAT JSON) plans', async () => {
    let receivedExplainSql = '';
    const res = await explainSqlQuery(
      'SELECT id, total FROM orders WHERE user_id = 42 ORDER BY created_at DESC;',
      {
        engineHint: 'postgres',
        executor: async (explainSql) => {
          receivedExplainSql = explainSql;
          return {
            engine: 'postgres',
            rawPlan: [
              {
                Plan: {
                  'Node Type': 'Sort',
                  'Plan Rows': 250,
                  Plans: [
                    {
                      'Node Type': 'Seq Scan',
                      'Relation Name': 'orders',
                      'Plan Rows': 12500,
                    },
                  ],
                },
                'Execution Time': 14.75,
              },
            ],
          };
        },
      },
    );

    expect(receivedExplainSql).toBe(
      'EXPLAIN (FORMAT JSON) SELECT id, total FROM orders WHERE user_id = 42 ORDER BY created_at DESC',
    );
    expect(res.engine).toBe('postgres');
    expect(res.fullTableScan).toBe(true);
    expect(res.estimatedRows).toBe(250);
    expect(res.executionTimeMs).toBe(14.75);
    expect(res.planSummary).toContain('Seq Scan on orders');
    expect(res.suggestedIndexes).toContain(
      'CREATE INDEX idx_orders_user_id_created_at ON orders (user_id, created_at);',
    );
  });

  it('executes and parses SQLite EXPLAIN QUERY PLAN plans (SCAN vs SEARCH USING INDEX)', async () => {
    const scanRes = await explainSqlQuery(
      'SELECT id FROM orders WHERE customer_id = 9',
      {
        engineHint: 'sqlite',
        executor: async (explainSql) => {
          expect(explainSql).toBe(
            'EXPLAIN QUERY PLAN SELECT id FROM orders WHERE customer_id = 9',
          );
          return {
            engine: 'sqlite',
            rawPlan: [{ id: 2, parent: 0, notused: 0, detail: 'SCAN orders' }],
          };
        },
      },
    );

    expect(scanRes.engine).toBe('sqlite');
    expect(scanRes.fullTableScan).toBe(true);
    expect(scanRes.planSummary).toContain('SCAN orders');

    const indexRes = await explainSqlQuery(
      'SELECT id FROM orders WHERE customer_id = 9',
      {
        engineHint: 'sqlite',
        executor: async () => ({
          engine: 'sqlite',
          rawPlan: [
            {
              id: 3,
              parent: 0,
              notused: 0,
              detail: 'SEARCH orders USING INDEX idx_orders_customer_id (customer_id=?)',
            },
          ],
        }),
      },
    );

    expect(indexRes.engine).toBe('sqlite');
    expect(indexRes.fullTableScan).toBe(false);
    expect(indexRes.planSummary).toContain('USING INDEX');
  });

  it('executes and parses MySQL EXPLAIN FORMAT=JSON and falls back gracefully on error', async () => {
    const mysqlRes = await explainSqlQuery(
      'SELECT id FROM users WHERE email = \'a@b.com\'',
      {
        engineHint: 'mysql',
        executor: async (explainSql) => {
          expect(explainSql).toBe(
            'EXPLAIN FORMAT=JSON SELECT id FROM users WHERE email = \'a@b.com\'',
          );
          return {
            engine: 'mysql',
            rawPlan: {
              query_block: {
                table: {
                  table_name: 'users',
                  access_type: 'ALL',
                  rows_examined_per_scan: 9400,
                },
              },
            },
          };
        },
      },
    );

    expect(mysqlRes.engine).toBe('mysql');
    expect(mysqlRes.fullTableScan).toBe(true);
    expect(mysqlRes.estimatedRows).toBe(9400);

    const fallbackRes = await explainSqlQuery('SELECT * FROM users', {
      engineHint: 'postgres',
      executor: async () => {
        throw new Error('connection refused');
      },
    });

    expect(fallbackRes.engine).toBe('heuristic');
    expect(fallbackRes.fullTableScan).toBe(true);
    expect(
      fallbackRes.notes.some((n) => n.includes('fell back to heuristic')),
    ).toBe(true);
  });
});

describe('v2.2 DB Wire Protocol Parsers & Proxy', () => {
  it('detects protocol kind by hint or standard ports', () => {
    expect(detectProtocolKind(5432)).toBe('postgres');
    expect(detectProtocolKind(6379)).toBe('redis');
    expect(detectProtocolKind(3306)).toBe('mysql');
    expect(detectProtocolKind(15432)).toBe('postgres');
    expect(detectProtocolKind(15432, 'redis')).toBe('redis');
    expect(detectProtocolKind(5432, 'mysql')).toBe('mysql');
  });

  it('parses Postgres Simple Query (Q) and Extended Parse (P) frames safely', () => {
    const qPkt = buildPgSimpleQueryPacket('SELECT id FROM users WHERE id = 1');
    expect(parsePostgresWireQueries(qPkt)).toEqual([
      'SELECT id FROM users WHERE id = 1',
    ]);

    const pPkt = buildPgParsePacket(
      'stmt_1',
      'SELECT * FROM orders WHERE user_id = $1',
    );
    const pipelined = Buffer.concat([
      pPkt,
      buildPgBindOrSyncPacket('B'),
      buildPgBindOrSyncPacket('E'),
      buildPgBindOrSyncPacket('S'),
    ]);
    expect(parsePostgresWireQueries(pipelined)).toEqual([
      'SELECT * FROM orders WHERE user_id = $1',
    ]);

    // Truncated and non-PG buffers never throw
    expect(parsePostgresWireQueries(qPkt.subarray(0, 8))).toEqual([]);
    expect(parsePostgresWireQueries(Buffer.from([0, 0, 0, 8, 0, 3, 0, 0]))).toEqual([]);
    expect(parsePostgresWireQueries(Buffer.from('GET / HTTP/1.1\r\n'))).toEqual([]);
    expect(parsePostgresWireQueries(Buffer.alloc(0))).toEqual([]);
  });

  it('parses Redis RESP arrays & inline commands and redacts AUTH secrets', () => {
    const respGet = buildRespArray(['get', 'user:42']);
    const respAuth = buildRespArray(['AUTH', 'super-secret-password']);
    const respSet = buildRespArray(['SET', 'session:1', 'active']);
    const combined = Buffer.concat([respGet, respAuth, respSet]);

    expect(parseRedisRespCommands(combined)).toEqual([
      'GET user:42',
      'AUTH [REDACTED]',
      'SET session:1 active',
    ]);

    expect(
      parseRedisRespCommands(Buffer.from('PING\r\nAUTH topsecret\r\n', 'utf8')),
    ).toEqual(['PING', 'AUTH [REDACTED]']);

    expect(
      parseRedisRespCommands(buildRespArray(['HELLO', '3', 'AUTH', 'default', 'pw'])),
    ).toEqual(['HELLO 3 AUTH [REDACTED]']);

    // Truncated or binary buffers never throw
    expect(
      parseRedisRespCommands(Buffer.from('*2\r\n$3\r\nGET\r\n$7\r\nuser', 'utf8')),
    ).toEqual([]);
    expect(
      parseRedisRespCommands(Buffer.from([0xff, 0x00, 0xfe, 0x10])),
    ).toEqual([]);
  });

  it('parses MySQL COM_QUERY packets safely', () => {
    const pkt = buildMysqlComQueryPacket('SELECT * FROM accounts WHERE id = 7');
    expect(parseMysqlWireQueries(pkt)).toEqual([
      'SELECT * FROM accounts WHERE id = 7',
    ]);
    expect(parseMysqlWireQueries(pkt.subarray(0, 6))).toEqual([]);
  });

  it('forwards live TCP Postgres traffic through startDbWireProxy and captures timing', async () => {
    const upstream = net.createServer((socket) => {
      socket.on('data', (chunk) => {
        // Echo a Postgres-like ReadyForQuery / response payload back after 5ms
        setTimeout(() => {
          if (!socket.destroyed) {
            socket.write(Buffer.concat([Buffer.from('Z\x00\x00\x00\x05I'), chunk]));
          }
        }, 5);
      });
    });

    await new Promise<void>((resolve) => {
      upstream.listen(0, '127.0.0.1', () => resolve());
    });
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          upstream.close(() => resolve());
        }),
    );

    const upstreamPort = (upstream.address() as net.AddressInfo).port;
    const observed: DbWireQueryEntry[] = [];

    const proxy = await startDbWireProxy({
      listenPort: 0,
      targetHost: '127.0.0.1',
      targetPort: upstreamPort,
      protocol: 'postgres',
      onQuery: (entry) => observed.push(entry),
    });
    cleanups.push(() => proxy.close());

    expect(proxy.port).toBeGreaterThan(0);
    expect(proxy.protocol).toBe('postgres');

    const queryPacket = buildPgSimpleQueryPacket(
      'SELECT id, name FROM projects WHERE org_id = 10',
    );

    const echoed = await new Promise<Buffer>((resolve, reject) => {
      const client = net.createConnection({
        host: '127.0.0.1',
        port: proxy.port,
      });
      const chunks: Buffer[] = [];
      client.on('connect', () => {
        client.write(queryPacket);
      });
      client.on('data', (d) => {
        chunks.push(d);
        const total = Buffer.concat(chunks);
        if (total.length >= 6 + queryPacket.length) {
          client.end();
          resolve(total);
        }
      });
      client.on('error', reject);
    });

    expect(echoed.subarray(6).equals(queryPacket)).toBe(true);

    const captured = proxy.getCapturedQueries();
    expect(captured).toHaveLength(1);
    expect(captured[0].protocol).toBe('postgres');
    expect(captured[0].query).toBe(
      'SELECT id, name FROM projects WHERE org_id = 10',
    );
    expect(captured[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(captured[0].timestamp).toBeGreaterThan(0);
    expect(observed).toHaveLength(1);
  });

  it('forwards live TCP Redis traffic through startDbWireProxy with AUTH redaction', async () => {
    const upstream = net.createServer((socket) => {
      socket.on('data', (chunk) => {
        const text = chunk.toString('utf8');
        if (text.includes('AUTH')) {
          socket.write('+OK\r\n');
        } else {
          socket.write('$5\r\nalice\r\n');
        }
      });
    });

    await new Promise<void>((resolve) => {
      upstream.listen(0, '127.0.0.1', () => resolve());
    });
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          upstream.close(() => resolve());
        }),
    );

    const upstreamPort = (upstream.address() as net.AddressInfo).port;
    const proxy = await startDbWireProxy({
      listenPort: 0,
      targetHost: '127.0.0.1',
      targetPort: upstreamPort,
      protocol: 'redis',
    });
    cleanups.push(() => proxy.close());

    const response = await new Promise<string>((resolve, reject) => {
      const client = net.createConnection({
        host: '127.0.0.1',
        port: proxy.port,
      });
      let acc = '';
      let sentGet = false;
      client.on('connect', () => {
        client.write(buildRespArray(['AUTH', 'my-secret-token']));
      });
      client.on('data', (d) => {
        acc += d.toString('utf8');
        if (!sentGet && acc.includes('+OK\r\n')) {
          sentGet = true;
          client.write(buildRespArray(['GET', 'user:42']));
        } else if (sentGet && acc.includes('$5\r\nalice\r\n')) {
          client.end();
          resolve(acc);
        }
      });
      client.on('error', reject);
    });

    expect(response).toBe('+OK\r\n$5\r\nalice\r\n');
    const captured = proxy.getCapturedQueries();
    expect(captured.map((c) => c.query)).toEqual([
      'AUTH [REDACTED]',
      'GET user:42',
    ]);
  });
});
