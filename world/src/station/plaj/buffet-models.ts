import * as THREE from "three";
import { block, mat } from "../../items/kit";
import type { ModelSpec, Size } from "../../items/spec";
import { BUFFET_DIMS } from "../../anim/kits/plaj/buffet-dims";
import { kioskStrips, type Kiosk } from "../../anim/kits/plaj/buffet-robot";
import { station } from "../layout";

// The beach buffet's kiosk bodies, placed like the house's furniture (scripts/venues/plaj-buffet.mjs): the guest's
// counter (item plaj_buffet), the back fitting the robot works at, and the counter's chilled east end. Teak, white
// stone and brushed steel under a sea-blue band, every part a box. The equipment on the fitting (the drinks line, the
// ice cream well, the board, the cold cabinet) is drawn by the kiosk's own layer from the layout (buffet.ts), so it
// lines up with the robot's beats to the millimetre; only its two still lit strips are drawn here, from the same
// numbers (buffet-robot.ts kioskStrips), to share the station's lit batch.

export const BUFFET_TONES = {
  teak: "#a8744a",
  teakDeep: "#7a5134",
  teakLight: "#c08b5c",
  stone: "#ece7dc",
  stoneDeep: "#d9d1c2",
  steel: "#c9cfd4",
  steelDeep: "#8f99a2",
  sea: "#2f9ea7",
  seaDeep: "#1e7279",
  sand: "#e6d3ae",
  white: "#f6f3ec",
  lamp: "#ffe3a8",
  ink: "#1d2b30",
  glass: "#cfe8ec",
  chalk: "#2c3a3d",
};

const T = BUFFET_TONES;
const MATTE = 0.6;
const m = (c: string) => mat(c, { rough: MATTE });
const metal = (c: string) => mat(c, { rough: 0.3, metal: 0.55 });
const glow = (c: string) => mat(c, { rough: 0.4, glow: 1 });

// The guest's counter: a teak-slatted body on a recessed plinth, a white stone top 1.0 m high whose front lip
// overhangs, and a warm light under the lip.
function counter(s: Size): THREE.Group {
  const g = new THREE.Group();
  const C = BUFFET_DIMS.counter;
  const top = 0.04;
  const body = C.top - top;
  block(g, s.w - 0.08, 0.08, s.d - 0.08, m(T.teakDeep), [0, 0, -0.02], { name: "plaj.buffet.counter.plinth" });
  block(g, s.w - 0.02, body - 0.08, s.d - 0.06, m(T.teak), [0, 0.08, -0.02], { name: "plaj.buffet.counter.body" });
  const n = Math.max(6, Math.round((s.w - 0.1) / 0.12));
  for (let k = 0; k < n; k++) block(g, (s.w - 0.1) / n - 0.018, body - 0.16, 0.014, m(k % 2 ? T.teakLight : T.teak), [-(s.w - 0.1) / 2 + ((s.w - 0.1) / n) * (k + 0.5), 0.12, s.d / 2 - 0.04], { name: "plaj.buffet.counter.slat" });
  block(g, s.w - 0.04, 0.05, 0.012, m(T.sea), [0, body - 0.1, s.d / 2 - 0.027], { name: "plaj.buffet.counter.band" });
  block(g, s.w, top, s.d, m(T.stone), [0, body, 0], { name: "plaj.buffet.counter.top" });
  block(g, s.w - 0.1, 0.014, 0.012, glow(T.lamp), [0, body - 0.025, s.d / 2 - 0.024], { sharp: true, name: "glow.plaj.buffet.counter" });
  return g;
}

