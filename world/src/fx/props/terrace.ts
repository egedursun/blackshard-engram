import * as THREE from "three";
import { C, G, M, mat, put } from "../../items/kit";
import { TONES } from "../../scene/theme";
import type { PropBuild } from "./core";
import { POTS } from "./vessel-round";

export const TERRACE_TONES = TONES.terrace;


export const TERRACE_PROPS = {
  cigarette: { len: 0.084, r: 0.0042, filter: 0.022, palm: 0.03, ember: 0.003 },
  cigar: { len: 0.14, r: 0.0095, cap: 0.018, band: 0.012, palm: 0.034, ember: 0.004 },
  lighter: { w: 0.036, h: 0.058, t: 0.013, flame: 0.022 },
  match: { len: 0.048, r: 0.0016, head: 0.0036, flame: 0.018 },
  cutter: { w: 0.07, h: 0.008, d: 0.032, hole: 0.012 },
  teaGlass: { h: 0.1, rim: 0.026, waist: 0.0185, foot: 0.022, tea: 0.075, palm: 0.034 },
  saucer: { r: 0.058, h: 0.012 },
  cup: { h: 0.052, r: 0.029, foot: 0.02, palm: 0.04 },
  cone: { h: 0.11, r: 0.026, scoop: 0.028, palm: 0.035 },
  scoop: { len: 0.17, bowl: 0.022 },
  demlik: { r: 0.07, h: 0.1, handle: 0.06 },
  whisky: { r: 0.033, h: 0.085, fill: 0.028 },
};

const T = TERRACE_TONES;

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

const glassMat = () => mat(C.glass, { rough: 0.05, opacity: 0.42, side: THREE.DoubleSide });
const along: [number, number, number] = [Math.PI / 2, 0, 0];

function cigarette(lit: boolean): () => THREE.Group {
  return () => {
    const o = g(lit ? "cigarette" : "cigarette_fresh");
    const q = TERRACE_PROPS.cigarette;
    const body = q.len - q.filter;
    const back = -q.len / 2;
    put(o, G.cyl(q.r, q.r, body, 12), mat(T.paper, { rough: 0.7 }), [0, q.palm, back + body / 2], { rot: along, name: "prop.handle" });
    put(o, G.cyl(q.r, q.r, q.filter, 12), mat(T.filter, { rough: 0.75 }), [0, q.palm, q.len / 2 - q.filter / 2], { rot: along, name: "prop.tip" });
    if (lit) {
      put(o, G.cyl(q.r * 0.96, q.r * 0.9, q.ember, 12), mat(T.ash, { rough: 0.9 }), [0, q.palm, back - q.ember / 2], { rot: along });
      put(o, G.cyl(q.r * 0.7, q.r * 0.7, 0.0015, 10), mat(T.ember, { rough: 0.4, glow: 1.6 }), [0, q.palm, back - q.ember - 0.0006], { rot: along, name: "glow.ember" });
    }
    return o;
  };
}

function cigar(lit: boolean): () => THREE.Group {
  return () => {
    const o = g(lit ? "cigar" : "cigar_fresh");
    const q = TERRACE_PROPS.cigar;
    const body = q.len - q.cap;
    const back = -q.len / 2;
    put(o, G.cyl(q.r, q.r, body, 16), mat(T.leaf, { rough: 0.85 }), [0, q.palm, back + body / 2], { rot: along, name: "prop.handle" });
    put(o, G.cyl(q.r * 0.97, q.r, q.cap, 16), mat(T.leafDark, { rough: 0.85 }), [0, q.palm, q.len / 2 - q.cap / 2], { rot: along, name: "prop.tip" });
    put(o, G.cyl(q.r + 0.0008, q.r + 0.0008, q.band, 16), mat(T.band, { rough: 0.35, metal: 0.5 }), [0, q.palm, q.len / 2 - q.cap - q.band / 2 - 0.004], { rot: along });
    if (!lit) put(o, G.hemi(q.r * 0.97), mat(T.leafDark, { rough: 0.85 }), [0, q.palm, q.len / 2], { rot: along, scale: [1, 0.45, 1] });
    if (lit) {
      put(o, G.cyl(q.r * 0.95, q.r * 0.9, q.ember * 1.6, 16), mat(T.ash, { rough: 0.95 }), [0, q.palm, back - q.ember * 0.8], { rot: along });
      put(o, G.cyl(q.r * 0.75, q.r * 0.75, 0.0015, 14), mat(T.ember, { rough: 0.4, glow: 1.5 }), [0, q.palm, back - q.ember * 1.6 - 0.0006], { rot: along, name: "glow.ember" });
    }
    return o;
  };
}

