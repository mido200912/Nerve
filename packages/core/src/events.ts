import { EventEmitter } from 'node:events';
import type { WSMessage } from '@nerve-xray/shared';

export const nerveBus = new EventEmitter();
nerveBus.setMaxListeners(100);

export function emitNerve(msg: WSMessage): void {
  try {
    const listeners = nerveBus.rawListeners('message');
    for (const listener of listeners) {
      try {
        (listener as (message: WSMessage) => void)(msg);
      } catch {
        // Never allow listener errors to disrupt host instrumentation.
      }
    }
  } catch {
    // Fail-safe isolation.
  }
}

export function onNerveEvent(listener: (msg: WSMessage) => void): () => void {
  nerveBus.on('message', listener);
  return () => {
    nerveBus.off('message', listener);
  };
}
