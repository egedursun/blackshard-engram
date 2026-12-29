import * as THREE from "three";
import type { AudioEngine } from "../../audio/engine";
import type { Box } from "../../house";
import { G } from "../../items/kit";
import { causticTexture, normalTexture } from "../../items/spa/water";
import type { SkyInput } from "../../scene/daylight";
import type { SoundBank } from "../../sfx/bank";
import { Player, type Loop } from "../../sfx/director";
import { add, cube, merged, type Paint, type Parts, type Surface } from "../kafe/scene";
import { station, type Venue } from "../layout";
import { PLAJ_CONTACT as C } from "./contact";
import { HORIZON } from "./models";
import type { PlajPart } from "./part";
import { PLAJ_DIMS as D } from "./dims";
import { PLAJ_TONES as T } from "./theme";

// Yapay plaj's own scene, drawn from what scripts/venues/plaj.mjs wrote into the station layout: the lane pool sunk
// into the deck (its tiled shell, waterline band, lane lines, each lane's entry steps and rails, the lane ropes, the
// coping and the limestone deck round it), the lagoon (its stone rim and inner step, the sand floor and the jetty on
// its piers), the timber shore walk, one calm water surface over both with caustics on their floors, and the
// artificial horizon's sky, which follows the World clock: blue by day, a warm sunset in the evening, stars at night.
//
// The station deck and ground are cut back for the holes (station/scene.ts), so every surface here is the only one
// on its plane. Static parts are merged per material class (matte, lit, metal: the house's own classes), the water
// and the caustics are one mesh each, the sky one: six draws for the whole beach.

type Feature = { kind: string; name: string; box: Box; venue?: string };
type Item = { id: string; item: string; box: Box; room?: string };

const paint = (surface: Surface, color: string): Paint => ({ surface, color });
const tone = {
  stone: () => paint("matte", T.limestone),
  stoneDeep: () => paint("matte", T.limestoneDeep),
  joint: () => paint("matte", T.limestoneJoint),
  mosaic: () => paint("matte", T.mosaic),
  mosaicDeep: () => paint("matte", T.mosaicDeep),
  mosaicLight: () => paint("matte", T.mosaicLight),
  tile: () => paint("matte", T.tileWhite),
  line: () => paint("matte", T.laneLine),
  rim: () => paint("matte", T.rim),
  rimDeep: () => paint("matte", T.rimDeep),
  sandWet: () => paint("matte", T.sandWet),
  sandDamp: () => paint("matte", T.sandDamp),
  teak: () => paint("matte", T.teak),
  teakDeep: () => paint("matte", T.teakDeep),
  teakPale: () => paint("matte", T.teakPale),
  steel: () => paint("metal", T.steel),
  steelDark: () => paint("metal", T.steelDark),
  led: () => paint("lit", T.led),
  lamp: () => paint("lit", T.lamp),
};

// A box from corner to corner in world metres (x, y up, z = the plan's y), bevelled when `bev` is given.
function slab(parts: Parts, p: Paint, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, bev?: number): void {
  if (bev === undefined) return cube(parts, p, x0, y0, z0, x1, y1, z1);
  const g = G.bev(x1 - x0, y1 - y0, z1 - z0, bev).clone();
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  add(parts, p, g.index ? g.toNonIndexed() : g);
}

function featureOf(v: Venue, name: string): Box {
  const f = ((station as unknown as { features?: Feature[] }).features ?? []).find((q) => q.venue === v.id && q.name === name);
  if (!f) throw new Error(`plaj: no feature ${name}`);
  return f.box;
}

function itemsOf(v: Venue, kind: string): Item[] {
  return (station.items as unknown as Item[]).filter((i) => i.room === v.id && i.item === kind);
}

// ---- the lane pool ------------------------------------------------------------------------------------------------

