import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const required = [
  'packages/shared/dist/index.js',
  'packages/core/dist/index.js',
  'packages/core/dist/ui/index.html',
  'packages/cli/dist/index.js',
];

const missing = required.some((rel) => !fs.existsSync(path.join(root, rel)));
if (missing) {
  const res = spawnSync('npm run build', {
    cwd: root,
    shell: true,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}
