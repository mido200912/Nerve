import http from 'node:http';

function respondJson(
  res: http.ServerResponse,
  delayMs: number,
  payload: unknown,
): void {
  setTimeout(() => {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(payload));
  }, delayMs);
}

export function startMockThirdParty(port: number): Promise<http.Server> {
  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url || '/', `http://127.0.0.1:${port}`);
    const pathWithSearch = `${parsed.pathname}${parsed.search}`;

    if (parsed.pathname === '/v1/profile/42') {
      respondJson(res, 160, {
        userId: 42,
        handle: '@grace_hopper',
        region: 'us-east-1',
      });
      return;
    }

    if (parsed.pathname === '/v1/inventory') {
      respondJson(res, 175, {
        inStock: 128,
        warehouse: 'iad-02',
      });
      return;
    }

    if (parsed.pathname === '/v1/recommendations') {
      respondJson(res, 190, {
        items: ['NRV-101', 'NRV-104', 'NRV-107'],
      });
      return;
    }

    if (pathWithSearch === '/v1/rates?base=USD' || parsed.pathname === '/v1/rates') {
      respondJson(res, 650, {
        base: 'USD',
        rates: { EUR: 0.92, GBP: 0.79, JPY: 151.4 },
      });
      return;
    }

    if (parsed.pathname === '/v1/flags') {
      respondJson(res, 25, {
        checkoutV2: true,
        smartBatching: false,
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve(server);
    });
  });
}