function pool(parts: Parts, v: Venue): void {
  const P = C.pool;
  const [x0, z0, x1, z1] = featureOf(v, "plaj havuzu");
  const w = P.wall;
  const floor = P.floor;
  // The shell: the floor slab, then the walls from under the floor up to the deck's level, the coping over them.
  // Each wall's top 0.15 m is the waterline band of white and sea tiles, a square each.
  slab(parts, tone.mosaicLight(), x0, floor - w, z0, x1, floor, z1);
  const band = D.pool.band;
  const top = 0;
  const lower = P.lip - band;
  slab(parts, tone.mosaic(), x0 - w, floor - w, z0 - w, x1 + w, lower, z0);
  slab(parts, tone.mosaic(), x0 - w, floor - w, z1, x1 + w, lower, z1 + w);
  slab(parts, tone.mosaic(), x0 - w, floor - w, z0, x0, lower, z1);
  slab(parts, tone.mosaic(), x1, floor - w, z0, x1 + w, lower, z1);
  const tiles = (a0: number, a1: number, at: (p: number, q: number, k: number) => void) => {
    const n = Math.max(1, Math.round((a1 - a0) / band));
    const s = (a1 - a0) / n;
    for (let k = 0; k < n; k++) at(a0 + k * s, a0 + (k + 1) * s, k);
  };
  const tint = (k: number) => (k % 2 ? tone.mosaicDeep() : tone.tile());
  tiles(x0 - w, x1 + w, (p, q, k) => {
    slab(parts, tint(k), p, lower, z0 - w, q, top, z0);
    slab(parts, tint(k + 1), p, lower, z1, q, top, z1 + w);
  });
  tiles(z0, z1, (p, q, k) => {
    slab(parts, tint(k + 1), x0 - w, lower, p, x0, top, q);
    slab(parts, tint(k), x1, lower, p, x1 + w, top, q);
  });

  // The lanes: a dark line down each lane's middle ending in a cross bar 2 m from each wall, a target cross on the
  // west wall, the entry steps at the east end with a nosing on every tread, and two rails.
  const lanes = itemsOf(v, "plaj_lane").sort((a, b) => a.box[1] - b.box[1]);
  const L = D.pool.line;
  const S = P.steps;
  const R = P.rail;
  const runLen = S.n * S.run;
  for (const lane of lanes) {
    const zc = (lane.box[1] + lane.box[3]) / 2;
    const ex = x1 - runLen;
    slab(parts, tone.line(), x0 + L.end, floor, zc - L.w / 2, ex - 0.8, floor + 0.004, zc + L.w / 2);
    slab(parts, tone.line(), x0 + L.end - L.w / 2, floor, zc - L.bar / 2, x0 + L.end + L.w / 2, floor + 0.004, zc + L.bar / 2);
    slab(parts, tone.line(), x0, -0.95, zc - L.w / 2, x0 + 0.006, -0.35, zc + L.w / 2);
    slab(parts, tone.line(), x0, -0.69, zc - L.bar / 4, x0 + 0.006, -0.61, zc + L.bar / 4);
    for (let k = 0; k < S.n; k++) {
      const tx1 = x1 - S.run * k;
      const tx0 = tx1 - S.run;
      const y = -S.rise * (k + 1);
      slab(parts, tone.stone(), tx0, floor, zc - S.w / 2, tx1, y, zc + S.w / 2, 0.006);
      slab(parts, tone.line(), tx0 + 0.01, y, zc - S.w / 2 + 0.02, tx0 + 0.05, y + 0.004, zc + S.w / 2 - 0.02);
    }
    const back = x1 + R.back;
    const out = x1 - R.over;
    const ty = -S.rise * (Math.floor(R.over / S.run) + 1);
    const high = P.coping + R.h;
    for (const z of [zc - S.w / 2 + R.inset, zc + S.w / 2 - R.inset]) {
      slab(parts, tone.steel(), back - R.t / 2, P.coping + 0.012, z - R.t / 2, back + R.t / 2, high, z + R.t / 2);
      slab(parts, tone.steel(), out + R.t / 2, high - R.t, z - R.t / 2, back - R.t / 2, high, z + R.t / 2);
      slab(parts, tone.steel(), out - R.t / 2, ty + 0.012, z - R.t / 2, out + R.t / 2, high, z + R.t / 2);
      slab(parts, tone.steelDark(), back - R.foot / 2, P.coping, z - R.foot / 2, back + R.foot / 2, P.coping + 0.012, z + R.foot / 2);
      slab(parts, tone.steelDark(), out - R.foot / 2, ty, z - R.foot / 2, out + R.foot / 2, ty + 0.012, z + R.foot / 2);
    }
  }
  // The lane ropes on the lane lines between lanes, from the west wall to the foot of the steps: square floats on a
  // steel cable, in the venue's three colours, held at each end by a plate on the wall.
  const F = P.rope.float;
  const pitch = D.pool.rope.pitch;
  for (let k = 1; k < lanes.length; k++) {
    const z = lanes[k].box[1];
    const end = x1 - runLen;
    slab(parts, tone.steelDark(), x0 + 0.012, P.water - 0.008, z - 0.006, end, P.water + 0.004, z + 0.006);
    slab(parts, tone.steel(), x0, P.water - 0.04, z - 0.05, x0 + 0.012, P.water + 0.06, z + 0.05);
    const n = Math.floor((end - x0 - 0.2) / pitch);
    for (let i = 0; i < n; i++) {
      const cx = x0 + 0.2 + i * pitch;
      const c = T.float[Math.floor(i / 3) % T.float.length];
      // A plain cube: hundreds of floats, each a few centimetres, read square without a chamfer (a twelfth of its triangles).
      slab(parts, paint("matte", c), cx - F / 2, P.water - F / 2, z - F / 2, cx + F / 2, P.water + F / 2, z + F / 2);
    }
  }
  // Underwater lights on the long walls, between the lanes' ends.
  const E = D.pool.leds;
  for (let x = x0 + 1.6; x < x1 - runLen - 0.8; x += E.every) {
    slab(parts, tone.led(), x - E.w / 2, E.y - E.h / 2, z0 - 0.002, x + E.w / 2, E.y + E.h / 2, z0 + 0.006);
    slab(parts, tone.led(), x - E.w / 2, E.y - E.h / 2, z1 - 0.006, x + E.w / 2, E.y + E.h / 2, z1 + 0.002);
  }

  // The coping: limestone slabs a lip proud of the deck, overhanging the water by a few centimetres, 0.6 m long with
  // a hairline joint. The lanes' own slabs at the head of their steps are the lane items' (models.ts laneHead).
  const o = D.pool.overhang;
  const out = P.wall + D.pool.copingBand;
  const ring = (a0: number, a1: number, b0: number, b1: number, alongX: boolean) => {
    const n = Math.max(1, Math.round((a1 - a0) / 0.6));
    const s = (a1 - a0) / n;
    for (let k = 0; k < n; k++) {
      const p = a0 + k * s + (k ? 0.002 : 0);
      const q = a0 + (k + 1) * s - (k < n - 1 ? 0.002 : 0);
      if (alongX) slab(parts, tone.stone(), p, 0, b0, q, P.coping, b1, 0.006);
      else slab(parts, tone.stone(), b0, 0, p, b1, P.coping, q, 0.006);
    }
  };
  ring(x0 - out, x1 - o, z0 - out, z0 + o, true);
  ring(x0 - out, x1 - o, z1 - o, z1 + out, true);
  ring(z0 + o + 0.002, z1 - o - 0.002, x0 - out, x0 + o, false);
  slab(parts, tone.stone(), x1 - o + 0.002, 0, z0 - out, x1 + out, P.coping, z0 - 0.002, 0.006);
  slab(parts, tone.stone(), x1 - o + 0.002, 0, z1 + 0.002, x1 + out, P.coping, z1 + out, 0.006);
}

