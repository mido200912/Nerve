import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targets = [
  'packages/shared/dist',
  'packages/core/dist',
  'packages/ui/dist',
  'packages/cli/dist',
  'examples/demo-app/dist',
];

for (const rel of targets) {
  const full = path.join(root, rel);
  fs.rmSync(full, { recursive: true, force: true });
}
