import type { SupportedIDE } from '@nerve-xray/shared';

export type EditorId = SupportedIDE;

export const EDITORS: Array<{ id: EditorId; label: string }> = [
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'vscode', label: 'VS Code' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'windsurf', label: 'Windsurf' },
  { id: 'zed', label: 'Zed' },
  { id: 'webstorm', label: 'WebStorm' },
  { id: 'custom', label: 'Custom Command...' },
];

export function normalizeEditorPath(raw: string): string {
  let out = raw.trim();
  if (out.startsWith('file://')) {
    out = out.slice('file://'.length);
    try {
      out = decodeURIComponent(out);
    } catch {
      // Keep raw if malformed.
    }
    if (/^\/[A-Za-z]:\//.test(out)) {
      out = out.slice(1);
    }
  }
  out = out.replace(/\\/g, '/');
  out = out.replace(/^([a-z]):\//, (_, drive: string) => `${drive.toUpperCase()}:/`);
  return out;
}

export function buildEditorUri(
  editor: EditorId,
  loc: { filePath: string; line: number; column?: number },
): string {
  const norm = normalizeEditorPath(loc.filePath);
  const line = Math.max(1, loc.line || 1);
  const column = Math.max(1, loc.column ?? 1);

  if (editor === 'webstorm') {
    return `webstorm://open?file=${encodeURIComponent(norm)}&line=${line}&column=${column}`;
  }

  const scheme = editor === 'custom' ? 'vscode' : editor;
  const trimmed = norm.replace(/^\/+/, '');
  return `${scheme}://file/${encodeURI(trimmed)}:${line}:${column}`;
}

export async function openInEditorRemote(opts: {
  ide: EditorId;
  filePath: string;
  line: number;
  column?: number;
  customCommand?: string;
}): Promise<{ ok: boolean; method: 'cli' | 'uri'; fallbackUri?: string; error?: string }> {
  const fallback = buildEditorUri(opts.ide, {
    filePath: opts.filePath,
    line: opts.line,
    column: opts.column,
  });

  try {
    const res = await fetch('/api/open-editor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ide: opts.ide,
        filePath: opts.filePath,
        line: opts.line,
        column: opts.column ?? 1,
        ...(opts.customCommand ? { customCommand: opts.customCommand } : {}),
      }),
    });

    const data = (await res.json()) as {
      ok?: boolean;
      method?: 'cli';
      fallbackUri?: string;
      error?: string;
    };

    if (res.ok && data.ok) {
      return { ok: true, method: 'cli' };
    }

    const uri = data.fallbackUri ?? fallback;
    if (uri && typeof window !== 'undefined') {
      window.location.href = uri;
    }
    return { ok: false, method: 'uri', fallbackUri: uri, error: data.error };
  } catch {
    if (typeof window !== 'undefined') {
      window.location.href = fallback;
    }
    return { ok: false, method: 'uri', fallbackUri: fallback };
  }
}