// ---- the lagoon, the jetty and the walks --------------------------------------------------------------------------

function lagoon(parts: Parts, v: Venue): void {
  const Lg = C.lagoon;
  const [x0, z0, x1, z1] = featureOf(v, "plaj lagunu");
  const [jx0, jz0, jx1, jz1] = featureOf(v, "plaj iskelesi");
  const rim = Lg.rim.w;
  const step = Lg.step.w;
  const floor = Lg.floor;
  const base = floor - 0.06;
  // The sand floor, with the low ripples a calm current leaves, and the west wall under the horizon's plinth.
  slab(parts, tone.sandWet(), x0, base, z0, x1, floor, z1);
  for (let z = z0 + rim + step + 0.35; z < z1 - rim - step - 0.2; z += 0.55) slab(parts, tone.sandDamp(), x0 + 0.3, floor, z, x1 - rim - step - 0.1, floor + 0.006, z + 0.12);
  // The west wall, between the rim and step blocks that run to the hole's edge at each end, stays under the water
  // line: above it the water meets the painted sea with nothing between.
  slab(parts, tone.rimDeep(), x0, floor, z0 + rim + step, x0 + 0.06, Lg.water - 0.01, z1 - rim - step);
  // The stone rim on the shore sides and the shallow step inside it; the rim stops at the jetty, which crosses it.
  const rimBlock = (a: Box) => slab(parts, tone.rim(), a[0], floor, a[1], a[2], Lg.rim.top, a[3], 0.008);
  const stepBlock = (a: Box) => slab(parts, tone.rimDeep(), a[0], floor, a[1], a[2], Lg.step.top, a[3], 0.006);
  rimBlock([x0, z0, x1, z0 + rim]);
  rimBlock([x0, z1 - rim, x1, z1]);
  rimBlock([x1 - rim, z0 + rim, x1, jz0]);
  rimBlock([x1 - rim, jz1, x1, z1 - rim]);
  stepBlock([x0, z0 + rim, x1 - rim, z0 + rim + step]);
  stepBlock([x0, z1 - rim - step, x1 - rim, z1 - rim]);
  stepBlock([x1 - rim - step, z0 + rim + step, x1 - rim, jz0]);
  stepBlock([x1 - rim - step, jz1, x1 - rim, z1 - rim - step]);

  // The jetty: teak boards across it on two joists, on square stone piers standing on the lagoon's floor.
  const J = D.jetty;
  const dTop = C.deck;
  for (const z of [jz0 + 0.12, jz1 - 0.24]) slab(parts, tone.teakDeep(), jx0 + 0.05, dTop - J.board - 0.1, z, jx1, dTop - J.board, z + 0.12);
  for (let x = jx0 + 0.1; x < jx1 - 0.3; x += J.pier) for (const z of [jz0 + 0.1, jz1 - 0.26]) slab(parts, tone.rimDeep(), x, floor, z, x + 0.16, dTop - J.board - 0.1, z + 0.16, 0.01);
  const n = Math.floor((jx1 - jx0) / J.pitch);
  const s = (jx1 - jx0) / n;
  for (let k = 0; k < n; k++) slab(parts, k % 3 === 1 ? tone.teakPale() : tone.teak(), jx0 + k * s + J.gap / 2, dTop - J.board, jz0, jx0 + (k + 1) * s - J.gap / 2, dTop, jz1, 0.004);
  slab(parts, tone.teakDeep(), jx0 - 0.02, dTop - J.board - 0.04, jz0 + 0.004, jx0 + 0.03, dTop - 0.006, jz1 - 0.004);
}

