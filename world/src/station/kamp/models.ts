import * as THREE from "three";
import { G, hash, mat as kitMat, put } from "../../items/kit";
import type { ModelSpec, Size } from "../../items/spec";
import { STATION } from "../rules";
import { KAMP_DIMS as D } from "./dims";
import { KAMP_TONES as T } from "./theme";
import { COOLER_DRINK, PLATE, STOCK, TIN, container, cup, cutleryTin, fork, plate, rawPlate, rod as rodPiece, float as floatPiece, line as linePiece, FLOAT, ROD, tongs, type Container } from "./stock";
import { bag, cezve, fork as toastingFork, kindling, matchbox, spoon } from "./fire-stock";
import { beverage } from "../../items/beverages";
import { buildGuitar } from "../../items/music";

// The camp's pieces. Everything is built from boxes and chamfered blocks, nothing round: a log is a bark block and the
// same block turned an eighth, so it reads octagonal, with end-grain caps standing 4 mm proud of the bark; a pine is
// stacked, narrowing tiers; the pond and the fire pit are square. Three surfaces only, the ones the house already
// draws (matte, lit, brushed metal), so the camp joins the house's batches and adds no draw call. Every model faces +z
// and stands on the floor; a piece set on another sinks 2 mm into it, so no two faces share a plane.

const MATTE = 0.6;
function mat(color: string, o: { glow?: boolean; metal?: boolean } = {}) {
  return o.glow ? kitMat(color, { rough: 0.4, glow: 1.0 }) : o.metal ? kitMat(color, { rough: 0.3, metal: 0.55 }) : kitMat(color, { rough: MATTE });
}
const SINK = 0.002;
const rnd = (seed: number, k: number) => hash(seed * 7.13 + k * 3.71 + 0.5);
const leaf = (m: THREE.Mesh) => ((m.userData.season = "leaf"), m);
const ground = (m: THREE.Mesh) => ((m.userData.season = "ground"), m);

type V3 = [number, number, number];

// ---- shared parts ----------------------------------------------------------------------------------------------

// A real-looking log along local x: an octagonal bark section (a block and the same block turned 45 degrees about its
// axis), end-grain caps a touch smaller and 4 mm proud at each end, with a darker ring.
export function logPiece(g: THREE.Object3D, len: number, r: number, at: V3, yaw = 0, tone = T.bark, name = "kamp.log", pitch = 0, rings = true): THREE.Group {
  const o = new THREE.Group();
  o.name = name;
  o.position.set(...at);
  o.rotation.order = "YZX";
  o.rotation.set(0, yaw, pitch);
  // An eight-sided log lying along x, a flat face down (so it rests on its radius), bark round its side and the
  // sawn end grain with its darker heart ring at each end.
  const along: [number, number, number] = [0, 0, Math.PI / 2];
  put(o, G.facet(r, r, len, 8), mat(tone), [0, 0, 0], { name: `${name}.bark`, rot: along });
  for (const x of [-1, 1]) {
    put(o, G.facet(r * 0.9, r * 0.9, 0.008, 8), mat(T.endGrain), [x * (len / 2 + 0.003), 0, 0], { name: `${name}.end`, rot: along });
    if (rings) put(o, G.facet(r * 0.38, r * 0.38, 0.006, 8), mat(T.endRing), [x * (len / 2 + 0.008), 0, 0], { name: `${name}.ring`, rot: along });
  }
  g.add(o);
  return o;
}

function stone(seed: number) {
  const k = rnd(seed, 1);
  return mat(k < 0.34 ? T.granite : k < 0.67 ? T.graniteLight : T.graniteDeep);
}

// A granite block with a chamfer, set a little into the ground.
function rock(g: THREE.Object3D, w: number, h: number, d: number, at: V3, seed: number, turn = 0): THREE.Mesh {
  return put(g, G.bev(w, h, d, Math.min(0.04, Math.min(w, h, d) * 0.18)), stone(seed), [at[0], at[1] + h / 2 - 0.01, at[2]], { name: "kamp.rock", rot: [0, turn, 0] });
}

function lanternHead(g: THREE.Object3D, at: V3, size = D.lantern.head): void {
  const frame = mat(T.frame, { metal: true });
  const s = size;
  put(g, G.bev(s, 0.02, s, 0.004), frame, [at[0], at[1] + 0.01, at[2]], { name: "lantern.base" });
  put(g, G.box(s * 0.72, s * 0.9, s * 0.72), mat(T.lanternGlass, { glow: true }), [at[0], at[1] + 0.018 + s * 0.45, at[2]], { name: "glow.lantern" });
  for (const [x, z] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ])
    put(g, G.box(0.014, s * 0.92, 0.014), frame, [at[0] + x * s * 0.4, at[1] + 0.02 + s * 0.46, at[2] + z * s * 0.4], { name: "lantern.bar" });
  put(g, G.bev(s * 1.08, 0.03, s * 1.08, 0.005), frame, [at[0], at[1] + s * 0.95 + 0.03, at[2]], { name: "lantern.cap" });
  put(g, G.box(0.05, 0.05, 0.012), frame, [at[0], at[1] + s * 0.95 + 0.07, at[2]], { name: "lantern.ring" });
}

// A pine: a straight trunk under stacked, narrowing square tiers, each turned a little from the last. Held below the
// pavilion's roof.
function pine(g: THREE.Object3D, k: number, seed: number, at: V3 = [0, 0, 0]): void {
  const H = 4.6 * k;
  put(g, G.bev(0.18 * k, H * 0.5, 0.18 * k, 0.02), mat(T.bark), [at[0], at[1] + H * 0.25 - 0.01, at[2]], { name: "plant.trunk" });
  const tiers = 5;
  let y = at[1] + H * 0.26;
  for (let i = 0; i < tiers; i++) {
    const w = (1.55 - i * 0.27) * k;
    const h = (0.62 - i * 0.04) * k;
    const tone = i % 2 ? T.pine : i === tiers - 1 ? T.pineLight : T.pineDeep;
    leaf(put(g, G.bev(w, h, w, 0.03), mat(tone), [at[0] + (rnd(seed, i) - 0.5) * 0.06, y + h / 2, at[2] + (rnd(seed, i + 7) - 0.5) * 0.06], { name: "plant.crown", rot: [0, i * 0.36 + rnd(seed, i + 3) * 0.3, 0] }));
    // A second block at 45 degrees on each tier, so the tier reads as a star of boughs, not a crate.
    leaf(put(g, G.bev(w * 0.78, h * 0.9, w * 0.78, 0.03), mat(i % 2 ? T.pineDeep : T.pine), [at[0], y + h * 0.48, at[2]], { name: "plant.crown", rot: [0, i * 0.36 + Math.PI / 4, 0] }));
    y += h * 0.74;
  }
  leaf(put(g, G.bev(0.2 * k, 0.34 * k, 0.2 * k, 0.02), mat(T.pineLight), [at[0], y + 0.17 * k, at[2]], { name: "plant.crown", rot: [0, 0.4, 0] }));
}

// A birch: three pale stems with dark bands, leaning apart, each carrying a small loose crown.
function birchClump(g: THREE.Object3D, k: number, seed: number, at: V3 = [0, 0, 0], stems = 3): void {
  for (let i = 0; i < stems; i++) {
    const a = (i / stems) * Math.PI * 2 + 0.4 + rnd(seed, i) * 0.5;
    const dx = stems > 1 ? Math.cos(a) * 0.12 : 0;
    const dz = stems > 1 ? Math.sin(a) * 0.12 : 0;
    const h = (2.6 + 0.7 * rnd(seed, i + 3) + (i === 0 ? 0.5 : 0)) * k;
    const lean = stems > 1 ? 0.5 : 0;
    const stem = put(g, G.box(0.085, h, 0.085), mat(T.birch), [at[0] + dx * 2, at[1] - 0.01 + h / 2, at[2] + dz * 2], { name: "plant.trunk" });
    stem.rotation.set(dz * lean, 0, -dx * lean);
    for (let m = 0; m < 4; m++) put(stem, G.box(0.093, 0.025, 0.093), mat(T.birchBand), [0, -h / 2 + 0.4 + m * 0.52, 0], { name: "plant.trunk.band" });
    const top = new THREE.Vector3(0, h / 2, 0).applyEuler(stem.rotation).add(stem.position);
    for (let c = 0; c < 4; c++) {
      const ca = a + c * 1.7;
      const r = c === 3 ? 0 : 0.26 * k;
      const s = (c === 3 ? 0.46 : 0.42) * k * (0.85 + 0.3 * rnd(seed, i * 5 + c));
      leaf(put(g, G.bev(s, s * 0.82, s * 0.9, 0.03), mat(c % 2 ? T.birchLeaf : T.birchLeafLight), [top.x + Math.cos(ca) * r, top.y - 0.3 * k + (c === 3 ? 0.32 * k : 0) + s * 0.41, top.z + Math.sin(ca) * r], { name: "plant.crown", rot: [0, ca, 0] }));
    }
  }
}

// A fern: fronds of thin blocks fanning out low from one crown, arching down at their tips.
function fernAt(g: THREE.Object3D, x: number, z: number, size: number, seed: number): void {
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd(seed, i) * 0.4;
    const len = size * (0.42 + 0.14 * rnd(seed, i + 5));
    const frond = new THREE.Group();
    frond.position.set(x, 0.02, z);
    frond.rotation.y = -a;
    g.add(frond);
    const rise = 0.5 + 0.25 * rnd(seed, i + 9);
    leaf(put(frond, G.box(len * 0.6, 0.012, 0.09 * size + 0.03), mat(i % 2 ? T.fern : T.fernLight), [len * 0.3 * Math.cos(rise), (len * 0.3) * Math.sin(rise), 0], { name: "plant.frond", rot: [0, 0, rise] }));
    const tip = [len * 0.6 * Math.cos(rise), len * 0.6 * Math.sin(rise)];
    leaf(put(frond, G.box(len * 0.42, 0.012, 0.07 * size + 0.02), mat(i % 2 ? T.fernLight : T.fern), [tip[0] + len * 0.19, tip[1] - len * 0.03, 0], { name: "plant.frond", rot: [0, 0, -0.25] }));
  }
}

