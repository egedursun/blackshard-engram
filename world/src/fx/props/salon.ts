import * as THREE from "three";
import { C, G, M, mat, put } from "../../items/kit";
import type { PropBuild } from "./core";
import { remoteModel } from "../../items/tv";

export const SALON_PROPS = {
  glass: { rt: 0.04, rb: 0.034, h: 0.13, water: 0.085 },
  cup: { h: 0.065, r: 0.042, lip: 0.038, base: 0.035 },
  fork: { len: 0.13, z: -0.02, bite: { r: 0.012, y: 0.006, z: 0.065 } },
  snack: { len: 0.11, h: 0.02, w: 0.045, wrap: 0.05, wrapX: 0.035 },
  plate: { r: 0.12, food: 0.055 },
  cube: { e: 0.044 },
  book: { w: 0.15, h: 0.22, t: 0.03 },
  page: { w: 0.14, h: 0.2 },
  spray: { r: 0.03, h: 0.15 },
};

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

const glassMat = () => mat(C.glass, { rough: 0.05, opacity: 0.4, side: THREE.DoubleSide });

export function tallGlass(name: string, level: number): THREE.Group {
  const o = g(name);
  const q = SALON_PROPS.glass;
  const h = q.water * level;
  put(o, G.cyl(q.rt, q.rb, q.h, 20, true), glassMat(), [0, 0, 0], { name: "prop.vessel" });
  put(o, G.cyl(q.rb, q.rb, 0.004, 20), glassMat(), [0, -q.h / 2 + 0.002, 0]);
  put(o, G.cyl(q.rb + ((q.rt - q.rb) * (h + 0.004)) / q.h - 0.005, q.rb - 0.003, h, 20), mat(C.water, { rough: 0.1, opacity: 0.75 }), [0, -q.h / 2 + h / 2 + 0.004, 0], { name: "prop.fill" });
  return o;
}

// The espresso cup with its coffee `level` (0..1) deep: the surface lowers inside the cup's wall as it is sipped.
function espressoCup(name: string, level: number): THREE.Group {
  const o = g(name);
  const C = SALON_PROPS.cup;
  put(o, G.lathe("salon.cup", [[0, 0], [0.034, 0], [0.04, 0.02], [C.r, C.h], [C.lip, C.h], [0.036, 0.022], [0, 0.014]], 20), M.white(), [0, -C.base, 0], { name: "prop.vessel" });
  put(o, G.torus(0.012, 0.004, 14), M.white(), [0.054, 0.005, 0]);
  // The cup's inside, in the lathe's own heights: its floor dips to 0.014 at the middle, rises to 0.022 at the wall,
  // and the wall flares to the lip.
  const yl = 0.0165 + (0.022 + C.base - 0.0165) * level;
  const inner = yl < 0.022 ? (0.036 * (yl - 0.014)) / 0.008 : 0.036 + ((C.lip - 0.036) * (yl - 0.022)) / (C.h - 0.022);
  put(o, G.cyl(Math.max(0.004, inner - 0.0016), Math.max(0.004, inner - 0.0016), 0.004, 20), mat("#5a3a26", { rough: 0.3 }), [0, yl - C.base, 0], { name: "prop.fill" });
  return o;
}

export const ESPRESSO_STEPS = 10;

export function espressoKind(level: number): string {
  const n = Math.max(1, Math.min(ESPRESSO_STEPS, Math.round(level * ESPRESSO_STEPS)));
  return n >= ESPRESSO_STEPS ? "espresso" : `espresso.f${n}`;
}

