import * as THREE from "three";
import { G, M, mat, put } from "../kit";
import type { Size } from "../spec";
import { CABIN, CHAIR, CHANGING, LOUNGER, POOL, SAUNA, SPA_TONES as T, STEAM, TABLE, TUB } from "./dims";

export const P = {
  travertine: () => mat(T.travertine, { rough: 0.62 }),
  travertineDeep: () => mat(T.travertineDeep, { rough: 0.66 }),
  slate: () => mat(T.slate, { rough: 0.7 }),
  slateDeep: () => mat(T.slateDeep, { rough: 0.72 }),
  mosaic: () => mat(T.mosaic, { rough: 0.32 }),
  mosaicDeep: () => mat(T.mosaicDeep, { rough: 0.34 }),
  mosaicLight: () => mat(T.mosaicLight, { rough: 0.3 }),
  lane: () => mat(T.lane, { rough: 0.35 }),
  cedar: () => mat(T.cedar, { rough: 0.62 }),
  cedarDeep: () => mat(T.cedarDeep, { rough: 0.66 }),
  cedarLight: () => mat(T.cedarLight, { rough: 0.6 }),
  stone: () => mat(T.stone, { rough: 0.85 }),
  stoneWarm: () => mat(T.stoneWarm, { rough: 0.85 }),
  ember: () => mat(T.ember, { rough: 0.4, glow: 1.2 }),
  amber: () => mat(T.amber, { rough: 0.4, glow: 1.2 }),
  teal: () => mat(T.teal, { rough: 0.4, glow: 1.2 }),
  bronzeGlass: () => M.glass(),
  steamGlass: () => M.glass(),
  sheet: () => mat(T.water, { rough: 0.1 }),
  frame: () => mat(T.frame, { rough: 0.35, metal: 0.55 }),
  brass: () => mat(T.brass, { rough: 0.3, metal: 0.75 }),
  steel: () => mat(T.steel, { rough: 0.28, metal: 0.7 }),
  tileWhite: () => mat(T.tileWhite, { rough: 0.3 }),
  tileSea: () => mat(T.tileSea, { rough: 0.3 }),
  towel: (c: string = T.towel) => mat(c, { rough: 0.95 }),
  cushion: () => mat(T.cushion, { rough: 0.9 }),
  cushionDeep: () => mat(T.cushionDeep, { rough: 0.9 }),
  leather: () => mat(T.leather, { rough: 0.6 }),
  leatherDeep: () => mat(T.leatherDeep, { rough: 0.65 }),
  shell: () => mat(T.shell, { rough: 0.45, metal: 0.15 }),
  pad: () => mat(T.pad, { rough: 0.8 }),
  roller: () => mat(T.roller, { rough: 0.4, glow: 1.2 }),
  star: () => mat(T.star, { rough: 0.4, glow: 1.2 }),
  pebble: () => mat(T.pebble, { rough: 0.8 }),
  leaf: () => mat(T.leaf, { rough: 0.75 }),
  bamboo: () => mat(T.bamboo, { rough: 0.6 }),
  bambooDeep: () => mat(T.bambooDeep, { rough: 0.65 }),
};

// A box between two corners, built like the kit's blocks: bevelled with a real chamfer (G.edged) unless it is a light
// (glow.*) or a pane of glass, which stay sharp; `bevel` true forces the kit's own bevel, false a sharp box.
export function slab(parent: THREE.Object3D, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: THREE.Material, name: string, bevel?: boolean): THREE.Mesh {
  const w = x1 - x0;
  const h = y1 - y0;
  const d = z1 - z0;
  const sharp = bevel === false || (bevel === undefined && (name.startsWith("glow.") || /(^|\.)glass(\.|$)/.test(name)));
  const geo = sharp ? G.box(w, h, d) : bevel ? G.bev(w, h, d) : G.edged(w, h, d);
  return put(parent, geo, m, [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], { name });
}

function hole(s: Size): { hx: number; hz: number } {
  return { hx: s.w / 2 - POOL.inset, hz: s.d / 2 - POOL.inset };
}

export function treadTop(k: number): number {
  return -POOL.steps.rise * (k + 1);
}

