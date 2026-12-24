export type BodyType = "male" | "female";
export type Gender = "male" | "female" | "other";
export type HairStyle = "short" | "bob" | "long" | "ponytail";

export const HAIR_STYLES: HairStyle[] = ["short", "bob", "long", "ponytail"];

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
};

export type Outfit = {
  hair: { style: HairStyle; color: string };
  top: { color: string; light: string; joint: string; panel: boolean; inner: string | null; cropped: boolean };
  bottom: { color: string };
  shoes: { color: string; sole: string };
  accents: { color: string };
  skin: { color: string; shade: string };
  face: { eye: string; white: string; mouth: string; lashes: boolean; brows: "straight" | "soft" };
};

export type Look = { body: BodyType; outfit: Outfit };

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

export const OUTFITS: Record<BodyType, Outfit> = {
  male: {
    hair: { style: "short", color: "#3b2a24" },
    top: { color: "#3d5a94", light: "#4a6aa8", joint: "#33497c", panel: true, inner: null, cropped: false },
    bottom: { color: "#28324f" },
    shoes: { color: "#2b2f37", sole: "#eef1f5" },
    accents: { color: "#ff8a5c" },
    skin: { color: "#f1c6a4", shade: "#e2b08e" },
    face: { eye: "#1d2029", white: "#ffffff", mouth: "#b8574a", lashes: false, brows: "straight" },
  },
  female: {
    hair: { style: "long", color: "#5b3626" },
    top: { color: "#1f6168", light: "#2a737b", joint: "#1a535a", panel: false, inner: "#efe6d8", cropped: false },
    bottom: { color: "#3b3350" },
    shoes: { color: "#6a4a3e", sole: "#eef1f5" },
    accents: { color: "#ff8a5c" },
    skin: { color: "#eec09a", shade: "#ddaa84" },
    face: { eye: "#1d2029", white: "#ffffff", mouth: "#c4645c", lashes: true, brows: "soft" },
  },
};

export const BODIES: BodyType[] = ["male", "female"];

export function bodyFor(gender: Gender | string | null | undefined): BodyType {
  return gender === "female" ? "female" : "male";
}

export function lookFor(body: BodyType, outfit: Outfit = OUTFITS[body]): Look {
  return { body, outfit };
}