function lighter(lit: boolean): () => THREE.Group {
  return () => {
    const o = g(lit ? "lighter_lit" : "lighter");
    const q = TERRACE_PROPS.lighter;
    put(o, G.rbox(q.w, q.h, q.t, 0.004), mat(T.brass, { rough: 0.3, metal: 0.7 }), [0, q.h / 2, 0]);
    put(o, G.box(q.w * 0.5, 0.006, q.t * 0.7), mat(T.brassDeep, { rough: 0.35, metal: 0.7 }), [q.w * 0.18, q.h + 0.003, 0]);
    if (lit) put(o, G.cone(0.005, q.flame, 10), mat(T.flame, { rough: 0.4, glow: 2.2, opacity: 0.85 }), [-q.w * 0.15, q.h + q.flame / 2 + 0.002, 0], { name: "fx.flame" });
    return o;
  };
}

function match(lit: boolean): () => THREE.Group {
  return () => {
    const o = g(lit ? "match_lit" : "match");
    const q = TERRACE_PROPS.match;
    put(o, G.box(q.r * 2, q.r * 2, q.len), mat(T.matchWood, { rough: 0.8 }), [0, 0, 0]);
    put(o, G.box(q.head, q.head, q.head * 1.6), mat(T.matchHead, { rough: 0.7 }), [0, 0, q.len / 2 + q.head * 0.6]);
    if (lit) put(o, G.cone(0.004, q.flame, 10), mat(T.flame, { rough: 0.4, glow: 2.2, opacity: 0.85 }), [0, 0, q.len / 2 + q.head + q.flame / 2], { rot: [Math.PI / 2, 0, 0], name: "fx.flame" });
    return o;
  };
}

function teaGlass(name: string, fill: number, brew = fill < 1): () => THREE.Group {
  return () => {
    const o = g(name);
    const q = TERRACE_PROPS.teaGlass;
    const shape: [number, number][] = [
      [0, 0],
      [q.foot, 0],
      [q.foot, 0.006],
      [q.waist + 0.003, q.h * 0.3],
      [q.waist, q.h * 0.48],
      [q.rim - 0.003, q.h * 0.78],
      [q.rim, q.h],
    ];
    put(o, G.lathe("terrace.teaglass", shape, 20), glassMat(), [0, 0, 0], { name: "prop.vessel" });
    if (fill > 0) {
      const top = 0.006 + (q.tea - 0.006) * fill;
      // The tea follows the glass's own profile, a little inside it, up to its surface at any level.
      const wallAt = (y: number) => {
        for (let i = 1; i < shape.length; i++) {
          const [r0, y0] = shape[i - 1];
          const [r1, y1] = shape[i];
          if (y <= y1 && y1 > y0) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
        }
        return q.rim;
      };
      const tea: [number, number][] = [[0, 0.006], ...shape.filter(([, y]) => y > 0.006 && y < top).map(([, y]): [number, number] => [wallAt(y) - 0.002, y]), [wallAt(top) - 0.002, top], [0, top]];
      put(o, G.lathe(`terrace.tea.${fill}`, tea, 18), mat(brew ? T.brew : T.tea, { rough: 0.15, opacity: 0.88 }), [0, 0, 0], { name: "prop.fill" });
    }
    return o;
  };
}

