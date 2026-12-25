import * as THREE from "three";
import { G, M, mat, put } from "../../items/kit";
import { TONES } from "../../scene/theme";
import type { PropBuild } from "./core";

const T = TONES.care;

export const CARE_PROPS = {
  razor: { len: 0.105, r: 0.0062, neck: 0.018, head: { w: 0.042, h: 0.008, d: 0.014 }, tilt: 0.5 },
  trimmer: { len: 0.13, r: 0.0145, head: { w: 0.036, h: 0.011, d: 0.016 } },
  comb: { len: 0.18, handle: 0.072, h: 0.012, t: 0.004, teeth: 0.016, gap: 0.0045 },
  dryer: { r: 0.036, back: 0.075, front: 0.11, nozzle: 0.035, handle: 0.12, hr: 0.015, tilt: 0.22 },
  jar: { r: 0.032, h: 0.034, lid: 0.012 },
  mask: { r: 0.038, h: 0.04, lid: 0.013 },
  brush: { len: 0.155, r: 0.0042, ferrule: 0.022, tuft: 0.026, puff: 0.011 },
  compact: { r: 0.034, h: 0.012 },
  clipper: { len: 0.058, w: 0.014, t: 0.006, lever: 0.05 },
  polish: { w: 0.026, h: 0.034, d: 0.02, cap: 0.034, capR: 0.0075, stem: 0.03 },
  perfume: { w: 0.05, h: 0.062, d: 0.03, neck: 0.012, cap: 0.024, capR: 0.013 },
  can: { r: 0.024, h: 0.12, cap: 0.03 },
};

export const CARE_GRIP = {
  razor: [0, 0, -0.025] as [number, number, number],
  trimmer: [0, 0, -0.02] as [number, number, number],
  comb: [0, 0, -0.04] as [number, number, number],
  dryer: [0, -0.075, -0.01] as [number, number, number],
  jar: [0, 0.06, 0] as [number, number, number],
  palm: [0, 0.017, 0] as [number, number, number],
  brush: [0, 0, -0.05] as [number, number, number],
  compact: [0, 0.05, 0] as [number, number, number],
  clipper: [0, 0.045, -0.01] as [number, number, number],
  polish: [0, 0.075, 0] as [number, number, number],
  perfume: [0, 0.09, 0] as [number, number, number],
  can: [0, 0.07, 0] as [number, number, number],
};

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

function finish(o: THREE.Group): THREE.Group {
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh && !c.name) c.name = "prop.part";
  });
  return o;
}

const along: [number, number, number] = [Math.PI / 2, 0, 0];
const brass = () => mat(T.brass, { rough: 0.32, metal: 0.4 });
const glass = (tone: string) => mat(tone, { rough: 0.06, opacity: 0.55, side: THREE.DoubleSide });

export function razor(name = "razor"): THREE.Group {
  const o = g(name);
  const q = CARE_PROPS.razor;
  put(o, G.cyl(q.r, q.r * 0.8, q.len, 14), mat(T.grip, { rough: 0.45, metal: 0.3 }), [0, 0, 0], { rot: along, name: "prop.handle" });
  put(o, G.cyl(q.r * 1.08, q.r * 1.08, 0.012, 14), brass(), [0, 0, -q.len / 2 + 0.006], { rot: along });
  put(o, G.cyl(q.r * 0.7, q.r * 0.5, q.neck, 10), M.chrome(), [0, q.neck * 0.25, q.len / 2 + q.neck * 0.45], { rot: [Math.PI / 2 - q.tilt, 0, 0] });
  const head = new THREE.Group();
  head.position.set(0, q.neck * 0.55, q.len / 2 + q.neck);
  head.rotation.x = -q.tilt;
  o.add(head);
  put(head, G.rbox(q.head.w, q.head.h, q.head.d, 0.003), M.chrome(), [0, 0, 0], { name: "prop.tip" });
  put(head, G.box(q.head.w - 0.006, 0.0015, q.head.d * 0.55), mat(T.blade, { rough: 0.15, metal: 0.9 }), [0, q.head.h / 2 + 0.0008, 0]);
  return finish(o);
}

