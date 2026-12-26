import * as THREE from "three";
import { G, M, mat, put } from "../../../../items/kit";
import { arrow } from "./arrow";
import { BOW_SOFT } from "../../../../scene/theme";
import { PROP_TONES as T } from "./tones";
import { BOW as B, ARROW as A } from "./sizes";

export type Bow = {
  group: THREE.Group;
  nock: THREE.Vector3;
  rest: THREE.Vector3;
  pin: THREE.Vector3;
  tips: [THREE.Vector3, THREE.Vector3];
  arrow: THREE.Group | null;
};

const ALONG: [number, number, number] = [-Math.PI / 2, 0, 0];

function bar(parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material, name: string): THREE.Mesh {
  const d = b.clone().sub(a);
  const mesh = put(parent, G.cyl(r, r, d.length(), 8), m, [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2], { name, shadow: false });
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return mesh;
}

const PROFILE: [number, number, number, number, number][] = [
  [0.3175, -0.06, 0.06, 0.044, 0],
  [0.25, -0.056, 0.05, 0.034, 0],
  [0.175, -0.05, 0.05, 0.032, 0],
  [0.03, -0.042, 0.05, 0.018, 0.007],
  [-0.01, -0.034, 0.056, 0.034, 0],
  [-0.09, -0.032, 0.054, 0.034, 0],
  [-0.12, -0.042, 0.05, 0.032, 0],
  [-0.25, -0.056, 0.05, 0.034, 0],
  [-0.3175, -0.06, 0.06, 0.044, 0],
];

const SOFT = BOW_SOFT;

function tone(c: string, soft: boolean): string {
  return soft ? `#${new THREE.Color(c).lerp(new THREE.Color(SOFT.toward), SOFT.amount).getHexString()}` : c;
}

function riser(g: THREE.Group, soft: boolean, lod = false): void {
  const body = mat(tone(T.riser, soft), { rough: 0.32, metal: 0.45 });
  const face = mat(tone(T.riserFace, soft), { rough: 0.3, metal: 0.5 });
  const accent = mat(tone(T.riserAccent, soft), { rough: 0.3, metal: 0.4 });
  const grip = mat(tone(T.grip, soft), { rough: 0.7 });
  for (let i = 0; i + 1 < PROFILE.length; i++) {
    const [y0, z0, d0, w0, x0] = PROFILE[i];
    const [y1, z1, d1, w1, x1] = PROFILE[i + 1];
    const len = Math.hypot(y1 - y0, z1 - z0) + 0.012;
    const w = Math.min(w0, w1);
    const x = w === w0 ? x0 : x1;
    const m = put(g, G.bev(w, len, Math.min(d0, d1), 0.005), body, [x, (y0 + y1) / 2, (z0 + z1) / 2], { name: "bow.riser" });
    m.rotation.x = Math.atan2(z1 - z0, y1 - y0);
    for (const side of [-1, 1]) {
      const hi = put(g, G.box(0.0012, len * 0.9, Math.min(d0, d1) * 0.45), face, [x + side * (w / 2 + 0.0005), (y0 + y1) / 2, (z0 + z1) / 2 + 0.008], { name: "bow.facet", shadow: false });
      hi.rotation.x = m.rotation.x;
    }
    if (w > 0.03) {
      const st = put(g, G.box(0.0016, len * 0.8, 0.008), accent, [x + w / 2 + 0.0012, (y0 + y1) / 2, (z0 + z1) / 2 - 0.012], { name: "bow.accent", shadow: false });
      st.rotation.x = m.rotation.x;
    }
  }
  const gy = B.grip.y;
  put(g, G.bev(B.grip.w, gy[1] - gy[0], 0.05, 0.01), grip, [0, (gy[0] + gy[1]) / 2, -0.02], { name: "bow.grip" });
  put(g, G.bev(B.grip.w * 0.9, 0.06, 0.026, 0.009), grip, [0, gy[0] + 0.045, 0.0], { rot: [0.3, 0, 0], name: "bow.grip" });
  for (const s of [1, -1]) {
    const y = s * B.pocket;
    put(g, G.bev(0.048, 0.054, 0.066, 0.008), face, [0, y, -0.062], { name: "bow.pocket" });
    put(g, G.cyl(0.0065, 0.0065, 0.012, 8), accent, [0, y - s * 0.006, -0.027], { rot: [Math.PI / 2, 0, 0], name: "bow.bolt", shadow: false });
  }
  if (lod) return;
  const r = B.rest;
  put(g, G.bev(0.014, 0.0025, 0.018, 0.0006), mat(T.rest, { rough: 0.4 }), [r.x - 0.003, r.y - 0.003, -0.03], { name: "bow.rest", shadow: false });
  put(g, G.cyl(0.0035, 0.0035, 0.02, 8), M.chrome(), [r.x + 0.002, r.y + 0.003, -0.042], { rot: [0, 0, Math.PI / 2], name: "bow.plunger", shadow: false });
}

