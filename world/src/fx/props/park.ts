import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { G, mat, put } from "../../items/kit";
import { HOT, type Poured } from "../../items/beverages";
import { PARK_DIMS } from "../../station/park/dims";
import { FILL_STEPS } from "./beverages";
import type { PropBuild } from "./core";
import { addProps } from "./index";
import { STREAM } from "../pour";
import * as Facet from "../../items/facet";

// The park buffet's props (anim/kits/park/buffet*.ts, station/park/buffet.ts): the picnic basket in its parts (body,
// lid with the handle and the straps, the folded blanket), the blanket's cells as it folds and the spread blanket,
// the thermos and its cup.
// Everything is square-cut like the house's furniture. Each prop's origin is where the moves hold or set it:
// - basket body: the centre of its bottom; its front (+z) is the side away from the lid's hinge;
// - basket lid: the hinge line's centre (the body's back top edge), the lid lying along +z; it opens by its x turn;
// - folded blanket: the centre of its bottom;
// - blanket cell: its centre;
// - spread blanket: the middle of its near edge at the bottom of the sheet; the sheet runs along +y from that edge
//   (turned flat on the ground by a quarter turn about x);
// - thermos: the centre of its bottom; cup: the centre of its bottom, upright.

const B = PARK_DIMS.basket;
const BL = PARK_DIMS.blanket;
const TH = PARK_DIMS.thermos;

export const PARK_TONES = {
  wicker: "#b0814a",
  weave: "#946a3a",
  leather: "#5a3622",
  buckle: "#c9a24a",
  blanket: "#b5473a",
  fringe: "#e2d3b0",
  steel: "#8a9399",
  flask: "#2f5b48",
  cap: "#c4673f",
};

export const PARK_PROPS = {
  // The basket's walls and floor, the lid's thickness and how far it overhangs, the handle's posts and bar.
  basket: { wall: 0.012, floor: 0.012, body: B.h - 0.03, lid: 0.03, over: 0.006, post: 0.016, bar: 0.02, postX: 0.2, strap: { w: 0.022, t: 0.003, x: 0.1 } },
  // The folded blanket strapped on the lid: 2 mm wider all round than the folded cells' stack it fades from and into
  // on the ground, so no face of one lies on a face of the other.
  bundle: { w: B.blanket.w + 0.004, d: B.blanket.d + 0.004, h: B.blanket.h },
  // One cell of the blanket folding on the ground (a quarter of its width by a sixth of its depth, the bundle's top),
  // one layer of cloth thick; the folded stack of 24 such layers fits inside the bundle.
  cell: { w: BL.w / 4, d: BL.d / 6, layer: 0.0027 },
  // The thermos: the flask's body, the neck the cup screws over, the cup (upright: its walls, its floor, its fill).
  flask: { w: TH.w, body: TH.h - TH.cup.h + 0.012, neck: 0.05, neckH: 0.02, mouth: 0.036 },
  cup: { w: TH.cup.w, h: TH.cup.h, wall: 0.004, floor: 0.005, fill: 0.8 },
};

const P = PARK_PROPS;

function g(name: string): THREE.Group {
  const o = new THREE.Group();
  o.name = `prop.${name}`;
  return o;
}

const wicker = () => mat(PARK_TONES.wicker, { rough: 0.85 });
const weave = () => mat(PARK_TONES.weave, { rough: 0.9 });
const leather = () => mat(PARK_TONES.leather, { rough: 0.6 });
const brass = () => mat(PARK_TONES.buckle, { rough: 0.35, metal: 0.6 });
const cloth = () => mat(PARK_TONES.blanket, { rough: 0.95, side: THREE.DoubleSide });
const steel = () => mat(PARK_TONES.steel, { rough: 0.3, metal: 0.7 });
const flask = () => mat(PARK_TONES.flask, { rough: 0.45, metal: 0.2 });
const capTone = () => mat(PARK_TONES.cap, { rough: 0.5 });

// The basket's open box: floor and four walls, with a darker weave band round its rim.
function basketBody(): THREE.Group {
  const o = g("park.basket.body");
  const K = P.basket;
  const h = K.body;
  put(o, G.box(B.w, K.floor, B.d), wicker(), [0, K.floor / 2, 0], { name: "prop.basket.floor" });
  for (const s of [-1, 1]) {
    put(o, G.box(B.w, h - K.floor, K.wall), wicker(), [0, K.floor + (h - K.floor) / 2, s * (B.d / 2 - K.wall / 2)], { name: "prop.basket.wall" });
    put(o, G.box(K.wall, h - K.floor, B.d - 2 * K.wall), wicker(), [s * (B.w / 2 - K.wall / 2), K.floor + (h - K.floor) / 2, 0], { name: "prop.basket.wall" });
  }
  // The rim band stands 1 mm proud of the walls so its faces never lie on theirs.
  const band = 0.03;
  for (const s of [-1, 1]) {
    put(o, G.box(B.w + 0.002, band, K.wall + 0.002), weave(), [0, h - band / 2 - 0.004, s * (B.d / 2 - K.wall / 2)], { name: "prop.basket.band" });
    put(o, G.box(K.wall + 0.002, band, B.d - 2 * K.wall - 0.002), weave(), [s * (B.w / 2 - K.wall / 2), h - band / 2 - 0.004, 0], { name: "prop.basket.band" });
  }
  return o;
}

