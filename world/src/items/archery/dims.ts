import { TONES } from "../../scene/theme";

export const RANGE_TONES = TONES.archery;

export const RANGE = {
  room: "okculuk",
  distance: 9,
  face: { r: 0.4, lift: 0.003, line: 0.0028, centre: 1.3, tilt: 0.2, game: 610, rings: 10, x: 0.05 },
  boss: { size: 0.9, depth: 0.3, band: 0.05, bands: [-0.3, 0, 0.3], z: 0.1 },
  stand: { leg: 0.06, rail: 0.06, rear: 0.42, plate: [0.3, 0.16, 0.025] as [number, number, number], digit: 0.012 },
  arrow: { stuck: 12, girth: 4, sink: 0.16, droop: 0.06, spread: 0.012, edge: 0.98 },
  rack: { plinth: 0.1, trough: 0.08, troughD: 0.24, troughZ: 0.04, post: 0.07, h: 1.55, rail: 1.32, railD: 0.07, lean: 0.08, gap: 0.42, sink: 0.03, z: -0.04, riserBack: -0.1 },
  quiver: { tube: 0.055, top: 0.86, bottom: 0.3, legs: 4, splay: 0.115, nock: 0.98, arrows: 6, fan: 0.024 },
  net: { h: 2.62, post: 0.06, every: 1.6, cord: 0.01, mesh: 0.3, curtain: 0.012, skirt: 0.35, header: 0.1 },
  fence: { h: 1.1, post: 0.05, every: 1.6, rail: 0.04, cord: 0.008, mesh: 0.16 },
  divider: { h: 0.92, post: 0.045, every: 1.44, rope: 0.016, low: 0.46, foot: 0.14 },
  panel: { faces: [0.2, 0.16, 0.13] as number[], y: 1.45, depth: 0.04, inset: 0.05 },
  flight: 0.2,
};

export const FACE_ZONES = ["faceGold", "faceRed", "faceBlue", "faceBlack", "faceWhite"] as const;

export type FaceZone = (typeof FACE_ZONES)[number];

export function zoneOf(k: number): FaceZone {
  return FACE_ZONES[Math.min(FACE_ZONES.length - 1, Math.max(0, Math.floor(k * FACE_ZONES.length - 1e-9)))];
}

const TURN = Math.PI / 8;

export function octagonReach(theta: number): number {
  const sector = Math.PI / 4;
  const a = ((((theta - TURN) % sector) + sector) % sector) - sector / 2;
  return 1 / Math.cos(a);
}

export function onFace(x_mm: number, y_mm: number): [number, number] {
  const F = RANGE.face;
  const x = (x_mm / F.game) * F.r;
  const y = (y_mm / F.game) * F.r;
  const r = Math.hypot(x, y);
  if (r < 1e-9) return [0, 0];
  const k = octagonReach(Math.atan2(y, x));
  const edge = (RANGE.boss.size / 2) * RANGE.arrow.edge;
  const sx = x * k;
  const sy = y * k;
  const over = Math.max(Math.abs(sx), Math.abs(sy)) / edge;
  return over > 1 ? [sx / over, sy / over] : [sx, sy];
}
