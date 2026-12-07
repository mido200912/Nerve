import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');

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
