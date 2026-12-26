import type { BodyLooks, Look as Dressed, Tone, Worn } from "../protocol";
import wardrobe from "../protocol/wardrobe.json";
import { LEGACY_WEAR } from "./wear-rules";

export type BodyType = "male" | "female";
export type Gender = "male" | "female" | "other";
export type HairStyle = "short" | "bob" | "long" | "ponytail" | "bald" | "bun" | "afro";

export const HAIR_STYLES: HairStyle[] = ["short", "bob", "long", "ponytail", "bald", "bun", "afro"];

export type BeardStyle = "stubble" | "moustache" | "thick_moustache" | "goatee" | "sideburns" | "short_beard" | "long_beard";

export const BEARD_STYLES: BeardStyle[] = ["stubble", "moustache", "thick_moustache", "goatee", "sideburns", "short_beard", "long_beard"];

export type Proportions = {
  bevel: number;
  segments: number;
  head: { w: number; h: number; d: number; y: number; z: number };
  hair: { over: number; fringe: number; back: number };
  neck: { w: number; h: number; y: number };
  chest: { w: number; h: number; d: number; y: number };
  collar: { w: number; h: number; d: number; y: number };
  waist: { w: number; h: number; d: number; y: number };
  belt: { h: number; y: number };
  jacket: { hem: number; hemY: number; band: number; flare: number; zip: number };
  hips: { w: number; h: number; d: number; y: number };
  shoulder: { s: number };
  upperArm: { w: number; d: number };
  elbow: { s: number };
  forearm: { w: number; d: number; len: number };
  cuff: { h: number; y: number };
  hand: { w: number; h: number; d: number; y: number };
  thigh: { w: number; d: number };
  knee: { s: number };
  shin: { w: number; d: number; len: number };
  shoe: { w: number; h: number; d: number; y: number; z: number };
  sole: { h: number; y: number };
  out?: Partial<Record<Outward, number>>;
  ahead?: Partial<Record<Ahead, number>>;
  fit?: { back: number; narrow: number };
};

export type Ahead = "chest" | "waist" | "hips" | "upperArm" | "forearm" | "thigh" | "knee" | "shin";

export const BUILD_AHEAD: Record<Ahead, number> = { chest: 0, waist: -1, hips: 0, upperArm: 1, forearm: 1, thigh: -1, knee: 1, shin: 1 };

export type Outward = "shoulder" | "upperArm" | "elbow" | "forearm" | "thigh" | "knee" | "shin";

export const OUTWARD: Outward[] = ["shoulder", "upperArm", "elbow", "forearm", "thigh", "knee", "shin"];

export type Outfit = {
  hair: { style: HairStyle; color: string };
  beard?: { style: BeardStyle; color: string; stubble: string };
  top: { color: string; light: string; joint: string; panel: boolean; inner: string | null; cropped: boolean };
  bottom: { color: string };
  shoes: { color: string; sole: string };
  accents: { color: string };
  skin: { color: string; shade: string };
  face: { eye: string; white: string; mouth: string; lashes: boolean; brows: "straight" | "soft" };
  dress?: Dress;
};

export type Garment = { piece: string; color: string; light: string; deep: string; pattern: string };

export type Dress = { one: Garment | null; top: Garment | null; outer: Garment | null; bottom: Garment | null; socks: Garment | null; shoes: Garment; head: Garment | null; eyes: Garment | null; extras: Garment[] };

export type Build = "slim" | "medium" | "large";

export const BUILDS: Build[] = ["slim", "medium", "large"];

export type Look = { body: BodyType; outfit: Outfit; build?: Build };