export function poolModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "swimming_pool";
  const { hx, hz } = hole(s);
  const bx = s.w / 2;
  const bz = s.d / 2;
  const top = POOL.coping;
  const lip = -POOL.lip;
  const stone = P.travertine();
  slab(g, -bx, lip, -bz, bx, top, -hz, stone, "pool.coping", true);
  slab(g, -bx, lip, hz, bx, top, bz, stone, "pool.coping", true);
  slab(g, -bx, lip, -hz, -hx, top, hz, stone, "pool.coping", true);
  slab(g, hx, lip, -hz, bx, top, hz, stone, "pool.coping", true);
  const seam = P.travertineDeep();
  for (let x = -bx + 0.6; x < bx - 0.05; x += 0.6) {
    slab(g, x - 0.006, top, -bz + 0.01, x + 0.006, top + 0.002, -hz - 0.01, seam, "pool.coping.seam");
    slab(g, x - 0.006, top, hz + 0.01, x + 0.006, top + 0.002, bz - 0.01, seam, "pool.coping.seam");
  }
  const edge = P.slate();
  slab(g, -hx - 0.04, top - 0.004, -hz - 0.04, hx + 0.04, top + 0.003, -hz, edge, "pool.coping.edge");
  slab(g, -hx - 0.04, top - 0.004, hz, hx + 0.04, top + 0.003, hz + 0.04, edge, "pool.coping.edge");
  slab(g, -hx - 0.04, top - 0.004, -hz, -hx, top + 0.003, hz, edge, "pool.coping.edge");
  slab(g, hx, top - 0.004, -hz, hx + 0.04, top + 0.003, hz, edge, "pool.coping.edge");
  const grate = P.slateDeep();
  for (let x = -hx + 0.1; x < POOL.steps.x[0] - 0.2; x += 0.09) slab(g, x, top + 0.001, -hz - 0.24, x + 0.05, top + 0.004, -hz - 0.08, grate, "pool.grate");
  const w = POOL.wall;
  const tile = P.mosaic();
  const floor = POOL.floor;
  slab(g, -hx, floor - w, -hz - w, hx, lip, -hz, tile, "pool.wall");
  slab(g, -hx, floor - w, hz, hx, lip, hz + w, tile, "pool.wall");
  slab(g, -hx - w, floor - w, -hz - w, -hx, lip, hz + w, tile, "pool.wall");
  slab(g, hx, floor - w, -hz - w, hx + w, lip, hz + w, tile, "pool.wall");
  slab(g, -hx, floor - w, -hz, hx, floor, hz, P.mosaicLight(), "pool.floor");
  const band = P.mosaicDeep();
  const bt = POOL.tile * 0.5;
  for (let x = -hx; x < hx - 1e-6; x += bt) {
    const dark = Math.round((x + hx) / bt) % 2 === 0;
    slab(g, x + 0.004, lip - bt, -hz - 0.004, Math.min(hx, x + bt) - 0.004, lip - 0.004, -hz + 0.002, dark ? band : tile, "pool.waterline");
  }
  for (let z = -hz; z < hz - 1e-6; z += bt) {
    const dark = Math.round((z + hz) / bt) % 2 === 0;
    slab(g, -hx - 0.002, lip - bt, z + 0.004, -hx + 0.004, lip - 0.004, Math.min(hz, z + bt) - 0.004, dark ? band : tile, "pool.waterline");
  }
  const lane = P.lane();
  const lz = POOL.lane.z;
  slab(g, -hx + 0.9, floor, lz - POOL.lane.w / 2, hx - 0.9, floor + 0.004, lz + POOL.lane.w / 2, lane, "pool.lane");
  for (const x of [-hx + 0.9, hx - 0.9]) slab(g, x - 0.04, floor, lz - 0.45, x + 0.04, floor + 0.004, lz + 0.45, lane, "pool.lane.end");
  slab(g, -hx + 0.004, -0.9, lz - POOL.lane.w / 2, -hx + 0.01, -0.45, lz + POOL.lane.w / 2, lane, "pool.lane.target");
  const [sx0, sx1] = POOL.steps.x;
  for (let k = 0; k < POOL.steps.n; k++) {
    const z0 = -hz + POOL.steps.run * k;
    const y = treadTop(k);
    slab(g, sx0, floor, z0, sx1, y, z0 + POOL.steps.run, P.travertine(), "pool.step", true);
    slab(g, sx0 + 0.02, y, z0 + POOL.steps.run - 0.05, sx1 - 0.02, y + 0.004, z0 + POOL.steps.run - 0.01, edge, "pool.step.nosing");
  }
  const rail = P.steel();
  const R = POOL.rail;
  const tread = treadTop(Math.floor(R.over / POOL.steps.run));
  for (const x of [sx0 + R.inset, sx1 - R.inset]) {
    const zd = -hz - R.back;
    const zw = -hz + R.over;
    slab(g, x - R.t / 2, top + 0.012, zd - R.t / 2, x + R.t / 2, top + R.h, zd + R.t / 2, rail, "pool.rail");
    slab(g, x - R.t / 2, top + R.h - R.t - 0.003, zd + R.t / 2, x + R.t / 2, top + R.h - 0.003, zw - R.t / 2, rail, "pool.rail");
    slab(g, x - R.t / 2, tread + 0.012, zw - R.t / 2, x + R.t / 2, top + R.h, zw + R.t / 2, rail, "pool.rail");
    slab(g, x - R.foot / 2, top, zd - R.foot / 2, x + R.foot / 2, top + 0.012, zd + R.foot / 2, P.slate(), "pool.rail.foot");
    slab(g, x - R.foot / 2, tread, zw - R.foot / 2, x + R.foot / 2, tread + 0.012, zw + R.foot / 2, P.slate(), "pool.rail.foot");
  }
  const led = P.teal();
  const L = POOL.leds;
  for (let x = -hx + 0.8; x < sx0 - 0.4; x += L.every) slab(g, x - L.w / 2, L.y - L.h / 2, -hz - 0.004, x + L.w / 2, L.y + L.h / 2, -hz + 0.006, led, "glow.pool.led");
  for (const z of [-hz / 2, hz / 2]) slab(g, -hx - 0.004, L.y - L.h / 2, z - L.w / 2, -hx + 0.006, L.y + L.h / 2, z + L.w / 2, led, "glow.pool.led");
  return g;
}