export function trimmer(name = "trimmer"): THREE.Group {
  const o = g(name);
  const q = CARE_PROPS.trimmer;
  put(o, G.capsule(q.r, q.len - 2 * q.r), mat(T.grip, { rough: 0.4, metal: 0.25 }), [0, 0, 0], { rot: along, name: "prop.handle" });
  put(o, G.cyl(q.r + 0.0008, q.r + 0.0008, 0.016, 16), brass(), [0, 0, -0.02], { rot: along });
  put(o, G.circle(0.003, 12), M.glow(T.bulb, 1.4), [0, q.r + 0.0006, -0.035], { rot: [-Math.PI / 2, 0, 0], name: "glow.trimmer" });
  put(o, G.rbox(q.head.w, q.head.h, q.head.d, 0.003), M.chrome(), [0, 0.002, q.len / 2 + q.head.d / 2 - 0.004], { name: "prop.tip" });
  for (let k = 0; k < 7; k++) put(o, G.box(0.0022, q.head.h * 0.7, 0.006), mat(T.blade, { rough: 0.2, metal: 0.8 }), [-q.head.w / 2 + 0.004 + k * ((q.head.w - 0.008) / 6), 0.002, q.len / 2 + q.head.d - 0.002]);
  return finish(o);
}

export function comb(name = "comb"): THREE.Group {
  const o = g(name);
  const q = CARE_PROPS.comb;
  const tone = mat(T.comb, { rough: 0.35 });
  put(o, G.box(q.t, q.h, q.handle), tone, [0, 0, -q.len / 2 + q.handle / 2], { name: "prop.handle" });
  const teethLen = q.len - q.handle;
  put(o, G.box(q.t, q.h * 0.55, teethLen), tone, [0, q.h * 0.22, -q.len / 2 + q.handle + teethLen / 2]);
  const n = Math.floor(teethLen / q.gap);
  const tooth = G.box(q.t * 0.8, q.teeth, 0.0018);
  for (let k = 0; k < n; k++) put(o, tooth, tone, [0, q.h * 0.22 - q.h * 0.275 - q.teeth / 2, -q.len / 2 + q.handle + q.gap * (k + 0.5)]);
  put(o, G.box(q.t * 0.8, q.teeth * 0.2, teethLen), tone, [0, q.h * 0.22 - q.h * 0.275 - q.teeth * 0.9, -q.len / 2 + q.handle + teethLen / 2], { name: "prop.tip" });
  put(o, G.box(q.t + 0.0004, 0.002, 0.012), brass(), [0, 0, -q.len / 2 + q.handle - 0.006]);
  return finish(o);
}

export function hairDryer(name = "hair_dryer"): THREE.Group {
  const o = g(name);
  const q = CARE_PROPS.dryer;
  const shell = mat(T.dryer, { rough: 0.3 });
  const trim = mat(T.dryerTrim, { rough: 0.35, metal: 0.3 });
  put(o, G.cyl(q.r, q.r, q.back + q.front, 24), shell, [0, 0, (q.front - q.back) / 2], { rot: along, name: "prop.handle" });
  put(o, G.cyl(q.r * 0.82, q.r, 0.012, 24), trim, [0, 0, -q.back - 0.006], { rot: along });
  put(o, G.circle(q.r * 0.7, 24), M.dark(), [0, 0, -q.back - 0.0125], { rot: [0, Math.PI, 0] });
  put(o, G.cyl(q.r * 0.62, q.r * 0.9, q.nozzle, 24), trim, [0, 0, q.front + q.nozzle / 2], { rot: along, name: "prop.tip" });
  put(o, G.circle(q.r * 0.55, 20), M.dark(), [0, 0, q.front + q.nozzle + 0.0005]);
  const handle = new THREE.Group();
  handle.position.set(0, -q.r * 0.6, -0.01);
  handle.rotation.x = q.tilt;
  o.add(handle);
  put(handle, G.capsule(q.hr, q.handle - 2 * q.hr), shell, [0, -q.handle / 2, 0], { name: "prop.grip" });
  put(handle, G.box(0.012, 0.022, 0.006), trim, [0, -0.03, q.hr], { name: "prop.grip" });
  put(handle, G.cyl(q.hr * 0.9, q.hr * 0.9, 0.006, 12), brass(), [0, -q.handle + 0.006, 0], { name: "prop.grip" });
  return finish(o);
}