const MALE: Proportions = {
  bevel: 0.018,
  segments: 3,
  head: { w: 0.285, h: 0.28, d: 0.27, y: 0.13, z: 0.008 },
  hair: { over: 0.014, fringe: 0.05, back: 0.07 },
  neck: { w: 0.09, h: 0.1, y: 0.02 },
  chest: { w: 0.34, h: 0.29, d: 0.2, y: 0.115 },
  collar: { w: 0.15, h: 0.035, d: 0.13, y: 0.262 },
  waist: { w: 0.312, h: 0.19, d: 0.17, y: 0.065 },
  belt: { h: 0.034, y: 0.004 },
  jacket: { hem: 0.085, hemY: 0.022, band: 0.014, flare: 0.014, zip: 0.012 },
  hips: { w: 0.31, h: 0.15, d: 0.195, y: -0.02 },
  shoulder: { s: 0.11 },
  upperArm: { w: 0.098, d: 0.1 },
  elbow: { s: 0.09 },
  forearm: { w: 0.086, d: 0.088, len: 0.215 },
  cuff: { h: 0.03, y: 0.205 },
  hand: { w: 0.078, h: 0.09, d: 0.055, y: 0.05 },
  thigh: { w: 0.148, d: 0.15 },
  knee: { s: 0.13 },
  shin: { w: 0.128, d: 0.13, len: 0.36 },
  shoe: { w: 0.11, h: 0.072, d: 0.235, y: -0.026, z: 0.046 },
  sole: { h: 0.018, y: -0.052 },
};

const FEMALE: Proportions = {
  ...MALE,
  head: { w: 0.276, h: 0.276, d: 0.264, y: 0.13, z: 0.008 },
  neck: { w: 0.08, h: 0.1, y: 0.02 },
  chest: { w: 0.29, h: 0.27, d: 0.182, y: 0.12 },
  collar: { w: 0.12, h: 0.028, d: 0.115, y: 0.258 },
  waist: { w: 0.262, h: 0.19, d: 0.17, y: 0.065 },
  hips: { w: 0.28, h: 0.15, d: 0.178, y: -0.02 },
  jacket: { hem: 0.085, hemY: 0.022, band: 0.014, flare: 0.008, zip: 0.012 },
  shoulder: { s: 0.084 },
  upperArm: { w: 0.078, d: 0.084 },
  elbow: { s: 0.08 },
  forearm: { w: 0.076, d: 0.078, len: 0.215 },
  hand: { w: 0.07, h: 0.085, d: 0.05, y: 0.048 },
  thigh: { w: 0.14, d: 0.142 },
  knee: { s: 0.118 },
  shin: { w: 0.116, d: 0.118, len: 0.36 },
  shoe: { w: 0.098, h: 0.066, d: 0.22, y: -0.028, z: 0.044 },
};

export const PROPORTIONS: Record<BodyType, Proportions> = { male: MALE, female: FEMALE };

type Sized = { w: number; d: number };

export const BUILD_FOLLOW: Partial<Record<keyof Proportions, keyof Proportions>> = { knee: "shin", collar: "neck" };

const built = new Map<string, Proportions>();

function scaled(part: unknown, width: number, depth: number): unknown {
  const p = part as Partial<Sized & { s: number }>;
  if (p.s !== undefined) return { ...p, s: p.s * width };
  return { ...p, ...(p.w !== undefined ? { w: p.w * width } : {}), ...(p.d !== undefined ? { d: p.d * depth } : {}) };
}

export function proportionsFor(body: BodyType, build: Build = "medium"): Proportions {
  const key = `${body}:${build}`;
  const hit = built.get(key);
  if (hit) return hit;
  const base = PROPORTIONS[body];
  const deltas = wardrobe.builds.find((b) => b.id === build)?.deltas ?? [];
  if (!deltas.length && body === "female") return base;
  const out: Record<string, unknown> = { ...base };
  const by = new Map(deltas.map((d) => [d.part, d]));
  for (const [part, d] of by) if (part in out) out[part] = scaled(out[part], d.width, d.depth);
  for (const [part, from] of Object.entries(BUILD_FOLLOW)) {
    const d = by.get(from);
    if (d) out[part] = scaled(out[part], d.width, d.depth);
  }
  const p = out as Proportions;
  const width = (q: Proportions, part: Outward) => {
    const v = q[part] as Partial<Sized & { s: number }>;
    return v.s ?? v.w ?? 0;
  };
  p.out = Object.fromEntries(OUTWARD.map((part) => [part, (width(p, part) - width(base, part)) / 2]));
  const ref = PROPORTIONS.female;
  p.fit = { back: Math.max(0, (p.chest.d - ref.chest.d) / 2), narrow: Math.max(0, (p.shoulder.s - ref.shoulder.s) / 2) };
  const deep = (q: Proportions, part: Ahead) => {
    const v = q[part] as Partial<{ d: number; s: number }>;
    return v.d ?? v.s ?? 0;
  };
  p.ahead = Object.fromEntries(Object.entries(BUILD_AHEAD).map(([part, share]) => [part, (share * (deep(p, part as Ahead) - deep(base, part as Ahead))) / 2]));
  built.set(key, p);
  return p;
}