export function tubModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "jacuzzi";
  void s;
  const [x0, x1] = TUB.shell.x;
  const [z0, z1] = TUB.shell.z;
  const c = TUB.coping;
  const rim = TUB.rim;
  const clad = P.slate();
  slab(g, x0, 0, z0, x1, rim, z0 + c, clad, "tub.wall");
  slab(g, x0, 0, z1 - c, x1, rim, z1, clad, "tub.wall");
  slab(g, x0, 0, z0 + c, x0 + c, rim, z1 - c, clad, "tub.wall");
  slab(g, x1 - c, 0, z0 + c, x1, rim, z1 - c, clad, "tub.wall");
  const cap = P.travertine();
  const o = 0.025;
  slab(g, x0 - o, rim, z0 - o, x1 + o, rim + 0.045, z0 + c, cap, "tub.coping", true);
  slab(g, x0 - o, rim, z1 - c, x1 + o, rim + 0.045, z1 + o, cap, "tub.coping", true);
  slab(g, x0 - o, rim, z0 + c, x0 + c, rim + 0.045, z1 - c, cap, "tub.coping", true);
  slab(g, x1 - c, rim, z0 + c, x1 + o, rim + 0.045, z1 - c, cap, "tub.coping", true);
  const slat = P.slateDeep();
  for (let x = x0 + 0.12; x < x1 - 0.06; x += 0.16) slab(g, x - 0.025, 0.04, z1 + 0.0, x + 0.025, rim - 0.04, z1 + 0.012, slat, "tub.slat");
  for (let z = z0 + 0.12; z < z1 - 0.06; z += 0.16) slab(g, x1, 0.04, z - 0.025, x1 + 0.012, rim - 0.04, z + 0.025, slat, "tub.slat");
  const ix0 = x0 + c;
  const ix1 = x1 - c;
  const iz0 = z0 + c;
  const iz1 = z1 - c;
  const lining = P.mosaic();
  const t = 0.02;
  slab(g, ix0, TUB.base, iz0, ix1, rim - 0.01, iz0 + t, lining, "tub.lining");
  slab(g, ix0, TUB.base, iz1 - t, ix1, rim - 0.01, iz1, lining, "tub.lining");
  slab(g, ix0, TUB.base, iz0, ix0 + t, rim - 0.01, iz1, lining, "tub.lining");
  slab(g, ix1 - t, TUB.base, iz0, ix1, rim - 0.01, iz1, lining, "tub.lining");
  slab(g, ix0, 0, iz0, ix1, TUB.base, iz1, P.mosaicLight(), "tub.floor");
  const d = TUB.ledge.d;
  const lh = TUB.ledge.h;
  slab(g, ix0 + t, TUB.base, iz0 + t, ix1 - t, lh, iz0 + t + d, P.mosaicDeep(), "tub.ledge");
  slab(g, ix0 + t, TUB.base, iz0 + t + d, ix0 + t + d, lh, iz1 - t, P.mosaicDeep(), "tub.ledge");
  const jet = P.steel();
  const jets: [number, number, number][] = [];
  for (const x of [-0.45, 0.05, 0.55]) jets.push([x, 0.38, iz0 + t + 0.004]);
  for (const z of [-0.05, 0.5]) jets.push([ix0 + t + 0.004, 0.38, z]);
  for (const x of [-0.2, 0.5]) jets.push([x, 0.3, iz1 - t - 0.004]);
  jets.push([ix1 - t - 0.004, 0.3, 0.55]);
  for (const [x, y, z] of jets) put(g, G.box(0.06, 0.06, 0.06), jet, [x, y, z], { name: "tub.jet" });
  const led = P.teal();
  slab(g, ix0 + 0.15, 0.4, iz1 - t - 0.008, ix1 - 0.15, 0.43, iz1 - t, led, "glow.tub.led");
  slab(g, ix1 - t - 0.008, 0.4, iz0 + 0.5, ix1 - t, 0.43, iz1 - 0.15, led, "glow.tub.led");
  const [sx0, sx1] = TUB.step.x;
  const [sz0, sz1] = TUB.step.z;
  slab(g, sx0, 0, sz0, sx1, TUB.step.h, sz1, P.travertine(), "tub.step", true);
  slab(g, sx0 + 0.04, TUB.step.h - 0.05, sz0 - 0.004, sx1 - 0.04, TUB.step.h - 0.035, sz0, P.amber(), "glow.tub.step");
  return g;
}

