import * as THREE from "three";
import { G, block, mat, put } from "../../items/kit";
import { TONES } from "../../scene/theme";
import type { PropBuild } from "./core";

const T = TONES.greenhouse;

export const GH_PROPS = {
  can: { r: 0.068, h: 0.15, grip: 0.035, spout: [0, -0.06, 0.24] as [number, number, number], rose: 0.024 },
  shears: { len: 0.17, blade: 0.09, open: 0.18 },
  trowel: { handle: 0.11, blade: 0.13, tip: [0, -0.02, 0.24] as [number, number, number] },
  trug: { w: 0.24, d: 0.14, h: 0.08, hang: 0.17, fills: 3 },
  pot: { r: 0.085, h: 0.12 },
  seeds: { w: 0.07, h: 0.1, t: 0.008 },
  sprig: 0.09,
  bouquet: 3,
};

export const PRODUCE = ["domates", "cilek", "biber", "marul", "nane", "feslegen", "limon"];

export const FLOWERS = ["gul", "lale", "orkide", "aycicegi"];

const P = {
  copper: () => mat(T.copper, { rough: 0.32, metal: 0.7 }),
  copperDeep: () => mat(T.copperDeep, { rough: 0.38, metal: 0.65 }),
  brass: () => mat(T.brass, { rough: 0.3, metal: 0.75 }),
  steel: () => mat(T.steel, { rough: 0.28, metal: 0.8 }),
  wood: () => mat(T.cedarDeep, { rough: 0.6 }),
  wicker: () => mat(T.wicker, { rough: 0.85 }),
  wickerDeep: () => mat(T.wickerDeep, { rough: 0.88 }),
  terracotta: () => mat(T.terracotta, { rough: 0.78 }),
  terracottaDeep: () => mat(T.terracottaDeep, { rough: 0.8 }),
  soil: () => mat(T.soil, { rough: 0.97 }),
  stem: () => mat(T.stem, { rough: 0.7 }),
  leaf: () => mat(T.leaf, { rough: 0.7 }),
  leafDeep: () => mat(T.leafDeep, { rough: 0.7 }),
  paper: () => mat(T.chalk, { rough: 0.8 }),
};

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

function can(): THREE.Group {
  const o = g("gh_can");
  const C = GH_PROPS.can;
  const body = P.copper();
  const top = -C.grip;
  put(o, G.cyl(C.r * 0.92, C.r, C.h, 24), body, [0, top - C.h / 2, -0.01]);
  put(o, G.cyl(C.r * 0.94, C.r * 0.94, 0.012, 24), P.brass(), [0, top - 0.006, -0.01]);
  put(o, G.cyl(C.r * 1.01, C.r * 1.01, 0.014, 24), P.copperDeep(), [0, top - C.h + 0.007, -0.01]);
  put(o, G.torus(0.055, 0.008, 16, Math.PI), P.brass(), [0, top, -0.01], { rot: [0, Math.PI / 2, 0], name: "prop.handle" });
  const base: [number, number, number] = [0, top - C.h * 0.7, C.r * 0.6];
  const dx = C.spout[1] - base[1];
  const dz = C.spout[2] - base[2];
  const len = Math.hypot(dx, dz);
  put(o, G.cyl(0.008, 0.013, len, 10), body, [0, (base[1] + C.spout[1]) / 2, (base[2] + C.spout[2]) / 2], { rot: [Math.atan2(dz, dx), 0, 0], name: "prop.tip" });
  put(o, G.cyl(C.rose, 0.011, 0.026, 14), P.brass(), C.spout, { rot: [Math.atan2(dz, dx), 0, 0], name: "prop.tip" });
  return o;
}

