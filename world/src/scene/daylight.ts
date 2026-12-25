import * as THREE from "three";
import type { CalendarView, Season, SeasonMix } from "../protocol";
import { DAYLIGHT_EASE, DAY_LIGHT, NEUTRAL, DUSK_LIGHT, KEY_SWEEP, NIGHT_LIGHT, SEASON_TONE, type LightStop } from "./theme";

export const SEASONS: Season[] = ["winter", "spring", "summer", "autumn"];

export type SkyInput = { mix: SeasonMix; daylight: number; dusk: number; turn: number };

export type LightState = {
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemi: number;
  key: THREE.Color;
  keyIntensity: number;
  fill: THREE.Color;
  fillIntensity: number;
  rim: THREE.Color;
  rimIntensity: number;
  environment: number;
  exposure: number;
  glow: number;
  pools: number;
  wallFill: number;
  keyTurn: number;
  keyLow: number;
};

export function inputOf(c: CalendarView): SkyInput {
  return { mix: { ...c.mix }, daylight: c.daylight, dusk: c.dusk, turn: 2 * Math.PI * (c.day_fraction - 0.5) };
}

type ColorKey = "hemiSky" | "hemiGround" | "key" | "fill" | "rim";
type NumberKey = "hemi" | "keyIntensity" | "fillIntensity" | "rimIntensity" | "environment" | "exposure" | "glow" | "pools" | "wallFill";

const COLORS: ColorKey[] = ["hemiSky", "hemiGround", "key", "fill", "rim"];

const colorsOf = (s: LightStop) => Object.fromEntries(COLORS.map((k) => [k, new THREE.Color(s[k])])) as Record<ColorKey, THREE.Color>;
const STOPS = { day: colorsOf(DAY_LIGHT), dusk: colorsOf(DUSK_LIGHT), night: colorsOf(NIGHT_LIGHT) };
const TONES = Object.fromEntries(SEASONS.map((s) => [s, new THREE.Color(SEASON_TONE[s].tint)])) as Record<Season, THREE.Color>;

export function golden(i: Pick<SkyInput, "daylight" | "dusk">): number {
  return i.dusk * Math.min(1, 2 * i.daylight);
}

export function lightOf(i: SkyInput): LightState {
  const d = i.daylight;
  const g = golden(i);
  const num = (k: NumberKey) => {
    const base = NIGHT_LIGHT[k] + (DAY_LIGHT[k] - NIGHT_LIGHT[k]) * d;
    return base + (DUSK_LIGHT[k] - base) * g;
  };
  const col = (k: ColorKey) => STOPS.night[k].clone().lerp(STOPS.day[k], d).lerp(STOPS.dusk[k], g);
  const tint = new THREE.Color(NEUTRAL.black);
  let keyScale = 0;
  for (const s of SEASONS) {
    tint.r += TONES[s].r * i.mix[s];
    tint.g += TONES[s].g * i.mix[s];
    tint.b += TONES[s].b * i.mix[s];
    keyScale += SEASON_TONE[s].key * i.mix[s];
  }
  return {
    hemiSky: col("hemiSky").multiply(tint),
    hemiGround: col("hemiGround"),
    hemi: num("hemi"),
    key: col("key").multiply(tint),
    keyIntensity: num("keyIntensity") * keyScale,
    fill: col("fill"),
    fillIntensity: num("fillIntensity"),
    rim: col("rim"),
    rimIntensity: num("rimIntensity"),
    environment: num("environment"),
    exposure: num("exposure"),
    glow: num("glow"),
    pools: num("pools"),
    wallFill: num("wallFill"),
    keyTurn: -KEY_SWEEP.swing * (1 - Math.cos(i.turn)) + KEY_SWEEP.lean * Math.sin(i.turn),
    keyLow: 1 - KEY_SWEEP.low * g,
  };
}

export function seen(l: LightState): number {
  const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return (lum(l.hemiSky) * l.hemi + lum(l.key) * l.keyIntensity * 0.25 + lum(l.fill) * l.fillIntensity * 0.25 + l.environment) * l.exposure;
}

function angleTo(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

export class Daylight {
  private now: SkyInput;
  private goal: SkyInput;
  private dirty = true;

  constructor(start: CalendarView) {
    this.now = inputOf(start);
    this.goal = inputOf(start);
  }

  set(view: CalendarView, snap = false): void {
    this.goal = inputOf(view);
    if (snap) this.now = inputOf(view);
    this.dirty = true;
  }

  get input(): SkyInput {
    return this.now;
  }

  get busy(): boolean {
    return this.dirty;
  }

  step(dt: number): boolean {
    if (!this.dirty) return false;
    const k = 1 - Math.exp(-DAYLIGHT_EASE.rate * Math.max(0, dt));
    const n = this.now;
    const g = this.goal;
    const mix = { ...n.mix };
    let far = 0;
    for (const s of SEASONS) {
      mix[s] += (g.mix[s] - n.mix[s]) * k;
      far = Math.max(far, Math.abs(g.mix[s] - mix[s]));
    }
    const turn = n.turn + angleTo(n.turn, g.turn) * k;
    const next = { mix, daylight: n.daylight + (g.daylight - n.daylight) * k, dusk: n.dusk + (g.dusk - n.dusk) * k, turn };
    far = Math.max(far, Math.abs(g.daylight - next.daylight), Math.abs(g.dusk - next.dusk), Math.abs(angleTo(next.turn, g.turn)));
    this.now = far < DAYLIGHT_EASE.settle ? { ...g, mix: { ...g.mix } } : next;
    this.dirty = far >= DAYLIGHT_EASE.settle;
    return true;
  }
}