// A grass tuft: four blades fanned round a point (enough to read as a tuft at the camera's distance).
function tuft(g: THREE.Object3D, x: number, z: number, h: number, seed: number, dry = false): void {
  for (let i = 0; i < 4; i++) {
    // Uneven turns and roots a few millimetres apart, so no two blades meet face to face.
    const a = (i / 4) * Math.PI * 2 + seed + 0.35 * rnd(seed, i + 20);
    const hh = h * (0.65 + 0.35 * rnd(seed, i));
    const tilt = i === 0 ? 0 : 0.18 + 0.16 * rnd(seed, i + 9);
    const r = 0.03 + 0.006 * i;
    const b = leaf(put(g, G.box(0.028, hh, 0.012), mat(i % 3 === 2 || dry ? T.grassDry : T.grass), [x + Math.cos(a) * r, -0.004 - 0.0015 * i + (hh / 2) * Math.cos(tilt), z + Math.sin(a) * r], { name: "plant.grass" }));
    b.rotation.order = "YXZ";
    b.rotation.set(0, Math.PI / 2 - a, 0);
    b.rotateX(tilt);
  }
}

// The forest floor under a piece: a patch of needles, a few millimetres thick, inside its footprint.
function litter(g: THREE.Object3D, s: Size, seed: number, inset = 0.06): void {
  ground(put(g, G.box(Math.max(0.1, s.w - inset * 2), 0.006, Math.max(0.1, s.d - inset * 2)), mat(rnd(seed, 2) < 0.5 ? T.needle : T.ash), [0, 0.011, 0], { name: "kamp.litter", rot: [0, (rnd(seed, 3) - 0.5) * 0.2, 0] }));
}

// ---- the fire pit ----------------------------------------------------------------------------------------------

// Two courses of granite blocks round an ash bed, a log-cabin lay of split logs inside, the kindling nest at the
// middle. The flames are the camp scene's (they follow whether the fire is lit).
export function firePit(s: Size): THREE.Group {
  const g = new THREE.Group();
  const F = D.fire;
  const w = Math.min(s.w, s.d) - 0.02;
  ground(put(g, G.box(w - F.wall, F.ash, w - F.wall), mat(T.ash), [0, F.ash / 2, 0], { name: "fire.ash" }));
  put(g, G.box(w - F.wall - 0.1, 0.006, w - F.wall - 0.1), mat(T.char), [0, F.ash + 0.002, 0], { name: "fire.char" });
  let k = 0;
  for (let c = 0; c < F.courses; c++) {
    const y = c * F.course;
    const shift = c % 2 ? F.block / 2 : 0;
    const n = Math.round(w / F.block);
    const len = w / n;
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + 0.5) * len + (i === n - 1 && shift ? -shift / 2 : shift / 2);
        const l = len - 0.012 - (shift && (i === 0 || i === n - 1) ? shift / 2 : 0);
        const hh = F.course - 0.008 + rnd(k, 1) * 0.012;
        put(g, G.bev(l, hh, F.wall / 2 - 0.006, 0.02), stone(k), [x, y + hh / 2, side * (w / 2 - F.wall / 4)], { name: "fire.stone" });
        k++;
      }
      for (let i = 0; i < n; i++) {
        const z = -w / 2 + F.wall / 2 + (i + 0.5) * ((w - F.wall) / n);
        const hh = F.course - 0.008 + rnd(k, 1) * 0.012;
        put(g, G.bev(F.wall / 2 - 0.006, hh, (w - F.wall) / n - 0.012, 0.02), stone(k), [side * (w / 2 - F.wall / 4), y + hh / 2, z], { name: "fire.stone" });
        k++;
      }
    }
  }
  // The log-cabin lay: crossed pairs of split logs, one layer on the last.
  const L = F.log;
  for (let i = 0; i < F.layers; i++) {
    const y = F.ash + L * 0.82 * (i + 0.5);
    const off = F.lay / 2 - L * 0.8 - i * 0.03;
    const len = F.lay - i * 0.06;
    for (const sgn of [-1, 1]) {
      if (i % 2 === 0) logPiece(g, len, L / 2, [0, y, sgn * off], 0, T.bark, "fire.log");
      else logPiece(g, len, L / 2, [sgn * off, y, 0], Math.PI / 2, T.bark, "fire.log");
    }
  }
  // The kindling nest: split sticks leaning together at the middle, and a tuft of dry grass under them.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const st = put(g, G.box(0.02, 0.26, 0.02), mat(i % 2 ? T.woodPale : T.wood), [Math.cos(a) * 0.05, F.ash + 0.12, Math.sin(a) * 0.05], { name: "fire.kindling" });
    st.rotation.order = "YXZ";
    st.rotation.set(0, -a, 0);
    st.rotateZ(0.3);
  }
  put(g, G.box(0.1, 0.03, 0.1), mat(T.grassDry), [0, F.ash + 0.012, 0], { name: "fire.tinder", rot: [0, 0.4, 0] });
  return g;
}

// ---- the camp chair --------------------------------------------------------------------------------------------

export function campChair(s: Size): THREE.Group {
  const g = new THREE.Group();
  const C = D.chair;
  const w = C.width;
  const t = C.tube;
  const frame = mat(T.frame, { metal: true });
  const canvas = mat(T.chair[s.variant % T.chair.length]);
  const deep = mat(T.chairDeep[s.variant % T.chairDeep.length]);
  const zf = C.depth / 2 - 0.02;
  const zb = -C.depth / 2 + 0.02;
  // Four legs, feet bars along each side and a cross brace under the seat.
  for (const x of [-1, 1]) {
    for (const z of [zf, zb]) put(g, G.box(t, C.seat - 0.01, t), frame, [x * (w / 2 - 0.01), (C.seat - 0.01) / 2, z], { name: "chair.leg" });
    put(g, G.box(t, t, C.depth - 0.02), frame, [x * (w / 2 - 0.01), 0.015, 0], { name: "chair.foot" });
    put(g, G.box(t, t, C.depth - 0.02), frame, [x * (w / 2 - 0.01), C.seat - 0.05, 0], { name: "chair.rail" });
  }
  put(g, G.box(w - 0.04, t, t), frame, [0, C.seat - 0.06, zf - 0.002], { name: "chair.brace" });
  put(g, G.box(w - 0.04, t, t), frame, [0, C.seat - 0.06, zb + 0.002], { name: "chair.brace" });
  // The sling seat, sagging a little at the middle, and the back on two raked uprights.
  // The sling seat sags a little under the sitter: its top 2 cm under the seat height the body sits at.
  put(g, G.box(w - 0.06, 0.03, C.depth - 0.06), canvas, [0, C.seat - 0.035, 0.01], { name: "chair.seat" });
  // The darker centre panel stands 2 mm proud of the sling, so the two never share a face.
  put(g, G.box(w - 0.12, 0.012, C.depth - 0.14), deep, [0, C.seat - 0.024, 0.012], { name: "chair.seam" });
  const backY = C.seat + C.back / 2;
  for (const x of [-1, 1]) put(g, G.box(t, C.back + 0.06, t), frame, [x * (w / 2 - 0.01), backY, zb - Math.sin(C.backTilt) * (C.back / 2) + 0.004], { name: "chair.upright", rot: [-C.backTilt, 0, 0] });
  put(g, G.box(w - 0.05, C.back - 0.04, 0.025), canvas, [0, backY, zb - Math.sin(C.backTilt) * (C.back / 2) + 0.02], { name: "chair.back", rot: [-C.backTilt, 0, 0] });
  // Armrests with a cup pocket on the right.
  for (const x of [-1, 1]) {
    put(g, G.box(C.armW, 0.025, C.depth - 0.02), deep, [x * (w / 2 - 0.01), C.arm, 0], { name: "chair.arm" });
    put(g, G.box(t, C.arm - C.seat + 0.02, t), frame, [x * (w / 2 - 0.01), (C.arm + C.seat) / 2 - 0.01, zf - 0.03], { name: "chair.post" });
  }
  const [px, py, pz] = C.pocket;
  put(g, G.box(0.08, 0.07, 0.08), deep, [px, py - 0.035 - 0.012, pz], { name: "chair.pocket" });
  return g;
}

// ---- the chests --------------------------------------------------------------------------------------------------

function chestBody(g: THREE.Object3D, w: number, d: number, h: number, wall: number, floor: number, tone: string): void {
  const wood = mat(tone);
  const band = mat(T.frame, { metal: true });
  put(g, G.box(w - 0.004, floor, d - 0.004), wood, [0, floor / 2, 0], { name: "chest.floor" });
  for (const z of [-1, 1]) put(g, G.bev(w, h, wall, 0.006), wood, [0, h / 2, z * (d / 2 - wall / 2)], { name: "chest.wall" });
  for (const x of [-1, 1]) put(g, G.bev(wall, h - 0.004, d - wall * 2 + 0.004, 0.006), wood, [x * (w / 2 - wall / 2), h / 2 - 0.002, 0], { name: "chest.wall" });
  for (const x of [-0.34, 0.34]) put(g, G.box(0.04, h - 0.04, 0.006), band, [x * w, h / 2, d / 2 + 0.002], { name: "chest.band" });
  for (const x of [-1, 1]) put(g, G.box(0.12, 0.03, 0.05), band, [x * (w / 2 + 0.012), h * 0.62, 0], { name: "chest.handle" });
}

// The lid, its back edge on the hinge line: a group named `<part>` whose origin is the hinge, so a turn about x lifts it.
function chestLid(g: THREE.Object3D, part: string, w: number, d: number, h: number, lid: number, tone: string): THREE.Group {
  const hinge = new THREE.Group();
  hinge.name = part;
  hinge.position.set(0, h + 0.001, -d / 2);
  g.add(hinge);
  put(hinge, G.bev(w + 0.02, lid, d + 0.02, 0.008), mat(tone), [0, lid / 2, d / 2], { name: `${part}.board` });
  const band = mat(T.frame, { metal: true });
  for (const x of [-0.34, 0.34]) put(hinge, G.box(0.04, lid + 0.008, 0.05), band, [x * w, lid / 2, d + 0.004 - 0.025], { name: `${part}.band` });
  put(hinge, G.box(0.08, 0.06, 0.012), band, [0, 0, d + 0.014], { name: `${part}.hasp` });
  return hinge;
}

