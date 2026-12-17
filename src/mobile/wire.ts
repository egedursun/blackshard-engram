import type { Stream } from "@libp2p/interface";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const CHUNK = 64 * 1024;

export class Reader {
  private buffered: Uint8Array[] = [];
  private size = 0;
  private readonly source: AsyncIterator<Uint8Array | { subarray(): Uint8Array }>;

  constructor(stream: Stream) {
    this.source = stream[Symbol.asyncIterator]() as AsyncIterator<Uint8Array | { subarray(): Uint8Array }>;
  }

  private async fill(wanted: number): Promise<boolean> {
    while (this.size < wanted) {
      const next = await this.source.next();
      if (next.done) return false;
      const value = next.value instanceof Uint8Array ? next.value : next.value.subarray();
      this.buffered.push(value);
      this.size += value.byteLength;
    }
    return true;
  }

  private take(count: number): Uint8Array {
    const out = new Uint8Array(count);
    let offset = 0;
    while (offset < count) {
      const head = this.buffered[0];
      const need = count - offset;
      if (head.byteLength <= need) {
        out.set(head, offset);
        offset += head.byteLength;
        this.buffered.shift();
      } else {
        out.set(head.subarray(0, need), offset);
        this.buffered[0] = head.subarray(need);
        offset += need;
      }
    }
    this.size -= count;
    return out;
  }

  async frame(): Promise<Uint8Array | null> {
    if (!(await this.fill(4))) return null;
    const head = this.take(4);
    const length = new DataView(head.buffer, head.byteOffset, 4).getUint32(0);
    if (!(await this.fill(length))) return null;
    return this.take(length);
  }

  async json<T>(): Promise<T> {
    const bytes = await this.frame();
    if (!bytes) throw new Error("closed");
    return JSON.parse(decoder.decode(bytes)) as T;
  }

  async body(onChunk?: (chunk: Uint8Array) => void): Promise<Uint8Array> {
    const parts: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const chunk = await this.frame();
      if (!chunk) throw new Error("closed");
      if (chunk.byteLength === 0) break;
      if (onChunk) onChunk(chunk);
      else {
        parts.push(chunk);
        total += chunk.byteLength;
      }
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      out.set(part, offset);
      offset += part.byteLength;
    }
    return out;
  }
}

export async function sendFrame(stream: Stream, bytes: Uint8Array): Promise<void> {
  const head = new Uint8Array(4);
  new DataView(head.buffer).setUint32(0, bytes.byteLength);
  const framed = new Uint8Array(4 + bytes.byteLength);
  framed.set(head, 0);
  framed.set(bytes, 4);
  if (!stream.send(framed)) await stream.onDrain();
}

export function sendJson(stream: Stream, value: unknown): Promise<void> {
  return sendFrame(stream, encoder.encode(JSON.stringify(value)));
}

export async function sendBody(stream: Stream, bytes: Uint8Array): Promise<void> {
  for (let offset = 0; offset < bytes.byteLength; offset += CHUNK) {
    await sendFrame(stream, bytes.subarray(offset, Math.min(offset + CHUNK, bytes.byteLength)));
  }
  await sendFrame(stream, new Uint8Array(0));
}

export async function sendBlob(stream: Stream, blob: Blob, onProgress?: (sent: number) => void): Promise<void> {
  let sent = 0;
  for (let offset = 0; offset < blob.size; offset += CHUNK) {
    const piece = new Uint8Array(await blob.slice(offset, Math.min(offset + CHUNK, blob.size)).arrayBuffer());
    await sendFrame(stream, piece);
    sent += piece.byteLength;
    onProgress?.(sent);
  }
  await sendFrame(stream, new Uint8Array(0));
}