export const PROPS: Record<string, PropBuild> = {
  remote: () => {
    const o = g("remote");
    o.add(remoteModel());
    return o;
  },
  tall_glass: () => tallGlass("tall_glass", 1),
  espresso: () => espressoCup("espresso", 1),
  ...Object.fromEntries(Array.from({ length: ESPRESSO_STEPS - 1 }, (_, i) => [espressoKind((i + 1) / ESPRESSO_STEPS), () => espressoCup(espressoKind((i + 1) / ESPRESSO_STEPS), (i + 1) / ESPRESSO_STEPS)])),
  meal: () => {
    const o = g("meal");
    const q = SALON_PROPS.plate;
    put(
      o,
      G.lathe("salon.plate", [
        [0, 0],
        [0.1, 0],
        [0.12, 0.012],
        [0.115, 0.016],
        [0, 0.008],
      ], 24),
      M.white(),
      [0, 0, 0],
    );
    put(o, G.hemi(q.food), mat(C.yellow, { rough: 0.7 }), [0, 0.008, 0]);
    put(o, G.sphere(0.028, 12, 8), mat(C.lime, { rough: 0.6 }), [0.055, 0.02, 0.03], { scale: [1, 0.6, 1] });
    put(o, G.sphere(0.024, 12, 8), mat(C.coral, { rough: 0.6 }), [-0.05, 0.018, 0.045], { scale: [1, 0.6, 1] });
    return o;
  },
  fork: () => {
    const o = g("fork");
    const F = SALON_PROPS.fork;
    put(o, G.box(0.012, 0.004, F.len), M.chrome(), [0, 0, F.z], { name: "prop.handle" });
    for (const x of [-0.006, 0, 0.006]) put(o, G.box(0.002, 0.003, 0.03), M.chrome(), [x, 0, 0.055]);
    put(o, G.sphere(F.bite.r, 10, 8), mat(C.yellow, { rough: 0.7 }), [0, F.bite.y, F.bite.z], { scale: [1, 0.7, 1], name: "prop.tip" });
    return o;
  },
  bite: () => {
    const o = g("bite");
    put(o, G.sphere(0.022, 12, 8), mat(C.amber, { rough: 0.6 }), [0, 0, 0], { scale: [1.2, 0.7, 1] });
    return o;
  },
  puzzle_base: () => {
    const o = g("puzzle_base");
    const e = SALON_PROPS.cube.e;
    let k = 0;
    for (const dx of [-1, 1])
      for (const dz of [-1, 1]) {
        put(o, G.rbox(e, e, e, 0.008), k % 2 ? M.glow(C.glow, 1.2) : mat(C.coral, { rough: 0.85 }), [dx * (e / 2 + 0.001), -e / 2 - 0.001, dz * (e / 2 + 0.001)]);
        k++;
      }
    return o;
  },
  puzzle_top: () => {
    const o = g("puzzle_top");
    const e = SALON_PROPS.cube.e;
    let k = 1;
    for (const dx of [-1, 1])
      for (const dz of [-1, 1]) {
        put(o, G.rbox(e, e, e, 0.008), k % 2 ? M.glow(C.glow, 1.2) : mat(C.coral, { rough: 0.85 }), [dx * (e / 2 + 0.001), e / 2 + 0.001, dz * (e / 2 + 0.001)]);
        k++;
      }
    return o;
  },
  book: () => {
    const o = g("book");
    const q = SALON_PROPS.book;
    put(o, G.box(q.t, q.h, q.w), mat(C.coral, { rough: 0.85 }), [0, 0, 0]);
    put(o, G.box(q.t - 0.006, q.h - 0.01, q.w - 0.008), mat(C.paper, { rough: 0.8 }), [0, 0, 0.005]);
    return o;
  },
  book_page: () => {
    const o = g("book_page");
    const q = SALON_PROPS.page;
    put(o, G.box(q.w - 0.01, 0.003, q.h - 0.014), mat(C.paper, { rough: 0.8 }), [(q.w - 0.01) / 2, 0, 0]);
    return o;
  },
  spray: () => {
    const o = g("spray");
    const q = SALON_PROPS.spray;
    put(o, G.cyl(q.r, q.r, q.h, 18), mat(C.sky, { rough: 0.3, opacity: 0.8 }), [0, 0, 0]);
    put(o, G.cyl(q.r - 0.004, q.r - 0.004, q.h * 0.6, 18), mat(C.water, { rough: 0.1, opacity: 0.7 }), [0, -q.h * 0.18, 0], { name: "prop.fill" });
    put(o, G.cyl(0.012, 0.016, 0.03, 12), M.white(), [0, q.h / 2 + 0.015, 0]);
    put(o, G.box(0.02, 0.022, 0.04), M.white(), [0, q.h / 2 + 0.04, 0.012]);
    put(o, G.box(0.012, 0.04, 0.012), M.white(), [0, q.h / 2 + 0.01, 0.03], { rot: [0.3, 0, 0] });
    return o;
  },
  snack_bar: () => {
    const o = g("snack_bar");
    const S = SALON_PROPS.snack;
    put(o, G.rbox(S.len, S.h, S.w, 0.008), mat(C.amber, { rough: 0.5 }), [0, 0, 0], { name: "prop.tip" });
    put(o, G.rbox(S.wrap, S.h + 0.002, S.w + 0.001, 0.006), mat("#c98a4b", { rough: 0.8 }), [S.wrapX, 0.001, 0], { name: "prop.handle" });
    return o;
  },
};
