import { randomBytes, randomUUID } from 'node:crypto';

export function newTraceId(): string {
  return randomUUID();
}

export function newSpanId(): string {
  return randomBytes(8).toString('hex');
}