function cabinShell(g: THREE.Group, s: Size, back: THREE.Material, glass: THREE.Material, prefix: string, doorX: number = CABIN.door.x): void {
  const bx = s.w / 2;
  const bz = s.d / 2;
  const w = CABIN.wall;
  const h = CABIN.h;
  slab(g, -bx, 0, -bz, bx, h, -bz + w, back, `${prefix}.back`);
  slab(g, -bx, 0, -bz + w, -bx + w, h, bz, back, `${prefix}.back`);
  const fr = P.frame();
  const f = CABIN.frame;
  slab(g, -bx + w, h - 0.08, bz - f, bx - f, h, bz, fr, `${prefix}.top`);
  put(g, G.box(f, h, f), fr, [bx - f / 2, h / 2, bz - f / 2], { name: `${prefix}.post` });
  slab(g, -bx + w, 0, bz - f, bx - f, 0.06, bz, fr, `${prefix}.sill`);
  slab(g, bx - f, 0, -bz + w, bx, 0.06, bz - f, fr, `${prefix}.sill`);
  const dx0 = doorX - CABIN.door.w / 2;
  const dx1 = doorX + CABIN.door.w / 2;
  const gt = 0.012;
  slab(g, -bx + w, 0.06, bz - f / 2 - gt / 2, dx0 - 0.05, h - 0.08, bz - f / 2 + gt / 2, glass, `${prefix}.glass`);
  slab(g, dx1 + 0.05, 0.06, bz - f / 2 - gt / 2, bx - f, h - 0.08, bz - f / 2 + gt / 2, glass, `${prefix}.glass`);
  slab(g, dx0, CABIN.door.h + 0.02, bz - f / 2 - gt / 2, dx1, h - 0.08, bz - f / 2 + gt / 2, glass, `${prefix}.glass`);
  slab(g, bx - f / 2 - gt / 2, 0.06, -bz + w, bx - f / 2 + gt / 2, h - 0.08, bz - f, glass, `${prefix}.glass`);
  for (const x of [dx0 - 0.03, dx1 + 0.03]) put(g, G.box(0.04, h - 0.08, f), fr, [x, (h - 0.08) / 2, bz - f / 2], { name: `${prefix}.jamb` });
  slab(g, dx0 - 0.03, CABIN.door.h, bz - f, dx1 + 0.03, CABIN.door.h + 0.03, bz, fr, `${prefix}.lintel`);
  const door = new THREE.Group();
  door.name = `${prefix}.door`;
  door.position.set(dx0, 0, bz - f / 2);
  g.add(door);
  slab(door, 0.01, 0.07, -gt / 2, CABIN.door.w - 0.01, CABIN.door.h - 0.01, gt / 2, glass, `${prefix}.door.glass`);
  slab(door, 0.0, 0.06, -0.016, 0.03, CABIN.door.h, 0.016, fr, `${prefix}.door.hinge`);
  // The changing cabin's door is a framed leaf: the cabin's dark frame runs round its free edge, top and foot, so the
  // swing reads from any side. Clear glass with only the hinge bar (hidden behind the jamb) showed no change when it
  // opened or shut; the handle was the only thing that moved.
  if (prefix === "changing") {
    const e = 0.045;
    const dw = CABIN.door.w;
    slab(door, dw - e, 0.064, -0.016, dw, CABIN.door.h - 0.004, 0.016, fr, `${prefix}.door.frame`);
    slab(door, 0.025, CABIN.door.h - 0.05, -0.014, dw - e + 0.005, CABIN.door.h - 0.008, 0.014, fr, `${prefix}.door.frame`);
    slab(door, 0.025, 0.068, -0.014, dw - e + 0.005, 0.12, 0.014, fr, `${prefix}.door.frame`);
  }
  const grip = prefix === "sauna" ? P.cedarDeep() : P.steel();
  const fix = prefix === "sauna" ? P.brass() : P.steel();
  for (const sgn of [-1, 1]) {
    slab(door, CABIN.door.w - 0.11, 0.82, sgn > 0 ? gt / 2 + 0.03 : -gt / 2 - 0.058, CABIN.door.w - 0.075, 1.28, sgn > 0 ? gt / 2 + 0.058 : -gt / 2 - 0.03, grip, `${prefix}.door.handle`);
    for (const y of [0.86, 1.22]) slab(door, CABIN.door.w - 0.1, y, sgn > 0 ? gt / 2 : -gt / 2 - 0.03, CABIN.door.w - 0.085, y + 0.02, sgn > 0 ? gt / 2 + 0.03 : -gt / 2, fix, `${prefix}.door.handle`);
  }
}

