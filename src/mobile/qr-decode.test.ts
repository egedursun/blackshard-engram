import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";

import { photograph, resample, symbol, type QrSymbol } from "@/test/qr-frames";

import { CROP_EDGE, fit, FULL_EDGE, jsqrDecode, scanRegion, zxingDecode, type Decode, type Frame } from "./qr-decode";
import fixture from "./ticket.fixture.txt?raw";

const PWA = "https://egedursun.github.io/blackshard-engram/m/";
const [MANAGED, LOCAL] = fixture.trim().split("\n");
const SHARES = [0.3, 0.45, 0.6, 0.8];
const BLURS = [0, 1, 2, 3];
const PHONE_VIEW = { width: 390, height: 844 };
const FRAME_BOX = 312;

function oldUrl(managed: boolean): string {
  const ticket: Record<string, unknown> = { v: 1, p: "9ccf7c1d8ae94aa682fbc5179c57119b", n: "Deniz Leyla Aksu", k: "12D3KooWBjWsBC6wBqeEMh8AWt23QrVF4v79hugxX7LV5cS44SRM", c: "uEiBSNtN0x2gfVR4GhMNaimz0zZVnTNL5kQx_7rcu1-zcyg", o: 60241, i: ["192.168.1.110", "127.0.0.1"], t: "q7Hs2kT9vLm4Xc8Rw1Zp0Yb6Nf3Jd5Ge", m: managed ? "managed" : "local" };
  if (managed) Object.assign(ticket, { r: ["/ip4/192.168.1.110/udp/4002/webrtc-direct/certhash/uEiClPMp1kK7vozeNc8tUWS3ZDoiQMoHLYuW-gdnaQ8pafQ/p2p/12D3KooWCJM2CgDuY2Uo28UqrAQAKNiSpVH4ej2kGbjGSupvQs5E"], s: ["stun:192.168.1.110:3478"], x: "https://collective.example.org", w: "self-cooked-drew-spears.trycloudflare.com" });
  return `${PWA}#p=${Buffer.from(JSON.stringify(ticket)).toString("base64url")}`;
}

type Pipeline = (code: QrSymbol, share: number, blur: number) => Promise<boolean>;

const before: Pipeline = async (code, share, blur) => {
  const frame = photograph(code, 480, 640, share, (blur * 640) / 1920);
  const size = fit({ x: 0, y: 0, width: frame.width, height: frame.height }, 720);
  return !!(await jsqrDecode(resample(frame, 0, 0, frame.width, frame.height, size.width, size.height)));
};

function after(decode: Decode): Pipeline {
  return async (code, share, blur) => {
    const frame: Frame = photograph(code, 1080, 1920, share, blur);
    const region = scanRegion(frame, PHONE_VIEW, FRAME_BOX);
    const size = fit(region, CROP_EDGE);
    if (await decode(resample(frame, region.x, region.y, region.width, region.height, size.width, size.height))) return true;
    const whole = fit({ x: 0, y: 0, width: frame.width, height: frame.height }, FULL_EDGE);
    return !!(await decode(resample(frame, 0, 0, frame.width, frame.height, whole.width, whole.height)));
  };
}

async function rate(code: QrSymbol, pipeline: Pipeline): Promise<number> {
  let read = 0;
  for (const share of SHARES) for (const blur of BLURS) if (await pipeline(code, share, blur)) read += 1;
  return read;
}

let zxing: Decode;

beforeAll(async () => {
  const wasm = readFileSync(createRequire(import.meta.url).resolve("zxing-wasm/reader/zxing_reader.wasm"));
  await prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer }, fireImmediately: true });
  zxing = zxingDecode(readBarcodes);
});

describe("reading the pairing code from the camera", () => {
  test("the scan region follows the frame drawn on the screen and is never tiny", () => {
    expect(scanRegion({ width: 1080, height: 1920 }, PHONE_VIEW, FRAME_BOX)).toEqual({ x: 43, y: 463, width: 994, height: 994 });
    expect(scanRegion({ width: 1920, height: 1080 }, { width: 1920, height: 1080 }, 0)).toEqual({ x: 690, y: 270, width: 540, height: 540 });
    expect(scanRegion({ width: 640, height: 480 }, PHONE_VIEW, 2000).width).toBe(480);
    expect(fit({ x: 0, y: 0, width: 1920, height: 1080 }, 1280)).toEqual({ width: 1280, height: 720 });
    expect(fit({ x: 0, y: 0, width: 993, height: 993 }, 1600)).toEqual({ width: 993, height: 993 });
  });

  test("the compact code with full-resolution frames reads far more often than the old code at the old resolution", { timeout: 240_000 }, async () => {
    const rows: string[] = [];
    const cells = SHARES.length * BLURS.length;
    for (const managed of [true, false]) {
      const oldCode = symbol([[oldUrl(managed), "Byte"]], "M");
      const newCode = symbol([[`${PWA}#`, "Byte"], [managed ? MANAGED : LOCAL, "Numeric"]], "L");
      const was = await rate(oldCode, before);
      const scannerOnly = await rate(oldCode, after(zxing));
      const now = await rate(newCode, after(zxing));
      const fallback = await rate(newCode, after(jsqrDecode));
      rows.push(`${managed ? "managed" : "local"}: ${oldCode.size} → ${newCode.size} modules, read ${was}/${cells} before, ${scannerOnly}/${cells} with the new scanner and the old code, ${now}/${cells} with both (${fallback}/${cells} with the jsQR fallback)`);
      expect(scannerOnly).toBeGreaterThan(was);
      expect(newCode.size).toBeLessThan(oldCode.size * 0.7);
      expect(now).toBeGreaterThanOrEqual(cells * 0.75);
      expect(now - was).toBeGreaterThanOrEqual(cells * 0.5);
      expect(fallback).toBeGreaterThan(was);
    }
    console.info(rows.join("\n"));
  });
});