// A stock piece set in a model at its model-local place and turn (dims.ts), named so the piece's fx can hide it while
// it is in the hand.
function stock(g: THREE.Object3D, piece: THREE.Object3D, name: string, place: { at: V3; rot: V3 }): THREE.Object3D {
  piece.name = name;
  piece.position.set(...place.at);
  piece.rotation.set(place.rot[0], place.rot[1], place.rot[2], "YXZ");
  g.add(piece);
  return piece;
}

export function supplyChest(s: Size): THREE.Group {
  const g = new THREE.Group();
  const C = D.chest;
  const w = s.w - 0.02;
  const d = s.d - 0.02;
  chestBody(g, w, d, C.h, C.wall, C.floor, T.woodDeep);
  // The felt tray hung just under the lid, on two battens; the stock lies on it.
  const inner = w - C.wall * 2 - 0.006;
  for (const z of [-1, 1]) put(g, G.box(inner, 0.03, 0.03), mat(T.wood), [0, C.tray - 0.035, z * (d / 2 - C.wall - 0.02)], { name: "chest.batten" });
  put(g, G.box(inner, 0.02, d - C.wall * 2 - 0.006), mat(T.chairDeep[2]), [0, C.tray - 0.01, 0], { name: "chest.tray" });
  stock(g, matchbox(), "kamp_chest.matchbox", C.matchbox);
  stock(g, kindling(), "kamp_chest.kindling", C.kindling);
  C.forks.forEach((f, k) => stock(g, toastingFork(), `kamp_chest.fork.${k}`, f));
  stock(g, bag(), "kamp_chest.bag", C.bag);
  chestLid(g, "kamp_chest.lid", w, d, C.h, C.lid, T.woodDeep);
  return g;
}

export function guitarChest(s: Size): THREE.Group {
  const g = new THREE.Group();
  const C = D.guitarChest;
  const w = s.w - 0.02;
  const d = s.d - 0.02;
  chestBody(g, w, d, C.h, C.wall, C.floor, T.wood);
  // The raised felt bed and the guitar lying in it face up, the music room's own guitar (items/music.ts buildGuitar,
  // the guitar prop's model).
  put(g, G.box(w - C.wall * 2 - 0.01, C.bed - C.floor, d - C.wall * 2 - 0.01), mat(T.woodDeep), [0, C.floor + (C.bed - C.floor) / 2 - SINK, 0], { name: "guitar_chest.bed" });
  put(g, G.box(w - C.wall * 2 - 0.03, 0.006, d - C.wall * 2 - 0.03), mat(T.chairDeep[1]), [0, C.bed + 0.001, 0], { name: "kamp_guitar_chest.felt" });
  stock(g, buildGuitar(), "kamp_guitar_chest.guitar", C.guitar);
  chestLid(g, "kamp_guitar_chest.lid", w, d, C.h, C.lid, T.wood);
  return g;
}

// ---- the kitchen -----------------------------------------------------------------------------------------------

export const COOLER_FOODS = ["kofte", "kebab", "grilled_chicken", "grilled_salmon", "grilled_vegetables"] as const;

// The stock a drink kind is taken in: its slot in the cooler.
export const SLOT_OF: Record<Container, string> = { can: "can", bottle: "bottle", carton: "carton", jug: "jug", sport: "sport", coconut: "coconut", lidcup: "lidcup" };

// Where a stock slot's container stands in the cooler (model frame: its base centre).
export function coolerSlot(slot: string): V3 {
  const C = D.cooler;
  const [x, z] = C.slots[slot];
  return [x, C.ice - C.sink, z];
}

// Where camp cup `k` hangs on the post (its base centre), and the hook it hangs from. Stock in the camp's pieces is
// turned half round (STOCK_TURN): its back, where the hand closes, faces the one who comes to take it, so the piece in
// the hand keeps the very turn it had in place.
export const STOCK_TURN = Math.PI;

export function cupHook(k: number): { cup: V3; hook: V3 } {
  const P = D.cooler.post;
  const U = STOCK.cup;
  const hook: V3 = [P.x, P.hooks[k], P.z + 0.03 + P.reach];
  const cx = P.x - (U.w / 2 + U.handle - 0.004);
  return { hook, cup: [cx, P.hooks[k] - U.h * 0.78 - 0.004, hook[2]] };
}

// Where camp fork `k` stands in the grill shelf's cutlery tin (model frame: its grip point), tines down.
export function forkInTin(k: number): V3 {
  const [x, , z] = D.grill.tin;
  return [x - 0.018 + k * 0.018, D.grill.shelf.y - SINK + TIN.h + 0.035, z + (k % 2 ? 0.008 : -0.008)];
}

// The cooler's lid, its origin on the hinge line at its back edge (a meal's play draws it in the hand's time while
// the engram works at the cooler: anim/kits/kamp/grill.ts).
export function coolerLid(): THREE.Group {
  const B = D.cooler.body;
  const bw = B.x1 - B.x0;
  const hinge = new THREE.Group();
  hinge.name = "kamp_cooler.lid";
  put(hinge, G.bev(bw + 0.02, B.lid, B.d + 0.02, 0.012), mat(T.coolerLid), [0, B.lid / 2, B.d / 2], { name: "kamp_cooler.lid.board" });
  put(hinge, G.box(0.14, 0.03, 0.03), mat(T.cooler), [0, B.lid * 0.4, B.d + 0.02], { name: "kamp_cooler.lid.latch" });
  return hinge;
}

// How far the cooler's raw plates sit down in the ice (the food group's base under the ice top).
export const COOLER_FOOD_SINK = 0.006;

// The lid's hinge in the cooler's frame.
export function coolerHinge(): V3 {
  const B = D.cooler.body;
  return [(B.x0 + B.x1) / 2, D.cooler.stand.top - SINK + B.h + 0.001, -B.d / 2];
}


// The cooler's open vessels stand full of a drink of their kind until one is taken (the drink in play tints them).
const SLOT_DRINK: Partial<Record<Container, string>> = { jug: beverage("lemonade")?.colour ?? "#f3e3a0", lidcup: beverage("smoothie")?.colour ?? "#e48aa0" };

export function cooler(s: Size): THREE.Group {
  const g = new THREE.Group();
  const C = D.cooler;
  const d = s.d - 0.02;
  const B = C.body;
  const S = C.stand;
  const wood = mat(T.wood);
  const shell = mat(T.cooler);
  const lidTone = mat(T.coolerLid);
  // The stand: four legs, rails and a slatted top.
  for (const x of [S.x0 + S.leg / 2, S.x1 - S.leg / 2])
    for (const z of [-1, 1]) put(g, G.box(S.leg, S.top - 0.03, S.leg), mat(T.woodDeep), [x, (S.top - 0.03) / 2, z * (d / 2 - 0.05)], { name: "cooler.leg" });
  for (let i = 0; i < 4; i++) put(g, G.bev(S.x1 - S.x0, 0.03, d / 4 - 0.008, 0.004), wood, [(S.x0 + S.x1) / 2, S.top - 0.015, -d / 2 + (i + 0.5) * (d / 4)], { name: "cooler.slat" });
  for (const z of [-1, 1]) put(g, G.box(S.x1 - S.x0 - 0.1, 0.04, 0.03), mat(T.woodDeep), [(S.x0 + S.x1) / 2, 0.12, z * (d / 2 - 0.05)], { name: "cooler.rail" });
  // The cooler body: base, four walls, handles; the ice inside; the lid on its back hinge.
  const cx = (B.x0 + B.x1) / 2;
  const bw = B.x1 - B.x0;
  const y0 = S.top - SINK;
  put(g, G.box(bw - 0.01, 0.04, B.d - 0.01), mat(T.coolerDeep), [cx, y0 + 0.02, 0], { name: "cooler.base" });
  for (const z of [-1, 1]) put(g, G.bev(bw, B.h - 0.03, B.wall, 0.008), shell, [cx, y0 + 0.03 + (B.h - 0.03) / 2, z * (B.d / 2 - B.wall / 2)], { name: "cooler.wall" });
  for (const x of [-1, 1]) put(g, G.bev(B.wall, B.h - 0.034, B.d - B.wall * 2 + 0.004, 0.008), shell, [cx + x * (bw / 2 - B.wall / 2), y0 + 0.03 + (B.h - 0.03) / 2 - 0.002, 0], { name: "cooler.wall" });
  for (const x of [-1, 1]) put(g, G.box(0.04, 0.05, 0.16), lidTone, [cx + x * (bw / 2 + 0.016), y0 + B.h * 0.66, 0], { name: "cooler.handle" });
  put(g, G.box(bw - B.wall * 2 - 0.004, 0.02, B.d - B.wall * 2 - 0.004), mat(T.ice), [cx, C.ice - 0.01, 0], { name: "kamp_cooler.ice" });
  for (let i = 0; i < 9; i++) put(g, G.bev(0.045, 0.03, 0.045, 0.006), mat(T.ice), [cx - bw / 2 + 0.07 + (i % 5) * 0.12, C.ice + 0.002 + (i % 3) * 0.0015, -0.14 + Math.floor(i / 5) * 0.27], { name: "kamp_cooler.cube", rot: [0, i, 0] });
  const hinge = coolerLid();
  hinge.position.set(...coolerHinge());
  g.add(hinge);
  // The stock in the ice: one plain container of each kind in its slot, the raw food on its plates.
  for (const [slot, [x, z]] of Object.entries(C.slots)) {
    const c = slot === "can2" ? "can" : (slot as Container);
    const piece = container(c, { drink: SLOT_DRINK[c] });
    // The open vessels' drink is tinted the drink in play and drawn as deep as it is left (anim/kits/kamp.ts).
    piece.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.name !== "prop.fill") return;
      m.material = (m.material as THREE.Material).clone();
      m.name = COOLER_DRINK;
    });
    piece.name = `kamp_cooler.slot.${slot}`;
    piece.position.set(x, C.ice - C.sink, z);
    piece.rotation.y = STOCK_TURN;
    g.add(piece);
  }
  const food = new THREE.Group();
  food.name = "kamp_cooler.food";
  food.position.set(C.food[0], C.ice - COOLER_FOOD_SINK, C.food[1]);
  g.add(food);
  for (let i = 0; i < C.plates; i++) {
    const p = rawPlate(COOLER_FOODS[i % COOLER_FOODS.length]);
    p.name = `kamp_cooler.plate.${i}`;
    p.position.set(0, i * (PLATE.h - 0.002), (i - 0.5) * 0.004);
    food.add(p);
  }
  // The empties crate on the ground at the left, a few empties in it.
  const X = C.bin;
  // The floor sits inside the slats, clear of them by a few millimetres all round.
  put(g, G.box(X.w - 0.046, 0.016, X.d - 0.046), mat(T.woodDeep), [X.x, 0.008, 0], { name: "bin.floor" });
  for (const z of [-1, 1]) for (let k = 0; k < 3; k++) put(g, G.box(X.w, 0.07, 0.02), wood, [X.x, 0.04 + k * 0.1, z * (X.d / 2 - 0.01)], { name: "bin.slat" });
  for (const x of [-1, 1]) for (let k = 0; k < 3; k++) put(g, G.box(0.02, 0.07, X.d - 0.04), wood, [X.x + x * (X.w / 2 - 0.01), 0.04 + k * 0.1, 0], { name: "bin.slat" });
  const empties: [Container, number, number, number][] = [
    ["can", -0.1, -0.06, 0.3],
    ["can", 0.06, 0.07, -0.5],
    ["bottle", 0.02, -0.05, 1.2],
  ];
  for (const [c, x, z, turn] of empties) {
    const e = container(c, { open: true, cap: false });
    e.position.set(X.x + x, 0.02 - SINK, z);
    e.rotation.y = turn;
    if (c === "bottle") {
      e.rotation.z = Math.PI / 2;
      e.position.y = 0.02 + STOCK.bottle.w / 2 - SINK;
    }
    g.add(e);
  }
  // The cup post at the right with its hooks and the camp cups hanging on them.
  const P = C.post;
  put(g, G.bev(0.05, P.h, 0.05, 0.006), mat(T.woodDeep), [P.x, P.h / 2, P.z], { name: "post.body" });
  P.hooks.forEach((_, k) => {
    const { hook, cup: at } = cupHook(k);
    put(g, G.box(0.012, 0.012, P.reach + 0.03), mat(T.frame, { metal: true }), [P.x, hook[1], P.z + 0.025 + (P.reach + 0.03) / 2 - 0.02], { name: "post.hook" });
    const c = cup(null, 0);
    c.name = `kamp_cooler.cup.${k}`;
    c.position.set(...at);
    c.rotation.y = STOCK_TURN;
    g.add(c);
  });
  return g;
}

