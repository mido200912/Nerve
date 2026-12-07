import type { ReplaySnapshot, Trace } from '@nerve-xray/shared';

export class TraceStore {
  private readonly capacity: number;
  private readonly buffer: Array<Trace | undefined>;
  private readonly index = new Map<string, number>();
  private readonly snapshots = new Map<string, ReplaySnapshot>();
  private head = 0;
  private count = 0;

  constructor(capacity = 300) {
    this.capacity = Math.max(1, Math.floor(capacity));
    this.buffer = new Array<Trace | undefined>(this.capacity);
  }

  add(trace: Trace, snapshot?: ReplaySnapshot): void {
    const slot = (this.head + this.count) % this.capacity;
    if (this.count === this.capacity) {
      const evicted = this.buffer[this.head];
      if (evicted) {
        this.index.delete(evicted.id);
        this.snapshots.delete(evicted.id);
      }
      this.buffer[this.head] = trace;
      this.index.set(trace.id, this.head);
      this.head = (this.head + 1) % this.capacity;
    } else {
      this.buffer[slot] = trace;
      this.index.set(trace.id, slot);
      this.count += 1;
    }
    if (snapshot) {
      this.snapshots.set(trace.id, snapshot);
    }
  }

  getReplaySnapshot(id: string): ReplaySnapshot | undefined {
    return this.snapshots.get(id);
  }

  list(): Trace[] {
    const out: Trace[] = [];
    for (let i = 0; i < this.count; i += 1) {
      const idx = (this.head + i) % this.capacity;
      const item = this.buffer[idx];
      if (item) out.push(item);
    }
    return out;
  }

  get(id: string): Trace | undefined {
    const idx = this.index.get(id);
    if (idx === undefined) return undefined;
    return this.buffer[idx];
  }

  clear(): void {
    this.buffer.fill(undefined);
    this.index.clear();
    this.snapshots.clear();
    this.head = 0;
    this.count = 0;
  }

  get size(): number {
    return this.count;
  }
}
