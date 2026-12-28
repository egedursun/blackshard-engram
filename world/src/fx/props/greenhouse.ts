import * as THREE from "three";
import { FLUSH, G, block, mat, put } from "../../items/kit";
import { FACET, prism, pyramid, ring, squarePot, stepHandle, voxel } from "../../items/facets";
import { TONES } from "../../scene/theme";
import type { PropBuild } from "./core";
import { addProps } from "./index";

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
  block(o, C.r * 1.9, C.h, C.r * 1.5, body, [0, top - C.h, -0.01]);
  block(o, C.r * 1.8, 0.012, C.r * 1.4, P.brass(), [0, top - 0.012 + FLUSH, -0.01]);
  block(o, C.r * 1.9 + 0.004, 0.014, C.r * 1.5 + 0.004, P.copperDeep(), [0, top - C.h, -0.01]);
  stepHandle(o, 0.05, 0.035, 0.014, P.brass(), [0, top, -0.01], "prop.handle", [0, Math.PI / 2, 0]);
  const base: [number, number, number] = [0, top - C.h * 0.7, C.r * 0.6];
  const dx = C.spout[1] - base[1];
  const dz = C.spout[2] - base[2];
  const len = Math.hypot(dx, dz);
  put(o, prism(0.008, 0.012, len), body, [0, (base[1] + C.spout[1]) / 2, (base[2] + C.spout[2]) / 2], { rot: [Math.atan2(dz, dx), 0, 0], name: "prop.tip" });
  put(o, prism(C.rose, 0.011, 0.026), P.brass(), C.spout, { rot: [Math.atan2(dz, dx), 0, 0], name: "prop.tip" });
  return o;
}

function shears(open: boolean): THREE.Group {
  const o = g(open ? "gh_shears_open" : "gh_shears");
  const S = GH_PROPS.shears;
  const a = open ? S.open : 0.03;
  put(o, G.bev(0.022, 0.09, 0.022), P.wood(), [-0.012, 0, -0.02], { rot: [Math.PI / 2, -a, 0], name: "prop.handle" });
  put(o, G.bev(0.022, 0.09, 0.022), mat(T.hose, { rough: 0.5 }), [0.012, -0.012, -0.02], { rot: [Math.PI / 2, a, 0], name: "prop.handle" });
  put(o, G.bev(0.02, 0.012, 0.012), P.brass(), [0, -0.006 + FLUSH, 0.03]);
  block(o, 0.008, 0.004, S.blade, P.steel(), [-0.004 - Math.sin(a) * 0.03, -0.004, 0.03 + S.blade / 2 - 0.01], { rot: [0, a, 0], name: "prop.tip" });
  block(o, 0.008, 0.004, S.blade, P.steel(), [0.004 + Math.sin(a) * 0.03, -0.01, 0.03 + S.blade / 2 - 0.01], { rot: [0, -a, 0], name: "prop.tip" });
  return o;
}

function trowel(): THREE.Group {
  const o = g("gh_trowel");
  const W = GH_PROPS.trowel;
  put(o, G.bev(0.028, W.handle, 0.028), P.wood(), [0, 0, 0.0], { rot: [Math.PI / 2, 0, 0], name: "prop.handle" });
  ring(o, 0.013, 0.006, 0.008, P.brass(), [0, 0, -W.handle / 2 - 0.006], "prop.handle", [Math.PI / 2, 0, 0]);
  put(o, G.bev(0.01, 0.04, 0.01), P.steel(), [0, -0.006, W.handle / 2 + 0.018], { rot: [Math.PI / 2 + 0.3, 0, 0] });
  const blade = W.handle / 2 + 0.04 + W.blade * 0.42;
  put(o, G.bev(0.085, 0.012, W.blade * 0.7), P.steel(), [0, -0.018, blade - W.blade * 0.12], { name: "prop.tip" });
  put(o, G.bev(0.06, 0.012, 0.06), P.steel(), [0, -0.018, blade + W.blade * 0.22], { rot: [0, FACET.turn, 0], name: "prop.tip" });
  return o;
}

function leafSlab(o: THREE.Group, size: number, m: THREE.Material, at: [number, number, number], rot: [number, number, number]): void {
  const leaf = new THREE.Group();
  leaf.position.set(...at);
  leaf.rotation.set(...rot);
  put(leaf, G.bev(size, 0.006, size), m, [0, 0, 0], { rot: [0, FACET.turn, 0], name: "prop.produce" });
  o.add(leaf);
}