export function grill(_s: Size): THREE.Group {
  const g = new THREE.Group();
  const R = D.grill;
  const body = mat(T.grill, { metal: true });
  const [iw, id] = R.inner;
  const bxw = iw + 0.06;
  const cx = R.left;
  for (const x of [-1, 1])
    for (const z of [-1, 1]) put(g, G.box(0.04, R.legs + 0.01, 0.04), body, [cx + x * (bxw / 2 - 0.03), (R.legs + 0.01) / 2, z * (id / 2 - 0.02)], { name: "grill.leg" });
  put(g, G.box(bxw - 0.06, 0.02, id - 0.06), mat(T.woodDeep), [cx, 0.22, 0], { name: "grill.rack" });
  put(g, G.bev(0.32, 0.18, 0.2, 0.01), mat(T.paper), [cx - 0.18, 0.22 + 0.09 + 0.008, 0], { name: "grill.charcoal" });
  for (let i = 0; i < 3; i++) logPiece(g, 0.34, 0.035, [cx + 0.18, 0.268 + i * 0.058, -0.06 + (i % 2) * 0.12], 0.05 * i, T.bark, "grill.wood");
  // The firebox: a steel tray with walls, the coals glowing in it, the grate over them.
  put(g, G.box(bxw, 0.03, id), body, [cx, R.legs + 0.015, 0], { name: "grill.tray" });
  for (const z of [-1, 1]) put(g, G.box(bxw, R.box, 0.025), body, [cx, R.legs + R.box / 2, z * (id / 2 - 0.0125)], { name: "grill.wall" });
  for (const x of [-1, 1]) put(g, G.box(0.025, R.box - 0.004, id - 0.05 + 0.004), body, [cx + x * (bxw / 2 - 0.0125), R.legs + R.box / 2 - 0.002, 0], { name: "grill.wall" });
  put(g, G.box(iw - 0.02, 0.04, id - 0.08), mat(T.coalDeep), [cx, R.legs + 0.05, 0], { name: "grill.coalbed" });
  for (let i = 0; i < 14; i++) put(g, G.bev(0.07, 0.04, 0.06, 0.008), mat(i % 3 ? T.char : T.coal, { glow: i % 3 === 0 }), [cx - iw / 2 + 0.08 + (i % 7) * ((iw - 0.16) / 6), R.legs + 0.085, -0.1 + Math.floor(i / 7) * 0.18 + (i % 2) * 0.02], { name: i % 3 ? "grill.coal" : "glow.grill.coal", rot: [0, i * 0.7, 0] });
  const bars = 13;
  for (let i = 0; i < bars; i++) put(g, G.box(0.012, 0.012, id - 0.04), mat(T.steel, { metal: true }), [cx - iw / 2 + 0.03 + (i * (iw - 0.06)) / (bars - 1), R.grate - 0.006, 0], { name: "grill.bar" });
  for (const x of [-1, 1]) put(g, G.box(0.016, 0.016, id - 0.02), mat(T.steel, { metal: true }), [cx + x * (iw / 2 - 0.008), R.grate - 0.004, 0], { name: "grill.bar.edge" });
  // The side shelf on the right with the stack of tin plates and the tongs on their hook.
  const S = R.shelf;
  // The legs end inside the shelf board, under its top.
  put(g, G.box(0.03, S.y - 0.006, 0.03), body, [S.x + S.w / 2 - 0.03, (S.y - 0.006) / 2, id / 2 - 0.05], { name: "grill.shelf.leg" });
  put(g, G.box(0.03, S.y - 0.006, 0.03), body, [S.x + S.w / 2 - 0.03, (S.y - 0.006) / 2, -id / 2 + 0.05], { name: "grill.shelf.leg" });
  put(g, G.bev(S.w, 0.03, id, 0.006), mat(T.wood), [S.x, S.y - 0.015, 0], { name: "grill.shelf" });
  // The plate stack: the camp's tin plates (stock.ts plate, the same piece the hand takes), the top one turned as the
  // hand will hold it (STOCK_TURN).
  const plates = new THREE.Group();
  plates.name = "kamp_grill.plates";
  plates.position.set(R.plates[0], S.y, R.plates[2]);
  g.add(plates);
  for (let i = 0; i < 4; i++) {
    const p = plate();
    p.name = `kamp_grill.plate.${i}`;
    p.position.set(0, i * (PLATE.h - 0.002) - SINK, 0);
    p.rotation.y = i === 3 ? STOCK_TURN : i * 0.12;
    plates.add(p);
  }
  // The tongs along the shelf's right edge, tips away, grip to the front.
  const tg = tongs();
  tg.name = "kamp_grill.tongs";
  tg.position.set(R.tongs[0], S.y - SINK, R.tongs[2]);
  g.add(tg);
  // The cutlery tin with the camp forks standing in it, tines down.
  const tin = cutleryTin();
  tin.position.set(R.tin[0], S.y - SINK, R.tin[2]);
  g.add(tin);
  for (let k = 0; k < R.forks; k++) {
    const f = fork(null);
    f.name = `kamp_grill.fork.${k}`;
    f.position.set(...forkInTin(k));
    f.rotation.set(Math.PI / 2, STOCK_TURN, 0, "YXZ");
    g.add(f);
  }
  return g;
}

