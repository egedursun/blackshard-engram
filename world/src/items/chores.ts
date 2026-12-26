import * as THREE from "three";
import { FACET } from "./blocky-rules";
import { C, FLUSH, G, M, block, group, mat, put } from "./kit";
import { COUNTER_H, baseCabinet, sink } from "./salon";
import type { ModelSpec, Size } from "./spec";
import { TONES } from "../scene/theme";

const T = TONES.chores;

export const CLOSET = {
  h: 2.1,
  wall: 0.03,
  base: 0.08,
  hookY: 1.86,
  rail: 0.2,
  hang: 0.04,
  broom: { x: -0.3, len: 1.3, head: 0.3, bristle: 0.09 },
  mop: { x: -0.02, len: 1.3, head: 0.22 },
  squeegee: { x: 0.3, len: 0.42, blade: 0.34, hook: 1.98, back: 0.12 },
  bucket: { x: 0.28, r: 0.12, h: 0.26, z: 0.04, y: 0.62 },
  low: { y: 1.36, x0: 0.12 },
  cloth: { x: 0.36, w: 0.16, d: 0.14, h: 0.03 },
  spray: { x: 0.2, r: 0.035, h: 0.2, z: -0.08 },
};

export const CHUTE = {
  h: 1.7,
  panelY: 0.55,
  flapY: 0.98,
  flapH: 0.32,
  flapW: 0.3,
  gap: 0.06,
};

export const BIN = { h: 0.72, lidH: 0.06, pedal: 0.1, rim: 0.02, pocket: { y: 0.58, w: 0.13, h: 0.11, d: 0.022 } };

export const SINK = { rack: { x: -0.34, w: 0.1, d: 0.28, z: 0.15, slots: 4, gap: 0.06, first: 0.25, wire: 0.14 }, sponge: { x: 0.33, z: 0.22 }, soap: { x: 0.34, z: -0.12 }, stack: { x: -0.6, z: 0.04 } };

export const BOARD = { top: 0.88, t: 0.025, nose: 0.28, facets: [0.3, 0.24, 0.06], rest: 0.18, inset: 0.03, iron: { x: 0.5, len: 0.26, w: 0.12, h: 0.13 } };

export function boardRestX(len: number): number {
  return len / 2 - BOARD.iron.len / 2 - BOARD.inset;
}

export const BASKET = { h: 0.5, rim: 0.03, shelfY: 0.44, caddy: { w: 0.13, h: 0.12, d: 0.3, t: 0.008, gap: 0.01, z: 0.04 }, spray: { z: -0.04 }, brush: { z: 0.09 } };

export function basketBody(w: number): { w: number; x: number } {
  const K = BASKET.caddy;
  const bw = w - 0.02 - K.w - K.gap;
  return { w: bw, x: -(K.w + K.gap) / 2 };
}

export function basketCaddyX(w: number): number {
  return w / 2 - BASKET.caddy.w / 2 - 0.005;
}

export function basketToolZ(d: number): number {
  void d;
  return BASKET.caddy.z;
}

