import readline from 'node:readline';

export function runMcpBridge(port: number): void {
  const endpoint = `http://127.0.0.1:${port}/mcp`;

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let parsedId: string | number | null = null;
    try {
      const parsed = JSON.parse(trimmed) as { id?: unknown };
      if (typeof parsed.id === 'string' || typeof parsed.id === 'number') {
        parsedId = parsed.id;
      }
    } catch {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error' },
        })}\n`,
      );
      return;
    }

    void fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: trimmed,
    })
      .then(async (res) => {
        if (res.status === 204 || parsedId === null) {
          return;
        }
        const text = await res.text();
        if (text.trim().length > 0) {
          process.stdout.write(`${text.trim()}\n`);
        }
      })
      .catch((err: unknown) => {
        if (parsedId === null) return;
        process.stdout.write(
          `${JSON.stringify({
            jsonrpc: '2.0',
            id: parsedId,
            error: {
              code: -32000,
              message: `Nerve MCP server unreachable on ${endpoint}: ${
                err instanceof Error ? err.message : String(err)
              }`,
            },
          })}\n`,
        );
      });
  });

  rl.on('close', () => {
    process.exit(0);
  });
}