// The Turkish coffee cup with its coffee `level` (0..1) deep under the foam: the foam lowers inside the cup's wall as
// it is sipped.
// The cup's open porcelain body (its wall turned inside and out, the floor inside it), its cobalt band and its handle,
// named as the cup's (`cup`.handle): a cup and its handle are a small turned part (items/blocky-rules.ts ROUND_SMALL),
// and unnamed, the handle's half ring on the sand stove's waiting cup broke the house's no-arch rule (tests/style.test.ts).
export function coffeeCupBody(o: THREE.Object3D, cup = "prop.vessel", band?: string): void {
  const q = TERRACE_PROPS.cup;
  put(o, G.lathe("terrace.cup", [[0, 0], [q.foot, 0], [q.foot + 0.004, 0.006], [q.r - 0.002, q.h * 0.55], [q.r, q.h], [q.r - 0.003, q.h], [q.r - 0.005, q.h * 0.55], [q.foot + 0.002, 0.008], [0, 0.008]], 20), mat(T.porcelain, { rough: 0.3 }), [0, 0, 0], { name: cup });
  put(o, G.torus(q.r - 0.002, 0.0016, 20), mat(T.cobalt, { rough: 0.4 }), [0, q.h * 0.72, 0], { rot: [Math.PI / 2, 0, 0], name: band });
  put(o, G.torus(0.012, 0.0028, 12, Math.PI), mat(T.porcelain, { rough: 0.3 }), [q.r + 0.004, q.h * 0.55, 0], { rot: [0, 0, -Math.PI / 2], name: cup + ".handle" });
}

// The cup's inside radius at a height (its inner profile, foot to rim).
export function coffeeCupInner(y: number): number {
  const q = TERRACE_PROPS.cup;
  return y < q.h * 0.55 ? q.foot + 0.002 + ((q.r - 0.005 - q.foot - 0.002) * (y - 0.008)) / (q.h * 0.55 - 0.008) : q.r - 0.005 + (0.002 * (y - q.h * 0.55)) / (q.h * 0.45);
}

function coffeeCup(name: string, level: number): THREE.Group {
  const o = g(name);
  const q = TERRACE_PROPS.cup;
  coffeeCupBody(o);
  const y = 0.0095 + (q.h - 0.006 - 0.0095) * level;
  const inner = coffeeCupInner(y);
  put(o, G.cyl(inner - 0.0015, inner - 0.0015, 0.003, 18), mat(T.foam, { rough: 0.6 }), [0, y, 0], { name: "prop.fill" });
  return o;
}

// The terrace cezve is the vessel library's turned pot (fx/props/vessel-round.ts POTS.cezve). Its long handle: a flat brass bar out of the pot's +z side from just under its neck, rising away from
// it (`rise` radians) so it clears the sand the pot is pushed into; `root` is where it leaves the wall, `len` its length.
export const CEZVE = {
  // 1 mm inside the wall, whose radius there is 0.029 (tests/anim/cezve.test.ts).
  root: [0, 0.052, 0.028] as [number, number, number],
  len: 0.16,
  rise: 0.3,
};

// The copper pot and its handle into `o`: the pot named `pot`, the handle `handle`. The pot is turned inside and out,
// its wall 1.5 mm thick from its closed base to its open mouth (the coffee keeps 3 mm inside its outside:
// fx/props/vessels.ts fillOn), so its inside shows with the house's one-sided copper: drawn on both faces, its copper
// was a material class of its own and the terrace and house views each drew two calls more (e2e/perf.spec.ts). Its
// copper is a little glossier than the tray's (0.28, scene/instancer.ts ROUGH_STEP rounds it to the 0.2 class): in
// the tray's class, the stove's merged copper grew by the pot and the lab view's second pass drew that class too.
export function cezveBody(o: THREE.Object3D, pot: string, handle: string, brass: THREE.Material): void {
  const w = POTS.cezve.waist;
  put(o, G.lathe("cezve", [[0, 0], ...w, ...w.map(([r, y]) => [r - 0.0015, y || 0.004] as [number, number]).reverse(), [0, 0.004]]), mat(T.copper, { rough: 0.28, metal: 0.6 }), [0, 0, 0], { name: pot });
  const mid = CEZVE.len / 2;
  put(o, G.box(0.012, 0.006, CEZVE.len), brass, [0, CEZVE.root[1] + Math.sin(CEZVE.rise) * mid, CEZVE.root[2] + Math.cos(CEZVE.rise) * mid], { rot: [-CEZVE.rise, 0, 0], name: handle });
}