function shears(open: boolean): THREE.Group {
  const o = g(open ? "gh_shears_open" : "gh_shears");
  const S = GH_PROPS.shears;
  const a = open ? S.open : 0.03;
  put(o, G.cyl(0.011, 0.012, 0.09, 10), P.wood(), [-0.012, 0, -0.02], { rot: [Math.PI / 2, -a, 0], name: "prop.handle" });
  put(o, G.cyl(0.011, 0.012, 0.09, 10), mat(T.hose, { rough: 0.5 }), [0.012, -0.012, -0.02], { rot: [Math.PI / 2, a, 0], name: "prop.handle" });
  put(o, G.cyl(0.006, 0.006, 0.02, 10), P.brass(), [0, -0.006, 0.03], { rot: [0, 0, Math.PI / 2] });
  block(o, 0.008, 0.004, S.blade, P.steel(), [-0.004 - Math.sin(a) * 0.03, -0.004, 0.03 + S.blade / 2 - 0.01], { rot: [0, a, 0], name: "prop.tip" });
  block(o, 0.008, 0.004, S.blade, P.steel(), [0.004 + Math.sin(a) * 0.03, -0.01, 0.03 + S.blade / 2 - 0.01], { rot: [0, -a, 0], name: "prop.tip" });
  return o;
}

function trowel(): THREE.Group {
  const o = g("gh_trowel");
  const W = GH_PROPS.trowel;
  put(o, G.cyl(0.014, 0.016, W.handle, 12), P.wood(), [0, 0, 0.0], { rot: [Math.PI / 2, 0, 0], name: "prop.handle" });
  put(o, G.torus(0.01, 0.003, 8), P.brass(), [0, 0, -W.handle / 2 - 0.006], { name: "prop.handle" });
  put(o, G.cyl(0.005, 0.005, 0.04, 8), P.steel(), [0, -0.006, W.handle / 2 + 0.018], { rot: [Math.PI / 2 + 0.3, 0, 0] });
  put(o, G.sphere(0.05, 16, 10), P.steel(), [0, -0.018, W.handle / 2 + 0.04 + W.blade * 0.42], { scale: [0.85, 0.2, 1.3], name: "prop.tip" });
  return o;
}

function produceMesh(o: THREE.Group, id: string, at: [number, number, number], k = 0): void {
  const [x, y, z] = at;
  if (id === "domates") {
    put(o, G.sphere(0.032, 14, 10), mat(T.tomato, { rough: 0.3 }), [x, y, z], { scale: [1, 0.86, 1], name: "prop.produce" });
    put(o, G.cone(0.013, 0.01, 8), P.leafDeep(), [x, y + 0.03, z], { name: "prop.produce" });
  } else if (id === "cilek") {
    put(o, G.cone(0.016, 0.036, 10), mat(T.strawberry, { rough: 0.35 }), [x, y, z], { rot: [Math.PI, 0, 0], name: "prop.produce" });
    put(o, G.cyl(0.016, 0.012, 0.006, 8), P.leafDeep(), [x, y + 0.02, z], { name: "prop.produce" });
  } else if (id === "biber") {
    put(o, G.cone(0.022, 0.1, 12), mat(T.pepper, { rough: 0.3 }), [x, y, z + 0.02], { rot: [-Math.PI / 2 + 0.2 * k, 0, 0], name: "prop.produce" });
    put(o, G.cyl(0.004, 0.004, 0.025, 6), P.stem(), [x, y, z - 0.035], { rot: [Math.PI / 2, 0, 0], name: "prop.produce" });
  } else if (id === "marul") {
    for (let p = 0; p < 7; p++) {
      const a = (p / 7) * Math.PI * 2;
      put(o, G.sphere(0.045, 10, 6), mat(p % 2 ? T.lettuce : T.lettuceDeep, { rough: 0.7 }), [x + Math.sin(a) * 0.03, y + 0.02, z + Math.cos(a) * 0.03], { scale: [1, 0.55, 1], rot: [0.5, a, 0], name: "prop.produce" });
    }
    put(o, G.sphere(0.04, 10, 6), mat(T.lettuce, { rough: 0.7 }), [x, y + 0.04, z], { name: "prop.produce" });
  } else if (id === "nane" || id === "feslegen") {
    const tone = mat(id === "nane" ? T.mint : T.basil, { rough: 0.6 });
    put(o, G.cyl(0.003, 0.003, GH_PROPS.sprig, 6), P.stem(), [x, y + GH_PROPS.sprig / 2 - 0.02, z], { name: "prop.produce" });
    for (let p = 0; p < 6; p++) put(o, G.sphere(0.018, 8, 5), tone, [x + (p % 2 ? 0.012 : -0.012), y + 0.0 + p * 0.012, z], { scale: [1, 0.3, 0.7], rot: [0, 0, p % 2 ? 0.5 : -0.5], name: "prop.produce" });
  } else if (id === "limon") {
    put(o, G.sphere(0.03, 14, 10), mat(T.lemon, { rough: 0.35 }), [x, y, z], { scale: [1, 0.85, 1.3], name: "prop.produce" });
    put(o, G.sphere(0.022, 8, 5), P.leafDeep(), [x, y + 0.02, z - 0.035], { scale: [0.6, 0.25, 1], name: "prop.produce" });
  }
}