const P = {
  handle: () => mat(T.broomHandle, { rough: 0.55 }),
  bristle: () => mat(T.bristle, { rough: 0.9 }),
  tip: () => mat(T.bristleTip, { rough: 0.9 }),
  mop: () => mat(T.mopHead, { rough: 0.95 }),
  strand: () => mat(T.mopStrand, { rough: 0.95 }),
  bucket: () => mat(T.bucket, { rough: 0.4 }),
  bucketDeep: () => mat(T.bucketDeep, { rough: 0.45 }),
  squeegee: () => mat(T.squeegee, { rough: 0.4 }),
  blade: () => mat(T.blade, { rough: 0.7 }),
  cloth: () => mat(T.cloth, { rough: 0.95 }),
  sponge: () => mat(T.sponge, { rough: 0.95 }),
  scrub: () => mat(T.scrub, { rough: 0.6 }),
  spray: () => mat(T.spray, { rough: 0.3 }),
  cap: () => mat(T.sprayCap, { rough: 0.35 }),
  hatch: () => mat(T.hatch, { rough: 0.3, metal: 0.4 }),
  recycle: () => M.glow(T.recycle, 0.9),
  rubbish: () => mat(T.rubbish, { rough: 0.4 }),
  binBody: () => mat(T.binBody, { rough: 0.3, metal: 0.2 }),
  binLid: () => mat(T.binLid, { rough: 0.3, metal: 0.5 }),
  bag: () => mat(T.bag, { rough: 0.55 }),
  wicker: () => mat(T.wicker, { rough: 0.85 }),
  wickerDeep: () => mat(T.wickerDeep, { rough: 0.85 }),
  cover: () => mat(T.boardCover, { rough: 0.85 }),
  pattern: () => mat(T.boardPattern, { rough: 0.85 }),
  iron: () => mat(T.iron, { rough: 0.3 }),
  plate: () => mat(T.ironPlate, { rough: 0.2, metal: 0.7 }),
  accent: () => mat(T.ironAccent, { rough: 0.35 }),
  rack: () => mat(T.rack, { rough: 0.25, metal: 0.7 }),
  soap: () => mat(T.soap, { rough: 0.25, opacity: 0.85 }),
};

export function broomModel(parent: THREE.Object3D, at: [number, number, number], name: string): THREE.Group {
  const B = CLOSET.broom;
  const g = group(parent, at, 0, name);
  put(g, G.facet(0.013, 0.013, B.len), P.handle(), [0, B.len / 2 + B.bristle, 0], { name: `${name}.handle` });
  block(g, B.head, 0.035, 0.05, P.tip(), [0, B.bristle, 0], { name: `${name}.head` });
  block(g, B.head - 0.02, B.bristle, 0.06, P.bristle(), [0, 0, 0], { name: `${name}.bristle`, r: 0.01 });
  return g;
}

export function mopModel(parent: THREE.Object3D, at: [number, number, number], name: string): THREE.Group {
  const Mo = CLOSET.mop;
  const g = group(parent, at, 0, name);
  put(g, G.facet(0.012, 0.012, Mo.len), P.handle(), [0, Mo.len / 2 + 0.06, 0], { name: `${name}.handle` });
  block(g, Mo.head, 0.02, 0.07, P.squeegee(), [0, 0.05, 0], { name: `${name}.frame` });
  block(g, Mo.head + 0.02, 0.05, 0.1, P.mop(), [0, 0, 0], { name: `${name}.pad`, r: 0.02 });
  for (let k = 0; k < 5; k++) block(g, 0.012, 0.03, 0.1, P.strand(), [-Mo.head / 2 + 0.02 + k * (Mo.head / 4.6), 0.008, 0.002], { name: `${name}.strand` });
  return g;
}

export function bucketModel(parent: THREE.Object3D, at: [number, number, number], name: string): THREE.Group {
  const Bu = CLOSET.bucket;
  const g = group(parent, at, 0, name);
  put(g, G.facet(Bu.r, Bu.r * 0.82, Bu.h, FACET.sides, true), P.bucket(), [0, Bu.h / 2, 0], { name: `${name}.body` });
  put(g, G.facetDisc(Bu.r * 0.82), P.bucketDeep(), [0, 0.004, 0], { rot: [-Math.PI / 2, 0, 0], name: `${name}.floor` });
  put(g, G.facetRing(Bu.r, 0.016, 0.016), P.bucketDeep(), [0, Bu.h, 0], { rot: [Math.PI / 2, 0, 0], name: `${name}.rim` });
  put(g, G.facetRing(Bu.r * 0.95, 0.01, 0.01, FACET.sides, 0.5), M.steel(), [0, Bu.h, 0], { name: `${name}.handle` });
  put(g, G.facetDisc(Bu.r * 0.9), mat(C.water, { rough: 0.05, opacity: 0.65 }), [0, Bu.h * 0.62, 0], { rot: [-Math.PI / 2, 0, 0], name: `${name}.water` });
  return g;
}