export function saunaModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "sauna";
  cabinShell(g, s, P.cedar(), P.bronzeGlass(), "sauna");
  const bx = s.w / 2;
  const bz = s.d / 2;
  const w = CABIN.wall;
  const tones = [P.cedar(), P.cedarLight(), P.cedarDeep(), P.cedarLight(), P.cedar()];
  const tone = (k: number) => tones[(k * 7 + (k >> 1)) % tones.length];
  const B0 = SAUNA.board;
  let n = 0;
  for (let x = -bx + w + 0.004; x < bx - CABIN.frame - B0.w / 2; x += B0.w) slab(g, x, B0.foot, -bz + w, Math.min(x + B0.w - B0.gap, bx - CABIN.frame - 0.004), CABIN.h - B0.top, -bz + w + B0.d, tone(n++), "sauna.board");
  for (let z = -bz + w + B0.d + 0.004; z < bz - CABIN.frame - B0.w / 2; z += B0.w) slab(g, -bx + w, B0.foot, z, -bx + w + B0.d, CABIN.h - B0.top, Math.min(z + B0.w - B0.gap, bz - CABIN.frame - 0.012), tone(n++), "sauna.board");
  slab(g, -bx + w, CABIN.h - B0.top, -bz + w, bx - CABIN.frame - 0.004, CABIN.h - 0.012, -bz + w + B0.d + 0.02, P.cedarDeep(), "sauna.cornice");
  slab(g, -bx + w, CABIN.h - B0.top, -bz + w + B0.d + 0.02, -bx + w + B0.d + 0.02, CABIN.h - 0.012, bz - CABIN.frame - 0.012, P.cedarDeep(), "sauna.cornice");
  const board = P.cedarLight();
  for (let x = -bx + w + 0.05; x < bx - CABIN.frame - 0.09; x += 0.11) slab(g, x, 0.002, -bz + w + 0.02, x + 0.08, 0.025, bz - CABIN.frame - 0.005, P.cedarDeep(), "sauna.floor");
  const face = -bz + w + B0.d;
  const side = -bx + w + B0.d;
  const tier = (t: typeof SAUNA.upper, name: string) => {
    const [x0, x1] = t.x;
    const xs = Math.max(x0, side);
    const [z0, z1] = t.z;
    const n = 4;
    const sw = (z1 - z0) / n;
    for (let k = 0; k < n; k++) slab(g, xs, t.top - 0.04, z0 + k * sw + 0.008, x1, t.top, z0 + (k + 1) * sw - 0.008, k % 2 ? board : tone(k + 3), `${name}.slat`);
    slab(g, xs, t.top - 0.12, z1 - 0.03, x1, t.top - 0.04, z1, P.cedar(), `${name}.skirt`);
    for (const x of [x0 + 0.06, (x0 + x1) / 2, x1 - 0.06]) slab(g, x - 0.03, 0.02, z0 + 0.04, x + 0.03, t.top - 0.04, z1 - 0.04, P.cedarDeep(), `${name}.post`);
    const base = t === SAUNA.upper ? SAUNA.lower.top : 0.026;
    let r = 0;
    for (let x = x0 + 0.01; x < x1 - 0.04; x += B0.riser) slab(g, x, base, z1 - B0.set - 0.012, Math.min(x + B0.riser - B0.gap, x1 - 0.01), t.top - 0.12, z1 - B0.set, tone(r++ + 2), `${name}.riser`);
    slab(g, x0 + 0.1, t.top - 0.135, z1 - 0.02, x1 - 0.1, t.top - 0.12, z1 + 0.002, P.amber(), `glow.${name}.led`);
  };
  tier(SAUNA.upper, "sauna.upper");
  tier(SAUNA.lower, "sauna.lower");
  for (const y of [1.18, 1.4]) slab(g, Math.max(SAUNA.upper.x[0], side), y, face, SAUNA.upper.x[1], y + 0.09, -bz + w + 0.04, board, "sauna.backrest");
  const [sx0, sx1] = SAUNA.stove.x;
  const [sz0, sz1] = SAUNA.stove.z;
  const sh = SAUNA.stove.h;
  slab(g, sx0, 0.02, sz0, sx1, sh, sz1, P.frame(), "sauna.stove", true);
  slab(g, sx0 + 0.08, 0.18, sz1, sx1 - 0.08, 0.24, sz1 + 0.004, P.ember(), "glow.sauna.ember");
  slab(g, sx0 + 0.03, sh, sz0 + 0.03, sx1 - 0.03, sh + 0.03, sz1 - 0.03, P.ember(), "glow.sauna.coals");
  for (const y of [0.36, 0.44, 0.52]) slab(g, sx0 + 0.1, y, sz1, sx1 - 0.1, y + 0.02, sz1 + 0.004, P.slateDeep(), "sauna.stove.vent");
  slab(g, sx0 + 0.06, 0.1, sz1, sx1 - 0.06, 0.14, sz1 + 0.03, P.brass(), "sauna.stove.handle");
  const bar = P.steel();
  for (const x of [sx0, sx1 - 0.02]) for (const z of [sz0, sz1 - 0.02]) slab(g, x, sh, z, x + 0.02, sh + SAUNA.stove.stones, z + 0.02, bar, "sauna.cage");
  slab(g, sx0, sh + SAUNA.stove.stones - 0.02, sz1 - 0.02, sx1, sh + SAUNA.stove.stones, sz1, bar, "sauna.cage");
  const stone = [P.stone(), P.stoneWarm()];
  let k = 0;
  for (let x = sx0 + 0.06; x < sx1 - 0.04; x += 0.1)
    for (let z = sz0 + 0.06; z < sz1 - 0.04; z += 0.1) {
      const hgt = 0.08 + ((k * 37) % 5) * 0.012;
      put(g, G.bev(0.085, hgt, 0.085, 0.012), stone[k % 2], [x, sh + hgt / 2 + 0.005 + (k % 3) * 0.02, z], { name: "sauna.stone", rot: [0, (k * 0.7) % 1.2, 0] });
      k++;
    }
  slab(g, sx0 - 0.06, 0.02, sz1 + 0.04, sx0 - 0.02, 1.0, sz1 + 0.08, P.cedarDeep(), "sauna.guard");
  slab(g, sx0 - 0.06, 0.92, sz1 + 0.04, sx1, 0.96, sz1 + 0.08, P.cedarDeep(), "sauna.guard");
  const B = SAUNA.bucket;
  const by = SAUNA.upper.top;
  slab(g, B.x - B.s / 2, by, B.z - B.s / 2, B.x + B.s / 2, by + B.h, B.z + B.s / 2, P.cedarLight(), "sauna.bucket", true);
  for (const y of [by + 0.04, by + B.h - 0.04]) slab(g, B.x - B.s / 2 - 0.004, y, B.z - B.s / 2 - 0.004, B.x + B.s / 2 + 0.004, y + 0.016, B.z + B.s / 2 + 0.004, P.brass(), "sauna.bucket.band");
  slab(g, B.x - B.s / 2 + 0.02, by + B.h - 0.03, B.z - B.s / 2 + 0.02, B.x + B.s / 2 - 0.02, by + B.h - 0.025, B.z + B.s / 2 - 0.02, P.sheet(), "glow.sauna.bucket.water");
  const ladle = new THREE.Group();
  ladle.name = "sauna.ladle.rest";
  ladle.position.set(B.x + 0.03, by + B.h, B.z);
  g.add(ladle);
  put(ladle, G.box(0.03, 0.03, 0.46), P.cedarDeep(), [0, 0.16, 0.12], { name: "sauna.ladle", rot: [-0.75, 0, 0] });
  put(ladle, G.box(0.08, 0.05, 0.08), P.cedarLight(), [0, 0.0, -0.07], { name: "sauna.ladle" });
  slab(g, -1.0, 1.62, face, -0.76, 1.86, -bz + w + 0.03, P.cedarDeep(), "sauna.gauge");
  slab(g, -0.97, 1.65, -bz + w + 0.03, -0.79, 1.83, -bz + w + 0.036, P.travertine(), "sauna.gauge.face");
  slab(g, -0.885, 1.72, -bz + w + 0.036, -0.875, 1.81, -bz + w + 0.04, P.ember(), "sauna.gauge.needle");
  slab(g, -1.3, 1.62, face, -1.06, 1.86, -bz + w + 0.03, P.cedarDeep(), "sauna.gauge");
  slab(g, -1.27, 1.65, -bz + w + 0.03, -1.09, 1.83, -bz + w + 0.036, P.travertine(), "sauna.gauge.face");
  slab(g, -1.18, 1.7, -bz + w + 0.036, -1.12, 1.71, -bz + w + 0.04, P.slateDeep(), "sauna.gauge.needle");
  slab(g, -0.6, 1.62, face, -0.5, 1.86, -bz + w + 0.05, P.brass(), "sauna.timer");
  slab(g, -0.585, 1.66, -bz + w + 0.05, -0.515, 1.82, -bz + w + 0.056, mat(T.oil, { rough: 0.4 }), "sauna.timer.sand");
  return g;
}