function produceMesh(o: THREE.Group, id: string, at: [number, number, number], k = 0): void {
  const [x, y, z] = at;
  if (id === "domates") {
    voxel(o, [0.058, 0.05, 0.058], mat(T.tomato, { rough: 0.3 }), [x, y, z], "prop.produce", [0, k * 0.4, 0]);
    put(o, pyramid(0.012, 0.012), P.leafDeep(), [x, y + 0.03, z], { name: "prop.produce" });
  } else if (id === "cilek") {
    put(o, pyramid(0.015, 0.036), mat(T.strawberry, { rough: 0.35 }), [x, y, z], { rot: [Math.PI, 0, 0], name: "prop.produce" });
    put(o, prism(0.014, 0.011, 0.006), P.leafDeep(), [x, y + 0.02, z], { name: "prop.produce" });
  } else if (id === "biber") {
    put(o, pyramid(0.018, 0.1), mat(T.pepper, { rough: 0.3 }), [x, y, z + 0.02], { rot: [-Math.PI / 2 + 0.2 * k, 0, 0], name: "prop.produce" });
    block(o, 0.008, 0.008, 0.025, P.stem(), [x, y - 0.004, z - 0.035], { name: "prop.produce" });
  } else if (id === "marul") {
    for (let p = 0; p < 6; p++) {
      const a = (p / 6) * Math.PI * 2;
      leafSlab(o, 0.06, mat(p % 2 ? T.lettuce : T.lettuceDeep, { rough: 0.7 }), [x + Math.sin(a) * 0.03, y + 0.02, z + Math.cos(a) * 0.03], [0.5, a, 0]);
    }
    voxel(o, [0.05, 0.045, 0.05], mat(T.lettuce, { rough: 0.7 }), [x, y + 0.035, z], "prop.produce");
  } else if (id === "nane" || id === "feslegen") {
    const tone = mat(id === "nane" ? T.mint : T.basil, { rough: 0.6 });
    block(o, 0.006, GH_PROPS.sprig, 0.006, P.stem(), [x, y - 0.02, z], { name: "prop.produce" });
    for (let p = 0; p < 6; p++) leafSlab(o, 0.024, tone, [x + (p % 2 ? 0.012 : -0.012), y + p * 0.012, z], [0, 0, p % 2 ? 0.5 : -0.5]);
  } else if (id === "limon") {
    voxel(o, [0.058, 0.05, 0.075], mat(T.lemon, { rough: 0.35 }), [x, y, z], "prop.produce");
    leafSlab(o, 0.03, P.leafDeep(), [x, y + 0.03, z - 0.035], [0.3, 0, 0]);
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
    stepHandle(o, R.w * 0.42, R.hang + 0.007, 0.014, P.wood(), [0, -R.hang, 0], "prop.handle", [0, Math.PI / 2, 0]);
    block(o, R.d, R.h, R.w, P.wicker(), [0, bottom, 0]);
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
  squarePot(o, R.r, R.r * 0.74, R.h, P.terracotta(), [0, -R.h - 0.01, 0.06], "", true);
  block(o, R.r * 1.48, 0.008, R.r * 1.48, P.terracottaDeep(), [0, -R.h - 0.01, 0.06], { sharp: true });
  ring(o, R.r, 0.018, 0.018, P.terracottaDeep(), [0, -0.01, 0.06], "prop.handle");
  block(o, R.r * 1.8, 0.006, R.r * 1.8, P.soil(), [0, -0.033, 0.06], { sharp: true });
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
  put(o, G.bev(0.006, len, 0.006), P.stem(), [x + top[0] / 2 - x / 2, top[1] / 2, 0.02], { rot: [0, 0, -lean] });
  leafSlab(o, 0.034, P.leaf(), [x + (top[0] - x) * 0.4 + 0.012, top[1] * 0.4, 0.02], [0, 0, -0.6]);
  const head = (m: THREE.Material, size: [number, number, number]) => voxel(o, size, m, top, "prop.tip");
  if (id === "gul") {
    head(mat(T.rose, { rough: 0.4 }), [0.046, 0.042, 0.046]);
    ring(o, 0.022 + FLUSH, 0.012, 0.014, mat(T.roseDeep, { rough: 0.4 }), [top[0], top[1] + 0.012, top[2]], "prop.tip", [0, FACET.turn, 0]);
  } else if (id === "lale") {
    const colors = [T.tulipRed, T.tulipYellow, T.tulipPink];
    head(mat(colors[Math.abs(Math.round(x * 100)) % colors.length], { rough: 0.35 }), [0.04, 0.056, 0.04]);
  } else if (id === "orkide") {
    for (let f = 0; f < 3; f++) voxel(o, [0.036, 0.03, 0.01], mat(T.orchid, { rough: 0.4 }), [top[0] + f * 0.025, top[1] - f * 0.03, top[2]], "prop.tip", [0, 0, FACET.turn]);
    voxel(o, [0.014, 0.012, 0.012], mat(T.orchidLip, { rough: 0.4 }), [top[0], top[1] - 0.006 - FLUSH, top[2] + 0.008], "");
  } else if (id === "aycicegi") {
    const face: [number, number, number] = [Math.PI / 2 - 0.4, 0, 0];
    put(o, G.bev(0.06, 0.014, 0.06), mat(T.sunDisc, { rough: 0.7 }), top, { rot: face, name: "prop.tip" });
    ring(o, 0.044, 0.026, 0.008, mat(T.sunPetal, { rough: 0.5 }), top, "", face);
  }
}

function bouquet(id: string, n: number): () => THREE.Group {
  return () => {
    const o = g(`gh_bouquet.${id}.${n}`);
    for (let k = 0; k < n; k++) stemMesh(o, id, (k - (n - 1) / 2) * 0.016, (k - (n - 1) / 2) * 0.18);
    put(o, prism(0.016, 0.012, 0.03), mat(T.twine, { rough: 0.9 }), [0, 0.02, 0.02], { name: "prop.handle" });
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

addProps(PROPS);
