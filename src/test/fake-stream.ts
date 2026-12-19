import type { Stream } from "@libp2p/interface";

class Inbox {
  private readonly queue: Uint8Array[] = [];
  private readonly waiting: ((result: IteratorResult<Uint8Array>) => void)[] = [];
  private ended = false;
  private failure: Error | null = null;

  push(bytes: Uint8Array): void {
    if (this.ended) return;
    const next = this.waiting.shift();
    if (next) next({ value: bytes, done: false });
    else this.queue.push(bytes);
  }

  end(error?: Error): void {
    if (this.ended) return;
    this.ended = true;
    this.failure = error ?? null;
    for (const next of this.waiting.splice(0)) next({ value: undefined, done: true });
  }

  next(): Promise<IteratorResult<Uint8Array>> {
    const head = this.queue.shift();
    if (head) return Promise.resolve({ value: head, done: false });
    if (this.failure) return Promise.reject(this.failure);
    if (this.ended) return Promise.resolve({ value: undefined, done: true });
    return new Promise((resolve) => this.waiting.push(resolve));
  }
}

export interface FakeStream extends Stream {
  sent: Uint8Array[];
  closed: boolean;
  aborted: Error | null;
  backpressure: boolean;
}

function half(inbox: Inbox, other: () => Inbox): FakeStream {
  const stream = {
    sent: [] as Uint8Array[],
    closed: false,
    aborted: null as Error | null,
    backpressure: false,
    [Symbol.asyncIterator]() {
      return { next: () => inbox.next() };
    },
    send(bytes: Uint8Array) {
      stream.sent.push(bytes);
      other().push(bytes.slice());
      return !stream.backpressure;
    },
    onDrain() {
      return Promise.resolve();
    },
    async close() {
      stream.closed = true;
      other().end();
    },
    abort(error: Error) {
      stream.aborted = error;
      other().end(error);
      inbox.end(error);
    },
  };
  return stream as unknown as FakeStream;
}

export function streamPair(): [FakeStream, FakeStream] {
  const a = new Inbox();
  const b = new Inbox();
  return [half(a, () => b), half(b, () => a)];
}

export function chunked(chunks: (Uint8Array | { subarray(): Uint8Array })[]): Stream {
  let at = 0;
  return {
    [Symbol.asyncIterator]() {
      return { next: async () => (at < chunks.length ? { value: chunks[at++], done: false } : { value: undefined, done: true }) };
    },
  } as unknown as Stream;
}