// A deck the beach lays itself: limestone pavers on the pool deck, teak boards on the shore walk, both on a dark
// joint bed just over the station deck, their tops at the contact table's heights; `minus` leaves the coping ring.
function deck(parts: Parts, b: Box, kind: "pavers" | "boards", hole: Box | null): void {
  const top = kind === "pavers" ? C.deck : C.ground;
  const pieces = hole ? minus(b, hole) : [b];
  for (const r of pieces) {
    slab(parts, kind === "pavers" ? tone.joint() : tone.teakDeep(), r[0], -0.004, r[1], r[2], -0.002, r[3]);
    if (kind === "pavers") {
      const cell = D.deck.paver;
      const nx = Math.max(1, Math.round((r[2] - r[0]) / cell));
      const nz = Math.max(1, Math.round((r[3] - r[1]) / (cell / 2)));
      const sx = (r[2] - r[0]) / nx;
      const sz = (r[3] - r[1]) / nz;
      for (let j = 0; j < nz; j++) {
        const shift = j % 2 ? sx / 2 : 0;
        for (let i = -1; i < nx; i++) {
          const a = Math.max(r[0], r[0] + shift + i * sx);
          const c = Math.min(r[2], r[0] + shift + (i + 1) * sx);
          if (c - a < 0.02) continue;
          const g = D.deck.gap / 2;
          const p = (i + j) % 5 === 2 ? tone.stoneDeep() : tone.stone();
          slab(parts, p, a + g, -0.002, r[1] + j * sz + g, c - g, top, r[1] + (j + 1) * sz - g);
        }
      }
    } else {
      const along = r[3] - r[1] > r[2] - r[0];
      const len = along ? r[3] - r[1] : r[2] - r[0];
      const n = Math.max(1, Math.round(len / D.jetty.pitch));
      const s = len / n;
      for (let k = 0; k < n; k++) {
        const p = k % 4 === 1 ? tone.teakPale() : tone.teak();
        const g = D.jetty.gap / 2;
        if (along) slab(parts, p, r[0] + 0.004, -0.002, r[1] + k * s + g, r[2] - 0.004, top, r[1] + (k + 1) * s - g);
        else slab(parts, p, r[0] + k * s + g, -0.002, r[1] + 0.004, r[0] + (k + 1) * s - g, top, r[3] - 0.004);
      }
    }
  }
}