function produce(id: string): () => THREE.Group {
  return () => {
    const o = g(`gh_produce.${id}`);
    produceMesh(o, id, [0, 0.02, 0.03]);
    return o;
  };
}

function trug(fill: string | null, n: number): () => THREE.Group {
  return () => {
    const o = g(fill ? `gh_trug.${fill}.${n}` : "gh_trug");
    const R = GH_PROPS.trug;
    const bottom = -R.hang - R.h;
    put(o, G.torus(R.w * 0.42, 0.007, 20, Math.PI), P.wood(), [0, -R.hang, 0], { rot: [0, Math.PI / 2, 0], scale: [1, R.hang / (R.w * 0.42), 1], name: "prop.handle" });
    block(o, R.d, R.h, R.w, P.wicker(), [0, bottom, 0], { r: 0.02 });
    block(o, R.d * 0.86, 0.006, R.w * 0.86, P.wickerDeep(), [0, bottom + R.h - 0.01, 0], { sharp: true });
    if (fill) {
      const spots: [number, number, number][] = [[0, bottom + R.h + 0.0, -0.06], [0.02, bottom + R.h + 0.005, 0.0], [-0.02, bottom + R.h + 0.0, 0.06]];
      for (let k = 0; k < Math.min(n, spots.length); k++) produceMesh(o, fill, spots[k], k);
    }
    return o;
  };
}

function pot(): THREE.Group {
  const o = g("gh_pot");
  const R = GH_PROPS.pot;
  put(o, G.cyl(R.r, R.r * 0.74, R.h, 22, true), P.terracotta(), [0, -R.h / 2 - 0.01, 0.06]);
  put(o, G.cyl(R.r * 0.74, R.r * 0.74, 0.008, 18), P.terracottaDeep(), [0, -R.h - 0.006, 0.06]);
  put(o, G.torus(R.r, 0.009, 22), P.terracottaDeep(), [0, -0.01, 0.06], { rot: [Math.PI / 2, 0, 0], name: "prop.handle" });
  put(o, G.cyl(R.r * 0.9, R.r * 0.9, 0.006, 18), P.soil(), [0, -0.03, 0.06]);
  return o;
}

function seeds(): THREE.Group {
  const o = g("gh_seeds");
  const S = GH_PROPS.seeds;
  block(o, S.w, S.h, S.t, P.paper(), [0, -0.02, 0.02], { sharp: true, rot: [-0.3, 0, 0] });
  block(o, S.w * 0.8, S.h * 0.45, S.t + 0.002, mat(T.tomato, { rough: 0.6 }), [0, 0.0, 0.02], { sharp: true, rot: [-0.3, 0, 0] });
  block(o, S.w * 0.5, 0.012, S.t + 0.003, P.leaf(), [0, 0.035, 0.025], { sharp: true, rot: [-0.3, 0, 0] });
  return o;
}

