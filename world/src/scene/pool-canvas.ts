import { outline } from "./outline-canvas";
import { POOL_TONES, TONES } from "./theme";

export type AtlasSpec = { w: number; h: number; band: [number, number]; circle: number; font: number };

export function ballTone(id: number): string {
  const T = TONES.gear;
  return id === 0 ? T.pearl : T.balls[(id - 1) % T.balls.length];
}

export function ballAtlasCanvas(spec: AtlasSpec): HTMLCanvasElement {
  const { w, h } = spec;
  const pearl = TONES.gear.pearl;
  const canvas = document.createElement("canvas");
  canvas.width = w * 4;
  canvas.height = h * 4;
  const g = canvas.getContext("2d");
  if (!g) return canvas;
  for (let id = 0; id < 16; id++) {
    const ox = (id % 4) * w;
    const oy = Math.floor(id / 4) * h;
    const stripe = id >= 9;
    g.fillStyle = stripe || id === 0 ? pearl : ballTone(id);
    g.fillRect(ox, oy, w, h);
    if (stripe) {
      g.fillStyle = ballTone(id);
      g.fillRect(ox, oy + h * spec.band[0], w, h * (spec.band[1] - spec.band[0]));
    }
    if (id === 0) continue;
    for (const u of [0.25, 0.75]) {
      g.save();
      g.translate(ox + u * w, oy + h / 2);
      g.beginPath();
      outline(g, 0, 0, h * spec.circle);
      g.fillStyle = pearl;
      g.fill();
      g.fillStyle = POOL_TONES.number;
      g.font = `bold ${Math.round(h * spec.font)}px Inter, system-ui, sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(String(id), 0, h * 0.012);
      g.restore();
    }
  }
  return canvas;
}