export function stoveTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = D.stove;
  const w = s.w - 0.02;
  const d = s.d - 0.02;
  const frame = mat(T.frame, { metal: true });
  for (const x of [-1, 1])
    for (const z of [-1, 1]) put(g, G.box(0.03, S.top - 0.02, 0.03), frame, [x * (w / 2 - 0.04), (S.top - 0.02) / 2, z * (d / 2 - 0.04)], { name: "table.leg" });
  for (const x of [-1, 1]) put(g, G.box(0.03, 0.03, d - 0.1), frame, [x * (w / 2 - 0.04), 0.2, 0], { name: "table.brace" });
  for (let i = 0; i < 6; i++) put(g, G.bev(w, 0.025, d / 6 - 0.006, 0.004), mat(i % 2 ? T.wood : T.woodPale), [0, S.top - 0.0125, -d / 2 + (i + 0.5) * (d / 6)], { name: "table.slat" });
  // The camp stove: a red body, the knob at its front, a burner head and a pan support of four arms; its flame is the
  // stove's fx (kits/kamp.ts), lit while the coffee is on.
  const [bx, bz] = S.burner;
  put(g, G.bev(0.26, 0.07, 0.24, 0.01), mat(T.stove), [bx, S.top + 0.035 - SINK, bz], { name: "stove.body" });
  const knob = new THREE.Group();
  knob.name = "kamp_stove.knob";
  knob.position.set(...S.knob);
  g.add(knob);
  put(knob, G.bev(0.05, 0.05, 0.03, 0.006), mat(T.frame), [0, 0, 0], { name: "kamp_stove.knob.cap" });
  put(knob, G.box(0.012, 0.04, 0.006), mat(T.steel, { metal: true }), [0, 0, 0.016], { name: "kamp_stove.knob.mark" });
  put(g, G.bev(0.1, 0.025, 0.1, 0.006), mat(T.steel, { metal: true }), [bx, S.top + 0.07 + 0.0125 - SINK, bz], { name: "stove.burner" });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    put(g, G.box(0.075, 0.012, 0.012), frame, [bx + Math.cos(a) * 0.07, S.burnerTop - 0.006, bz + Math.sin(a) * 0.07], { name: "stove.arm", rot: [0, -a, 0] });
  }
  // The burner's flame: a ring of small blue tongues round the burner head with orange tips between the pan support's
  // arms, shown by the stove's fx while the knob is open (anim/kits/kamp/fire-kits.ts).
  const flame = new THREE.Group();
  flame.name = "kamp_stove.flame";
  flame.position.set(bx, S.burnerTop - 0.004, bz);
  flame.visible = false;
  g.add(flame);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    put(flame, G.box(0.011, 0.026, 0.011), mat(T.flameBlue, { glow: true }), [Math.cos(a) * 0.042, 0.013 + (i % 2) * 0.0017, Math.sin(a) * 0.042], { name: "glow.kamp_stove.flame", rot: [0, -a, 0] });
    put(flame, G.box(0.006, 0.014, 0.006), mat(T.flameCore, { glow: true }), [Math.cos(a) * 0.036, 0.032 + (i % 2) * 0.0017, Math.sin(a) * 0.036], { name: "glow.kamp_stove.flame.tip", rot: [0, -a, 0] });
  }
  // The coffee tin, open, the grounds in it and the spoon standing in them.
  const [tx, , tz] = S.tin;
  const copper = mat(T.copper, { metal: true });
  for (const z of [-1, 1]) put(g, G.box(0.1, 0.13, 0.008), copper, [tx, S.top + 0.065 - SINK, tz + z * 0.046], { name: "stove.tin" });
  for (const x of [-1, 1]) put(g, G.box(0.008, 0.13 - 0.002, 0.084), copper, [tx + x * 0.046, S.top + 0.065 - SINK - 0.001, tz], { name: "stove.tin" });
  put(g, G.box(0.088, 0.1, 0.088), mat(T.coffee), [tx, S.top + 0.05 - SINK, tz], { name: "stove.tin.grounds" });
  stock(g, spoon(), "kamp_stove.spoon", S.spoon);
  const [wx, , wz] = S.water;
  put(g, G.bev(0.2, 0.3, 0.13, 0.015), mat(T.jerry), [wx, S.top + 0.15 - SINK, wz], { name: "stove.water" });
  put(g, G.box(0.08, 0.04, 0.05), mat(T.jerry), [wx, S.top + 0.32, wz - 0.03], { name: "stove.water.handle" });
  const tap = new THREE.Group();
  tap.name = "kamp_stove.tap";
  tap.position.set(...S.tap);
  g.add(tap);
  put(tap, G.box(0.03, 0.03, 0.08), mat(T.frame), [0, 0, -0.005], { name: "kamp_stove.tap.spout" });
  put(tap, G.box(0.05, 0.012, 0.012), mat(T.steel, { metal: true }), [0, 0.022, -0.01], { name: "kamp_stove.tap.lever" });
  S.cups.forEach((c, k) => stock(g, cup(null, 0), `kamp_stove.cup.${k}`, c));
  stock(g, cezve(), "kamp_stove.cezve", S.cezve);
  return g;
}

export function prepTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w - 0.02;
  const d = s.d - 0.02;
  const frame = mat(T.frame, { metal: true });
  for (const x of [-1, 1]) for (const z of [-1, 1]) put(g, G.box(0.03, 0.7, 0.03), frame, [x * (w / 2 - 0.04), 0.35, z * (d / 2 - 0.04)], { name: "table.leg" });
  for (let i = 0; i < 5; i++) put(g, G.bev(w, 0.025, d / 5 - 0.006, 0.004), mat(i % 2 ? T.wood : T.woodPale), [0, 0.7 + 0.0125, -d / 2 + (i + 0.5) * (d / 5)], { name: "table.slat" });
  put(g, G.bev(0.4, 0.025, 0.28, 0.006), mat(T.board), [-0.2, 0.725 + 0.0125 - SINK, 0.04], { name: "prep.board" });
  put(g, G.box(0.2, 0.006, 0.03), mat(T.steel, { metal: true }), [-0.18, 0.75, 0.04], { name: "prep.knife" });
  for (let i = 0; i < 3; i++) put(g, G.bev(0.05, 0.1, 0.05, 0.006), mat([T.copper, T.stove, T.jerry][i], { metal: i === 0 }), [0.2 + i * 0.07, 0.725 + 0.05 - SINK, -0.12], { name: "prep.jar" });
  put(g, G.bev(0.34, 0.12, 0.24, 0.01), mat(T.enamel), [0.3, 0.725 + 0.06 - SINK, 0.1], { name: "prep.tub" });
  put(g, G.bev(0.3, 0.2, 0.3, 0.02), mat(T.packDeep), [0, 0.1, 0], { name: "prep.crate" });
  return g;
}

function waterCan(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w - 0.06, 0.4, s.d - 0.1, 0.02), mat(T.jerry), [0, 0.2, 0], { name: "can.body" });
  put(g, G.box(0.12, 0.05, 0.05), mat(T.jerry), [0, 0.42, -0.04], { name: "can.handle" });
  put(g, G.box(0.04, 0.05, 0.04), mat(T.frame), [0.06, 0.42, 0.06], { name: "can.cap" });
  return g;
}

// ---- the fishing deck ------------------------------------------------------------------------------------------

// Where the rod rests in its rack (model frame: its butt) and its lean back: hung in the upper hook in front of the
// post, its grip at the hand's height, its tip just behind the post so the float hangs clear of it.
export const ROD_IN_RACK = { at: [0, D.rack.hooks[1] - 0.7, 0.18] as V3, tilt: D.rack.tilt };

// The rod's tip in the rack (model frame), and the float's eye hanging under it.
export function rackTip(): V3 {
  const [x, y, z] = ROD_IN_RACK.at;
  return [x, y + ROD.len * Math.cos(ROD_IN_RACK.tilt), z - ROD.len * Math.sin(ROD_IN_RACK.tilt)];
}

export function rodRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  const R = D.rack;
  const post = mat(T.woodDeep);
  put(g, G.bev(0.07, R.post, 0.07, 0.008), post, [0, R.post / 2, 0], { name: "rack.post" });
  for (const y of R.hooks) put(g, G.box(0.03, 0.03, 0.12), mat(T.frame, { metal: true }), [0, y, 0.05], { name: "rack.hook" });
  // The rod (stock.ts rod, the piece the hands take), resting in the two hooks and leaning up past the post.
  const r = rodPiece();
  r.name = "kamp_fishing.rod";
  r.position.set(...ROD_IN_RACK.at);
  r.rotation.x = -R.tilt;
  g.add(r);
  // The float on its line, hanging from the rod's tip, the hook line under it (the pieces the hands take with the rod).
  const tip = rackTip();
  const eye: V3 = [tip[0], tip[1] - FLOAT.dangle, tip[2]];
  const fl = floatPiece();
  fl.name = "kamp_fishing.float";
  fl.position.set(...eye);
  g.add(fl);
  const ln = linePiece();
  ln.name = "kamp_fishing.line";
  ln.position.set(...eye);
  ln.scale.y = FLOAT.dangle;
  g.add(ln);
  const hook = linePiece();
  hook.name = "kamp_fishing.hook";
  hook.position.set(eye[0], eye[1] - FLOAT.h - FLOAT.drop, eye[2]);
  hook.scale.y = FLOAT.drop;
  g.add(hook);
  put(g, G.bev(Math.min(0.32, s.w + 0.1), 0.12, 0.2, 0.01), mat(T.jerry), [0, 0.06, -0.1], { name: "rack.tackle" });
  return g;
}

// The pond: a square sheet of water inside a granite rim with a capstone course; lily pads, reeds at two corners and
// trout shadows under the surface. The camp scene ripples a sheen over the water.
export function pond(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = D.pond;
  const t = P.wall;
  const w = s.w;
  const d = s.d;
  put(g, G.box(w - t * 2 + 0.01, P.level - 0.02, d - t * 2 + 0.01), mat(T.waterDeep), [0, (P.level - 0.02) / 2, 0], { name: "pond.body" });
  put(g, G.box(w - t * 2 + 0.006, 0.012, d - t * 2 + 0.006), mat(T.water), [0, P.level - 0.006, 0], { name: "pond.water" });
  let k = 0;
  const n = Math.max(4, Math.round(w / 0.62));
  const m = Math.max(4, Math.round(d / 0.62));
  for (const z of [-1, 1])
    for (let i = 0; i < n; i++) {
      const h = P.rim - P.cap - 0.01 + rnd(k, 3) * 0.02;
      put(g, G.bev(w / n - 0.012, h, t, 0.02), stone(k++), [-w / 2 + (i + 0.5) * (w / n), h / 2, z * (d / 2 - t / 2)], { name: "pond.rim" });
    }
  for (const x of [-1, 1])
    for (let i = 0; i < m; i++) {
      const len = (d - t * 2) / m;
      const h = P.rim - P.cap - 0.01 + rnd(k, 3) * 0.02;
      put(g, G.bev(t, h, len - 0.012, 0.02), stone(k++), [x * (w / 2 - t / 2), h / 2, -d / 2 + t + (i + 0.5) * len], { name: "pond.rim" });
    }
  // The capstones, a little wider than the wall, a course of their own.
  for (const z of [-1, 1]) put(g, G.bev(w + 0.04, P.cap, t + 0.06, 0.012), mat(T.graniteLight), [0, P.rim - P.cap / 2, z * (d / 2 - t / 2)], { name: "pond.cap" });
  for (const x of [-1, 1]) put(g, G.bev(t + 0.06, P.cap - 0.004, d - t * 2 - 0.06, 0.012), mat(T.graniteLight), [x * (w / 2 - t / 2), P.rim - P.cap / 2 - 0.002, 0], { name: "pond.cap" });
  // Lily pads: flat squares on the water, a flower on two.
  for (let i = 0; i < 9; i++) {
    const x = (rnd(i, 1) - 0.5) * (w - t * 2 - 0.8);
    const z = (rnd(i, 2) - 0.5) * (d - t * 2 - 0.8);
    put(g, G.box(0.22 + rnd(i, 4) * 0.1, 0.006, 0.22 + rnd(i, 5) * 0.08), mat(T.lily), [x, P.level + 0.003, z], { name: "pond.lily", rot: [0, rnd(i, 6) * 1.5, 0] });
    if (i % 4 === 0) put(g, G.bev(0.06, 0.04, 0.06, 0.006), mat(T.marsh), [x, P.level + 0.024, z], { name: "pond.flower", rot: [0, 0.6, 0] });
  }
  // Trout under the surface: dark slim blocks in the deep water.
  for (let i = 0; i < 5; i++) put(g, G.box(0.26, 0.03, 0.07), mat(T.troutSpot), [(rnd(i, 8) - 0.5) * (w - 1.6), P.level - 0.07 - i * 0.01, (rnd(i, 9) - 0.5) * (d - 1.6)], { name: "pond.trout", rot: [0, rnd(i, 10) * 3, 0] });
  // Reeds in the two far corners.
  for (const [cx, cz] of [
    [-w / 2 + t + 0.35, -d / 2 + t + 0.35],
    [w / 2 - t - 0.4, d / 2 - t - 0.4],
  ])
    for (let i = 0; i < 9; i++) {
      const h = 0.55 + rnd(i + cx * 10, 2) * 0.35;
      put(g, G.box(0.018, h, 0.018), mat(T.reed), [cx + (rnd(i, 3) - 0.5) * 0.5, P.level - 0.02 + h / 2, cz + (rnd(i, 4) - 0.5) * 0.5], { name: "pond.reed", rot: [(rnd(i, 5) - 0.5) * 0.2, 0, (rnd(i, 6) - 0.5) * 0.2] });
    }
  return g;
}

