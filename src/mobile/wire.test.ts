import { Blob as NodeBlob } from "node:buffer";
import { describe, expect, test, vi } from "vitest";

import { chunked, streamPair } from "@/test/fake-stream";

import { CHUNK, Reader, sendBlob, sendBody, sendFrame, sendJson } from "./wire";

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  new DataView(out.buffer).setUint32(0, bytes.byteLength);
  out.set(bytes, 4);
  return out;
}

const text = (s: string) => new TextEncoder().encode(s);

describe("mobile wire", () => {
  test("a frame split across reads and a read holding several frames both come out whole", async () => {
    const all = new Uint8Array([...frame(text("abc")), ...frame(text("de")), ...frame(new Uint8Array(0))]);
    const reader = new Reader(chunked([all.subarray(0, 2), all.subarray(2, 6), { subarray: () => all.subarray(6) }]));
    expect(new TextDecoder().decode((await reader.frame())!)).toBe("abc");
    expect(new TextDecoder().decode((await reader.frame())!)).toBe("de");
    expect((await reader.frame())!.byteLength).toBe(0);
    expect(await reader.frame()).toBeNull();
  });

  test("a stream that ends inside a frame reads as closed", async () => {
    const whole = frame(text("hello"));
    expect(await new Reader(chunked([whole.subarray(0, 6)])).frame()).toBeNull();
    await expect(new Reader(chunked([])).json()).rejects.toThrow("closed");
    await expect(new Reader(chunked([frame(text("x"))])).body()).rejects.toThrow("closed");
  });

  test("json, bodies and blobs travel through a pair of streams in 64 KiB frames ending with an empty one", async () => {
    const [phone, desktop] = streamPair();
    const reader = new Reader(desktop);
    await sendJson(phone, { t: "call", n: 1 });
    expect(await reader.json()).toEqual({ t: "call", n: 1 });

    const big = new Uint8Array(CHUNK * 2 + 10).map((_, i) => i % 251);
    await sendBody(phone, big);
    expect(phone.sent.slice(1).map((b) => b.byteLength)).toEqual([4 + CHUNK, 4 + CHUNK, 4 + 10, 4]);
    expect(await reader.body()).toEqual(big);

    const progress: number[] = [];
    await sendBlob(phone, new NodeBlob([big]) as unknown as Blob, (n) => progress.push(n));
    expect(progress).toEqual([CHUNK, CHUNK * 2, CHUNK * 2 + 10]);
    const chunks: number[] = [];
    expect((await reader.body((c) => chunks.push(c.byteLength))).byteLength).toBe(0);
    expect(chunks).toEqual([CHUNK, CHUNK, 10]);

    await sendBody(phone, new Uint8Array(0));
    expect((await reader.body()).byteLength).toBe(0);
  });

  test("a full send waits for the stream to drain", async () => {
    const [phone] = streamPair();
    phone.backpressure = true;
    const drain = vi.spyOn(phone, "onDrain");
    await sendFrame(phone, text("x"));
    expect(drain).toHaveBeenCalledTimes(1);
  });
});
