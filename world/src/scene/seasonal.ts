import * as THREE from "three";
import type { Season, SeasonMix } from "../protocol";
import { SEASONS } from "./daylight";
import { NEUTRAL, SEASON_PLANTS as P } from "./theme";

export type Role = "leaf" | "bloom" | "ground";

export const ROLES: readonly Role[] = ["leaf", "bloom", "ground"];

type Shift = { h: number; s: number; l: number };

const hsl = { h: 0, s: 0, l: 0 };
const AUTUMN = P.autumn.map((c) => new THREE.Color(c));
const TWIG = new THREE.Color(P.twig);
const BUD = new THREE.Color(P.bud);
const DRIED = new THREE.Color(P.dried);
const FROST = new THREE.Color(P.frost);

function shifted(base: THREE.Color, d: Shift, out: THREE.Color): THREE.Color {
  base.getHSL(hsl);
  return out.setHSL((hsl.h + d.h + 1) % 1, Math.min(1, Math.max(0, hsl.s + d.s)), Math.min(1, Math.max(0, hsl.l + d.l)));
}

export function hashOf(k: number): number {
  const x = Math.sin(k * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function leafIn(season: Season, base: THREE.Color, k: number, out: THREE.Color): THREE.Color {
  const h = hashOf(k);
  if (season === "autumn") return h < P.autumnGreen ? shifted(base, P.shift.autumnGreen, out) : out.copy(AUTUMN[Math.floor(hashOf(k + 7) * AUTUMN.length) % AUTUMN.length]);
  if (season === "winter") return h < P.winterBare ? out.copy(TWIG) : shifted(base, P.shift.winter, out).lerp(FROST, P.winterFrost);
  return shifted(base, P.shift[season], out);
}

export function bloomIn(season: Season, base: THREE.Color, k: number, out: THREE.Color): THREE.Color {
  if (season === "spring") return shifted(base, P.shift.springBloom, out);
  if (season === "summer") return hashOf(k) < P.summerBloom ? out.copy(base) : out.copy(BUD);
  if (season === "autumn") return out.copy(base).lerp(DRIED, P.autumnDried);
  return out.copy(BUD).lerp(FROST, P.winterBudFrost);
}

export function groundIn(season: Season, base: THREE.Color, out: THREE.Color): THREE.Color {
  if (season === "autumn") return out.copy(base).lerp(DRIED, P.groundDried);
  if (season === "winter") return shifted(base, P.shift.winter, out).lerp(FROST, P.groundFrost);
  return shifted(base, P.shift[season], out);
}

const IN: Record<Role, (season: Season, base: THREE.Color, k: number, out: THREE.Color) => THREE.Color> = {
  leaf: leafIn,
  bloom: bloomIn,
  ground: (season, base, _k, out) => groundIn(season, base, out),
};

const part = new THREE.Color();

export function seasonColor(role: Role, base: THREE.Color, k: number, mix: SeasonMix, out: THREE.Color): THREE.Color {
  out.set(NEUTRAL.black);
  for (const s of SEASONS) {
    const w = mix[s];
    if (w <= 0) continue;
    IN[role](s, base, k, part);
    out.r += part.r * w;
    out.g += part.g * w;
    out.b += part.b * w;
  }
  return out;
}

export function mixMoved(a: SeasonMix | null, b: SeasonMix): boolean {
  return !a || SEASONS.some((s) => Math.abs(a[s] - b[s]) > P.settle);
}