function reeds(s: Size): THREE.Group {
  const g = new THREE.Group();
  litter(g, s, s.variant);
  const n = Math.max(6, Math.round(s.w * 6));
  for (let i = 0; i < n; i++) {
    const h = 0.6 + rnd(i, 2) * 0.5;
    const x = -s.w / 2 + 0.08 + (i + rnd(i, 1) * 0.6) * ((s.w - 0.16) / n);
    const z = (rnd(i, 3) - 0.5) * (s.d - 0.16);
    leaf(put(g, G.box(0.02, h, 0.02), mat(T.reed), [x, h / 2 - 0.004, z], { name: "plant.reed", rot: [(rnd(i, 5) - 0.5) * 0.25, 0, (rnd(i, 6) - 0.5) * 0.25] }));
    if (i % 3 === 0) put(g, G.box(0.032, 0.1, 0.032), mat(T.reedTop), [x, h + 0.02, z], { name: "plant.reed.head", rot: [(rnd(i, 5) - 0.5) * 0.25, 0, (rnd(i, 6) - 0.5) * 0.25] });
  }
  return g;
}

// ---- the tent ----------------------------------------------------------------------------------------------------

// How wide the door is at height y over the floor: a triangle inside the front A-frame's poles, its base the door's
// width on the floor and its apex at the ridge, wide enough to crawl through.
export function doorWidth(y: number): number {
  return Math.max(0, D.tent.door * (1 - y / D.tent.ridge));
}

// The gables' thickness.
export const GABLE = 0.025;

// A flat prism of the polygon `pts` (x, y), `depth` thick along z and centred on z 0: a gable, a door flap.
export function prism(pts: [number, number][], depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, -depth / 2);
  geo.deleteAttribute("uv");
  return geo;
}

// A ridge tent: groundsheet, two flysheet planes from the ridge to the pegs, a triangular gable at each end (the front
// one with the door cut out of it as a triangle, the flap its own part, rolled up by the fx when the engram goes in),
// poles, guys and pegs; inside, the sleeping pad, the sleeping bag (its top a separate part the fx folds open) and the
// pillow, and a small lantern on the ridge.
export function tent(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = D.tent;
  const hw = s.w / 2 - P.inset;
  const len = s.d - P.inset * 2 - 0.3;
  const v = s.variant % T.canvas.length;
  const fly = mat(T.canvas[v]);
  const deep = mat(T.canvasDeep[v]);
  // The groundsheet lies on the tent ground, its top a centimetre over the camp floor's.
  put(g, G.box(hw * 2, 0.012, len), mat(T.groundsheet), [0, 0.016, -0.1], { name: "tent.floor" });
  const slope = Math.hypot(hw, P.ridge);
  const a = Math.atan2(P.ridge, hw);
  for (const x of [-1, 1]) put(g, G.box(slope, 0.025, len + 0.12), fly, [x * (hw / 2), P.ridge / 2, -0.1], { name: "tent.fly", rot: [0, 0, -x * a] });
  // The gables: one triangle each under the roof line (its sloped edges inside the flysheets), the front one in two
  // halves either side of the triangular door.
  const back = -0.1 - (len / 2 - 0.02);
  const front = -0.1 + (len / 2 - 0.02);
  // Each gable's solid for the body's clearance (userData.boxes, the house's way of giving a shape that is not a box
  // its own boxes): steps inside the triangle, the front's either side of the door, so the door stays open to crawl
  // through.
  const LAYERS = 7;
  const lh = P.ridge / LAYERS;
  const steps = (side: number): number[][] =>
    Array.from({ length: LAYERS }, (_, k) => {
      const half = hw * (1 - (k + 0.5) / LAYERS);
      const open = side === 0 ? 0 : doorWidth((k + 1) * lh) / 2;
      const x0 = side === 0 ? -half : side < 0 ? -half : open;
      const x1 = side === 0 ? half : side < 0 ? -open : half;
      return x1 - x0 > 0.01 ? [x0, k * lh, -GABLE / 2, x1, (k + 1) * lh, GABLE / 2] : null;
    }).filter((b): b is number[] => b !== null);
  put(g, prism([[-hw, 0], [hw, 0], [0, P.ridge]], GABLE), deep, [0, 0, back], { name: "tent.wall" }).userData.boxes = steps(0);
  const door = doorWidth(0) / 2;
  for (const sx of [-1, 1]) put(g, prism(sx < 0 ? [[-hw, 0], [-door, 0], [0, P.ridge]] : [[door, 0], [hw, 0], [0, P.ridge]], GABLE), deep, [0, 0, front], { name: "tent.wall" }).userData.boxes = steps(sx);
  // The door flap is the camp scene's (station/kamp/flaps.ts): it rolls up for whoever comes to the door.
  put(g, G.box(0.07, 0.07, 0.07), deep, [0, P.ridge + 0.035, -0.1], { name: "tent.ridge.cap" });
  put(g, G.box(0.05, 0.05, len + 0.16), deep, [0, P.ridge + 0.005, -0.1], { name: "tent.ridge" });
  // The back: one upright pole and a guy line straight back. The front: an A-frame of two poles either side of the door
  // (just in front of the wall) and two guy lines out to the sides, so the way in is clear.
  const pole = (from: [number, number, number], to: [number, number, number], name: string, w: number, m: THREE.Material) => {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const dz = to[2] - from[2];
    const l = Math.hypot(dx, dy, dz);
    const o = put(g, G.box(w, l, w), m, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2], { name });
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / l, dy / l, dz / l));
  };
  const steel = mat(T.frame, { metal: true });
  const rope = mat(T.rope);
  const peg = (x: number, z: number) => put(g, G.box(0.03, 0.1, 0.03), mat(T.steel, { metal: true }), [x, 0.04, z], { name: "tent.peg" });
  {
    // The back pole; the fly's corner pegs hold it (a back guy line would run out past the tent's pitch, and the plan
    // draws the tent to its pitch).
    const z = -0.1 - (len / 2 + 0.06);
    put(g, G.box(0.03, P.ridge + 0.04, 0.03), steel, [0, (P.ridge + 0.04) / 2, z], { name: "tent.pole" });
  }
  {
    const z = -0.1 + len / 2 + 0.02;
    const foot = P.door / 2 + 0.06;
    for (const sx of [-1, 1]) {
      pole([0, P.ridge + 0.02, z], [sx * foot, 0, z], "tent.pole", 0.03, steel);
      pole([0, P.ridge, z], [sx * (hw + 0.05), 0.02, z + 0.25], "tent.guy", 0.008, rope);
      peg(sx * (hw + 0.05), z + 0.25);
    }
  }
  for (const zEnd of [-1, 1]) for (const sx of [-1, 1]) peg(sx * (hw + 0.03), -0.1 + zEnd * (len / 2 + 0.06));
  // Inside: the pad, the sleeping bag (a base and a top part), the pillow.
  const B = P.bag;
  put(g, G.box(B.w + 0.08, P.mat, B.len + 0.1), mat(T.groundsheet), [B.x * hw, 0.012 + P.mat / 2, -0.1], { name: "tent.pad" });
  put(g, G.bev(B.w, B.h * 0.5, B.len, 0.015), mat(T.bag[v]), [B.x * hw, 0.012 + P.mat + B.h * 0.25 - SINK, -0.1], { name: "tent.bag" });
  const top = new THREE.Group();
  top.name = "kamp_tent.bag";
  top.position.set(B.x * hw, 0.012 + P.mat + B.h * 0.5 - SINK, -0.1);
  g.add(top);
  put(top, G.bev(B.w, B.h * 0.5, B.len - 0.32, 0.015), mat(T.bag[v]), [0, B.h * 0.25, 0.16], { name: "kamp_tent.bag.top" });
  put(top, G.box(B.w - 0.06, 0.012, 0.3), mat(T.lining), [0, B.h * 0.5 + 0.004, -B.len / 2 + 0.47], { name: "kamp_tent.bag.lining" });
  const [px, py, pz] = P.pillow;
  put(g, G.bev(px, py, pz, 0.02), mat(T.pillow), [B.x * hw, 0.012 + P.mat + py / 2 - SINK, -0.1 - B.len / 2 + pz / 2 + 0.04], { name: "tent.pillow" });
  put(g, G.bev(0.32, 0.4, 0.22, 0.03), mat(T.pack), [hw * 0.5, 0.2 + 0.01, -0.1 - len / 2 + 0.3], { name: "tent.pack" });
  // The lantern hangs from the ridge over the pillow, back from where the engram sits up.
  const lz = -0.1 - len / 2 + 0.2;
  lanternHead(g, [0, P.ridge - 0.34, lz], 0.1);
  put(g, G.box(0.008, 0.16, 0.008), mat(T.frame), [0, P.ridge - 0.12, lz], { name: "tent.lantern.cord" });
  return g;
}

// ---- the hammock -------------------------------------------------------------------------------------------------

