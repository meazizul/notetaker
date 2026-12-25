export type Queue = { push(id: string): void; size(): number; idle(): Promise<void> };

/** Runs jobs one at a time, in the order they were pushed. A job that throws does not stop the queue. */
export function createQueue(worker: (id: string) => Promise<void>, onError: (id: string, error: unknown) => void = () => {}): Queue {
  const waiting: string[] = [];
  let current: Promise<void> | null = null;

  async function drain(): Promise<void> {
    while (waiting.length) {
      const id = waiting.shift()!;
      try { await worker(id); } catch (e) { onError(id, e); }
    }
    current = null;
  }

  return {
    push(id) {
      if (!waiting.includes(id)) waiting.push(id);
      current ??= drain();
    },
    size: () => waiting.length + (current ? 1 : 0),
    idle: async () => { while (current) await current; },
  };
}
