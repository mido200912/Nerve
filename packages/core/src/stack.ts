import type { SourceLocation } from '@nerve-xray/shared';

export interface StackFrame {
  functionName?: string;
  rawLocation: string;
  filePath: string;
  line: number;
  column: number;
}

interface StackConfigState {
  projectRoot: string;
  stackIgnore: Array<string | RegExp>;
  ignoreFiles: Set<string>;
}

const STACK_STATE_KEY = Symbol.for('nerve-xray.stackState');

function getStackState(): StackConfigState {
  const g = globalThis as Record<symbol, StackConfigState | undefined>;
  let state = g[STACK_STATE_KEY];
  if (!state) {
    state = {
      projectRoot: process.cwd(),
      stackIgnore: [],
      ignoreFiles: new Set<string>(),
    };
    g[STACK_STATE_KEY] = state;
  }
  return state;
}

function hasDriveLetter(p: string): boolean {
  return /^[A-Za-z]:\//.test(p);
}

function cmpKey(p: string): string {
  return hasDriveLetter(p) ? p.toLowerCase() : p;
}

export function normalizeFilePath(raw: string): string {
  let out = raw.trim();
  if (out.startsWith('file://')) {
    out = out.slice('file://'.length);
    try {
      out = decodeURIComponent(out);
    } catch {
      // Keep raw decoded fallback if malformed percent-encoding.
    }
    if (/^\/[A-Za-z]:\//.test(out)) {
      out = out.slice(1);
    }
  }
  out = out.replace(/\\/g, '/');
  out = out.replace(/^([a-z]):\//, (_, drive: string) => `${drive.toUpperCase()}:/`);
  return out;
}

export function parseStackFrames(stack: string): StackFrame[] {
  const frames: StackFrame[] = [];
  const lines = stack.split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed.startsWith('at ')) {
      continue;
    }
    let rest = trimmed.slice(3).trim();
    if (rest.startsWith('async ')) {
      rest = rest.slice(6).trim();
    }
    if (rest.startsWith('eval at ') || rest.includes('(eval at ')) {
      continue;
    }

    let functionName: string | undefined;
    let rawLocation: string;

    if (rest.endsWith(')') && rest.includes(' (')) {
      const openIdx = rest.lastIndexOf(' (');
      const fnRaw = rest.slice(0, openIdx).trim().replace(/\s+\[as\s+[^\]]+\]$/, '');
      if (fnRaw.length > 0) {
        functionName = fnRaw;
      }
      rawLocation = rest.slice(openIdx + 2, -1).trim();
    } else {
      rawLocation = rest;
    }

    const match = /^(.*):(\d+):(\d+)$/.exec(rawLocation);
    if (!match) {
      continue;
    }
    const fileRaw = match[1];
    const line = Number(match[2]);
    const column = Number(match[3]);
    if (!fileRaw || !Number.isFinite(line) || !Number.isFinite(column)) {
      continue;
    }

    frames.push({
      ...(functionName ? { functionName } : {}),
      rawLocation,
      filePath: normalizeFilePath(fileRaw),
      line,
      column,
    });
  }
  return frames;
}

export function isInternalFrame(
  filePath: string,
  internalDirs: string[],
  ignoreFiles: string[] | Set<string>,
  extra: Array<string | RegExp> = [],
): boolean {
  if (!filePath) return true;
  if (filePath.startsWith('node:') || filePath.startsWith('internal/')) return true;
  if (!filePath.includes('/')) return true;
  if (filePath.includes('/node_modules/')) return true;

  const targetCmp = cmpKey(filePath);

  for (const dir of internalDirs) {
    const normDir = normalizeFilePath(dir).replace(/\/+$/, '');
    if (!normDir) continue;
    const prefix = cmpKey(`${normDir}/`);
    if (targetCmp.startsWith(prefix)) {
      return true;
    }
  }

  for (const file of ignoreFiles) {
    const normFile = cmpKey(normalizeFilePath(file));
    if (targetCmp === normFile) {
      return true;
    }
  }

  for (const rule of extra) {
    if (typeof rule === 'string') {
      const normRule = cmpKey(normalizeFilePath(rule));
      if (normRule && targetCmp.includes(normRule)) {
        return true;
      }
    } else if (rule.test(filePath)) {
      return true;
    }
  }

  return false;
}

export function toDisplayPath(filePath: string, projectRoot: string): string {
  const normFile = normalizeFilePath(filePath);
  const normRoot = normalizeFilePath(projectRoot).replace(/\/+$/, '');
  if (!normRoot) return normFile;
  const prefix = `${normRoot}/`;
  if (cmpKey(normFile).startsWith(cmpKey(prefix))) {
    return normFile.slice(prefix.length);
  }
  return normFile;
}

export function configureStack(opts: {
  projectRoot?: string;
  stackIgnore?: Array<string | RegExp>;
}): void {
  const state = getStackState();
  if (opts.projectRoot !== undefined) {
    state.projectRoot = opts.projectRoot;
  }
  if (opts.stackIgnore !== undefined) {
    state.stackIgnore = [...opts.stackIgnore];
  }
}

export function ignoreSourceFile(file: string): void {
  if (!file) return;
  getStackState().ignoreFiles.add(normalizeFilePath(file));
}

function selectSourceFromStack(stack: string): SourceLocation | undefined {
  const state = getStackState();
  const dir = normalizeFilePath(__dirname);
  const internalDirs = dir.endsWith('/dist')
    ? [dir, `${dir.slice(0, -5)}/src`]
    : [dir];
  const frames = parseStackFrames(stack);
  for (const frame of frames) {
    if (isInternalFrame(frame.filePath, internalDirs, state.ignoreFiles, state.stackIgnore)) {
      continue;
    }
    return {
      filePath: frame.filePath,
      displayPath: toDisplayPath(frame.filePath, state.projectRoot),
      line: frame.line,
      column: frame.column,
      ...(frame.functionName ? { functionName: frame.functionName } : {}),
    };
  }
  return undefined;
}

export function captureSource(): SourceLocation | undefined {
  try {
    const prevLimit = Error.stackTraceLimit;
    let stack: string | undefined;
    try {
      Error.stackTraceLimit = 50;
      stack = new Error().stack;
    } finally {
      Error.stackTraceLimit = prevLimit;
    }
    if (!stack) return undefined;
    return selectSourceFromStack(stack);
  } catch {
    return undefined;
  }
}

export function sourceFromError(err: unknown): SourceLocation | undefined {
  try {
    if (typeof err !== 'object' || err === null) return undefined;
    const maybeStack = (err as { stack?: unknown }).stack;
    if (typeof maybeStack !== 'string') return undefined;
    return selectSourceFromStack(maybeStack);
  } catch {
    return undefined;
  }
}