export function squeegeeModel(parent: THREE.Object3D, at: [number, number, number], name: string): THREE.Group {
  const S = CLOSET.squeegee;
  const g = group(parent, at, 0, name);
  put(g, G.facet(0.014, 0.014, S.len), P.squeegee(), [0, S.len / 2 + 0.03, 0], { name: `${name}.handle` });
  block(g, S.blade, 0.03, 0.03, P.squeegee(), [0, 0.01, 0], { name: `${name}.head` });
  block(g, S.blade + 0.01, 0.014, 0.008, P.blade(), [0, 0, 0.012], { name: `${name}.blade`, sharp: true });
  return g;
}

export function sprayModel(parent: THREE.Object3D, at: [number, number, number], name: string): THREE.Group {
  const S = CLOSET.spray;
  const g = group(parent, at, 0, name);
  put(g, G.facet(S.r, S.r * 1.05, S.h * 0.7), P.spray(), [0, S.h * 0.35, 0], { name: `${name}.body` });
  put(g, G.facet(S.r * 0.5, S.r * 0.7, S.h * 0.12), P.cap(), [0, S.h * 0.76, 0], { name: `${name}.neck` });
  block(g, 0.03, 0.06, 0.07, P.cap(), [0, S.h * 0.8, 0.01], { name: `${name}.trigger` });
  return g;
}

export function ironModel(parent: THREE.Object3D): THREE.Object3D {
  const I = BOARD.iron;
  block(parent, I.len, 0.012, I.w, P.plate(), [0, 0, 0], { name: "board.iron.plate", sharp: true });
  block(parent, I.len * 0.92, I.h * 0.4, I.w * 0.92, P.iron(), [0.01, 0.012, 0], { name: "board.iron.body", r: 0.02 });
  block(parent, I.len * 0.55, 0.025, 0.028, P.accent(), [0.02, I.h * 0.85, 0], { name: "board.iron.handle", r: 0.01 });
  for (const sx of [-1, 1]) block(parent, 0.02, I.h * 0.45, 0.024, P.accent(), [sx * I.len * 0.25 + 0.02, I.h * 0.4, 0], { name: "board.iron.post", r: 0.008 });
  return parent;
}

export const SCRUB = { w: 0.06, h: 0.03, len: 0.13, bristle: 0.018 };

export function brushModel(parent: THREE.Object3D, at: [number, number, number], name: string): THREE.Group {
  const g = group(parent, at, 0, name);
  block(g, SCRUB.w * 0.83, SCRUB.bristle, SCRUB.len * 0.85, mat(TONES.chores.bristle, { rough: 0.9 }), [0, 0, 0], { name: `${name}.bristle`, sharp: true });
  block(g, SCRUB.w, SCRUB.h, SCRUB.len, P.scrub(), [0, SCRUB.bristle, 0], { name: `${name}.back`, r: 0.01 });
  block(g, SCRUB.w * 0.5, 0.02, SCRUB.len * 0.6, P.scrub(), [0, SCRUB.bristle + SCRUB.h, 0], { name: `${name}.knob`, r: 0.008 });
  return g;
}