export function standBack(body: BodyType, build: Build = "medium"): number {
  const M = proportionsFor(body, "medium");
  const B = proportionsFor(body, build);
  return Math.max(0, (wardrobe.render.stand_back_permille / 1000) * ((B.waist.w - M.waist.w) / 2 - (B.out?.shoulder ?? 0)));
}

export type Belly = { w: number; h: number; y: number; front: number; rear: number };

export function bellyOf(body: BodyType, build: Build = "medium", flat = false): Belly | null {
  const M = proportionsFor(body, "medium");
  const B = proportionsFor(body, build);
  const R = wardrobe.render.belly;
  const out = (R.out_permille / 1000) * (B.waist.d - M.waist.d);
  if (out <= 0) return null;
  const az = (q: Proportions, part: Ahead) => q.ahead?.[part] ?? 0;
  const plane = (q: Proportions) => Math.max(q.chest.d / 2 + az(q, "chest"), (q.hips.d + q.jacket.flare) / 2 + az(q, "hips"));
  return {
    w: (R.width_permille / 1000) * B.waist.w,
    h: (R.height_permille / 1000) * B.waist.h,
    y: B.waist.y - (R.drop_permille / 1000) * B.waist.h,
    front: flat ? plane(M) : plane(B) + out,
    rear: B.waist.d / 2 + az(B, "waist") - (R.sink_permille / 1000) * B.waist.d,
  };
}

export function armBulk(body: BodyType, build: Build = "medium"): { w: number; d: number } | null {
  const M = proportionsFor(body, "medium");
  const B = proportionsFor(body, build);
  const k = wardrobe.render.arm_bulk_permille / 1000;
  const w = k * (B.upperArm.w - M.upperArm.w);
  const d = k * (B.upperArm.d - M.upperArm.d);
  return w > 0 && d > 0 ? { w: B.upperArm.w + w, d: B.upperArm.d + d } : null;
}

export function buildOf(look: Dressed | null | undefined): Build {
  return BUILDS.find((b) => b === look?.build) ?? "medium";
}

type Swatch = { id: string; tone: string };

const RULES = wardrobe.render;

export const SERVED: BodyLooks = wardrobe.legacy as BodyLooks;

function mix(hex: string, to: number, permille: number): string {
  const n = parseInt(hex.slice(1), 16);
  const parts = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + ((to - v) * permille) / 1000));
  return `#${parts.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function blend(from: string, to: string, permille: number): string {
  const a = parseInt(from.slice(1), 16);
  const b = parseInt(to.slice(1), 16);
  const parts = [16, 8, 0].map((k) => Math.round(((a >> k) & 255) + ((((b >> k) & 255) - ((a >> k) & 255)) * permille) / 1000));
  return `#${parts.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function swatch(all: Swatch[], id: string | null | undefined): string {
  return all.find((s) => s.id === id)?.tone ?? all[0].tone;
}

function garment(w: Worn | null | undefined): string {
  return w?.tone?.main ?? swatch(wardrobe.colours, w?.colour);
}

function shade(tone: Tone | null | undefined, n: number, fallback: string): string {
  return tone?.shades[n] ?? fallback;
}