function jarBody(o: THREE.Object3D, q: { r: number; h: number }, key: string, tone: string, fill: string): void {
  put(o, G.lathe(`care.${key}`, [[0, 0], [q.r * 0.92, 0], [q.r, q.h * 0.16], [q.r, q.h * 0.86], [q.r * 0.9, q.h], [q.r * 0.86, q.h]], 24), mat(tone, { rough: 0.22 }), [0, 0, 0], { name: "prop.vessel" });
  put(o, G.cyl(q.r * 0.84, q.r * 0.84, 0.003, 22), mat(fill, { rough: 0.7 }), [0, q.h - 0.004, 0], { name: "prop.fill" });
}

export function lid(key: string, q: { r: number; lid: number }, tone: string): THREE.Group {
  const o = g(key);
  put(o, G.cyl(q.r * 1.02, q.r * 1.02, q.lid, 24), mat(tone, { rough: 0.25, metal: 0.55 }), [0, q.lid / 2, 0]);
  put(o, G.cyl(q.r * 0.7, q.r * 0.7, 0.0012, 22), mat(T.jar, { rough: 0.3 }), [0, q.lid + 0.0006, 0]);
  return finish(o);
}

export function creamJar(name = "cream_jar"): THREE.Group {
  const o = g(name);
  jarBody(o, CARE_PROPS.jar, "jar", T.jar, T.cream);
  return finish(o);
}

export function maskJar(name = "mask_jar"): THREE.Group {
  const o = g(name);
  jarBody(o, CARE_PROPS.mask, "mask", T.lacquer, T.clay);
  return finish(o);
}

export function makeupBrush(name = "makeup_brush", dusted = false): THREE.Group {
  const o = g(name);
  const q = CARE_PROPS.brush;
  const stem = q.len - q.ferrule - q.tuft;
  put(o, G.cyl(q.r * 0.75, q.r * 1.15, stem, 12), mat(T.cap, { rough: 0.3 }), [0, 0, -q.len / 2 + stem / 2], { rot: along, name: "prop.handle" });
  put(o, G.cyl(q.r * 1.3, q.r * 1.15, q.ferrule, 12), brass(), [0, 0, -q.len / 2 + stem + q.ferrule / 2], { rot: along });
  const tuftZ = q.len / 2 - q.tuft / 2;
  put(o, G.cyl(q.puff, q.r * 1.3, q.tuft * 0.7, 14), mat(T.bristle, { rough: 0.95 }), [0, 0, tuftZ - q.tuft * 0.12], { rot: along });
  put(o, G.sphere(q.puff, 14, 10), mat(dusted ? T.blush : T.bristle, { rough: 0.95 }), [0, 0, tuftZ + q.tuft * 0.22], { scale: [1, 1, 1.15], name: "prop.tip" });
  return finish(o);
}

export function compact(name = "compact"): THREE.Group {
  const o = g(name);
  const q = CARE_PROPS.compact;
  put(o, G.cyl(q.r, q.r, q.h, 28), brass(), [0, q.h / 2, 0], { name: "prop.vessel" });
  put(o, G.cyl(q.r * 0.82, q.r * 0.82, 0.002, 26), mat(T.blush, { rough: 0.9 }), [0, q.h + 0.0008, 0], { name: "prop.fill" });
  const hinge = new THREE.Group();
  hinge.position.set(0, q.h, -q.r);
  hinge.rotation.x = -1.95;
  o.add(hinge);
  put(hinge, G.cyl(q.r, q.r, 0.006, 28), brass(), [0, 0.003, q.r], { name: "prop.lid" });
  put(hinge, G.circle(q.r * 0.84, 26), mat(T.mirror, { rough: 0.05, metal: 0.6 }), [0, -0.0004, q.r], { rot: [Math.PI / 2, 0, 0], name: "prop.lid" });
  return finish(o);
}

