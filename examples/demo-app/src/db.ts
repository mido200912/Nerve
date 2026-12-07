import { ignoreSourceFile, traceQuery } from 'nerve-xray';

// Ensure captured stack frames point directly to the calling route handler (src/server.ts).
ignoreSourceFile(__filename);

export interface UserRow {
  id: number;
  name: string;
  email: string;
  tier: string;
}

export interface OrderRow {
  id: number;
  userId: number;
  status: string;
  totalCents: number;
  createdAt: string;
}

export interface OrderItemRow {
  id: number;
  orderId: number;
  productId: number;
  sku: string;
  qty: number;
  priceCents: number;
}

export interface InvoiceRow {
  id: number;
  orderId: number;
  lineItems: Array<{ description: string; amount: number }>;
}

const USERS: UserRow[] = [
  { id: 40, name: 'Ada Lovelace', email: 'ada@nerve.dev', tier: 'pro' },
  { id: 41, name: 'Alan Turing', email: 'alan@nerve.dev', tier: 'pro' },
  { id: 42, name: 'Grace Hopper', email: 'grace@nerve.dev', tier: 'enterprise' },
  { id: 43, name: 'Margaret Hamilton', email: 'margaret@nerve.dev', tier: 'enterprise' },
  { id: 44, name: 'Ken Thompson', email: 'ken@nerve.dev', tier: 'free' },
];

const ORDERS: OrderRow[] = Array.from({ length: 12 }, (_, idx) => ({
  id: 101 + idx,
  userId: 42,
  status: idx % 3 === 0 ? 'shipped' : 'completed',
  totalCents: 2400 + idx * 450,
  createdAt: new Date(Date.now() - idx * 86_400_000).toISOString(),
}));

const ORDER_ITEMS: OrderItemRow[] = ORDERS.flatMap((order, oIdx) =>
  Array.from({ length: 2 + (oIdx % 3) }, (_, iIdx) => ({
    id: order.id * 10 + iIdx + 1,
    orderId: order.id,
    productId: 500 + ((oIdx + iIdx) % 8),
    sku: `NRV-${100 + ((oIdx + iIdx) % 8)}`,
    qty: 1 + (iIdx % 2),
    priceCents: 900 + iIdx * 350,
  })),
);

const INVOICES: InvoiceRow[] = [];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randLatency([min, max]: [number, number]): number {
  return Math.round(min + Math.random() * Math.max(0, max - min));
}

function interpolateSql(sql: string, params: unknown[]): string {
  let idx = 0;
  return sql.replace(/\?/g, () => {
    const val = params[idx];
    idx += 1;
    if (typeof val === 'number') return String(val);
    if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
    if (val === null || val === undefined) return 'NULL';
    return `'${String(val).replace(/'/g, "''")}'`;
  });
}

interface QueryHandler {
  pattern: RegExp;
  run: (params: unknown[]) => unknown[];
}

const HANDLERS: QueryHandler[] = [
  {
    pattern: /^SELECT \* FROM users WHERE id = \?/i,
    run: (params) => {
      const id = Number(params[0]);
      return USERS.filter((u) => u.id === id);
    },
  },
  {
    pattern: /^SELECT \* FROM orders WHERE user_id = \?/i,
    run: (params) => {
      const userId = Number(params[0]);
      return ORDERS.filter((o) => o.userId === userId);
    },
  },
  {
    pattern: /^SELECT \* FROM order_items WHERE order_id = \?/i,
    run: (params) => {
      const orderId = Number(params[0]);
      return ORDER_ITEMS.filter((item) => item.orderId === orderId);
    },
  },
  {
    pattern: /^SELECT \* FROM invoices WHERE id = \?/i,
    run: (params) => {
      const id = Number(params[0]);
      return INVOICES.filter((inv) => inv.id === id);
    },
  },
];

function execute<T>(sql: string, params: unknown[]): T[] {
  const clean = sql.replace(/\s+/g, ' ').trim();
  for (const handler of HANDLERS) {
    if (handler.pattern.test(clean)) {
      return handler.run(params) as T[];
    }
  }
  throw new Error(`Unsupported query: ${clean}`);
}

export const db = {
  // Non-async wrapper so traceQuery captures the caller's exact line before yielding.
  query<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
    opts?: { latency?: [number, number] },
  ): Promise<T[]> {
    const interpolated = interpolateSql(sql, params);
    const delay = randLatency(opts?.latency ?? [18, 36]);
    return traceQuery(
      interpolated,
      () => sleep(delay).then(() => execute<T>(sql, params)),
      { system: 'sqlite-sim', params },
    );
  },
};