export function outfitOf(look: Dressed, body: BodyType): Outfit {
  const face = RULES.faces[body];
  const shell = look.outer ?? look.top ?? look.one_piece;
  const main = garment(shell);
  const skin = look.skin.tone?.main ?? swatch(wardrobe.skins, look.skin.name);
  const style = HAIR_STYLES.find((h) => h === look.hair.style) ?? HAIR_STYLES[0];
  const beard = BEARD_STYLES.find((b) => b === look.beard?.style);
  const whiskers = look.beard?.tone?.main ?? swatch(wardrobe.hair_colours, look.beard?.colour);
  const dressed = dressOf(look, body);
  return {
    hair: { style, color: look.hair.tone?.main ?? swatch(wardrobe.hair_colours, look.hair.colour) },
    ...(beard ? { beard: { style: beard, color: whiskers, stubble: blend(skin, whiskers, RULES.stubble_permille) } } : {}),
    top: {
      color: main,
      light: shade(shell?.tone, 0, mix(main, 255, RULES.lighter_permille)),
      joint: shade(shell?.tone, 1, mix(main, 0, RULES.deeper_permille)),
      panel: !!look.outer && !look.top,
      inner: look.outer && look.top ? garment(look.top) : null,
      cropped: false,
    },
    bottom: { color: garment(look.bottom ?? look.one_piece) },
    shoes: { color: garment(look.shoes), sole: shade(look.shoes.tone, 0, RULES.trainer_sole) },
    accents: { color: RULES.jacket_trim },
    skin: { color: skin, shade: shade(look.skin.tone, 0, mix(skin, 0, RULES.deeper_permille)) },
    face: { eye: look.eyes.tone?.main ?? swatch(wardrobe.eyes, look.eyes.name), white: face.white, mouth: face.mouth, lashes: face.lashes, brows: face.brows === "soft" ? "soft" : "straight" },
    ...(dressed ? { dress: dressed } : {}),
  };
}

function cloth(w: Worn): Garment {
  const main = garment(w);
  return { piece: w.piece, color: main, light: shade(w.tone, 0, mix(main, 255, RULES.lighter_permille)), deep: shade(w.tone, 1, mix(main, 0, RULES.deeper_permille)), pattern: w.pattern };
}

function legacyWear(look: Dressed, body: BodyType): boolean {
  const is = (w: Worn | null | undefined, ids: string[]) => !!w && w.pattern === "plain" && ids.includes(w.piece);
  const L = LEGACY_WEAR;
  return (
    !look.one_piece &&
    is(look.outer, L.outer) &&
    (!look.top || (body === "female" && is(look.top, L.top))) &&
    is(look.bottom, L.bottom) &&
    is(look.shoes, L.shoes) &&
    is(look.socks, L.socks) &&
    !look.head &&
    !look.eyewear &&
    !look.extras.length
  );
}

export function dressOf(look: Dressed, body: BodyType): Dress | undefined {
  if (legacyWear(look, body)) return undefined;
  const of = (w: Worn | null | undefined) => (w ? cloth(w) : null);
  return {
    one: of(look.one_piece),
    top: of(look.top),
    outer: of(look.outer),
    bottom: of(look.bottom),
    socks: look.socks.piece === LEGACY_WEAR.socks[0] ? null : cloth(look.socks),
    shoes: cloth(look.shoes),
    head: of(look.head),
    eyes: of(look.eyewear),
    extras: look.extras.map(cloth),
  };
}

export const OUTFITS: Record<BodyType, Outfit> = { male: outfitOf(SERVED.male, "male"), female: outfitOf(SERVED.female, "female") };

let served: BodyLooks = SERVED;

export function serveLooks(looks: BodyLooks | null | undefined): boolean {
  const next = looks ?? SERVED;
  if (JSON.stringify(next) === JSON.stringify(served)) return false;
  served = next;
  return true;
}

export function servedLook(body: BodyType): Dressed {
  return served[body];
}

export const BODIES: BodyType[] = ["male", "female"];

export function bodyFor(gender: Gender | string | null | undefined): BodyType {
  return gender === "female" ? "female" : "male";
}

export function lookFor(body: BodyType, outfit: Outfit = outfitOf(served[body], body), build: Build = buildOf(served[body])): Look {
  return build === "medium" ? { body, outfit } : { body, outfit, build };
}
