import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const coreRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(coreRoot, '../..');
const distDir = path.join(coreRoot, 'dist');
const sharedTypesDts = path.join(repoRoot, 'packages', 'shared', 'dist', 'types.d.ts');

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

// Bundle @nerve-xray/shared types into dist/shared-types.d.ts so nerve-xray
// has zero workspace runtime/type dependency when installed standalone from npm.
if (fs.existsSync(sharedTypesDts)) {
  fs.copyFileSync(sharedTypesDts, path.join(distDir, 'shared-types.d.ts'));

  const rewriteDtsImports = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        rewriteDtsImports(full);
      } else if (entry.name.endsWith('.d.ts')) {
        const content = fs.readFileSync(full, 'utf8');
        if (content.includes('@nerve-xray/shared')) {
          const rel = path
            .relative(dir, path.join(distDir, 'shared-types'))
            .replace(/\\/g, '/');
          const importTarget = rel.startsWith('.') ? rel : `./${rel}`;
          const updated = content.replace(
            /(['"])@nerve-xray\/shared\1/g,
            `$1${importTarget}$1`,
          );
          fs.writeFileSync(full, updated, 'utf8');
        }
      }
    }
  };
  rewriteDtsImports(distDir);
}

for (const file of ['README.md', 'LICENSE']) {
  const src = path.join(repoRoot, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(coreRoot, file));
  }
}