export function changingModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "changing_cabin";
  cabinShell(g, s, P.cedar(), M.glass(), "changing", CHANGING.door);
  const bx = s.w / 2;
  const bz = s.d / 2;
  const w = CABIN.wall;
  const B = CHANGING.bench;
  for (let x = -bx + w + 0.04; x < bx - CABIN.frame - 0.09; x += 0.11) slab(g, x, 0.002, -bz + w + 0.02, x + 0.08, 0.022, bz - CABIN.frame - 0.005, P.cedarDeep(), "changing.floor");
  for (let k = 0; k < 3; k++) slab(g, -bx + w, B.h - 0.035, -bz + w + 0.04 + k * (B.d / 3), -bx + w + B.w, B.h, -bz + w + 0.04 + (k + 1) * (B.d / 3) - 0.01, k === 1 ? P.cedarLight() : P.cedar(), "changing.bench");
  slab(g, -bx + w + 0.04, 0.02, -bz + w + 0.06, -bx + w + B.w - 0.04, B.h - 0.035, -bz + w + 0.1, P.cedarDeep(), "changing.bench.leg");
  slab(g, -bx + w + 0.04, 0.02, -bz + w + B.d - 0.06, -bx + w + B.w - 0.04, B.h - 0.035, -bz + w + B.d - 0.02, P.cedarDeep(), "changing.bench.leg");
  const M0 = CHANGING.mirror;
  slab(g, -bx + w, M0.y - 0.03, M0.z - M0.w / 2 - 0.03, -bx + w + 0.02, M0.y + M0.h + 0.03, M0.z + M0.w / 2 + 0.03, P.cedarDeep(), "changing.mirror.frame");
  slab(g, -bx + w + 0.02, M0.y, M0.z - M0.w / 2, -bx + w + 0.026, M0.y + M0.h, M0.z + M0.w / 2, P.steel(), "changing.mirror");
  for (const x of CHANGING.hooks) {
    slab(g, x - 0.015, 1.62, -bz + w, x + 0.015, 1.66, -bz + w + 0.07, P.brass(), "changing.hook");
  }
  slab(g, CHANGING.hooks[0] - 0.13, 1.08, -bz + w + 0.03, CHANGING.hooks[0] + 0.13, 1.64, -bz + w + 0.068, P.towel(T.towelSea), "changing.towel");
  const sh = CHANGING.shelf;
  slab(g, -bx + w, sh.y - 0.03, -bz + w + 0.05, -bx + w + 0.26, sh.y, -bz + w + 0.47, P.cedarLight(), "changing.shelf");
  for (let k = 0; k < 3; k++) slab(g, -bx + w + 0.03, sh.y + k * 0.055, -bz + w + 0.09, -bx + w + 0.23, sh.y + (k + 1) * 0.055 - 0.005, -bz + w + 0.43, P.towel(k === 1 ? T.towelSand : T.towel), "changing.towels", true);
  slab(g, -bx + w + 0.02, CABIN.h - 0.14, -bz + w, bx - CABIN.frame - 0.004, CABIN.h - 0.12, -bz + w + 0.02, P.amber(), "glow.changing.light");
  return g;
}