export function clipper(name = "nail_clipper"): THREE.Group {
  const o = g(name);
  const q = CARE_PROPS.clipper;
  const steel = mat(T.blade, { rough: 0.2, metal: 0.85 });
  put(o, G.rbox(q.w, q.t * 0.6, q.len, 0.002), steel, [0, -q.t * 0.3, 0], { name: "prop.handle" });
  put(o, G.rbox(q.w, q.t * 0.6, q.len * 0.92, 0.002), steel, [0, q.t * 0.35, -q.len * 0.04], { rot: [0.05, 0, 0] });
  put(o, G.box(q.w * 0.9, q.t * 1.4, 0.004), steel, [0, 0, q.len / 2 - 0.002], { name: "prop.tip" });
  put(o, G.rbox(q.w * 0.85, 0.0025, q.lever, 0.001), brass(), [0, q.t * 0.95, -q.len * 0.08], { rot: [0.16, 0, 0] });
  put(o, G.cyl(0.0024, 0.0024, q.t * 1.6, 10), brass(), [0, 0.0015, q.len * 0.32]);
  return finish(o);
}

export function polishBottle(name = "polish_bottle", open = false): THREE.Group {
  const o = g(name);
  const q = CARE_PROPS.polish;
  put(o, G.rbox(q.w, q.h, q.d, 0.006), glass(T.glassPink), [0, q.h / 2, 0], { name: "prop.vessel" });
  put(o, G.rbox(q.w - 0.006, q.h * 0.72, q.d - 0.006, 0.004), mat(T.polish, { rough: 0.2 }), [0, q.h * 0.4, 0], { name: "prop.fill" });
  put(o, G.cyl(0.0065, 0.0075, 0.006, 14), glass(T.glassPink), [0, q.h + 0.003, 0]);
  if (!open) put(o, G.cyl(q.capR, q.capR * 0.92, q.cap, 16), mat(T.cap, { rough: 0.2, metal: 0.2 }), [0, q.h + 0.006 + q.cap / 2, 0], { name: "prop.cap" });
  return finish(o);
}

export function polishBrush(name = "polish_brush"): THREE.Group {
  const o = g(name);
  const q = CARE_PROPS.polish;
  put(o, G.cyl(q.capR, q.capR * 0.92, q.cap, 16), mat(T.cap, { rough: 0.2, metal: 0.2 }), [0, 0, -q.cap / 2 + 0.004], { rot: along, name: "prop.handle" });
  put(o, G.cyl(0.0012, 0.0014, q.stem, 8), mat(T.cap, { rough: 0.4 }), [0, 0, 0.004 + q.stem / 2], { rot: along });
  put(o, G.box(0.005, 0.0022, 0.008), mat(T.polish, { rough: 0.2 }), [0, 0, 0.004 + q.stem + 0.003], { name: "prop.tip" });
  return finish(o);
}

export function perfumeBottle(name = "perfume_bottle"): THREE.Group {
  const o = g(name);
  const q = CARE_PROPS.perfume;
  put(o, G.rbox(q.w, q.h, q.d, 0.008), glass(T.glassAmber), [0, q.h / 2, 0], { name: "prop.vessel" });
  put(o, G.rbox(q.w - 0.012, q.h * 0.62, q.d - 0.01, 0.005), mat(T.glassAmber, { rough: 0.15, opacity: 0.85 }), [0, q.h * 0.36, 0], { name: "prop.fill" });
  put(o, G.cyl(0.006, 0.006, q.neck, 12), brass(), [0, q.h + q.neck / 2, 0]);
  put(o, G.rbox(q.cap * 1.05, q.cap * 0.85, q.capR * 1.6, 0.005), brass(), [0, q.h + q.neck + q.cap * 0.42, 0], { name: "prop.tip" });
  put(o, G.circle(0.0018, 8), M.dark(), [0, q.h + q.neck + q.cap * 0.5, q.capR * 0.8 + 0.0002]);
  return finish(o);
}

