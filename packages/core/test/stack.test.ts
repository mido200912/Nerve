import { describe, expect, it } from 'vitest';
import {
  isInternalFrame,
  normalizeFilePath,
  parseStackFrames,
  toDisplayPath,
} from '../src/stack';

describe('stack parser and normalizer', () => {
  it('parses Windows async frame and computes relative displayPath', () => {
    const stack = [
      'Error',
      '    at async handler (C:\\Users\\dev\\app\\src\\routes\\orders.ts:42:13)',
    ].join('\n');

    const frames = parseStackFrames(stack);
    expect(frames).toHaveLength(1);
    expect(frames[0]).toEqual({
      functionName: 'handler',
      rawLocation: 'C:\\Users\\dev\\app\\src\\routes\\orders.ts:42:13',
      filePath: 'C:/Users/dev/app/src/routes/orders.ts',
      line: 42,
      column: 13,
    });
    expect(toDisplayPath(frames[0]!.filePath, 'C:\\Users\\dev\\app')).toBe(
      'src/routes/orders.ts',
    );
  });

  it('normalizes file:/// URLs on Windows and Unix paths', () => {
    expect(normalizeFilePath('file:///C:/Users/dev/app/src/a.ts')).toBe(
      'C:/Users/dev/app/src/a.ts',
    );

    const stack = [
      'Error',
      '    at loadUser (file:///C:/Users/dev/app/src/a.ts:3:7)',
      '    at /home/dev/app/src/x.ts:1:2',
    ].join('\n');

    const frames = parseStackFrames(stack);
    expect(frames).toHaveLength(2);
    expect(frames[0]?.filePath).toBe('C:/Users/dev/app/src/a.ts');
    expect(frames[0]?.line).toBe(3);
    expect(frames[0]?.column).toBe(7);
    expect(frames[1]?.filePath).toBe('/home/dev/app/src/x.ts');
    expect(frames[1]?.line).toBe(1);
    expect(frames[1]?.column).toBe(2);
  });

  it('skips node:internal, node_modules, internalDirs, ignoreFiles, and <anonymous>', () => {
    const stack = [
      'Error',
      '    at processTicksAndRejections (node:internal/process/task_queues:95:5)',
      '    at Layer.handle (C:/app/node_modules/express/lib/router/layer.js:95:5)',
      '    at startSpan (C:/app/packages/core/src/context.ts:120:10)',
      '    at query (C:/app/examples/demo-app/src/db.ts:18:5)',
      '    at Array.map (<anonymous>)',
      '    at getOrders (C:/app/examples/demo-app/src/server.ts:55:21)',
    ].join('\n');

    const frames = parseStackFrames(stack);
    expect(frames.some((f) => f.rawLocation.includes('<anonymous>'))).toBe(false);

    const internalDirs = ['C:/app/packages/core/src'];
    const ignoreFiles = new Set(['C:/app/examples/demo-app/src/db.ts']);

    const userFrame = frames.find(
      (f) => !isInternalFrame(f.filePath, internalDirs, ignoreFiles),
    );
    expect(userFrame?.filePath).toBe('C:/app/examples/demo-app/src/server.ts');
    expect(userFrame?.line).toBe(55);
  });
});