// Two birch trunks at the ends of the footprint (part of the piece, so the hammock always hangs between them), the
// ropes from a tie band on each trunk down to a spreader bar, and the canvas bed slung between the bars in a shallow
// catenary of flat slats. The bed is its own group (`kamp_hammock.bed`): its fx sags it under the engram and swings it.
export function hammock(s: Size): THREE.Group {
  const g = new THREE.Group();
  const H = D.hammock;
  const long = s.w >= s.d;
  const L = long ? s.w : s.d;
  const holder = new THREE.Group();
  if (!long) holder.rotation.y = Math.PI / 2;
  g.add(holder);
  const span = L - H.trunk - 0.08;
  for (const x of [-1, 1]) {
    const tx = x * (span / 2);
    const trunk = put(holder, G.box(H.trunk, 3.4, H.trunk), mat(T.birch), [tx, 1.7 - 0.01, 0], { name: "plant.trunk" });
    for (let m = 0; m < 5; m++) put(trunk, G.box(H.trunk + 0.008, 0.03, H.trunk + 0.008), mat(T.birchBand), [0, -1.7 + 0.4 + m * 0.62, 0], { name: "plant.trunk.band" });
    put(holder, G.box(H.trunk + 0.02, 0.06, H.trunk + 0.02), mat(T.rope), [tx, H.tie, 0], { name: "hammock.tie" });
    for (let c = 0; c < 5; c++) {
      const ca = c * 1.3 + (x > 0 ? 0.6 : 0);
      const r = c === 4 ? 0 : 0.34;
      const sz = c === 4 ? 0.6 : 0.52;
      leaf(put(holder, G.bev(sz, sz * 0.8, sz * 0.9, 0.03), mat(c % 2 ? T.birchLeaf : T.birchLeafLight), [tx + Math.cos(ca) * r, 3.2 + (c === 4 ? 0.4 : 0) + c * 0.017 + sz * 0.4, Math.sin(ca) * r], { name: "plant.crown", rot: [0, ca, 0] }));
    }
    for (let i = 0; i < 4; i++) {
      // Grass at the tree's foot, on the hammock's side of it (the plan draws the hammock to its trees).
      const rx = tx - Math.sign(tx) * (0.14 + rnd(i, x) * 0.24);
      tuft(holder, rx, (rnd(i, x + 3) - 0.5) * 0.5, 0.22, i + x * 7);
    }
  }
  // The bed swings about the line between the two ties: its group pivots there, the slats hang in an inner group.
  const bed = new THREE.Group();
  bed.name = "kamp_hammock.bed";
  bed.position.set(0, H.tie, 0);
  holder.add(bed);
  const shape = new THREE.Group();
  shape.name = "kamp_hammock.bed.shape";
  shape.position.set(0, -H.tie, 0);
  bed.add(shape);
  hammockBed(shape, span);
  return g;
}

// The bed at rest: a shallow catenary between the spreader bars, its low point `low` at the middle, `sag` below the
// bars' height.
export function hammockEnds(): number {
  return D.hammock.bed / 2;
}

export function hammockRest(x: number): number {
  const H = D.hammock;
  const e = hammockEnds();
  return H.low + H.sag * Math.min(1, (x / e) ** 2);
}

// The bed's slats (their centre line `yAt`, the cloth below it), the spreader bars and the ropes to the ties, in the
// holder's frame (x along the hammock, the trunks at ±span/2). Built once; called again on the same group it lays the
// same pieces to a new shape (the kit fx shapes the bed under the engram: anim/kits/kamp/hammock.ts).
export function hammockBed(shape: THREE.Object3D, span: number, yAt: (x: number) => number = hammockRest): void {
  const H = D.hammock;
  const bar = H.bar / 2;
  const ends = hammockEnds();
  const n = H.slats;
  const build = shape.children.length === 0;
  const parts = build ? [] : shape.children;
  let k = 0;
  const lay = (make: () => THREE.Mesh, at: [number, number, number], len: number, rz: number, ry = 0, order: THREE.EulerOrder = "XYZ") => {
    const m = build ? make() : (parts[k] as THREE.Mesh);
    k++;
    if (build) m.userData.len = len;
    m.position.set(...at);
    m.rotation.order = order;
    m.rotation.set(0, ry, rz);
    m.scale.x = len / (m.userData.len as number);
  };
  for (let i = 0; i < n; i++) {
    const x0 = -ends + (i * 2 * ends) / n;
    const x1 = x0 + (2 * ends) / n;
    const y0 = yAt(x0) - H.cloth / 2;
    const y1 = yAt(x1) - H.cloth / 2;
    const len = Math.hypot(x1 - x0, y1 - y0) + 0.004;
    const w = H.width - (i % 2) * 0.004;
    lay(() => put(shape, G.box(len, H.cloth, w), mat(i % 6 === 2 || i % 6 === 3 ? T.hammockStripe : T.hammock), [0, 0, 0], { name: "kamp_hammock.bed.slat" }), [(x0 + x1) / 2, (y0 + y1) / 2, 0], len, Math.atan2(y1 - y0, x1 - x0));
  }
  for (const x of [-1, 1]) {
    const bx = x * ends;
    const by = yAt(bx);
    lay(() => put(shape, G.box(0.04, 0.04, H.width + 0.08), mat(T.woodDeep), [0, 0, 0], { name: "kamp_hammock.bed.bar" }), [bx, by + 0.01, 0], 0.04, 0);
    const tx = x * (span / 2 - D.hammock.trunk / 2);
    for (const z of [-bar, 0, bar]) {
      const dx = tx - bx;
      const dy = H.tie - by;
      const dz = -z;
      const len = Math.hypot(dx, dy, dz);
      lay(() => put(shape, G.box(len, 0.01, 0.01), mat(T.rope), [0, 0, 0], { name: "kamp_hammock.bed.rope" }), [(bx + tx) / 2, (by + H.tie) / 2, z / 2], len, Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(-dz, dx), "YZX");
    }
  }
}

// ---- forest and dressing -----------------------------------------------------------------------------------------

function pineTree(s: Size): THREE.Group {
  const g = new THREE.Group();
  litter(g, s, s.variant + 1, 0.12);
  pine(g, 0.92 + 0.08 * (s.variant % 3), s.variant * 13 + 3);
  for (let i = 0; i < 3; i++) tuft(g, (rnd(s.variant, i) - 0.5) * (s.w - 0.4), (rnd(s.variant, i + 4) - 0.5) * (s.d - 0.4), 0.2, i + s.variant);
  return g;
}

function birchTree(s: Size): THREE.Group {
  const g = new THREE.Group();
  litter(g, s, s.variant + 2, 0.1);
  birchClump(g, 0.95 + 0.07 * (s.variant % 3), s.variant * 11 + 5, [0, 0, 0], s.variant % 3 === 2 ? 2 : 3);
  for (let i = 0; i < 2; i++) fernAt(g, (rnd(s.variant, i) - 0.5) * (s.w - 0.5), (rnd(s.variant, i + 4) - 0.5) * (s.d - 0.5), 0.6, i + s.variant);
  return g;
}

function fern(s: Size): THREE.Group {
  const g = new THREE.Group();
  litter(g, s, s.variant + 3, 0.1);
  fernAt(g, 0, 0, Math.min(s.w, s.d) * 1.1, s.variant * 5 + 1);
  if (s.w > 0.8) fernAt(g, s.w * 0.22, -s.d * 0.18, Math.min(s.w, s.d) * 0.7, s.variant * 5 + 9);
  return g;
}

function boulder(s: Size): THREE.Group {
  const g = new THREE.Group();
  const v = s.variant;
  rock(g, s.w * 0.8, 0.26 + rnd(v, 1) * 0.22, s.d * 0.8, [0, 0, 0], v, rnd(v, 2) * 0.6);
  rock(g, s.w * 0.42, 0.14 + rnd(v, 3) * 0.12, s.d * 0.44, [s.w * 0.22, 0, s.d * 0.2], v + 5, rnd(v, 4));
  put(g, G.box(s.w * 0.36, 0.012, s.d * 0.3), mat(T.moss), [-s.w * 0.05, 0.26 + rnd(v, 1) * 0.22 - 0.012, -s.d * 0.08], { name: "kamp.moss", rot: [0, rnd(v, 2) * 0.6, 0] });
  tuft(g, -s.w * 0.36, s.d * 0.3, 0.18, v + 2);
  return g;
}

function fallenLog(s: Size): THREE.Group {
  const g = new THREE.Group();
  const len = Math.max(s.w, s.d) - 0.06;
  // Resting on a flat face of its eight sides, a patch of moss on its top face.
  const r = Math.min(s.w, s.d) * 0.36;
  logPiece(g, len, r, [0, r, 0], s.w >= s.d ? 0 : Math.PI / 2, T.bark, "kamp.fallen");
  put(g, G.box(len * 0.3, 0.012, r * 0.8), mat(T.moss), [s.w >= s.d ? len * 0.18 : 0, r * 2 + 0.005, s.w >= s.d ? 0 : len * 0.18], { name: "kamp.moss" });
  for (let i = 0; i < 3; i++) put(g, G.bev(0.05, 0.03, 0.05, 0.006), mat(i % 2 ? T.cap : T.capPale), [s.w >= s.d ? -len * 0.3 + i * 0.1 : Math.min(s.w, s.d) * 0.36, 0.015, s.w >= s.d ? Math.min(s.w, s.d) * 0.36 : -len * 0.3 + i * 0.1], { name: "kamp.mushroom" });
  return g;
}

function shrub(s: Size): THREE.Group {
  const g = new THREE.Group();
  litter(g, s, s.variant + 4, 0.08);
  const v = s.variant;
  for (let i = 0; i < 5; i++) {
    const sz = Math.min(s.w, s.d) * (0.42 + rnd(v, i) * 0.2);
    const a = i * 1.26 + v;
    const r = i === 4 ? 0 : Math.min(s.w, s.d) * 0.22;
    leaf(put(g, G.bev(sz, sz * 0.82, sz, 0.03), mat(i % 2 ? T.shrub : T.shrubLight), [Math.cos(a) * r, sz * 0.4 + (i === 4 ? 0.18 : 0), Math.sin(a) * r], { name: "plant.shrub", rot: [0, a, 0] }));
  }
  return g;
}

function grassTuft(s: Size): THREE.Group {
  const g = new THREE.Group();
  tuft(g, 0, 0, 0.24 + 0.08 * (s.variant % 3), s.variant, s.variant % 4 === 3);
  tuft(g, s.w * 0.24, s.d * 0.18, 0.18, s.variant + 3);
  return g;
}

