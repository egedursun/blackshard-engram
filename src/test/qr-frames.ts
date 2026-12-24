import qrcode from "qrcode-generator";

import type { Frame } from "@/mobile/qr-decode";

export interface QrSymbol {
  size: number;
  dark: (row: number, column: number) => boolean;
}

export type Segment = [text: string, mode: "Byte" | "Numeric"];

export function symbol(segments: Segment[], level: "L" | "M"): QrSymbol {
  const code = qrcode(0, level);
  for (const [text, mode] of segments) code.addData(text, mode);
  code.make();
  return { size: code.getModuleCount(), dark: (row, column) => code.isDark(row, column) };
}

const QUIET = 4;
const PAPER = 0.92;
const INK = 0.08;
const ROOM = 0.45;
const NOISE = 0.08;
const SUPERSAMPLE = 2;

function boxBlur(source: Float32Array<ArrayBufferLike>, side: number, sigma: number): Float32Array<ArrayBufferLike> {
  if (sigma <= 0) return source;
  const radius = Math.max(1, Math.round(Math.sqrt(4 * sigma * sigma + 1) / 2));
  const span = 2 * radius + 1;
  let from: Float32Array<ArrayBufferLike> = source;
  let to: Float32Array<ArrayBufferLike> = new Float32Array(source.length);
  const at = (i: number) => Math.min(side - 1, Math.max(0, i));
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < side; y++) {
      let sum = 0;
      for (let x = -radius; x <= radius; x++) sum += from[y * side + at(x)];
      for (let x = 0; x < side; x++) {
        to[y * side + x] = sum / span;
        sum += from[y * side + at(x + radius + 1)] - from[y * side + at(x - radius)];
      }
    }
    [from, to] = [to, from];
    for (let x = 0; x < side; x++) {
      let sum = 0;
      for (let y = -radius; y <= radius; y++) sum += from[at(y) * side + x];
      for (let y = 0; y < side; y++) {
        to[y * side + x] = sum / span;
        sum += from[at(y + radius + 1) * side + x] - from[at(y - radius) * side + x];
      }
    }
    [from, to] = [to, from];
  }
  return from;
}

export function photograph(code: QrSymbol, width: number, height: number, share: number, blur: number, seed = 5): Frame {
  const modules = code.size + 2 * QUIET;
  const side = Math.round(share * Math.min(width, height));
  const margin = Math.ceil(blur * 4) + 4;
  const patchSide = side + 2 * margin;
  const patch = new Float32Array(patchSide * patchSide).fill(ROOM);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      let sum = 0;
      for (let dy = 0; dy < SUPERSAMPLE; dy++) {
        for (let dx = 0; dx < SUPERSAMPLE; dx++) {
          const row = Math.floor(((y + (dy + 0.5) / SUPERSAMPLE) / side) * modules) - QUIET;
          const column = Math.floor(((x + (dx + 0.5) / SUPERSAMPLE) / side) * modules) - QUIET;
          sum += row >= 0 && column >= 0 && row < code.size && column < code.size && code.dark(row, column) ? INK : PAPER;
        }
      }
      patch[(y + margin) * patchSide + x + margin] = sum / (SUPERSAMPLE * SUPERSAMPLE);
    }
  }
  const soft = boxBlur(patch, patchSide, blur);
  const data = new Uint8ClampedArray(width * height * 4);
  const left = Math.floor((width - patchSide) / 2);
  const top = Math.floor((height - patchSide) / 2);
  let state = seed;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = x - left;
      const py = y - top;
      const base = px >= 0 && py >= 0 && px < patchSide && py < patchSide ? soft[py * patchSide + px] : ROOM;
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      const value = Math.round((base + (state / 0x7fffffff - 0.5) * NOISE) * 255);
      const o = (y * width + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = value;
      data[o + 3] = 255;
    }
  }
  return { data, width, height };
}

export function resample(frame: Frame, x: number, y: number, w: number, h: number, outW: number, outH: number): Frame {
  const data = new Uint8ClampedArray(outW * outH * 4);
  for (let oy = 0; oy < outH; oy++) {
    for (let ox = 0; ox < outW; ox++) {
      const sx = Math.min(frame.width - 1, x + Math.floor(((ox + 0.5) * w) / outW));
      const sy = Math.min(frame.height - 1, y + Math.floor(((oy + 0.5) * h) / outH));
      const i = (sy * frame.width + sx) * 4;
      const o = (oy * outW + ox) * 4;
      data[o] = frame.data[i];
      data[o + 1] = frame.data[i + 1];
      data[o + 2] = frame.data[i + 2];
      data[o + 3] = 255;
    }
  }
  return { data, width: outW, height: outH };
}
