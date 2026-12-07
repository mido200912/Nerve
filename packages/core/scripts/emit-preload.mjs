import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const coreRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(coreRoot, '../..');
const distDir = path.join(coreRoot, 'dist');

fs.mkdirSync(distDir, { recursive: true });
fs.writeFileSync(
  path.join(distDir, 'preload.mjs'),
  "import './preload.js';\n",
  'utf8',
);
fs.writeFileSync(
  path.join(distDir, 'preload.cjs'),
  "'use strict';\nrequire('./preload.js');\n",
  'utf8',
);

for (const file of ['README.md', 'LICENSE']) {
  const src = path.join(repoRoot, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(coreRoot, file));
  }
}