function minus(r: Box, o: Box): Box[] {
  if (o[0] >= r[2] || o[2] <= r[0] || o[1] >= r[3] || o[3] <= r[1]) return [r];
  const out: Box[] = [];
  if (o[1] > r[1]) out.push([r[0], r[1], r[2], o[1]]);
  if (o[3] < r[3]) out.push([r[0], o[3], r[2], r[3]]);
  const y0 = Math.max(r[1], o[1]);
  const y1 = Math.min(r[3], o[3]);
  if (o[0] > r[0]) out.push([r[0], y0, o[0], y1]);
  if (o[2] < r[2]) out.push([o[2], y0, r[2], y1]);
  return out.filter((b) => b[2] - b[0] > 1e-6 && b[3] - b[1] > 1e-6);
}

// ---- water --------------------------------------------------------------------------------------------------------

// A flat rectangle at height y with world-metre UVs (so one texture repeat fits every surface) and a vertex colour.
function sheet(b: Box, y: number, color: string, scale: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(b[2] - b[0], b[3] - b[1]).rotateX(-Math.PI / 2);
  g.translate((b[0] + b[2]) / 2, y, (b[1] + b[3]) / 2);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  const c = new THREE.Color(color);
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) / scale, pos.getZ(i) / scale);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

type Water = { meshes: THREE.Mesh[]; scrolled: { tex: THREE.Texture; v: [number, number] }[]; caustic: THREE.MeshBasicMaterial };