function limb(g: THREE.Group, s: 1 | -1, draw: number, soft: boolean, lod = false): THREE.Vector3 {
  const back = mat(tone(T.limb, soft), { rough: 0.35 });
  const face = mat(tone(T.limbFace, soft), { rough: 0.35, metal: 0.2 });
  const tipM = mat(tone(T.limbTip, soft), { rough: 0.4 });
  const L = B.limb;
  let p = new THREE.Vector3(0, s * (B.pocket + 0.015), -0.062);
  L.lens.forEach((len, i) => {
    const a = THREE.MathUtils.degToRad(L.braced[i] + (L.drawn[i] - L.braced[i]) * draw);
    const dir = new THREE.Vector3(0, s * Math.cos(a), Math.sin(a));
    const mid = p.clone().addScaledVector(dir, len / 2);
    const rot: [number, number, number] = [s * a, 0, 0];
    put(g, G.bev(L.widths[i], len + 0.004, L.thick, 0.002), i === L.lens.length - 1 && !lod ? tipM : back, [mid.x, mid.y, mid.z], { rot, name: "bow.limb" });
    if (i < L.lens.length - 1) {
      const off = new THREE.Vector3(0, -s * Math.sin(a), Math.cos(a)).multiplyScalar(-L.thick / 2 - 0.0006);
      put(g, G.bev(L.widths[i] * 0.7, len, 0.0016, 0.0005), face, [mid.x + off.x, mid.y + off.y, mid.z + off.z], { rot, name: "bow.limbface", shadow: false });
    }
    p = p.addScaledVector(dir, len);
  });
  return p;
}

export function nockAt(draw: number): THREE.Vector3 {
  const full = B.draw - 0.044;
  return new THREE.Vector3(0, B.rest.y + 0.006, B.brace + (full - B.brace) * draw);
}

export function bow(o: { draw?: number; nock?: THREE.Vector3; arrowTone?: string | null; sight?: boolean; arm?: boolean; stabiliser?: boolean; ghost?: boolean; soft?: boolean; strings?: boolean; lod?: boolean } = {}): Bow {
  const g = new THREE.Group();
  g.name = "bow";
  const full = B.draw - 0.044;
  const draw = o.draw ?? (o.nock ? THREE.MathUtils.clamp((o.nock.z - B.brace) / (full - B.brace), 0, 1) : 0);
  const soft = o.soft ?? false;
  const lod = o.lod ?? false;
  riser(g, soft, lod);
  const top = limb(g, 1, draw, soft, lod);
  const bottom = limb(g, -1, draw, soft, lod);
  const nock = o.nock ? o.nock.clone() : nockAt(draw);
  const cord = mat(T.string, o.ghost ? { rough: 0.6, opacity: 0.22 } : { rough: 0.6 });
  const serving = mat(T.serving, o.ghost ? { rough: 0.6, opacity: 0.22 } : { rough: 0.6 });
  if (o.strings ?? true) {
    bar(g, top, nock, B.string / 2, cord, "bow.string");
    bar(g, bottom, nock, B.string / 2, cord, "bow.string");
    const up = top.clone().sub(nock).normalize();
    const dn = bottom.clone().sub(nock).normalize();
    bar(g, nock.clone().addScaledVector(up, 0.002), nock.clone().addScaledVector(up, 0.06), B.string * 0.7, serving, "bow.serving");
    bar(g, nock.clone().addScaledVector(dn, 0.002), nock.clone().addScaledVector(dn, 0.07), B.string * 0.7, serving, "bow.serving");
  }
  const sv = B.sight;
  const pin = new THREE.Vector3(sv.x, sv.y + sv.pinY, -0.06 - sv.reach);
  if (o.sight ?? true) {
    const dark = mat(tone(T.sightDark, soft), { rough: 0.4, metal: 0.4 });
    put(g, G.bev(0.008, 0.014, 0.014, 0.002), dark, [0.012, sv.y, -0.07], { name: "bow.sight" });
    put(g, G.bev(0.007, 0.009, sv.reach, 0.0015), dark, [0.012, sv.y, -0.07 - sv.reach / 2], { name: "bow.sight" });
    put(g, G.bev(0.006, 0.12, 0.008, 0.0015), dark, [0.012, sv.y - 0.02, -0.07 - sv.reach], { name: "bow.sight" });
    if (o.arm ?? true) put(g, G.bev(Math.abs(sv.x - 0.012) - 0.012, 0.0024, 0.004, 0.0008), dark, [0.012 + (sv.x - 0.012) / 2 + 0.006, pin.y, pin.z], { name: "bow.sight" });
    const o2 = sv.aperture;
    const t = 0.0009;
    for (const [w, h, x, y] of lod ? [] : [
      [o2 * 2 + t, t, 0, o2],
      [o2 * 2 + t, t, 0, -o2],
      [t, o2 * 2, o2, 0],
      [t, o2 * 2, -o2, 0],
    ] as [number, number, number, number][])
      put(g, G.box(w, h, 0.002), dark, [pin.x + x, pin.y + y, pin.z], { name: "bow.aperture", shadow: false });
        if (!lod) put(g, G.box(0.0022, 0.0022, 0.0016), M.glow(T.pin, 2.6), [pin.x, pin.y, pin.z], { name: "fx.pin", shadow: false });
  }
  if (o.stabiliser ?? true) {
    const st = B.stabiliser;
    const sm = mat(tone(T.stabiliser, soft), { rough: 0.35, metal: 0.3 });
    put(g, G.cyl(st.r, st.r, st.len, 8), sm, [0, st.y, -0.06 - st.len / 2], { rot: ALONG, name: "bow.stabiliser" });
    put(g, G.cyl(st.r * 1.9, st.r * 1.9, st.weight, 8), mat(T.weight, { rough: 0.25, metal: 0.85 }), [0, st.y, -0.06 - st.len - st.weight / 2], { rot: ALONG, name: "bow.weight" });
  }
  const rest = new THREE.Vector3(B.rest.x, B.rest.y, -0.032);
  let shaft: THREE.Group | null = null;
  if (o.arrowTone) {
    shaft = arrow(o.arrowTone, "bow.arrow");
    const from = new THREE.Vector3(B.rest.x * 0.4, nock.y, nock.z);
    const dir = rest.clone().sub(from).normalize();
    shaft.position.copy(from);
    shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
    g.add(shaft);
  }
  void A;
  return { group: g, nock, rest, pin, tips: [top, bottom], arrow: shaft };
}