function closet(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = CLOSET;
  const shell = M.shell();
  const inner = M.panel();
  const back = -s.d / 2 + L.wall / 2;
  block(g, s.w - 2 * L.wall, L.base, s.d - 0.02, M.dark(), [0, 0, -0.01], { name: "closet.plinth" });
  block(g, s.w - 2 * L.wall, L.h - L.base - 2 * L.wall, L.wall, inner, [0, L.base, back], { name: "closet.back", sharp: true });
  for (const sx of [-1, 1]) block(g, L.wall, L.h, s.d, shell, [sx * (s.w / 2 - L.wall / 2), 0, 0], { name: "closet.side" });
  block(g, s.w, L.wall * 2, s.d, shell, [0, L.h - L.wall * 2, 0], { name: "closet.top" });
  block(g, s.w - 2 * L.wall, 0.02, s.d - L.wall, inner, [0, L.base, L.wall / 2], { name: "closet.floor", sharp: true });
  block(g, s.w - 2 * L.wall - 0.04, 0.012, 0.01, M.glow(C.glowSoft, 0.9), [0, L.h - L.wall * 2 - 0.03, s.d / 2 - 0.03], { name: "glow.closet" });
  const rail = back + L.rail;
  block(g, s.w - 2 * L.wall, 0.02, 0.02, M.chrome(), [0, L.hookY, rail], { name: "closet.rail", sharp: true });
  for (const sx of [-1, 1]) block(g, 0.02, 0.02, L.rail - L.wall / 2, M.chrome(), [sx * (s.w / 2 - L.wall - 0.01), L.hookY, back + L.wall / 4 + L.rail / 2], { name: "closet.rail", sharp: true });
  for (const [x, y, z] of [
    [L.broom.x, L.hookY, rail + 0.03],
    [L.mop.x, L.hookY, rail + 0.03],
    [L.squeegee.x, L.squeegee.hook, back + 0.03],
  ])
    put(g, G.facet(0.008, 0.008, 0.06), M.chrome(), [x, y - 0.02, z], { rot: [Math.PI / 2, 0, 0], name: "closet.hook" });
  const lowW = s.w / 2 - L.wall - L.low.x0;
  block(g, lowW, 0.02, s.d - L.wall - 0.04, shell, [L.low.x0 + lowW / 2, L.low.y, L.wall / 2 - 0.02], { name: "closet.shelf" });
  const hang = rail + L.hang;
  broomModel(g, [L.broom.x, L.hookY - L.broom.len - L.broom.bristle + 0.02, hang], "closet.broom");
  mopModel(g, [L.mop.x, L.hookY - L.mop.len - 0.04, hang], "closet.mop");
  squeegeeModel(g, [L.squeegee.x, L.squeegee.hook - L.squeegee.len - 0.02, back + L.squeegee.back], "closet.squeegee");
  block(g, lowW, 0.02, s.d - L.wall - 0.04, shell, [L.low.x0 + lowW / 2, L.bucket.y - 0.02, L.wall / 2 - 0.02], { name: "closet.shelf" });
  bucketModel(g, [L.bucket.x, L.bucket.y, L.bucket.z], "closet.bucket");
  block(g, L.cloth.w, L.cloth.h, L.cloth.d, P.cloth(), [L.cloth.x, L.low.y + 0.02, 0.0], { name: "closet.cloth", r: 0.01 });
  sprayModel(g, [L.spray.x, L.low.y + 0.02, L.spray.z], "closet.spray");
  return g;
}

function chute(s: Size): THREE.Group {
  const g = new THREE.Group();
  const H = CHUTE;
  const steel = P.hatch();
  block(g, s.w, H.h, s.d, M.shell(), [0, 0, 0], { name: "chute.body" });
  block(g, s.w - 0.06, H.h - H.panelY - 0.1, 0.012, M.panel(), [0, H.panelY, s.d / 2], { name: "chute.panel", sharp: true });
  for (const [k, sx] of [-1, 1].entries()) {
    const x = sx * (H.flapW / 2 + H.gap / 2);
    block(g, H.flapW + 0.04, H.flapH + 0.04, 0.012, M.dark(), [x, H.flapY - 0.02, s.d / 2 + 0.006], { name: "chute.frame", sharp: true });
    const flap = group(g, [x, H.flapY, s.d / 2 + 0.014], 0, k === 0 ? "chute.flap.recycle" : "chute.flap.rubbish");
    block(flap, H.flapW, H.flapH, 0.016, steel, [0, 0, 0], { name: "chute.flap" });
    block(flap, H.flapW * 0.6, 0.03, 0.03, M.chrome(), [0, H.flapH - 0.06, 0.02], { name: "chute.pull", r: 0.01 });
    block(g, H.flapW, 0.02, 0.01, k === 0 ? P.recycle() : P.rubbish(), [x, H.flapY + H.flapH + 0.05, s.d / 2 + 0.008], { name: k === 0 ? "glow.chute" : "chute.band", sharp: true });
  }
  block(g, s.w - 0.04, 0.012, 0.01, M.glow(C.glowSoft, 0.9), [0, H.h - 0.06, s.d / 2 + 0.004], { name: "glow.chute.top", sharp: true });
  return g;
}

