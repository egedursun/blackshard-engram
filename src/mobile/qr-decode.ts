import jsQR from "jsqr";
import type { ReaderOptions, readBarcodes as ReadBarcodes } from "zxing-wasm/reader";

export interface Frame {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

export type Decode = (frame: Frame) => Promise<string | null>;

export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const CAMERA: MediaTrackConstraints = { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };
export const CROP_MARGIN = 1.4;
export const CROP_MIN = 0.5;
export const CROP_EDGE = 1600;
export const FULL_EDGE = 1280;
export const FULL_EVERY = 3;

const READER: ReaderOptions = { formats: ["QRCode"], tryHarder: true, tryInvert: false, tryDownscale: true, maxNumberOfSymbols: 1 };

interface Detector {
  detect(source: ImageData): Promise<{ rawValue: string }[]>;
}

interface DetectorClass {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
}

export function scanRegion(video: { width: number; height: number }, view: { width: number; height: number }, box: number): Region {
  const scale = Math.max(view.width / video.width, view.height / video.height);
  const short = Math.min(video.width, video.height);
  const side = Math.min(short, Math.max(Math.round(short * CROP_MIN), Math.round((box * CROP_MARGIN) / scale)));
  return { x: Math.round((video.width - side) / 2), y: Math.round((video.height - side) / 2), width: side, height: side };
}

export function fit(region: Region, edge: number): { width: number; height: number } {
  const scale = Math.min(1, edge / Math.max(region.width, region.height));
  return { width: Math.max(1, Math.round(region.width * scale)), height: Math.max(1, Math.round(region.height * scale)) };
}

export function zxingDecode(read: typeof ReadBarcodes): Decode {
  return async (frame) => (await read(frame as ImageData, READER)).find((result) => result.isValid && result.text)?.text ?? null;
}

export const jsqrDecode: Decode = async (frame) => jsQR(frame.data, frame.width, frame.height, { inversionAttempts: "dontInvert" })?.data || null;

async function nativeDecode(): Promise<Decode | null> {
  const Native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (!Native) return null;
  try {
    if (!(await Native.getSupportedFormats()).includes("qr_code")) return null;
    const detector = new Native({ formats: ["qr_code"] });
    return async (frame) => {
      const found = await detector.detect(new ImageData(frame.data, frame.width, frame.height));
      return found.find((code) => code.rawValue)?.rawValue ?? null;
    };
  } catch {
    return null;
  }
}

async function wasmDecode(): Promise<Decode | null> {
  try {
    const [{ prepareZXingModule, readBarcodes }, { default: wasm }] = await Promise.all([import("zxing-wasm/reader"), import("zxing-wasm/reader/zxing_reader.wasm?url")]);
    await prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasm : prefix + path) }, fireImmediately: true });
    return zxingDecode(readBarcodes);
  } catch {
    return null;
  }
}

let best: Promise<Decode> | null = null;

export function bestDecode(): Promise<Decode> {
  best ??= (async () => (await nativeDecode()) ?? (await wasmDecode()) ?? jsqrDecode)();
  return best;
}
