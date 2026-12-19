import { afterEach, describe, expect, test, vi } from "vitest";

import { readExifDate } from "@/lib/exif-date";
import { encodeWav } from "@/lib/wav";
import { peaksFromSamples } from "@/lib/peaks";

interface Tags {
  original?: string;
  digitized?: string;
  modified?: string;
  little?: boolean;
  before?: number[];
}

function jpeg({ original, digitized, modified, little = true, before = [] }: Tags): Blob {
  const tiff: number[] = [];
  const u16 = (n: number) => (little ? [n & 0xff, n >> 8] : [n >> 8, n & 0xff]);
  const u32 = (n: number) => (little ? [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24] : [n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0)).concat(0);
  const ifd0Entries: [number, number, number, number[]][] = [];
  const exifEntries: [number, number, number, number[]][] = [];
  if (modified) ifd0Entries.push([0x0132, 2, modified.length + 1, ascii(modified)]);
  if (original) exifEntries.push([0x9003, 2, original.length + 1, ascii(original)]);
  if (digitized) exifEntries.push([0x9004, 2, digitized.length + 1, ascii(digitized)]);
  const hasExif = exifEntries.length > 0;
  const ifd0Count = ifd0Entries.length + (hasExif ? 1 : 0);
  const ifd0 = 8;
  const ifd0Size = 2 + ifd0Count * 12 + 4;
  const exifIfd = ifd0 + ifd0Size;
  const exifSize = hasExif ? 2 + exifEntries.length * 12 + 4 : 0;
  let data = exifIfd + exifSize;
  const blobs: number[] = [];
  const entry = ([tag, type, count, value]: [number, number, number, number[]]) => {
    const offset = data + blobs.length;
    blobs.push(...value);
    return [...u16(tag), ...u16(type), ...u32(count), ...u32(offset)];
  };
  tiff.push(...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(ifd0));
  tiff.push(...u16(ifd0Count));
  for (const e of ifd0Entries) tiff.push(...entry(e));
  if (hasExif) tiff.push(...u16(0x8769), ...u16(4), ...u32(1), ...u32(exifIfd));
  tiff.push(...u32(0));
  if (hasExif) {
    tiff.push(...u16(exifEntries.length));
    for (const e of exifEntries) tiff.push(...entry(e));
    tiff.push(...u32(0));
  }
  data = tiff.length;
  tiff.push(...blobs);
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const size = app1.length + 2;
  const bytes = [0xff, 0xd8, ...before, 0xff, 0xe1, size >> 8, size & 0xff, ...app1, 0xff, 0xda, 0, 2];
  return new Blob([new Uint8Array(bytes)], { type: "image/jpeg" });
}

afterEach(() => vi.useRealTimers());

describe("readExifDate", () => {
  test("reads the original capture date in either byte order", async () => {
    expect(await readExifDate(jpeg({ original: "2019:07:04 18:22:01" }))).toBe("2019-07-04");
    expect(await readExifDate(jpeg({ original: "2019:07:04 18:22:01", little: false }))).toBe("2019-07-04");
  });

  test("falls back from original to digitized to the modification date", async () => {
    expect(await readExifDate(jpeg({ original: "0000:00:00 00:00:00", digitized: "2018:01:02 00:00:00" }))).toBe("2018-01-02");
    expect(await readExifDate(jpeg({ modified: "2017:05:06 10:00:00" }))).toBe("2017-05-06");
    expect(await readExifDate(jpeg({ original: "garbage", modified: "2017:05:06 10:00:00" }))).toBe("2017-05-06");
  });

  test("skips other segments before the Exif block", async () => {
    const app0 = [0xff, 0xe0, 0, 6, 0x4a, 0x46, 0x49, 0x46];
    expect(await readExifDate(jpeg({ original: "2015:12:31 23:59:59", before: app0 }))).toBe("2015-12-31");
  });

  test.each(["2019:02:30 00:00:00", "1899:12:31 00:00:00", "2019-07-04 00:00:00", ""])("rejects the impossible date %j", async (value) => {
    expect(await readExifDate(jpeg({ original: value }))).toBeNull();
  });

  test("rejects dates more than a day in the future", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 19, 12)));
    expect(await readExifDate(jpeg({ original: "2026:12:20 00:00:00" }))).toBe("2026-12-20");
    expect(await readExifDate(jpeg({ original: "2026:12:22 00:00:00" }))).toBeNull();
  });

  test("ignores files that are not JPEG or are truncated", async () => {
    expect(await readExifDate(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" }))).toBeNull();
    expect(await readExifDate(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])]))).toBeNull();
    expect(await readExifDate(new Blob([new Uint8Array([0xff, 0xd8])], { type: "image/jpeg" }))).toBeNull();
    expect(await readExifDate(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2])], { type: "image/jpeg" }))).toBeNull();
    const full = new Uint8Array(await jpeg({ original: "2019:07:04 18:22:01" }).arrayBuffer());
    expect(await readExifDate(new Blob([full.slice(0, 40)], { type: "image/jpeg" }))).toBeNull();
    expect(await readExifDate(new Blob([new Uint8Array([0xff, 0xd8, 0x12, 0x34, 0, 2])], { type: "image/jpeg" }))).toBeNull();
  });
});

describe("encodeWav", () => {
  test("writes a mono 16-bit PCM header and clamps samples", async () => {
    const blob = encodeWav(new Float32Array([0, 1, -1, 2, -2, 0.5]), 16000);
    expect(blob.type).toBe("audio/wav");
    const view = new DataView(await blob.arrayBuffer());
    const text = (o: number) => String.fromCharCode(...new Uint8Array(view.buffer, o, 4));
    expect([text(0), text(8), text(12), text(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    expect(view.getUint32(4, true)).toBe(36 + 12);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint32(28, true)).toBe(32000);
    expect(view.getUint32(40, true)).toBe(12);
    const samples = Array.from({ length: 6 }, (_, i) => view.getInt16(44 + i * 2, true));
    expect(samples).toEqual([0, 32767, -32768, 32767, -32768, 16383]);
  });

  test("an empty recording is a bare header", () => {
    expect(encodeWav(new Float32Array(0), 48000).size).toBe(44);
  });
});

describe("peaksFromSamples", () => {
  test("normalizes the loudest bin to one", () => {
    expect(peaksFromSamples(new Float32Array([0.1, -0.5, 0.25, 0.25]), 2)).toEqual([1, 0.5]);
  });

  test("more bins than samples leaves the tail silent", () => {
    expect(peaksFromSamples(new Float32Array([0.2, 0.4]), 4)).toEqual([0.5, 1, 0, 0]);
  });

  test("silence and empty input stay at zero", () => {
    expect(peaksFromSamples(new Float32Array(4), 2)).toEqual([0, 0]);
    expect(peaksFromSamples(new Float32Array(0), 3)).toEqual([0, 0, 0]);
    expect(peaksFromSamples(new Float32Array([1]), 0)).toEqual([]);
    expect(peaksFromSamples(new Float32Array([1]), -2)).toEqual([]);
  });
});
