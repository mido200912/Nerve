export type EditorId = 'vscode' | 'cursor' | 'windsurf' | 'webstorm';

export const EDITORS: Array<{ id: EditorId; label: string }> = [
  { id: 'vscode', label: 'VS Code' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'windsurf', label: 'Windsurf' },
  { id: 'webstorm', label: 'WebStorm' },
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

  const trimmed = norm.replace(/^\/+/, '');
  return `${editor}://file/${encodeURI(trimmed)}:${line}:${column}`;
}