// The whisky in its tumbler, `level` (0..1) of its pour deep.
function whiskyGlass(name: string, level: number): THREE.Group {
  const o = g(name);
  const q = TERRACE_PROPS.whisky;
  put(o, G.lathe("terrace.tumbler", [[0, 0], [q.r * 0.9, 0], [q.r * 0.9, 0.006], [q.r, q.h]], 20), glassMat(), [0, 0, 0], { name: "prop.vessel" });
  const h = q.fill * level;
  const r = (y: number) => q.r * 0.9 + (q.r * 0.1 * (y - 0.006)) / (q.h - 0.006);
  put(o, G.cyl(r(0.006 + h) - 0.004, q.r * 0.9 - 0.003, h, 18), mat(T.whisky, { rough: 0.1, opacity: 0.85 }), [0, 0.006 + h / 2, 0], { name: "prop.fill" });
  return o;
}

// The steps a sipped terrace drink is drawn at (`<kind>.f<n>`; the full drink is the kind itself), and the tea glass
// as its brew is poured (`tea_glass.b<n>`: the dark brew up to its share, before the hot water).
export const TERRACE_STEPS = 10;
export const TEA_BREW = 0.4;

export function terraceLevel(kind: string, level: number): string {
  const n = Math.max(1, Math.min(TERRACE_STEPS, Math.round(level * TERRACE_STEPS)));
  return n >= TERRACE_STEPS ? kind : `${kind}.f${n}`;
}

export function brewKind(level: number): string {
  const n = Math.max(0, Math.min(Math.round(TEA_BREW * TERRACE_STEPS), Math.round(level * TERRACE_STEPS)));
  return `tea_glass.b${n}`;
}

