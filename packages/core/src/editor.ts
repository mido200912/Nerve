import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { SupportedIDE } from '@nerve-xray/shared';
import { normalizeFilePath } from './stack';

export interface OpenEditorInput {
  ide: SupportedIDE;
  filePath: string;
  line: number;
  column: number;
  customCommand?: string;
  projectRoot: string;
}

export interface OpenEditorResult {
  ok: boolean;
  method?: 'cli';
  fallbackUri?: string;
  error?: string;
}

const PROTOCOL_SCHEMES: Record<Exclude<SupportedIDE, 'webstorm' | 'custom'>, string> = {
  antigravity: 'antigravity',
  vscode: 'vscode',
  cursor: 'cursor',
  windsurf: 'windsurf',
  zed: 'zed',
};

export function buildFallbackUri(
  ide: SupportedIDE,
  filePath: string,
  line: number,
  column: number,
): string {
  const norm = normalizeFilePath(filePath);
  const safeLine = Math.max(1, Math.floor(line || 1));
  const safeCol = Math.max(1, Math.floor(column || 1));

  if (ide === 'webstorm') {
    return `webstorm://open?file=${encodeURIComponent(norm)}&line=${safeLine}&column=${safeCol}`;
  }

  const scheme = ide === 'custom' ? 'vscode' : PROTOCOL_SCHEMES[ide];
  const trimmed = norm.replace(/^\/+/, '');
  return `${scheme}://file/${encodeURI(trimmed)}:${safeLine}:${safeCol}`;
}

function isInsideProjectRoot(targetPath: string, projectRoot: string): boolean {
  const normTarget = normalizeFilePath(path.resolve(targetPath));
  const normRoot = normalizeFilePath(path.resolve(projectRoot)).replace(/\/+$/, '');
  if (!normRoot) return false;

  const isWinDrive = /^[A-Za-z]:\//.test(normRoot);
  const targetCmp = isWinDrive ? normTarget.toLowerCase() : normTarget;
  const rootCmp = isWinDrive ? normRoot.toLowerCase() : normRoot;
  return targetCmp === rootCmp || targetCmp.startsWith(`${rootCmp}/`);
}

function tokenizeCommand(template: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < template.length; i += 1) {
    const ch = template[i]!;
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

function findNativeBinaryOnPath(binName: string): string | null {
  const pathVar = process.env.PATH ?? '';
  const dirs = pathVar.split(path.delimiter).filter(Boolean);
  const exts =
    process.platform === 'win32' ? ['.exe', '.com', ''] : [''];

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, binName.endsWith(ext) ? binName : `${binName}${ext}`);
      try {
        const stat = fs.statSync(candidate);
        if (stat.isFile()) {
          return candidate;
        }
      } catch {
        // Continue searching PATH.
      }
    }
  }
  return null;
}

function buildCliSpec(
  ide: SupportedIDE,
  absFile: string,
  line: number,
  column: number,
  customCommand?: string,
): { bin: string; args: string[] } | null {
  const safeLine = Math.max(1, Math.floor(line || 1));
  const safeCol = Math.max(1, Math.floor(column || 1));
  const loc = `${absFile}:${safeLine}:${safeCol}`;

  switch (ide) {
    case 'antigravity':
      return { bin: 'antigravity', args: ['--goto', loc] };
    case 'vscode':
      return { bin: 'code', args: ['--goto', loc] };
    case 'cursor':
      return { bin: 'cursor', args: ['--goto', loc] };
    case 'windsurf':
      return { bin: 'windsurf', args: ['--goto', loc] };
    case 'zed':
      return { bin: 'zed', args: [loc] };
    case 'webstorm':
      return {
        bin: 'webstorm',
        args: ['--line', String(safeLine), '--column', String(safeCol), absFile],
      };
    case 'custom': {
      if (!customCommand || !customCommand.trim()) return null;
      const parts = tokenizeCommand(customCommand.trim());
      if (parts.length === 0) return null;
      const [bin, ...rawArgs] = parts;
      const args = rawArgs.map((arg) =>
        arg
          .replace(/\{file\}/g, absFile)
          .replace(/\{line\}/g, String(safeLine))
          .replace(/\{col\}/g, String(safeCol)),
      );
      if (!args.some((a) => a.includes(absFile))) {
        args.push(absFile);
      }
      return { bin: bin!, args };
    }
  }
}

export async function openInEditor(
  input: OpenEditorInput,
): Promise<OpenEditorResult> {
  const safeLine = Math.max(1, Math.floor(input.line || 1));
  const safeCol = Math.max(1, Math.floor(input.column || 1));

  if (!input.filePath || typeof input.filePath !== 'string') {
    return { ok: false, error: 'Missing filePath' };
  }

  const resolvedFile = path.isAbsolute(input.filePath)
    ? path.resolve(input.filePath)
    : path.resolve(input.projectRoot, input.filePath);

  if (!isInsideProjectRoot(resolvedFile, input.projectRoot)) {
    return { ok: false, error: 'Path is outside project root' };
  }

  try {
    const stat = fs.statSync(resolvedFile);
    if (!stat.isFile()) {
      return { ok: false, error: 'Target is not a file' };
    }
  } catch {
    return { ok: false, error: 'File does not exist' };
  }

  const fallbackUri = buildFallbackUri(input.ide, resolvedFile, safeLine, safeCol);
  const spec = buildCliSpec(
    input.ide,
    resolvedFile,
    safeLine,
    safeCol,
    input.customCommand,
  );

  if (!spec) {
    return { ok: false, fallbackUri };
  }

  const resolvedBin = path.isAbsolute(spec.bin)
    ? spec.bin
    : findNativeBinaryOnPath(spec.bin);

  if (!resolvedBin) {
    return { ok: false, fallbackUri };
  }

  return new Promise<OpenEditorResult>((resolve) => {
    try {
      const child = spawn(resolvedBin, spec.args, {
        shell: false,
        detached: true,
        windowsHide: true,
        stdio: 'ignore',
      });

      let settled = false;
      child.once('error', () => {
        if (settled) return;
        settled = true;
        resolve({ ok: false, fallbackUri });
      });

      child.once('spawn', () => {
        if (settled) return;
        settled = true;
        child.unref();
        resolve({ ok: true, method: 'cli', fallbackUri });
      });
    } catch {
      resolve({ ok: false, fallbackUri });
    }
  });
}