// The lid, hinged at the origin and lying along +z, with the carrying handle across its middle and the two straps
// that hold the folded blanket: buckled round it, or lying open on the lid.
function basketLid(buckled: boolean): THREE.Group {
  const o = g(buckled ? "park.basket.lid" : "park.basket.lid.open");
  const K = P.basket;
  const w = B.w + 2 * K.over;
  const d = B.d + K.over;
  put(o, G.edged(w, K.lid, d), wicker(), [0, K.lid / 2, d / 2], { name: "prop.basket.lid" });
  const zc = B.d / 2;
  const top = K.lid;
  const rise = B.handle;
  for (const s of [-1, 1]) put(o, G.box(K.post, rise, K.post), leather(), [s * K.postX, top + rise / 2, zc], { name: "prop.basket.handle" });
  put(o, G.box(2 * K.postX + K.post, K.bar, K.bar), leather(), [0, top + rise - K.bar / 2, zc], { name: "prop.basket.handle" });
  const S = K.strap;
  const N = P.bundle;
  for (const s of [-1, 1]) {
    const x = s * S.x;
    if (buckled) {
      // Over the bundle and down its front and back to the lid, with the buckle on top.
      put(o, G.box(S.w, S.t, N.d + 2 * S.t), leather(), [x, top + N.h + S.t / 2, zc], { name: "prop.basket.strap" });
      for (const e of [-1, 1]) put(o, G.box(S.w, N.h, S.t), leather(), [x, top + N.h / 2, zc + e * (N.d / 2 + S.t / 2)], { name: "prop.basket.strap" });
      put(o, G.box(S.w + 0.008, 0.006, 0.03), brass(), [x, top + N.h + S.t + 0.003, zc], { name: "prop.basket.buckle" });
    } else {
      // Unbuckled: each strap's two ends lie flat on the lid in front of and behind where the bundle goes.
      const room = (d - N.d) / 2 - 0.012;
      for (const e of [-1, 1]) put(o, G.box(S.w, S.t, room), leather(), [x, top + S.t / 2, zc + e * (N.d / 2 + 0.004 + room / 2)], { name: "prop.basket.strap" });
      put(o, G.box(S.w + 0.008, 0.006, 0.02), brass(), [x, top + S.t + 0.003, zc + N.d / 2 + 0.004 + room - 0.012], { name: "prop.basket.buckle" });
    }
  }
  return o;
}

// The blanket folded into a flat bundle, its fold lines showing as a lighter band.
function bundle(): THREE.Group {
  const o = g("park.blanket.folded");
  const N = P.bundle;
  put(o, G.edged(N.w, N.h, N.d), cloth(), [0, N.h / 2, 0], { name: "prop.blanket" });
  // The fold lines show on both long faces alike, so the bundle looks the same turned either way round.
  for (const e of [-1, 1]) put(o, G.box(N.w + 0.002, 0.012, 0.004), mat(PARK_TONES.fringe, { rough: 0.95 }), [0, N.h / 2, e * (N.d / 2 + 0.001)], { name: "prop.blanket.fold" });
  return o;
}

// One cell of the blanket as it folds, centred on its origin, one layer thick.
function cell(): THREE.Group {
  const o = g("park.blanket.cell");
  const C = P.cell;
  put(o, G.box(C.w, C.layer, C.d), cloth(), [0, 0, 0], { name: "prop.blanket" });
  return o;
}

// The spread blanket: the blanket's width, a metre long along +y from the origin (its near edge), its thickness
// behind the edge (z from -thick to 0). Turned flat (a quarter turn about x) it lies on the ground with its thickness
// above the ground; the moves stretch it (Held.stretch) to the blanket's depth.
function panel(): THREE.Group {
  const o = g("park.blanket");
  const t = BL.thick;
  put(o, G.box(BL.w, PANEL, t), cloth(), [0, PANEL / 2, -t / 2], { name: "prop.blanket" });
  // Light fringes along the two short ends, 1 mm proud of the sheet's upper face.
  for (const s of [-1, 1]) put(o, G.box(0.03, PANEL, 0.002), mat(PARK_TONES.fringe, { rough: 0.95 }), [s * (BL.w / 2 - 0.04), PANEL / 2, -t - 0.002], { name: "prop.blanket.fringe" });
  return o;
}

export const PANEL = 1.0;