export const PROPS: Record<string, PropBuild> = {
  cigarette: cigarette(true),
  cigarette_fresh: cigarette(false),
  cigar: cigar(true),
  cigar_fresh: cigar(false),
  lighter: lighter(false),
  lighter_lit: lighter(true),
  match: match(false),
  match_lit: match(true),
  cigar_cutter: () => {
    const o = g("cigar_cutter");
    const q = TERRACE_PROPS.cutter;
    put(o, G.rbox(q.w, q.h, q.d, 0.004), mat(T.silver, { rough: 0.25, metal: 0.8 }), [0, 0, 0]);
    put(o, G.torus(q.hole, 0.002, 18), mat(T.brassDeep, { rough: 0.3, metal: 0.7 }), [0, q.h / 2 + 0.001, 0], { rot: [Math.PI / 2, 0, 0] });
    return o;
  },
  tea_glass: teaGlass("tea_glass", 1),
  ...Object.fromEntries(Array.from({ length: TERRACE_STEPS - 1 }, (_, i) => {
    const l = (i + 1) / TERRACE_STEPS;
    return [
      [terraceLevel("tea_glass", l), teaGlass(terraceLevel("tea_glass", l), l, false)],
      [terraceLevel("coffee_cup", l), () => coffeeCup(terraceLevel("coffee_cup", l), l)],
      [terraceLevel("whisky_glass", l), () => whiskyGlass(terraceLevel("whisky_glass", l), l)],
    ];
  }).flat()),
  ...Object.fromEntries(Array.from({ length: Math.round(TEA_BREW * TERRACE_STEPS) + 1 }, (_, n) => [`tea_glass.b${n}`, teaGlass(`tea_glass.b${n}`, n / TERRACE_STEPS, true)])),
  tea_glass_brew: teaGlass("tea_glass_brew", 0.4),
  tea_glass_empty: teaGlass("tea_glass_empty", 0),
  tea_saucer: () => {
    const o = g("tea_saucer");
    const q = TERRACE_PROPS.saucer;
    put(o, G.lathe("terrace.saucer", [[0, 0], [q.r * 0.55, 0], [q.r, q.h], [q.r - 0.004, q.h], [q.r * 0.5, 0.004], [0, 0.004]], 22), mat(T.porcelain, { rough: 0.3 }), [0, 0, 0]);
    put(o, G.torus(q.r - 0.006, 0.0015, 22), mat(T.gilt, { rough: 0.3, metal: 0.6 }), [0, q.h - 0.001, 0], { rot: [Math.PI / 2, 0, 0] });
    return o;
  },
  coffee_cup: () => coffeeCup("coffee_cup", 1),
  coffee_saucer: () => {
    const o = g("coffee_saucer");
    const q = TERRACE_PROPS.saucer;
    put(o, G.lathe("terrace.csaucer", [[0, 0], [q.r * 0.5, 0], [q.r * 0.88, q.h * 0.9], [q.r * 0.84, q.h * 0.9], [q.r * 0.45, 0.004], [0, 0.004]], 22), mat(T.porcelain, { rough: 0.3 }), [0, 0, 0]);
    put(o, G.torus(q.r * 0.8, 0.0015, 22), mat(T.cobalt, { rough: 0.4 }), [0, q.h * 0.85, 0], { rot: [Math.PI / 2, 0, 0] });
    return o;
  },
  whisky_glass: () => whiskyGlass("whisky_glass", 1),
  demlik: () => {
    const o = g("demlik");
    const q = TERRACE_PROPS.demlik;
    put(o, G.lathe("terrace.demlik.held", [[0, 0], [q.r * 0.8, 0], [q.r, q.h * 0.35], [q.r * 0.85, q.h * 0.85], [q.r * 0.5, q.h]], 20), mat(T.porcelain, { rough: 0.3 }), [0, 0, 0]);
    put(o, G.torus(q.r * 0.95, 0.003, 20), mat(T.cobalt, { rough: 0.4 }), [0, q.h * 0.4, 0], { rot: [Math.PI / 2, 0, 0] });
    put(o, G.box(0.016, 0.016, 0.06), mat(T.porcelain, { rough: 0.3 }), [0, q.h * 0.45, q.r + 0.02], { rot: [-0.6, 0, 0] });
    put(o, G.torus(0.028, 0.006, 12, Math.PI), mat(T.porcelain, { rough: 0.3 }), [0, q.h * 0.5, -q.r - 0.004], { rot: [0, Math.PI / 2, Math.PI / 2] });
    return o;
  },
  ice_cream_cone_empty: () => {
    const o = g("ice_cream_cone_empty");
    const q = TERRACE_PROPS.cone;
    put(o, G.cone(q.r, q.h, 16), mat(T.wafer, { rough: 0.85 }), [0, q.h / 2, 0], { rot: [Math.PI, 0, 0] });
    put(o, G.torus(q.r - 0.001, 0.0035, 16), mat(T.waferDeep, { rough: 0.85 }), [0, q.h, 0], { rot: [Math.PI / 2, 0, 0] });
    return o;
  },
  ice_cream_cone: () => {
    const o = g("ice_cream_cone");
    const q = TERRACE_PROPS.cone;
    put(o, G.cone(q.r, q.h, 16), mat(T.wafer, { rough: 0.85 }), [0, q.h / 2, 0], { rot: [Math.PI, 0, 0] });
    put(o, G.torus(q.r - 0.001, 0.0035, 16), mat(T.waferDeep, { rough: 0.85 }), [0, q.h, 0], { rot: [Math.PI / 2, 0, 0] });
    put(o, G.sphere(q.scoop, 16, 12), mat(T.pistachio, { rough: 0.6 }), [0, q.h + q.scoop * 0.62, 0], { name: "prop.tip" });
    return o;
  },
  ice_cream_scoop: () => {
    const o = g("ice_cream_scoop");
    const q = TERRACE_PROPS.scoop;
    put(o, G.box(0.012, 0.01, q.len * 0.62), mat(T.brassDeep, { rough: 0.4, metal: 0.5 }), [0, 0, -q.len * 0.12]);
    put(o, G.hemi(q.bowl), M.chrome(), [0, 0, q.len * 0.3], { rot: [Math.PI, 0, 0] });
    return o;
  },
  ice_cream_scoop_full: () => {
    const o = g("ice_cream_scoop_full");
    const q = TERRACE_PROPS.scoop;
    put(o, G.box(0.012, 0.01, q.len * 0.62), mat(T.brassDeep, { rough: 0.4, metal: 0.5 }), [0, 0, -q.len * 0.12]);
    put(o, G.hemi(q.bowl), M.chrome(), [0, 0, q.len * 0.3], { rot: [Math.PI, 0, 0] });
    put(o, G.sphere(TERRACE_PROPS.cone.scoop, 14, 10), mat(T.pistachio, { rough: 0.6 }), [0, 0.004, q.len * 0.3]);
    return o;
  },
};