export type BowRig = {
  group: THREE.Group;
  set(draw: number, nock?: THREE.Vector3): void;
  nock(): THREE.Vector3;
  rest: THREE.Vector3;
  pin: THREE.Vector3;
  arrow: THREE.Group | null;
};

export const BOW_STATES = [0, 1 / 3, 2 / 3, 1];

export function createBow(o: { arrowTone?: string | null; sight?: boolean; arm?: boolean; stabiliser?: boolean; ghost?: boolean; soft?: boolean; lod?: boolean; flat?: (g: THREE.Object3D, name: string) => THREE.Object3D } = {}): BowRig {
  const group = new THREE.Group();
  group.name = "bow.rig";
  const flat = o.flat ?? ((g: THREE.Object3D) => g);
  const states = BOW_STATES.map((k) => {
    const b = bow({ draw: k, arrowTone: null, sight: o.sight, arm: o.arm, stabiliser: o.stabiliser, soft: o.soft, lod: o.lod, strings: false });
    const shown = flat(b.group, `bow.state${k.toFixed(2)}`);
    shown.visible = false;
    group.add(shown);
    return { k, g: shown, tips: b.tips, pin: b.pin, rest: b.rest };
  });
  const cord = mat(T.string, o.ghost ? { rough: 0.6, opacity: 0.22 } : { rough: 0.6 });
  const unit = G.cyl(B.string / 2, B.string / 2, 1, 8);
  const strands = [0, 1].map(() => {
    const m = new THREE.Mesh(unit, cord);
    m.name = "bow.string";
    group.add(m);
    return m;
  });
  let shaft: THREE.Group | null = null;
  if (o.arrowTone) {
    shaft = flat(arrow(o.arrowTone, "bow.arrow"), "bow.arrow") as THREE.Group;
    group.add(shaft);
  }
  let at = nockAt(0);
  const rest = states[0].rest.clone();
  const set = (draw: number, nock?: THREE.Vector3) => {
    const d = THREE.MathUtils.clamp(draw, 0, 1);
    let best = states[0];
    for (const s of states) if (Math.abs(s.k - d) < Math.abs(best.k - d)) best = s;
    for (const s of states) s.g.visible = s === best;
    at = nock ? nock.clone() : nockAt(d);
    best.tips.forEach((tip, i) => {
      const dir = tip.clone().sub(at);
      const m = strands[i];
      m.position.copy(at).addScaledVector(dir, 0.5);
      m.scale.set(1, dir.length(), 1);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    });
    if (shaft) {
      const from = new THREE.Vector3(B.rest.x * 0.4, at.y, at.z);
      shaft.position.copy(from);
      shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), rest.clone().sub(from).normalize());
    }
  };
  set(0);
  return { group, set, nock: () => at.clone(), rest, pin: states[0].pin.clone(), arrow: shaft };
}
