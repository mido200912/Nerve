import express from 'express';
import { nerve } from 'nerve-xray';
import { db, type InvoiceRow, type OrderItemRow, type OrderRow, type UserRow } from './db';
import { startMockThirdParty } from './mock-api';

const PORT = Number(process.env.PORT ?? 3030);
const MOCK_PORT = PORT + 1;
const NERVE_PORT = Number(process.env.NERVE_PORT ?? 4319);

const sessionCache = new Map<string, { userId: number; role: string }>([
  ['42', { userId: 42, role: 'admin' }],
]);
const rateCache = new Map<string, { rates: Record<string, number> }>();
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

const app = express();

app.use(
  nerve({
    port: NERVE_PORT,
    demoMode: true,
    autoOpen: process.env.NERVE_OPEN === '1',
    demoEndpoints: [
      'fast',
      'n-plus-one',
      'waterfall',
      'slow-external',
      'crash',
      'cpu-block',
    ].map((p) => `http://localhost:${PORT}/api/${p}`),
  }),
);

app.use(
  '/api',
  nerve.middleware('authenticate', (req: express.Request, res: express.Response, next) => {
    const authHeader = req.headers.authorization;
    const token =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7)
        : 'demo-token';

    const session = nerve.span(
      'cache.get session:42',
      () => sessionCache.get('42') ?? { userId: 42, role: 'member' },
      { kind: 'cache', attributes: { 'cache.hit': true, 'auth.hasToken': Boolean(token) } },
    ) as { userId: number; role: string };

    res.locals.userId = session.userId;
    next();
  }),
);

app.use(
  '/api',
  nerve.middleware('rateLimit', (req: express.Request, res: express.Response, next) => {
    const key = req.ip || '127.0.0.1';
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    } else {
      bucket.count += 1;
    }
    res.setHeader('X-RateLimit-Remaining', '99');
    next();
  }),
);

app.get('/api/fast', async (_req, res) => {
  const users = await db.query<UserRow>(
    'SELECT * FROM users WHERE id = ?',
    [42],
    { latency: [10, 16] },
  );
  res.json({ user: users[0] ?? null });
});

app.get('/api/n-plus-one', async (_req, res) => {
  const orders = await db.query<OrderRow>(
    'SELECT * FROM orders WHERE user_id = ?',
    [42],
    { latency: [14, 22] },
  );

  // Intentional N+1 anti-pattern for live Nerve X-Ray demonstration.
  const enriched = [];
  for (const order of orders) {
    const items = await db.query<OrderItemRow>(
      'SELECT * FROM order_items WHERE order_id = ?',
      [order.id],
      { latency: [28, 34] },
    );
    enriched.push({ ...order, items });
  }

  res.json({ count: enriched.length, orders: enriched });
});

app.get('/api/waterfall', async (_req, res) => {
  const base = `http://127.0.0.1:${MOCK_PORT}`;

  // Intentional sequential awaits for async waterfall demonstration.
  const profileRes = await fetch(`${base}/v1/profile/42`);
  const profile = await profileRes.json();

  const inventoryRes = await fetch(`${base}/v1/inventory`);
  const inventory = await inventoryRes.json();

  const recsRes = await fetch(`${base}/v1/recommendations`);
  const recommendations = await recsRes.json();

  res.json({ profile, inventory, recommendations });
});

async function getFeatureFlags(): Promise<unknown> {
  const res = await fetch(`http://127.0.0.1:${MOCK_PORT}/v1/flags`);
  return res.json();
}

async function getRates(): Promise<unknown> {
  const res = await fetch(`http://127.0.0.1:${MOCK_PORT}/v1/rates?base=USD`);
  return res.json();
}

app.get('/api/slow-external', async (_req, res) => {
  nerve.span('cache.get fx:USD', () => rateCache.get('USD') ?? null, {
    kind: 'cache',
    attributes: { 'cache.hit': false },
  });

  // Runs concurrently (no waterfall), while triggering duplicate fetch + slow external API.
  const [flagsA, flagsB, rates] = await Promise.all([
    getFeatureFlags(),
    getFeatureFlags(),
    getRates(),
  ]);

  res.json({ flagsA, flagsB, rates });
});

app.get('/api/crash', async (_req, res) => {
  const rows = await db.query<InvoiceRow>(
    'SELECT * FROM invoices WHERE id = ?',
    [9001],
    { latency: [12, 18] },
  );
  // Intentional null/undefined dereference for unhandled error root-cause tracing.
  const total = rows[0]!.lineItems
    .map((item) => item.amount)
    .reduce((acc, n) => acc + n, 0);
  res.json({ total });
});

app.get('/api/cpu-block', (_req, res) => {
  // Intentional synchronous CPU-blocking loop (~180ms) for Event-Loop Block detection.
  const digest = nerve.span('sync.computeReport', () => {
    const deadline = Date.now() + 180;
    let checksum = 0;
    let iterations = 0;
    while (Date.now() < deadline) {
      for (let i = 1; i <= 5000; i += 1) {
        checksum = (checksum * 31 + i) % 1_000_000_007;
      }
      iterations += 5000;
    }
    return { checksum, iterations };
  }) as { checksum: number; iterations: number };

  res.json({ blockedMs: 180, ...digest });
});

app.get('/', (_req, res) => {
  res.json({
    name: 'nerve-demo-app',
    dashboard: `http://localhost:${NERVE_PORT}`,
    endpoints: [
      `http://localhost:${PORT}/api/fast`,
      `http://localhost:${PORT}/api/n-plus-one`,
      `http://localhost:${PORT}/api/waterfall`,
      `http://localhost:${PORT}/api/slow-external`,
      `http://localhost:${PORT}/api/crash`,
      `http://localhost:${PORT}/api/cpu-block`,
    ],
  });
});

app.use(nerve.errorHandler());

app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Internal Server Error',
    });
  },
);

async function main(): Promise<void> {
  await startMockThirdParty(MOCK_PORT);

  app.listen(PORT, '127.0.0.1', () => {
    console.log(`Demo API listening on http://localhost:${PORT}`);
    console.log(`Mock 3rd-party API on http://localhost:${MOCK_PORT}`);
  });
}

void main();