// The thermos: a square flask, its neck and, when closed, its cup screwed on upside down as the cap.
function thermos(closed: boolean): THREE.Group {
  const o = g(closed ? "park.thermos" : "park.thermos.open");
  const F = P.flask;
  put(o, G.edged(F.w, F.body, F.w), flask(), [0, F.body / 2, 0], { name: "prop.thermos.body" });
  put(o, G.box(F.w + 0.002, 0.012, F.w + 0.002), steel(), [0, 0.03, 0], { name: "prop.thermos.band" });
  put(o, G.box(F.neck, F.neckH, F.neck), steel(), [0, F.body + F.neckH / 2, 0], { name: "prop.thermos.neck" });
  if (closed) {
    const c = cupShell("prop.thermos.cap");
    c.rotation.x = Math.PI;
    c.position.y = F.body - 0.012 + P.cup.h;
    o.add(c);
  } else put(o, G.box(F.mouth, 0.002, F.mouth), mat("#141414", { rough: 0.9 }), [0, F.body + F.neckH + 0.001, 0], { name: "prop.thermos.mouth" });
  return o;
}

// The cup's shell: a square open cup, one mesh named as the vessel (its floor and four walls merged), so the liquid
// and face-contact checks know its interior and its rim.
const shells = new Map<string, THREE.BufferGeometry>();

function shellGeometry(): THREE.BufferGeometry {
  const hit = shells.get("cup");
  if (hit) return hit;
  const C = P.cup;
  const part = (w: number, h: number, d: number, at: [number, number, number]) => new THREE.BoxGeometry(w, h, d).translate(at[0], at[1], at[2]);
  const parts = [part(C.w, C.floor, C.w, [0, C.floor / 2, 0])];
  for (const s of [-1, 1]) {
    parts.push(part(C.w, C.h - C.floor, C.wall, [0, C.floor + (C.h - C.floor) / 2, s * (C.w / 2 - C.wall / 2)]));
    parts.push(part(C.wall, C.h - C.floor, C.w - 2 * C.wall, [s * (C.w / 2 - C.wall / 2), C.floor + (C.h - C.floor) / 2, 0]));
  }
  const g = mergeGeometries(parts, false)!;
  shells.set("cup", g);
  return g;
}

function cupShell(name: string): THREE.Group {
  const o = new THREE.Group();
  o.name = name;
  put(o, shellGeometry(), capTone(), [0, 0, 0], { name: "prop.vessel" });
  return o;
}

export function cupKind(id: string | null, level: number): string {
  const n = Math.max(0, Math.min(FILL_STEPS, Math.round(level * FILL_STEPS)));
  return !id || n === 0 ? "park.cup" : `park.cup.${id}.f${n}`;
}

// The cup's liquid surface height over the cup's bottom at a level.
export function cupSurface(level: number): number {
  const C = P.cup;
  return C.floor + (C.h * C.fill - C.floor) * Math.max(0, Math.min(1, level));
}

function cup(b: Poured | null, n: number): THREE.Group {
  const o = g(cupKind(b?.id ?? null, n / FILL_STEPS));
  o.add(cupShell("prop.cup"));
  const C = P.cup;
  if (b && n > 0) {
    const top = cupSurface(n / FILL_STEPS);
    const inner = C.w - 2 * C.wall - 0.004;
    const h = top - C.floor - 0.001;
    put(o, G.box(inner, h, inner), mat(b.colour, { rough: 0.15 }), [0, C.floor + 0.001 + h / 2, 0], { name: "prop.fill" });
  }
  return o;
}

// The hot drinks a thermos is filled with (anim/kits/park/buffet-plan.ts THERMOS_DRINKS picks them).
export function thermosDrinks(ids: readonly string[]): Poured[] {
  return HOT.filter((b) => ids.includes(b.id));
}

export const PROPS: Record<string, PropBuild> = {
  "park.basket.body": basketBody,
  "park.basket.lid": () => basketLid(true),
  "park.basket.lid.open": () => basketLid(false),
  "park.blanket.folded": bundle,
  "park.blanket.cell": cell,
  "park.thermos": () => thermos(true),
  "park.thermos.open": () => thermos(false),
  "park.cup": () => cup(null, 0),
  "park.blanket": panel,
};

export function addThermosCups(drinks: Poured[]): void {
  addProps(Object.fromEntries(drinks.flatMap((b) => Array.from({ length: FILL_STEPS }, (_, k) => [cupKind(b.id, (k + 1) / FILL_STEPS), () => cup(b, k + 1)]))));
  addProps(Object.fromEntries([...new Set(drinks.map((b) => b.colour))].map((c) => [pourKind(c), () => pourProp(c)])));
}

// A drink poured from a spout, drawn as the house's drinks pour (fx/pour.ts: the stream's radius, sides and
// roughness, opaque, in the drink's colour): a metre long straight down from the origin (the spout), stretched
// (Held.stretch) to land on the surface it pours onto.
export function pourKind(colour: string): string {
  return `park.pour.${colour.replace("#", "")}`;
}

function pourProp(colour: string): THREE.Group {
  const o = g(pourKind(colour));
  put(o, Facet.cylinder(STREAM.r, STREAM.r, 1, STREAM.sides), mat(colour.startsWith("#") ? colour : `#${colour}`, { rough: STREAM.rough }), [0, -0.5, 0], { name: "prop.stream" });
  return o;
}

addProps(PROPS);
