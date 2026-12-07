import { describe, expect, it } from 'vitest';
import { buildEditorUri, normalizeEditorPath } from '../src/utils/ideLink';

describe('ideLink', () => {
  it('builds cross-platform VS Code, Cursor, Windsurf, and WebStorm URIs', () => {
    expect(
      buildEditorUri('vscode', {
        filePath: 'C:/Users/dev/My App/src/server.ts',
        line: 42,
        column: 13,
      }),
    ).toBe('vscode://file/C:/Users/dev/My%20App/src/server.ts:42:13');

    expect(
      buildEditorUri('vscode', {
        filePath: '/home/dev/app/src/server.ts',
        line: 42,
        column: 13,
      }),
    ).toBe('vscode://file/home/dev/app/src/server.ts:42:13');

    expect(
      buildEditorUri('cursor', {
        filePath: 'C:\\Users\\dev\\app\\src\\server.ts',
        line: 10,
        column: 5,
      }),
    ).toBe('cursor://file/C:/Users/dev/app/src/server.ts:10:5');

    expect(
      buildEditorUri('windsurf', {
        filePath: '/home/dev/app/src/server.ts',
        line: 7,
        column: 2,
      }),
    ).toBe('windsurf://file/home/dev/app/src/server.ts:7:2');

    expect(
      buildEditorUri('antigravity', {
        filePath: 'C:\\Users\\dev\\app\\src\\server.ts',
        line: 12,
        column: 4,
      }),
    ).toBe('antigravity://file/C:/Users/dev/app/src/server.ts:12:4');

    expect(
      buildEditorUri('zed', {
        filePath: '/home/dev/app/src/server.ts',
        line: 9,
        column: 2,
      }),
    ).toBe('zed://file/home/dev/app/src/server.ts:9:2');

    expect(
      buildEditorUri('webstorm', {
        filePath: 'C:\\Users\\dev\\My App\\src\\server.ts',
        line: 42,
        column: 13,
      }),
    ).toBe(
      'webstorm://open?file=C%3A%2FUsers%2Fdev%2FMy%20App%2Fsrc%2Fserver.ts&line=42&column=13',
    );
  });

  it('normalizes file:// URLs and backslashes', () => {
    expect(normalizeEditorPath('file:///c:/Users/dev/app/src/index.ts')).toBe(
      'C:/Users/dev/app/src/index.ts',
    );
  });
});