// The back fitting: a steel-fronted base under a white stone work top (0.9 m, the café kitchen's KIT.top), a tiled
// back wall behind the equipment up to a teak fascia with the kiosk's lit sea-blue band.
function backFitting(s: Size): THREE.Group {
  const g = new THREE.Group();
  const work = BUFFET_DIMS.work;
  const top = 0.04;
  block(g, s.w - 0.06, 0.08, s.d - 0.08, m(T.ink), [0, 0, -0.02], { name: "plaj.buffet.back.plinth" });
  block(g, s.w - 0.02, work - top - 0.08, s.d - 0.04, metal(T.steel), [0, 0.08, -0.01], { name: "plaj.buffet.back.base" });
  const doors = Math.max(4, Math.round(s.w / 0.62));
  for (let k = 0; k < doors; k++) block(g, s.w / doors - 0.03, work - top - 0.2, 0.012, metal(T.steelDeep), [-s.w / 2 + (s.w / doors) * (k + 0.5), 0.13, s.d / 2 - 0.024], { name: "plaj.buffet.back.door" });
  block(g, s.w, top, s.d, m(T.stone), [0, work - top, 0], { name: "plaj.buffet.back.top" });
  // The back wall: tiles to 1.9 m, then the fascia and its band. It stands on the top's back edge.
  block(g, s.w, 1.0, 0.03, m(T.white), [0, work, -s.d / 2 + 0.015], { name: "plaj.buffet.back.tile" });
  block(g, s.w, 0.5, 0.06, m(T.teakDeep), [0, work + 1.0, -s.d / 2 + 0.03], { name: "plaj.buffet.back.fascia" });
  block(g, s.w - 0.1, 0.09, 0.012, glow(T.sea), [0, work + 1.2, -s.d / 2 + 0.066], { sharp: true, name: "glow.plaj.buffet.band" });
  // The lit strips of the equipment that stands on it (the fountain's panel, the cold cabinet's strip): still and
  // lit, they are drawn here in the station's own batches rather than by the kiosk's layer.
  const k = kioskOnFitting();
  if (k) {
    const ox = (k.back[0] + k.back[2]) / 2;
    const oz = (k.back[1] + k.back[3]) / 2;
    for (const b of Object.values(kioskStrips(k))) block(g, b[3] - b[0], b[4] - b[1], b[5] - b[2], glow(T.lamp), [(b[0] + b[3]) / 2 - ox, b[1], (b[2] + b[5]) / 2 - oz], { sharp: true, name: "glow.plaj.buffet.kit" });
  }
  return g;
}

// The kiosk the back fitting carries (the layout's service entry, scripts/venues/plaj-buffet.mjs).
export function kioskOnFitting(): Kiosk | null {
  const g = station as unknown as { service?: { kiosk?: Kiosk }[] };
  return (g.service ?? []).find((s) => s.kiosk)?.kiosk ?? null;
}

// The counter's chilled east end: a glass-fronted bottle chiller in the counter's own body and top.
function coldEnd(s: Size): THREE.Group {
  const g = new THREE.Group();
  const C = BUFFET_DIMS.counter;
  const top = 0.04;
  const body = C.top - top;
  block(g, s.w - 0.08, 0.08, s.d - 0.08, m(T.teakDeep), [0, 0, -0.02], { name: "plaj.buffet.end.plinth" });
  block(g, s.w - 0.02, body - 0.08, s.d - 0.06, metal(T.steel), [0, 0.08, -0.02], { name: "plaj.buffet.end.body" });
  block(g, s.w - 0.16, body - 0.3, 0.012, mat(T.glass, { rough: 0.1, opacity: 0.45 }), [0, 0.18, s.d / 2 - 0.044], { sharp: true, name: "plaj.buffet.end.glass" });
  for (let r = 0; r < 2; r++)
    for (let k = 0; k < 8; k++) block(g, 0.07, 0.24, 0.07, m([T.sea, T.sand, T.white, T.seaDeep][(k + r) % 4]), [-s.w / 2 + 0.16 + k * ((s.w - 0.32) / 7), 0.2 + r * 0.32, s.d / 2 - 0.16], { name: "plaj.buffet.end.bottle" });
  block(g, s.w, top, s.d, m(T.stone), [0, body, 0], { name: "plaj.buffet.end.top" });
  block(g, s.w - 0.1, 0.014, 0.012, glow(T.lamp), [0, body - 0.025, s.d / 2 - 0.024], { sharp: true, name: "glow.plaj.buffet.end" });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  plaj_buffet: { build: counter },
};

export const DECOR: Record<string, ModelSpec> = {
  "plaj bufe arka tezgahi": { build: backFitting, front: "south" },
  "plaj bufe soguk ucu": { build: coldEnd, front: "south" },
};