function stemMesh(o: THREE.Group, id: string, x: number, lean: number): void {
  const len = id === "aycicegi" ? 0.36 : 0.3;
  const top: [number, number, number] = [x + Math.sin(lean) * len, Math.cos(lean) * len, 0.02];
  put(o, G.cyl(0.003, 0.003, len, 6), P.stem(), [x + top[0] / 2 - x / 2, top[1] / 2, 0.02], { rot: [0, 0, -lean] });
  put(o, G.sphere(0.02, 8, 5), P.leaf(), [x + (top[0] - x) * 0.4 + 0.012, top[1] * 0.4, 0.02], { scale: [0.6, 0.25, 1.2], rot: [0, 0, -0.6] });
  const head = (m: THREE.Material, r: number, sc: [number, number, number]) => put(o, G.sphere(r, 12, 8), m, top, { scale: sc, name: "prop.tip" });
  if (id === "gul") {
    head(mat(T.rose, { rough: 0.4 }), 0.026, [1, 0.85, 1]);
    put(o, G.torus(0.02, 0.008, 8, 16), mat(T.roseDeep, { rough: 0.4 }), [top[0], top[1] + 0.006, top[2]], { rot: [Math.PI / 2, 0, 0] });
  } else if (id === "lale") {
    const colors = [T.tulipRed, T.tulipYellow, T.tulipPink];
    head(mat(colors[Math.abs(Math.round(x * 100)) % colors.length], { rough: 0.35 }), 0.022, [1, 1.35, 1]);
  } else if (id === "orkide") {
    for (let f = 0; f < 3; f++) put(o, G.sphere(0.02, 10, 6), mat(T.orchid, { rough: 0.4 }), [top[0] + f * 0.025, top[1] - f * 0.03, top[2]], { scale: [1, 0.8, 0.3], name: "prop.tip" });
    put(o, G.sphere(0.009, 8, 5), mat(T.orchidLip, { rough: 0.4 }), [top[0], top[1] - 0.006, top[2] + 0.008]);
  } else if (id === "aycicegi") {
    put(o, G.cyl(0.035, 0.035, 0.014, 18), mat(T.sunDisc, { rough: 0.7 }), top, { rot: [Math.PI / 2 - 0.4, 0, 0], name: "prop.tip" });
    put(o, G.torus(0.048, 0.016, 6, 18), mat(T.sunPetal, { rough: 0.5 }), top, { rot: [Math.PI / 2 - 0.4, 0, 0], scale: [1, 1, 0.3] });
  }
}

function bouquet(id: string, n: number): () => THREE.Group {
  return () => {
    const o = g(`gh_bouquet.${id}.${n}`);
    for (let k = 0; k < n; k++) stemMesh(o, id, (k - (n - 1) / 2) * 0.016, (k - (n - 1) / 2) * 0.18);
    put(o, G.cyl(0.016, 0.012, 0.03, 10), mat(T.twine, { rough: 0.9 }), [0, 0.02, 0.02], { name: "prop.handle" });
    return o;
  };
}

function flower(id: string): () => THREE.Group {
  return () => {
    const o = g(`gh_flower.${id}`);
    stemMesh(o, id, 0, 0);
    return o;
  };
}

export const PROPS: Record<string, PropBuild> = {
  gh_can: can,
  gh_shears: () => shears(false),
  gh_shears_open: () => shears(true),
  gh_trowel: trowel,
  gh_trug: trug(null, 0),
  gh_pot: pot,
  gh_seeds: seeds,
  ...Object.fromEntries(PRODUCE.map((id) => [`gh_produce.${id}`, produce(id)])),
  ...Object.fromEntries(PRODUCE.flatMap((id) => Array.from({ length: GH_PROPS.trug.fills }, (_, k) => [`gh_trug.${id}.${k + 1}`, trug(id, k + 1)]))),
  ...Object.fromEntries(FLOWERS.map((id) => [`gh_flower.${id}`, flower(id)])),
  ...Object.fromEntries(FLOWERS.flatMap((id) => Array.from({ length: GH_PROPS.bouquet }, (_, k) => [`gh_bouquet.${id}.${k + 1}`, bouquet(id, k + 1)]))),
};