function bin(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = BIN;
  const r = Math.min(s.w, s.d) / 2 - 0.02;
  put(g, G.facet(r, r * 0.92, B.h - B.lidH), P.binBody(), [0, (B.h - B.lidH) / 2, 0], { name: "bin.body" });
  put(g, G.facetRing(r - 0.005, B.rim, B.rim), P.bag(), [0, B.h - B.lidH, 0], { rot: [Math.PI / 2, 0, 0], name: "bin.bag" });
  const lid = group(g, [0, B.h - B.lidH, -r], 0, "bin.lid");
  put(lid, G.facet(r + 0.008, r + 0.008, B.lidH * 0.6), P.binLid(), [0, B.lidH * 0.3, r], { name: "bin.lid.top" });
  block(lid, r * 1.4, B.lidH * 0.35, r * 1.4, P.binLid(), [0, B.lidH * 0.6, r], { name: "bin.lid.cap" });
  block(g, 0.12, 0.02, B.pedal, M.dark(), [0, 0.02, r * 0.92 + B.pedal / 2 - 0.02], { name: "bin.pedal", r: 0.008 });
  const Pk = B.pocket;
  const front = r * (1 - (0.08 * Pk.y) / (B.h - B.lidH));
  block(g, Pk.w, Pk.h, Pk.d, P.binLid(), [0, Pk.y - Pk.h / 2, front + Pk.d / 2 - 0.004], { name: "bin.pocket", r: 0.006 });
  block(g, Pk.w - 0.03, 0.02, 0.012, mat(TONES.chores.bagFresh, { rough: 0.6 }), [0, Pk.y - 0.012, front + Pk.d / 2 + 0.002], { name: "bin.spare", sharp: true });
  return g;
}

function kitchenSink(s: Size): THREE.Group {
  const g = new THREE.Group();
  baseCabinet(g, s.w, s.d);
  sink(g, 0, s.d);
  const top = COUNTER_H + 0.006;
  const R = SINK.rack;
  block(g, R.w, 0.01, R.d, P.rack(), [R.x, top, R.z], { name: "sink.rack.tray", r: 0.01 });
  for (let k = 0; k <= R.slots; k++)
    for (const sx of [-1, 1]) put(g, G.facet(0.003, 0.003, R.wire, 6), P.rack(), [R.x + sx * (R.w / 2 - 0.01), top + R.wire / 2, R.first + R.gap / 2 - k * R.gap], { name: "sink.rack.wire" });
  for (let k = 0; k < R.slots; k++) {
    const dish = group(g, [R.x, top + 0.012, R.first - (R.slots - 1 - k) * R.gap], 0, `sink.rack.dish${k}`);
    put(dish, G.facet(0.11, 0.09, 0.012), mat(TONES.chores.plate, { rough: 0.3 }), [0, 0.11, 0], { rot: [0, 0, Math.PI / 2], name: "sink.rack.plate" });
    dish.visible = false;
  }
  block(g, 0.09, 0.035, 0.06, P.sponge(), [SINK.sponge.x, top, SINK.sponge.z], { name: "sink.sponge", r: 0.01 });
  put(g, G.facet(0.028, 0.03, 0.13), P.soap(), [SINK.soap.x, top + 0.065, SINK.soap.z], { name: "sink.soap" });
  return g;
}