export function steamModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "steam_room";
  cabinShell(g, s, P.tileWhite(), P.steamGlass(), "steam");
  const bx = s.w / 2;
  const bz = s.d / 2;
  const w = CABIN.wall;
  const sea = P.tileSea();
  const deep = P.mosaic();
  for (let x = -bx + w; x < bx - CABIN.frame - 0.05; x += 0.2) {
    const k = Math.round((x + bx) / 0.2);
    slab(g, x + 0.006, 1.02, -bz + w, Math.min(x + 0.194, bx - CABIN.frame), 1.22, -bz + w + 0.006, k % 3 === 0 ? deep : sea, "steam.band");
  }
  for (let z = -bz + w; z < bz - CABIN.frame - 0.06; z += 0.2) {
    const k = Math.round((z + bz) / 0.2);
    slab(g, -bx + w, 1.02, z + 0.006, -bx + w + 0.006, 1.22, Math.min(z + 0.194, bz - CABIN.frame - 0.012), k % 3 === 0 ? deep : sea, "steam.band");
  }
  slab(g, -bx + w, 0, -bz + w, bx - CABIN.frame, 0.03, bz - CABIN.frame, P.tileWhite(), "steam.floor");
  slab(g, 0.4, 0.03, 0.55, 0.62, 0.034, 0.77, P.steel(), "steam.drain");
  const B = STEAM.bench;
  const fascia = P.mosaicDeep();
  slab(g, B.back.x[0], 0.03, B.back.z[0], B.back.x[1], B.top, B.back.z[1], P.tileWhite(), "steam.bench", true);
  slab(g, B.side.x[0], 0.03, B.side.z[0], B.side.x[1], B.top, B.side.z[1], P.tileWhite(), "steam.bench", true);
  slab(g, B.back.x[0] + 0.5, 0.06, B.back.z[1], B.back.x[1], B.top - 0.06, B.back.z[1] + 0.006, fascia, "steam.bench.fascia");
  slab(g, B.side.x[1], 0.06, B.side.z[0], B.side.x[1] + 0.006, B.top - 0.06, B.side.z[1], fascia, "steam.bench.fascia");
  slab(g, B.back.x[0] + 0.55, B.top - 0.05, B.back.z[1] + 0.006, B.back.x[1] - 0.05, B.top - 0.035, B.back.z[1] + 0.012, P.teal(), "glow.steam.led");
  slab(g, B.side.x[1] + 0.006, B.top - 0.05, B.side.z[0] + 0.05, B.side.x[1] + 0.012, B.top - 0.035, B.side.z[1] - 0.05, P.teal(), "glow.steam.led");
  for (const y of [1.36, 1.5]) slab(g, B.back.x[0] + 0.3, y, -bz + w, B.back.x[1] - 0.1, y + 0.06, -bz + w + 0.03, P.tileSea(), "steam.backrest");
  const O = STEAM.outlet;
  slab(g, O.x - 0.12, 0.03, O.z + 0.01, O.x + 0.12, 0.17, O.z + 0.1, P.steel(), "steam.outlet", true);
  for (let x = O.x - 0.09; x < O.x + 0.1; x += 0.045) slab(g, x, 0.06, O.z + 0.1, x + 0.022, 0.14, O.z + 0.104, P.frame(), "steam.outlet.slot");
  slab(g, -1.3, B.top, 0.2, -1.16, B.top + 0.03, 0.34, P.brass(), "steam.dish");
  slab(g, -1.28, B.top + 0.03, 0.24, -1.22, B.top + 0.13, 0.3, mat(T.oil, { rough: 0.4 }), "steam.oil");
  for (const [x, z] of [
    [-1.1, -1.0],
    [-0.4, -1.0],
    [0.3, -1.0],
    [1.0, -1.0],
  ])
    slab(g, x - 0.02, CABIN.h - 0.1, z - 0.02, x + 0.02, CABIN.h - 0.08, z + 0.02, P.star(), "glow.steam.star");
  return g;
}

export function loungerModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "pool_lounger";
  const hw = s.w / 2;
  const hd = s.d / 2;
  const L = LOUNGER;
  const wood = P.cedarDeep();
  const seatZ0 = -hd + L.back.len * Math.cos(L.back.tilt);
  for (const x of [-hw + 0.03, hw - 0.03]) slab(g, x - 0.025, L.seat - 0.08, -hd + 0.05, x + 0.025, L.seat - 0.02, hd - 0.03, wood, "lounger.rail");
  for (const z of [-hd + 0.12, hd - 0.12]) for (const x of [-hw + 0.03, hw - 0.03]) slab(g, x - 0.03, 0, z - 0.03, x + 0.03, L.seat - 0.06, z + 0.03, wood, "lounger.leg");
  for (let z = seatZ0; z < hd - 0.05; z += 0.09) slab(g, -hw + 0.06, L.seat - 0.03, z, hw - 0.06, L.seat - 0.008, z + 0.07, P.cedar(), "lounger.slat");
  slab(g, -hw + 0.07, L.seat - 0.01, seatZ0, hw - 0.07, L.seat + L.pad, hd - 0.06, P.cushion(), "lounger.pad", true);
  const back = new THREE.Group();
  back.name = "lounger.back";
  back.position.set(0, L.seat, seatZ0);
  back.rotation.x = L.back.tilt;
  g.add(back);
  slab(back, -hw + 0.06, -0.03, -L.back.len, hw - 0.06, 0.0, 0, P.cedar(), "lounger.back.frame");
  slab(back, -hw + 0.07, 0.0, -L.back.len + 0.02, hw - 0.07, L.pad, -0.01, P.cushion(), "lounger.back.pad", true);
  slab(back, -hw + 0.1, L.pad, -L.back.len + 0.04, hw - 0.1, L.pad + 0.05, -L.back.len + 0.2, P.cushionDeep(), "lounger.pillow", true);
  for (const x of [-hw + 0.05, hw - 0.05]) put(g, G.box(0.03, 0.3, 0.03), wood, [x, 0.15, seatZ0 - 0.32], { name: "lounger.prop", rot: [-0.5, 0, 0] });
  slab(g, -hw + 0.12, L.seat + L.pad, hd - 0.42, hw - 0.12, L.seat + L.pad + 0.06, hd - 0.12, P.towel(T.towelSea), "lounger.towel", true);
  slab(g, -hw + 0.12, L.seat + L.pad + 0.06, hd - 0.4, hw - 0.12, L.seat + L.pad + 0.065, hd - 0.36, P.towel(), "lounger.towel.stripe");
  return g;
}