function mushrooms(s: Size): THREE.Group {
  const g = new THREE.Group();
  litter(g, s, s.variant + 5, 0.06);
  // Three mushrooms, plain blocks: a cap of a few centimetres reads the same chamfered or not.
  for (let i = 0; i < 3; i++) {
    const x = (rnd(s.variant, i) - 0.5) * (s.w - 0.16);
    const z = (rnd(s.variant, i + 5) - 0.5) * (s.d - 0.16);
    const h = 0.05 + rnd(s.variant, i + 9) * 0.05;
    put(g, G.box(0.018, h, 0.018), mat(T.stem), [x, h / 2 + 0.008, z], { name: "kamp.mushroom.stem" });
    put(g, G.box(0.07, 0.03, 0.07), mat(i % 2 ? T.cap : T.capPale), [x, h + 0.015 + 0.008, z], { name: "kamp.mushroom.cap", rot: [0, i, 0] });
  }
  tuft(g, s.w * 0.3, -s.d * 0.25, 0.14, s.variant + 1);
  return g;
}

function logBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const len = Math.max(s.w, s.d) - 0.04;
  const turn = s.w >= s.d ? 0 : Math.PI / 2;
  // A split log on two stumps, its flat face up.
  for (const k of [-1, 1]) {
    const st = new THREE.Group();
    st.rotation.y = turn;
    g.add(st);
    // Standing on its sawn end, the end grain and its ring (up to 11 mm past the bark, logPiece) on the floor.
    logPiece(st, 0.26, 0.11, [k * (len / 2 - 0.2), 0.13 + 0.015, 0], 0, T.bark, "bench.stump", Math.PI / 2);
  }
  const top = new THREE.Group();
  top.rotation.y = turn;
  g.add(top);
  logPiece(top, len, 0.12, [0, 0.3, 0], 0, T.bark, "bench.log");
  put(top, G.box(len - 0.03, 0.012, 0.15), mat(T.woodPale), [0, 0.3 + 0.1, 0], { name: "bench.face" });
  return g;
}

function woodpile(s: Size): THREE.Group {
  const g = new THREE.Group();
  const len = Math.max(s.w, s.d) - 0.1;
  const turn = s.w >= s.d ? 0 : Math.PI / 2;
  const h = new THREE.Group();
  h.rotation.y = turn;
  g.add(h);
  const r = 0.06;
  const rows = 4;
  for (let row = 0; row < rows; row++) {
    const n = Math.floor(len / (r * 2.05)) - row;
    // Split firewood: the end grain shows, a heart ring would be lost at this size.
    for (let i = 0; i < n; i++) logPiece(h, Math.min(s.w, s.d) - 0.12, r, [-len / 2 + r + row * r + i * r * 2.05, r * 0.95 + row * r * 1.62, 0], Math.PI / 2, i % 3 ? T.bark : T.barkDeep, "pile.log", 0, false);
  }
  put(h, G.box(0.06, 0.5, 0.06), mat(T.woodDeep), [-len / 2 - 0.01, 0.25, 0], { name: "pile.stake" });
  put(h, G.box(0.06, 0.5, 0.06), mat(T.woodDeep), [len / 2 + 0.01, 0.25, 0], { name: "pile.stake" });
  return g;
}

function stump(s: Size): THREE.Group {
  const g = new THREE.Group();
  logPiece(g, 0.42, Math.min(s.w, s.d) * 0.4, [0, 0.21, 0], 0, T.bark, "stump", Math.PI / 2);
  // An axe set in the top.
  put(g, G.box(0.04, 0.4, 0.03), mat(T.woodPale), [0.06, 0.6, 0.02], { name: "stump.axe.helve", rot: [0, 0, -0.5] });
  put(g, G.bev(0.12, 0.08, 0.02, 0.004), mat(T.steel, { metal: true }), [-0.02, 0.44, 0.02], { name: "stump.axe.head", rot: [0, 0, -0.5] });
  return g;
}

function lanternPost(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = D.lantern;
  put(g, G.bev(0.08, L.post, 0.08, 0.01), mat(T.woodDeep), [0, L.post / 2, 0], { name: "lantern.post" });
  put(g, G.box(0.3, 0.04, 0.05), mat(T.woodDeep), [0.11, L.post - 0.04, 0], { name: "lantern.arm" });
  put(g, G.box(0.01, 0.1, 0.01), mat(T.frame), [0.22, L.post - 0.11, 0], { name: "lantern.hook" });
  lanternHead(g, [0.22, L.post - 0.36, 0]);
  rock(g, 0.16, 0.1, 0.14, [-0.06, 0, 0.06], s.variant);
  return g;
}

function backpack(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w - 0.1, 0.46, s.d - 0.12, 0.04), mat(T.pack), [0, 0.23, -0.02], { name: "pack.body" });
  put(g, G.bev(s.w - 0.2, 0.18, 0.08, 0.02), mat(T.packDeep), [0, 0.18, (s.d - 0.12) / 2 + 0.02], { name: "pack.pocket" });
  put(g, G.bev(s.w - 0.08, 0.1, s.d * 0.4, 0.02), mat(T.bag[1]), [0, 0.51, -0.05], { name: "pack.roll" });
  return g;
}

function campTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w - 0.04;
  const d = s.d - 0.04;
  const frame = mat(T.frame, { metal: true });
  for (const x of [-1, 1]) for (const z of [-1, 1]) put(g, G.box(0.025, 0.5, 0.025), frame, [x * (w / 2 - 0.04), 0.25, z * (d / 2 - 0.04)], { name: "table.leg" });
  for (let i = 0; i < 4; i++) put(g, G.bev(w, 0.02, d / 4 - 0.006, 0.004), mat(i % 2 ? T.wood : T.woodPale), [0, 0.51, -d / 2 + (i + 0.5) * (d / 4)], { name: "table.slat" });
  lanternHead(g, [w * 0.25, 0.52 - SINK, 0], 0.12);
  put(g, G.bev(0.3, 0.012, 0.22, 0.003), mat(T.paper), [-w * 0.15, 0.526, 0.02], { name: "table.map", rot: [0, 0.2, 0] });
  put(g, G.bev(0.08, 0.1, 0.08, 0.006), mat(T.enamel), [-w * 0.3, 0.52 + 0.05 - SINK, -0.12], { name: "table.mug" });
  return g;
}

function noticeBoard(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.max(s.w, s.d) - 0.1;
  const turn = s.w >= s.d ? 0 : Math.PI / 2;
  const h = new THREE.Group();
  h.rotation.y = turn;
  g.add(h);
  for (const x of [-1, 1]) put(h, G.bev(0.08, 1.7, 0.08, 0.01), mat(T.woodDeep), [x * (w / 2 - 0.04), 0.85, 0], { name: "board.post" });
  put(h, G.bev(w - 0.1, 0.7, 0.05, 0.008), mat(T.wood), [0, 1.2, 0], { name: "board.panel" });
  put(h, G.bev(w + 0.1, 0.06, 0.24, 0.01), mat(T.woodDeep), [0, 1.62, 0], { name: "board.roof" });
  for (let i = 0; i < 3; i++) {
    put(h, G.box(0.22, 0.28, 0.006), mat(T.paper), [-w * 0.28 + i * w * 0.28, 1.2 + (i % 2) * 0.05, 0.028], { name: "board.note" });
    put(h, G.box(0.02, 0.02, 0.01), mat(T.pin), [-w * 0.28 + i * w * 0.28, 1.31 + (i % 2) * 0.05, 0.032], { name: "board.pin" });
  }
  return g;
}

// The camp's planting shifts only slightly with the season, like the station's own.
function soft(build: (s: Size) => THREE.Group): (s: Size) => THREE.Group {
  return (s) => {
    const g = build(s);
    g.traverse((o) => {
      if (o.userData.season) o.userData.soft = STATION.season;
    });
    return g;
  };
}

const RAW_DECOR: Record<string, ModelSpec> = {
  "kamp agaci:cam": { build: pineTree, front: "south", variants: 4 },
  "kamp agaci:hus": { build: birchTree, front: "south", variants: 3 },
  "kamp egrelti": { build: fern, front: "south", variants: 4 },
  "kamp kaya": { build: boulder, front: "south", variants: 4 },
  "kamp devrik kutuk": { build: fallenLog, front: "south", variants: 2 },
  "kamp calilik": { build: shrub, front: "south", variants: 3 },
  "kamp cim tutami": { build: grassTuft, front: "south", variants: 4 },
  "kamp mantar": { build: mushrooms, front: "south", variants: 3 },
  "kamp sazlik": { build: reeds, front: "south", variants: 2 },
  "kamp kutuk bank": { build: logBench, front: "south" },
  "kamp odun yigini": { build: woodpile, front: "south" },
  "kamp kutuk": { build: stump, front: "south" },
  "kamp feneri": { build: lanternPost, front: "south", variants: 2 },
  "kamp hazirlik masasi": { build: prepTable, front: "south" },
  "kamp su bidonu": { build: waterCan, front: "south" },
  "kamp golu": { build: pond, front: "south" },
  "kamp sirt cantasi": { build: backpack, front: "south" },
  "kamp kamp masasi": { build: campTable, front: "south" },
  "kamp panosu": { build: noticeBoard, front: "south" },
};

export const DECOR: Record<string, ModelSpec> = Object.fromEntries(Object.entries(RAW_DECOR).map(([k, v]) => [k, { ...v, build: soft(v.build) }]));

export const ITEMS: Record<string, ModelSpec> = {
  kamp_fire: { build: firePit, front: "south" },
  kamp_chair: { build: campChair, front: "south", variants: 4 },
  kamp_chest: { build: supplyChest, front: "south" },
  kamp_guitar_chest: { build: guitarChest, front: "south" },
  kamp_cooler: { build: cooler, front: "south" },
  kamp_grill: { build: grill, front: "south" },
  kamp_stove: { build: stoveTable, front: "south" },
  kamp_fishing: { build: rodRack, front: "south" },
  kamp_tent: { build: soft(tent), front: "south", variants: 3 },
  kamp_hammock: { build: soft(hammock), front: "south" },
};