function ironingBoard(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = BOARD;
  const len = s.w;
  const w = s.d - 0.04;
  const tip = -len / 2;
  const outline: [number, number][] = [
    [len / 2, -w / 2],
    [tip + B.nose, -w / 2],
    [tip + B.nose * B.facets[0], -w * B.facets[1]],
    [tip, -w * B.facets[2]],
    [tip, w * B.facets[2]],
    [tip + B.nose * B.facets[0], w * B.facets[1]],
    [tip + B.nose, w / 2],
    [len / 2, w / 2],
  ];
  put(g, G.facetPrism(`board:${len.toFixed(2)}:${w.toFixed(2)}`, outline, B.t), P.cover(), [0, B.top - B.t / 2, 0], { rot: [Math.PI / 2, 0, 0], name: "board.top" });
  for (let k = 0; k < 4; k++) block(g, 0.04, 0.002, w * 0.7, P.pattern(), [len / 2 - 0.2 - k * 0.22, B.top, 0], { name: "board.pattern", sharp: true });
  const restX = boardRestX(len);
  block(g, B.rest, 0.012, w * 0.8, M.steel(), [restX, B.top - 0.012 + FLUSH, 0], { name: "board.rest" });
  const legH = B.top - B.t;
  const spread = len * 0.28;
  for (const sx of [-1, 1]) {
    const lean = Math.atan2(spread * 2, legH);
    for (const sz of [-1, 1]) put(g, G.facet(0.011, 0.011, Math.hypot(legH, spread * 2)), M.steel(), [0, legH / 2, sz * (w / 2 - 0.1)], { rot: [0, 0, sx * lean], name: "board.leg" });
    block(g, 0.05, 0.02, w - 0.06, M.dark(), [sx * spread, 0, 0], { name: "board.foot", r: 0.008 });
  }
  const ironG = group(g, [restX, B.top + FLUSH, 0], 0, "board.iron");
  ironModel(ironG);
  return g;
}

function laundryBasket(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = BASKET;
  const body = basketBody(s.w);
  const w = body.w;
  const x0 = body.x;
  const d = Math.min(s.d - 0.02, 0.42);
  const z = -s.d / 2 + d / 2 + 0.01;
  block(g, w, 0.03, d, P.wickerDeep(), [x0, 0, z], { name: "basket.floor", r: 0.01 });
  const slats = 6;
  for (let k = 0; k <= slats; k++) {
    const y = 0.04 + (k * (B.h - 0.06)) / slats;
    const m = k % 2 === 0 ? P.wicker() : P.wickerDeep();
    block(g, w, (B.h - 0.06) / slats - 0.006, 0.014, m, [x0, y, z + d / 2 - 0.007], { name: "basket.side", r: 0.004 });
    block(g, w, (B.h - 0.06) / slats - 0.006, 0.014, m, [x0, y, z - d / 2 + 0.007], { name: "basket.side", r: 0.004 });
    for (const sx of [-1, 1]) block(g, 0.014, (B.h - 0.06) / slats - 0.006, d, m, [x0 + sx * (w / 2 - 0.007), y, z], { name: "basket.side", r: 0.004 });
  }
  block(g, w + 0.02, B.rim, d + 0.02, P.wickerDeep(), [x0, B.h - B.rim, z], { name: "basket.rim", r: 0.01 });
  const K = B.caddy;
  const cx = basketCaddyX(s.w);
  const floor = B.shelfY;
  block(g, K.w, floor - K.t, K.d, M.shell(), [cx, 0, K.z], { name: "basket.stand" });
  block(g, K.w, K.t, K.d, M.steel(), [cx, floor - K.t, K.z], { name: "basket.shelf", sharp: true });
  for (const sz of [-1, 1]) block(g, K.w, K.h, K.t, M.steel(), [cx, floor - K.t, K.z + sz * (K.d / 2 - K.t / 2)], { name: "basket.caddy", r: 0.003 });
  for (const sx of [-1, 1]) block(g, K.t, K.h, K.d, M.steel(), [cx + sx * (K.w / 2 - K.t / 2), floor - K.t, K.z], { name: "basket.caddy", r: 0.003 });
  sprayModel(g, [cx, floor, K.z + B.spray.z], "basket.spray");
  brushModel(g, [cx, floor, K.z + B.brush.z], "basket.brush");
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  cleaning_closet: { build: closet },
  trash_chute: { build: chute },
  trash_bin: { build: bin },
  kitchen_sink: { build: kitchenSink },
  ironing_board: { build: ironingBoard },
  laundry_basket: { build: laundryBasket },
};

export const DECOR: Record<string, ModelSpec> = {};