export function tableModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "massage_table";
  const hw = s.w / 2;
  const hd = s.d / 2;
  const top = TABLE.top;
  const wood = P.cedarDeep();
  for (const x of [-hw + 0.14, hw - 0.14]) {
    for (const z of [-hd + 0.1, hd - 0.1]) slab(g, x - TABLE.leg / 2, 0, z - TABLE.leg / 2, x + TABLE.leg / 2, top - TABLE.pad - 0.05, z + TABLE.leg / 2, wood, "table.leg");
    slab(g, x - 0.03, 0.18, -hd + 0.1, x + 0.03, 0.24, hd - 0.1, wood, "table.brace");
  }
  slab(g, -hw + 0.14, 0.24, -hd + 0.14, hw - 0.14, 0.27, hd - 0.14, P.cedar(), "table.shelf");
  for (let k = 0; k < 3; k++) slab(g, -0.5 + k * 0.36, 0.27, -0.16, -0.2 + k * 0.36, 0.33, 0.16, P.towel(k === 1 ? T.towelSand : T.towel), "table.towels", true);
  slab(g, -hw + 0.04, top - TABLE.pad - 0.05, -hd + 0.04, hw - 0.04, top - TABLE.pad, hd - 0.04, P.cedar(), "table.frame");
  slab(g, -hw, top - TABLE.pad, -hd, hw, top, hd, P.leather(), "table.pad", true);
  slab(g, -hw + 0.01, top - TABLE.pad - 0.006, -hd - 0.004, hw - 0.01, top - TABLE.pad + 0.01, hd + 0.004, P.leatherDeep(), "table.welt");
  const C = TABLE.cradle;
  const cx0 = -hw + C.end;
  const cx1 = cx0 + C.len;
  const hole = C.hole / 2;
  slab(g, cx0, top, -C.w / 2, cx1, top + 0.012, C.w / 2, P.leatherDeep(), "table.cradle.base");
  slab(g, cx0, top + 0.012, -C.w / 2, cx1, top + C.h, -hole, P.towel(), "table.cradle", true);
  slab(g, cx0, top + 0.012, hole, cx1, top + C.h, C.w / 2, P.towel(), "table.cradle", true);
  slab(g, cx0, top + 0.012, -hole, cx0 + 0.07, top + C.h, hole, P.towel(), "table.cradle", true);
  return g;
}

export function chairModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "massage_chair";
  const hw = s.w / 2;
  const hd = s.d / 2;
  const C = CHAIR;
  const shell = P.shell();
  slab(g, -hw + 0.08, 0, -hd + 0.2, hw - 0.08, 0.1, hd - 0.15, P.frame(), "chair.base", true);
  slab(g, -hw + 0.1, 0.1, C.pivot, hw - 0.1, C.seat - 0.08, C.front, shell, "chair.body", true);
  slab(g, -hw + 0.14, C.seat - 0.08, C.pivot - 0.02, hw - 0.14, C.seat, C.front, P.pad(), "chair.seat", true);
  for (const x of [-hw + 0.07, hw - 0.07]) {
    slab(g, x - 0.07, 0.12, C.pivot - 0.1, x + 0.07, C.seat + 0.2, C.front + 0.02, shell, "chair.arm", true);
    slab(g, x - 0.06, C.seat + 0.2, C.pivot - 0.06, x + 0.06, C.seat + 0.24, C.front - 0.02, P.pad(), "chair.arm.pad", true);
  }
  slab(g, hw - 0.12, C.seat + 0.24, 0.12, hw - 0.04, C.seat + 0.25, 0.24, P.teal(), "glow.chair.panel");
  const back = new THREE.Group();
  back.name = "chair.back";
  back.position.set(0, C.seat - 0.02, C.pivot);
  back.rotation.x = -C.back.tilt;
  g.add(back);
  slab(back, -hw + 0.12, 0, -0.14, hw - 0.12, C.back.len, 0.0, shell, "chair.back.shell", true);
  slab(back, -hw + 0.16, 0.02, 0.0, hw - 0.16, C.back.len - 0.04, 0.08, P.pad(), "chair.back.pad", true);
  slab(back, -0.04, 0.08, 0.08, 0.04, C.back.len - 0.12, 0.084, P.roller(), "glow.chair.track");
  slab(back, -hw + 0.16, C.back.len - 0.04, -0.1, hw - 0.16, C.back.len + 0.12, 0.1, P.pad(), "chair.head", true);
  const rest = new THREE.Group();
  rest.name = "chair.rest";
  rest.position.set(0, C.seat - 0.06, C.front);
  rest.rotation.x = CHAIR.foot;
  g.add(rest);
  slab(rest, -0.22, -0.1, 0, 0.22, 0.02, C.rest + 0.18, shell, "chair.rest.shell", true);
  slab(rest, -0.19, 0.02, 0.02, 0.19, 0.06, C.rest + 0.15, P.pad(), "chair.rest.pad", true);
  return g;
}
