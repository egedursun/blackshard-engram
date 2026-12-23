import { BRAND } from "./theme";

export type Star = { x: number; y: number; r: number; a: number; color: string; glow: boolean };

export const STARS = {
  tile: 1024,
  near: 70,
  far: 150,
  seed: 20261224,
  white: BRAND.foreground,
  tints: [BRAND.lavender, BRAND.cyan] as const,
  tintShare: 0.22,
  glowShare: 0.06,
  maxAlpha: 0.62,
};

function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function starField(seed = STARS.seed, tile = STARS.tile): Star[] {
  const rnd = random(seed);
  const out: Star[] = [];
  for (let i = 0; i < STARS.far; i++) out.push({ x: rnd() * tile, y: rnd() * tile, r: 0.35 + rnd() * 0.25, a: 0.1 + rnd() * 0.16, color: STARS.white, glow: false });
  for (let i = 0; i < STARS.near; i++) {
    const tinted = rnd() < STARS.tintShare;
    const glow = rnd() < STARS.glowShare;
    out.push({
      x: rnd() * tile,
      y: rnd() * tile,
      r: glow ? 1.05 + rnd() * 0.3 : 0.55 + rnd() * 0.45,
      a: glow ? STARS.maxAlpha : 0.22 + rnd() * 0.3,
      color: tinted ? STARS.tints[Math.floor(rnd() * STARS.tints.length)] : STARS.white,
      glow,
    });
  }
  return out;
}

export function starImage(dpr: number, tile = STARS.tile): string | null {
  const canvas = document.createElement("canvas");
  const k = Math.max(1, Math.min(2, dpr));
  canvas.width = canvas.height = Math.round(tile * k);
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.scale(k, k);
  for (const s of starField(STARS.seed, tile)) {
    g.globalAlpha = s.a;
    if (s.glow) {
      const halo = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r * 4);
      halo.addColorStop(0, s.color);
      halo.addColorStop(1, "rgba(0,0,0,0)");
      g.globalAlpha = s.a * 0.35;
      g.fillStyle = halo;
      g.fillRect(s.x - s.r * 4, s.y - s.r * 4, s.r * 8, s.r * 8);
      g.globalAlpha = s.a;
    }
    g.fillStyle = s.color;
    g.beginPath();
    g.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    g.fill();
  }
  return canvas.toDataURL("image/png");
}

export function spaceBackground(gradient: string, dpr: number): string {
  const img = starImage(dpr);
  return img ? `url(${img}) 0 0 / ${STARS.tile}px ${STARS.tile}px repeat, ${gradient}` : gradient;
}