export function foamCan(name = "foam_can"): THREE.Group {
  const o = g(name);
  const q = CARE_PROPS.can;
  put(o, G.cyl(q.r, q.r, q.h, 24), mat(T.dryer, { rough: 0.3, metal: 0.2 }), [0, q.h / 2, 0], { name: "prop.vessel" });
  put(o, G.cyl(q.r + 0.0005, q.r + 0.0005, q.h * 0.4, 24), mat(T.grip, { rough: 0.4 }), [0, q.h * 0.45, 0], { name: "prop.label" });
  put(o, G.cyl(q.r * 0.92, q.r, 0.012, 24), M.chrome(), [0, q.h + 0.006, 0], { name: "prop.rim" });
  put(o, G.cyl(q.r * 0.55, q.r * 0.7, q.cap * 0.5, 18), mat(T.brass, { rough: 0.32, metal: 0.4 }), [0, q.h + 0.012 + q.cap * 0.25, 0], { name: "prop.tip" });
  put(o, G.box(0.006, 0.006, 0.014), M.dark(), [0, q.h + 0.012 + q.cap * 0.45, q.r * 0.5], { name: "prop.nozzle" });
  return finish(o);
}

export const PROPS: Record<string, PropBuild> = {
  razor: () => razor(),
  trimmer: () => trimmer(),
  comb: () => comb(),
  hair_dryer: () => hairDryer(),
  cream_jar: () => creamJar(),
  cream_jar_closed: () => {
    const o = creamJar("cream_jar_closed");
    const l = lid("cream_lid", CARE_PROPS.jar, T.lid);
    l.position.y = CARE_PROPS.jar.h;
    o.add(l);
    return finish(o);
  },
  cream_lid: () => lid("cream_lid", CARE_PROPS.jar, T.lid),
  mask_jar: () => maskJar(),
  mask_jar_closed: () => {
    const o = maskJar("mask_jar_closed");
    const l = lid("mask_lid", CARE_PROPS.mask, T.brass);
    l.position.y = CARE_PROPS.mask.h;
    o.add(l);
    return finish(o);
  },
  mask_lid: () => lid("mask_lid", CARE_PROPS.mask, T.brass),
  makeup_brush: () => makeupBrush(),
  makeup_brush_dusted: () => makeupBrush("makeup_brush_dusted", true),
  compact: () => compact(),
  nail_clipper: () => clipper(),
  polish_bottle: () => polishBottle(),
  polish_bottle_open: () => polishBottle("polish_bottle_open", true),
  polish_brush: () => polishBrush(),
  perfume_bottle: () => perfumeBottle(),
  foam_can: () => foamCan(),
  foam: () => {
    const o = g("foam");
    const m = mat(T.foam, { rough: 0.95 });
    for (const [x, y, z, r] of [
      [0, 0, 0, 0.018],
      [0.012, 0.004, 0.006, 0.012],
      [-0.01, 0.003, -0.004, 0.013],
      [0.002, 0.012, 0.002, 0.011],
    ] as [number, number, number, number][])
      put(o, G.sphere(r, 12, 8), m, [x, y, z], { name: "prop.foam", shadow: false });
    return o;
  },
  perfume_mist: () => {
    const o = g("perfume_mist");
    const m = mat(T.foam, { rough: 0.9, opacity: 0.32, depthWrite: false });
    for (const [x, y, z, r] of [
      [0, 0, 0.02, 0.018],
      [0.008, 0.006, 0.045, 0.026],
      [-0.01, -0.004, 0.07, 0.032],
      [0.004, 0.01, 0.095, 0.036],
    ] as [number, number, number, number][])
      put(o, G.sphere(r, 12, 8), m, [x, y, z], { name: "fx.mist", shadow: false });
    return finish(o);
  },
};