function water(v: Venue): Water {
  const P = C.pool;
  const W = D.water;
  const poolBox = featureOf(v, "plaj havuzu");
  const lagoonBox = featureOf(v, "plaj lagunu");
  // The water runs west to the horizon's sky, which stands `sky` inside the horizon's footprint.
  const skyX = featureOf(v, "plaj ufku")[0] + HORIZON.sky;
  const lag: Box = [skyX, lagoonBox[1], lagoonBox[2], lagoonBox[3]];
  const normal = normalTexture(W.tex);
  const a = normal.clone();
  a.needsUpdate = true;
  const b = normal.clone();
  b.repeat.set(1.37, 1.37);
  b.needsUpdate = true;
  const m = new THREE.MeshPhysicalMaterial({
    color: "#ffffff",
    vertexColors: true,
    roughness: 0.05,
    metalness: 0.05,
    transparent: true,
    opacity: W.opacity,
    depthWrite: false,
    normalMap: a,
    normalScale: new THREE.Vector2(0.5, 0.5),
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    clearcoatNormalMap: b,
    clearcoatNormalScale: new THREE.Vector2(0.35, 0.35),
    envMapIntensity: 1.3,
  });
  m.name = "plaj.water";
  const geo = mergeAll([sheet(poolBox, P.water, T.waterPool, W.scale), sheet(lag, C.lagoon.water, T.waterLagoon, W.scale)]);
  const surface = new THREE.Mesh(geo, m);
  surface.name = "plaj.water";
  surface.renderOrder = 2;
  surface.receiveShadow = true;
  surface.castShadow = false;
  const cm = new THREE.MeshBasicMaterial({ color: T.caustic, vertexColors: true, map: causticTexture(W.tex), transparent: true, opacity: W.caustic, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  cm.name = "plaj.caustic";
  cm.map!.repeat.set(1 / 1.7, 1 / 1.7);
  cm.map!.needsUpdate = true;
  const cGeo = mergeAll([sheet(poolBox, P.floor + 0.012, "#ffffff", 1), sheet([lag[0] + 0.1, lag[1] + C.lagoon.rim.w + C.lagoon.step.w, lag[2] - C.lagoon.rim.w - C.lagoon.step.w, lag[3] - C.lagoon.rim.w - C.lagoon.step.w], C.lagoon.floor + 0.012, "#bfbfbf", 1)]);
  const caustic = new THREE.Mesh(cGeo, cm);
  caustic.name = "plaj.caustic";
  caustic.renderOrder = 1;
  caustic.castShadow = false;
  return {
    meshes: [surface, caustic],
    scrolled: [
      { tex: a, v: W.scroll },
      { tex: b, v: W.scroll2 },
      { tex: cm.map!, v: [W.scroll[0] * 0.6, -W.scroll[1] * 0.8] },
    ],
    caustic: cm,
  };
}

function mergeAll(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  const keys = ["position", "normal", "uv", "color"] as const;
  for (const k of keys) {
    const size = list[0].attributes[k].itemSize;
    const total = list.reduce((n, g) => n + (g.index ? g.index.count : g.attributes[k].count), 0);
    const arr = new Float32Array(total * size);
    let at = 0;
    for (const g of list) {
      const src = g.attributes[k] as THREE.BufferAttribute;
      const idx = g.index;
      const count = idx ? idx.count : src.count;
      for (let i = 0; i < count; i++) {
        const j = idx ? idx.getX(i) : i;
        for (let c = 0; c < size; c++) arr[(at + i) * size + c] = src.array[j * size + c];
      }
      at += count;
    }
    out.setAttribute(k, new THREE.BufferAttribute(arr, size));
  }
  for (const g of list) g.dispose();
  out.computeBoundingSphere();
  return out;
}

// ---- the horizon's sky --------------------------------------------------------------------------------------------

// The sky panel's shader: a vertical gradient from the horizon line's colour to the zenith's, mixed from night to day
// by the daylight and to the sunset palette by the evening glow; under the horizon line a calm sea of long bands. In
// the evening the setting sun stands on the horizon as a stack of glowing bars, narrowing to the top and parted by
// thin dark lines, with a wide glow along the horizon and its broken reflection on the sea under it: light, not a
// disc. At night square stars come out over the horizon. Nothing in it moves, so it costs no frames.
const SKY_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = /* glsl */ `
uniform vec3 dayTop; uniform vec3 dayLow; uniform vec3 duskTop; uniform vec3 duskMid; uniform vec3 duskLow;
uniform vec3 nightTop; uniform vec3 nightLow; uniform vec3 seaDay; uniform vec3 seaDusk; uniform vec3 seaNight;
uniform vec3 sunColor; uniform vec3 sunCore; uniform vec3 starColor; uniform vec3 shallows;
uniform float daylight; uniform float glow; uniform float evening; uniform float horizon; uniform vec2 size;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec2 m = vUv * size;
  float hy = horizon;
  float up = clamp((m.y - hy) / (size.y - hy), 0.0, 1.0);
  vec3 day = mix(dayLow, dayTop, pow(up, 0.7));
  vec3 dusk = up < 0.35 ? mix(duskLow, duskMid, up / 0.35) : mix(duskMid, duskTop, (up - 0.35) / 0.65);
  vec3 night = mix(nightLow, nightTop, pow(up, 0.6));
  vec3 sky = mix(night, day, daylight);
  sky = mix(sky, dusk, glow);
  float cx = size.x * 0.5;
  float dx = m.x - cx;
  // A broad glow along the horizon under the sun in the evening, a softer one by day.
  float band = exp(-abs(m.y - hy) / (0.45 + 1.4 * glow)) * exp(-abs(dx) / (6.0 + 6.0 * glow));
  sky += sunColor * band * (0.6 * glow * evening + 0.12 * daylight);
  // Day: two long, flat cloud bands, faint.
  float cloud = smoothstep(0.0, 1.0, 1.0 - abs(m.y - (hy + 3.2)) / 0.22) * (0.5 + 0.5 * sin(m.x * 0.21 + 1.3));
  cloud += smoothstep(0.0, 1.0, 1.0 - abs(m.y - (hy + 4.1)) / 0.16) * (0.5 + 0.5 * sin(m.x * 0.17 + 4.0));
  sky = mix(sky, vec3(1.0), clamp(cloud, 0.0, 1.0) * 0.28 * daylight * (1.0 - glow));
  // The setting sun: bars stacked on the horizon, each narrower than the one under it, a dark line between them.
  float sunH = 1.05;
  float rows = 7.0;
  float r = (m.y - hy) / sunH;
  if (evening * glow > 0.02 && r >= 0.0 && r < 1.0) {
    float row = floor(r * rows);
    float bar = 1.15 * sqrt(max(0.0, 1.0 - pow((row + 0.5) / rows, 2.0)));
    float inRow = fract(r * rows);
    float edge = step(abs(dx), bar) * step(0.16, inRow);
    sky = mix(sky, mix(sunColor, sunCore, 1.0 - (row + 0.5) / rows), edge * glow * evening);
  }
  vec3 color = sky;
  if (m.y < hy) {
    float down = clamp((hy - m.y) / hy, 0.0, 1.0);
    vec3 sea = mix(seaNight, seaDay, daylight);
    sea = mix(sea, seaDusk, glow);
    sea *= 0.82 + 0.18 * (1.0 - down);
    // Near the panel's foot the painted sea turns to the lagoon's shallows, so the lagoon runs on into it.
    sea = mix(sea, shallows * mix(0.1, 1.0, daylight) * (1.0 - 0.35 * glow), smoothstep(0.35, 1.0, down) * mix(0.5, 0.85, daylight));
    float lines = step(0.85, fract(m.y * 6.0 + 0.5 * floor(m.x * 0.6)));
    sea = mix(sea, sea * 1.12, lines * 0.5);
    // The sun's reflection: short horizontal dashes under it, wider near the horizon.
    float dash = step(0.55, fract(m.y * 5.0)) * step(abs(dx), 1.1 * (1.0 - down * 0.7)) * step(0.35, hash(vec2(floor(m.y * 5.0), floor(dx * 2.0))));
    sea = mix(sea, sunColor, dash * glow * evening * 0.75 * (1.0 - down));
    color = sea;
    color = mix(color, sky, smoothstep(0.0, 0.03, m.y - hy + 0.03));
  }
  // Night: square stars, a few brighter, only over the horizon.
  vec2 cell = floor(m / 0.09);
  float s = hash(cell);
  vec2 inCell = fract(m / 0.09);
  float star = step(0.985, s) * step(abs(inCell.x - 0.5), 0.16) * step(abs(inCell.y - 0.5), 0.16);
  star *= step(hy + 0.25, m.y) * (0.5 + 0.5 * hash(cell + 7.0));
  color += starColor * star * (1.0 - daylight) * (1.0 - glow * 0.7);
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

type Sky = { mesh: THREE.Mesh; set(i: SkyInput): void };

function sky(v: Venue): Sky {
  const [x0, z0, , z1] = featureOf(v, "plaj ufku");
  const H = HORIZON;
  const w = z1 - z0;
  // From the lagoon's water line, which runs on into the painted sea, up to the cornice.
  const foot = C.lagoon.water;
  const h = H.top - foot;
  const S = T.sky;
  const col = (c: string) => new THREE.Color(c);
  const m = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: {
      dayTop: { value: col(S.dayTop) },
      dayLow: { value: col(S.dayLow) },
      duskTop: { value: col(S.duskTop) },
      duskMid: { value: col(S.duskMid) },
      duskLow: { value: col(S.duskLow) },
      nightTop: { value: col(S.nightTop) },
      nightLow: { value: col(S.nightLow) },
      seaDay: { value: col(S.seaDay) },
      seaDusk: { value: col(S.seaDusk) },
      seaNight: { value: col(S.seaNight) },
      sunColor: { value: col(S.sun) },
      sunCore: { value: col(S.sunCore) },
      starColor: { value: col(S.star) },
      shallows: { value: col(T.waterLagoon) },
      daylight: { value: 1 },
      glow: { value: 0 },
      evening: { value: 1 },
      horizon: { value: D.horizon.line - foot },
      size: { value: new THREE.Vector2(w, h) },
    },
  });
  m.name = "plaj.sky";
  // A plane facing east (+x), just inside the lagoon's west edge: in front of the hull's glazing and its posts, behind
  // nothing but the frame's end piers and cornice.
  const geo = new THREE.PlaneGeometry(w, h).rotateY(Math.PI / 2);
  geo.translate(x0 + H.sky, foot + h / 2, (z0 + z1) / 2);
  const mesh = new THREE.Mesh(geo, m);
  mesh.name = "plaj.sky";
  // A backdrop: the station never ghosts it (ghostwalls.ts NO_GHOST).
  mesh.userData.noGhost = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return {
    mesh,
    set(i) {
      const g = i.dusk * Math.min(1, 2 * i.daylight);
      m.uniforms.daylight.value = i.daylight;
      m.uniforms.glow.value = Math.min(1, g * 1.25);
      // The turn is 0 at noon: past it the sun sets in the panel; before it, it rises behind the camera.
      m.uniforms.evening.value = Math.sin(i.turn) > 0 ? 1 : 0.35;
    },
  };
}

// ---- sound --------------------------------------------------------------------------------------------------------

// The water's ambience from the house set: the spa pool's lapping along the lane pool and, softer, on the lagoon,
// each a ranged loop that starts as the listener comes near and stops when it leaves. Everything else here is
// still (decks, rails, ropes, the horizon): it makes no sound.
export const PLAJ_AMBIENCE = { sound: "pool-lap", pool: { gain: 0.18, reach: 9 }, lagoon: { gain: 0.12, reach: 8 }, fade: 1.5, check: 0.5 };

type Ranged = { at: { x: number; z: number }; gain: number; reach: number; loop: Loop | null };

class PlajSound {
  private readonly player: Player;
  private readonly spots: Ranged[];
  private last = -Infinity;

  constructor(
    private readonly engine: AudioEngine,
    bank: SoundBank,
    spots: { at: { x: number; z: number }; gain: number; reach: number }[],
  ) {
    this.player = new Player(engine, bank, (run, ms) => void setTimeout(run, ms), Math.random);
    void bank.load(PLAJ_AMBIENCE.sound);
    this.spots = spots.map((s) => ({ ...s, loop: null }));
  }

  update(time: number): void {
    this.player.tick(time);
    if (time - this.last < PLAJ_AMBIENCE.check && time >= this.last) return;
    this.last = time;
    const l = this.engine.listenerAt();
    for (const s of this.spots) {
      const near = Math.hypot(l.x - s.at.x, l.z - s.at.z) < s.reach * (s.loop ? 1.15 : 1);
      if (near && !s.loop) s.loop = this.player.loop(PLAJ_AMBIENCE.sound, s.at, s.gain, PLAJ_AMBIENCE.fade, 1, s.reach);
      else if (!near && s.loop) {
        s.loop.stop(PLAJ_AMBIENCE.fade);
        s.loop = null;
      }
    }
  }
}

function soundSpots(v: Venue): { at: { x: number; z: number }; gain: number; reach: number }[] {
  const A = PLAJ_AMBIENCE;
  const p = featureOf(v, "plaj havuzu");
  const l = featureOf(v, "plaj lagunu");
  const out: { at: { x: number; z: number }; gain: number; reach: number }[] = [];
  for (const k of [0.2, 0.5, 0.8]) out.push({ at: { x: p[0] + (p[2] - p[0]) * k, z: (p[1] + p[3]) / 2 }, gain: A.pool.gain, reach: A.pool.reach });
  for (const k of [0.25, 0.75]) out.push({ at: { x: (l[0] + l[2]) / 2, z: l[1] + (l[3] - l[1]) * k }, gain: A.lagoon.gain, reach: A.lagoon.reach });
  return out;
}

// ---- the scene ----------------------------------------------------------------------------------------------------

export function buildPlaj(v: Venue, options: { reducedMotion?: boolean } = {}): PlajPart {
  const still = options.reducedMotion ?? false;
  const group = new THREE.Group();
  group.name = "plaj";
  const parts: Parts = new Map();
  pool(parts, v);
  lagoon(parts, v);
  const P = C.pool;
  const pb = featureOf(v, "plaj havuzu");
  const ring = P.wall + D.pool.copingBand;
  deck(parts, featureOf(v, "plaj havuz guvertesi"), "pavers", [pb[0] - ring, pb[1] - ring, pb[2] + ring, pb[3] + ring]);
  deck(parts, featureOf(v, "plaj kiyi yolu"), "boards", null);
  // The lit parts (the underwater lights, the cornice's light strip) glow, and the metal ones are the steps' thin rails
  // and the lane lines' wires over the water: none casts a shadow worth a pass of its own.
  for (const m of merged(parts, "plaj")) {
    if (m.name === "plaj.lit" || m.name === "plaj.metal") m.castShadow = false;
    group.add(m);
  }
  const w = water(v);
  for (const m of w.meshes) group.add(m);
  const s = sky(v);
  group.add(s.mesh);
  const bounds = new THREE.Sphere(new THREE.Vector3((v.box[0] + v.box[2]) / 2, 0, (v.box[1] + v.box[3]) / 2), Math.hypot(v.box[2] - v.box[0], v.box[3] - v.box[1]) / 2);
  let sound: PlajSound | null = null;
  let last = Number.NaN;
  let moved = false;
  return {
    group,
    update(time) {
      moved = !still && time !== last;
      last = time;
      const t = still ? 0 : time;
      for (const q of w.scrolled) q.tex.offset.set((q.v[0] * t) % 1, (q.v[1] * t) % 1);
      sound?.update(time);
    },
    // The water drifts while the camera sees the beach, as the spa's does.
    moving: (seen) => moved && seen(bounds),
    listen(audio, bank) {
      sound = new PlajSound(audio, bank, soundSpots(v));
    },
    roots: () => [],
    // The caustics are light the sun throws through the water: they fade with the daylight to a faint shimmer at
    // night, when only the pool's own lights and the lanterns are on.
    sky: (i) => {
      s.set(i);
      w.caustic.opacity = D.water.caustic * (0.25 + 0.75 * i.daylight);
    },
  };
}
