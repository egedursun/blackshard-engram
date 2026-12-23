import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { HELIX } from "../../../items/command/lab";
import { ISO } from "../../../scene/camera";
import type { Frame } from "../../frame";
import { leanBody } from "../../stance";
import { bump, num, ramp, vec } from "../kit";
import type { FxState, Kit, Live, Spot } from "../types";
import { crouch, effect, palmLocal, reach, tool } from "./common";

export const DNA = {
  overview: 3.6,
  traits: 3.2,
  risks: 3.6,
  clinvar: 3.4,
  drug: 3.0,
  lookup: 3.2,
  forward: 0.2,
  glass: HELIX.tubeR + 0.03,
  gripAngle: 0.55,
  push: 0.24,
  lean: 0.35,
  traitRungs: [15, 17, 19],
  riskRungs: [11, 16, 22],
  riskBend: 0.5,
  clinvarRungs: [16, 19],
  drugRungs: [15, 18],
  lookupRungs: [7, 16, 23],
  screen: { y: 0.814, z: 0.321, tilt: 0.55 },
  yellow: "#ffd45c",
  red: "#ef5b5b",
  rungGlow: 2.6,
  icon: [-0.34, 0.08, -0.12] as Vec3,
  iconScale: 2.6,
  console: 0.15,
  consoleCrouch: 0.27,
  crouchFrom: 1.3,
  crouchGain: 0.3,
};

export function rungY(k: number): number {
  return HELIX.from + (k / (HELIX.steps - 1)) * (HELIX.to - HELIX.from);
}

export function rungAngle(k: number): number {
  return (k / (HELIX.steps - 1)) * HELIX.turns * Math.PI * 2;
}

const TOUCH = [{ body: /^hand\./, part: /^(helix\.glass|screen\.dna|helix\.bezel)$/ }];

function m(s: Spot, x: number, y: number, z: number): Vec3 {
  return s.model(x, y, z);
}

function onGlass(s: Spot, angle: number, y: number, r = DNA.glass): Vec3 {
  return m(s, Math.sin(angle) * r, y, Math.cos(angle) * r);
}

function pick(list: number[], cycle: number): number {
  return list[((cycle % list.length) + list.length) % list.length];
}

function base(f: Frame, amount = DNA.lean): Frame {
  f.body = leanBody(f.body, amount);
  return f;
}

function overviewSpin(t: number): number {
  const k = Math.min(1, Math.max(0, (t - 0.5) / 2.3));
  return Math.PI * 2 * (1 - Math.pow(1 - k, 2.4));
}

const overview = tool({
  id: "dna_overview",
  item: "dna_helix",
  allow: TOUCH,
  loop: DNA.overview,
  offset: { right: 0, forward: DNA.forward },
  pose(_ctx, s, f, t) {
    base(f);
    const L = DNA.overview;
    const push = num(t, [
      [0, 0],
      [0.45, 0],
      [1.25, 1],
      [1.6, 1],
      [2.2, 0],
      [L, 0],
    ]);
    const grip = bump(t, 0.1, 1.5, 0.9);
    const y = 1.24;
    const a = DNA.gripAngle;
    const shift = -DNA.push * push;
    const out = 0.06 * (1 - grip);
    f.hands.L = reach(onGlass(s, -a + shift, y, DNA.glass + out), "L", { elbow: [0.9, -0.8, -0.3], wrist: [0, 0, -0.5] });
    f.hands.R = reach(onGlass(s, a + shift, y, DNA.glass + out), "R", { elbow: [-0.9, -0.8, -0.3], wrist: [0, 0, 0.5] });
    f.look = { p: m(s, 0, num(t, [[0, 1.2], [1.6, 1.2], [2.4, 1.7], [3.2, 1.2], [L, 1.2]]), 0), w: 1 };
    return f;
  },
});

function touchPose(s: Spot, f: Frame, t: number, rung: number, from: number, to: number, period: number): Frame {
  const k = num(t, [
    [0, 0],
    [from, 0],
    [from + 0.45, 1],
    [to, 1],
    [to + 0.5, 0],
    [period, 0],
  ]);
  const y = rungY(rung);
  crouch(f, Math.min(0.5, Math.max(0, DNA.crouchFrom - y)) * DNA.crouchGain * k);
  const rest: Vec3 = [0.18, 1.0, DNA.glass + 0.22];
  const at: Vec3 = [0.06, y, DNA.glass + 0.012];
  const p: Vec3 = [rest[0] + (at[0] - rest[0]) * k, rest[1] + (at[1] - rest[1]) * k, rest[2] + (at[2] - rest[2]) * k];
  f.hands.R = reach(m(s, p[0], p[1], p[2]), "R", { elbow: [-0.9, -0.8, -0.3], wrist: [0.2, 0, 0.2] });
  return f;
}

const traits = tool({
  id: "dna_traits",
  item: "dna_helix",
  allow: TOUCH,
  loop: DNA.traits,
  offset: { right: 0, forward: DNA.forward },
  pose(_ctx, s, f, t, cycle) {
    const rung = pick(DNA.traitRungs, cycle);
    base(f, DNA.lean + (rungY(rung) < 0.9 ? 0.4 : 0));
    touchPose(s, f, t, rung, 0.25, 1.6, DNA.traits);
    f.look = { p: m(s, 0.12, rungY(rung), DNA.glass), w: 1 };
    return f;
  },
});

function riskGaze(t: number): { i: number; y: number } {
  const span = DNA.risks / DNA.riskRungs.length;
  const i = Math.min(DNA.riskRungs.length - 1, Math.floor(t / span));
  return { i, y: rungY(DNA.riskRungs[i]) };
}

const risks = tool({
  id: "dna_health_risks",
  item: "dna_helix",
  allow: TOUCH,
  loop: DNA.risks,
  offset: { right: 0, forward: DNA.forward },
  pose(_ctx, s, f, t) {
    const L = DNA.risks;
    const ys = DNA.riskRungs.map(rungY);
    const span = L / ys.length;
    const y = num(t, [
      [0, ys[ys.length - 1]],
      [0.35, ys[0]],
      [span, ys[0]],
      [span + 0.35, ys[1]],
      [2 * span, ys[1]],
      [2 * span + 0.35, ys[2]],
      [L, ys[2]],
    ]);
    const bendOver = Math.min(1, Math.max(0, (1.35 - y) / 0.9));
    base(f, DNA.lean + DNA.riskBend * bendOver);
    f.body.hips = [f.body.hips[0], f.body.hips[1] - 0.05 * bendOver, f.body.hips[2]];
    const knee = 0.12 * bendOver;
    for (const side of ["L", "R"] as const) {
      const foot = f.feet[side];
      if (foot) foot.p = [foot.p[0], foot.p[1], foot.p[2] + knee * 0.2];
    }
    f.hands.L = reach(m(s, -0.16, 0.9 + 0.1 * (1 - bendOver), DNA.glass + 0.3 - 0.06 * bendOver), "L", { wrist: [0.6, 0, -0.3] });
    f.hands.R = reach(m(s, 0.16, 0.9 + 0.1 * (1 - bendOver), DNA.glass + 0.3 - 0.06 * bendOver), "R", { wrist: [0.6, 0, 0.3] });
    f.look = { p: m(s, 0.05, y, 0), w: 1 };
    return f;
  },
});

function clipBeat(t: number): { i: number; local: number } {
  const span = DNA.clinvar / DNA.clinvarRungs.length;
  const i = Math.min(DNA.clinvarRungs.length - 1, Math.floor(t / span));
  return { i, local: (t - i * span) / span };
}

function clipHand(t: number): { p: Vec3; attached: number } {
  const { i, local } = clipBeat(t);
  const y = rungY(DNA.clinvarRungs[i]);
  const k = num(local, [
    [0, 0],
    [0.35, 1],
    [0.6, 1],
    [0.95, 0],
    [1, 0],
  ]);
  const side = i % 2 === 0 ? 0.08 : -0.02;
  const rest: Vec3 = [0.2, 1.02, DNA.glass + 0.24];
  const at: Vec3 = [side, y, DNA.glass + 0.03];
  return { p: [rest[0] + (at[0] - rest[0]) * k, rest[1] + (at[1] - rest[1]) * k, rest[2] + (at[2] - rest[2]) * k], attached: local > 0.5 ? 1 : 0 };
}

const clinvar = tool({
  id: "dna_clinvar",
  item: "dna_helix",
  allow: TOUCH,
  loop: DNA.clinvar,
  offset: { right: 0, forward: DNA.forward },
  pose(_ctx, s, f, t) {
    base(f);
    const c = clipHand(t);
    crouch(f, Math.min(0.5, Math.max(0, DNA.crouchFrom - c.p[1])) * DNA.crouchGain);
    f.hands.R = reach(m(s, c.p[0], c.p[1], c.p[2]), "R", { elbow: [-0.9, -0.8, -0.3], wrist: [0.1, 0, 0.3] });
    const { i } = clipBeat(t);
    f.look = { p: m(s, 0.05, rungY(DNA.clinvarRungs[i]), DNA.glass), w: 1 };
    return f;
  },
});

function drugBeat(t: number): { y: number; k: number; drop: number } {
  const k = num(t, [
    [0, 0],
    [0.3, 0],
    [0.8, 1],
    [1.9, 1],
    [2.5, 0],
    [DNA.drug, 0],
  ]);
  return { y: 0, k, drop: ramp(t, 1.0, 1.5) };
}

const drug = tool({
  id: "dna_drug_response",
  item: "dna_helix",
  allow: TOUCH,
  loop: DNA.drug,
  offset: { right: 0, forward: DNA.forward },
  pose(_ctx, s, f, t, cycle) {
    base(f);
    const rung = pick(DNA.drugRungs, cycle);
    const { k } = drugBeat(t);
    const rest: Vec3 = [0.18, 1.08, DNA.glass + 0.24];
    const at: Vec3 = [0.04, rungY(rung) + 0.13, DNA.glass + 0.035];
    const p: Vec3 = [rest[0] + (at[0] - rest[0]) * k, rest[1] + (at[1] - rest[1]) * k, rest[2] + (at[2] - rest[2]) * k];
    crouch(f, Math.min(0.5, Math.max(0, DNA.crouchFrom - p[1])) * DNA.crouchGain);
    f.hands.R = reach(m(s, p[0], p[1], p[2]), "R", { elbow: [-0.9, -0.7, -0.3], wrist: [0.3, 0, 0.3] });
    f.look = { p: m(s, 0.04, rungY(rung), DNA.glass), w: 1 };
    return f;
  },
});

function screenPoint(dx: number, dy: number, lift: number): Vec3 {
  const c = Math.cos(DNA.screen.tilt);
  const sn = Math.sin(DNA.screen.tilt);
  return [dx, DNA.screen.y + dy * c + lift * sn, DNA.screen.z - dy * sn + lift * c];
}

function lookupTap(t: number): { p: Vec3; slide: number } {
  const keys: [number, number][] = [
    [-0.05, 0.02],
    [0.04, 0.03],
    [0.0, -0.02],
    [0.06, -0.03],
  ];
  const hover = screenPoint(0.02, 0.02, 0.1);
  const list: [number, Vec3][] = [[0.3, hover]];
  keys.forEach(([x, y], i) => {
    const at = 0.45 + i * 0.25;
    list.push([at, screenPoint(x, y, 0.045)]);
    list.push([at + 0.08, screenPoint(x, y, 0.02)]);
    list.push([at + 0.16, screenPoint(x, y, 0.045)]);
  });
  list.push([1.55, hover]);
  const rest: Vec3 = [0.2, 1.0, DNA.glass + 0.26];
  const p = vec(t, [[0, rest], ...list, [2.0, rest], [DNA.lookup, rest]]);
  return { p, slide: ramp(t, 1.4, 2.5) };
}

export function lookupSpin(t: number): number {
  const k = ramp(t, 1.35, 2.5);
  return Math.PI * 4 * (1 - Math.pow(1 - k, 2));
}

const lookup = tool({
  id: "dna_lookup",
  item: "dna_helix",
  allow: TOUCH,
  loop: DNA.lookup,
  offset: { right: 0, forward: DNA.forward + 0.06 },
  pose(_ctx, s, f, t) {
    const reachK = num(t, [
      [0, 0.3],
      [0.3, 1],
      [1.45, 1],
      [1.9, 0.3],
      [DNA.lookup, 0.3],
    ]);
    base(f, DNA.lean + DNA.console * reachK);
    crouch(f, DNA.consoleCrouch * reachK);
    const c = lookupTap(t);
    f.hands.R = reach(m(s, c.p[0], c.p[1], c.p[2]), "R", { elbow: [-0.9, -0.7, -0.2], wrist: [0.4, 0, 0] });
    const gaze = vec(t, [
      [0, [0, 1.3, 0]],
      [0.3, [0, DNA.screen.y, DNA.screen.z]],
      [1.45, [0, DNA.screen.y, DNA.screen.z]],
      [2.0, [0, 1.25, 0]],
      [DNA.lookup, [0, 1.3, 0]],
    ]);
    f.look = { p: m(s, gaze[0], gaze[1], gaze[2]), w: 1 };
    return f;
  },
});

const rungGeo = new Map<number, THREE.BufferGeometry>();

function rungGeometry(k: number): THREE.BufferGeometry {
  let g = rungGeo.get(k);
  if (!g) {
    g = new THREE.CylinderGeometry(0.022, 0.022, HELIX.radius * 2 - 0.03, 10);
    g.rotateZ(Math.PI / 2);
    g.rotateY(rungAngle(k) - Math.PI / 2);
    g.translate(0, rungY(k), 0);
    rungGeo.set(k, g);
  }
  return g;
}

function icon(kind: "eye" | "ruler"): THREE.Group {
  const g = new THREE.Group();
  g.name = "fx.trait";
  const mat = fxMat("#ffd45c", 2.2);
  if (kind === "eye") {
    const lid = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.006, 8, 28), mat);
    lid.scale.set(1, 0.55, 1);
    const iris = new THREE.Mesh(new THREE.CircleGeometry(0.018, 18), mat);
    g.add(lid, iris);
  } else {
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.022, 0.004), mat));
    for (let i = 0; i < 6; i++) {
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.003, i % 2 ? 0.01 : 0.016, 0.006), fxMat("#2a2f38", 0));
      tick.position.set(-0.05 + i * 0.02, 0.006, 0.002);
      g.add(tick);
    }
  }
  for (const c of g.children) c.name = "fx.trait";
  return g;
}

function dnaFx(live: Live) {
  const spinning = [...live.parts("helix.strand"), ...live.parts("helix.rung")];
  const helix = new THREE.Group();
  helix.name = "fx.helix";
  live.overlay.add(helix);
  const glows = Array.from({ length: HELIX.steps }, (_, k) => {
    const o = new THREE.Mesh(rungGeometry(k), fxMat("#59d6e8", DNA.rungGlow));
    o.name = "fx.rung";
    helix.add(o);
    return o;
  });
  const bands = Array.from({ length: 3 }, () => {
    const o = new THREE.Mesh(new THREE.TorusGeometry(DNA.glass + 0.006, 0.012, 8, 48), fxMat(DNA.yellow, 3));
    o.rotation.x = Math.PI / 2;
    o.name = "fx.band";
    live.overlay.add(o);
    return o;
  });
  const band = (i: number, k: number, color: string, level: number) => {
    const o = bands[i];
    if (level <= 0.01) return;
    o.visible = true;
    o.position.y = rungY(k);
    const mat = o.material as THREE.MeshStandardMaterial;
    mat.color.set(color);
    mat.emissive.set(color);
    fade(o, level);
  };
  const eye = icon("eye");
  const ruler = icon("ruler");
  live.overlay.add(eye, ruler);
  const clips = DNA.clinvarRungs.map(() => {
    const g = new THREE.Group();
    g.name = "fx.clip";
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.02), fxMat(DNA.red, 1.4));
    body.name = "fx.clip";
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.012, 0.026), new THREE.MeshStandardMaterial({ color: "#d6dce4", metalness: 0.7, roughness: 0.3 }));
    jaw.position.y = -0.03;
    jaw.name = "fx.clip";
    g.add(body, jaw);
    live.overlay.add(g);
    return g;
  });
  const pipette = new THREE.Group();
  pipette.name = "fx.pipette";
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.026, 14, 10), new THREE.MeshStandardMaterial({ color: "#ef5b5b", roughness: 0.5 }));
  bulb.position.y = 0.15;
  bulb.scale.set(1, 1.3, 1);
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.004, 0.2, 12), fxMat("#9be07a", 0.9, 0.85));
  tube.position.y = 0.04;
  for (const o of [bulb, tube]) o.name = "fx.pipette";
  pipette.add(bulb, tube);
  live.overlay.add(pipette);
  const drop = new THREE.Mesh(new THREE.SphereGeometry(0.01, 10, 8), fxMat("#9be07a", 2.4));
  drop.name = "fx.drop";
  live.overlay.add(drop);
  const keys = new THREE.Group();
  keys.name = "fx.keys";
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 4; c++) {
      const kbox = new THREE.Mesh(new THREE.PlaneGeometry(0.036, 0.022), fxMat("#59d6e8", 1.2, 0.85));
      kbox.position.set(-0.075 + c * 0.05, 0.03 - r * 0.03, 0);
      kbox.name = "fx.keys";
      keys.add(kbox);
    }
  live.overlay.add(keys);
  const sc = screenPoint(0, 0, 0.003);
  keys.position.set(sc[0], sc[1], sc[2]);
  keys.rotation.x = -DNA.screen.tilt;
  return (st: FxState) => {
    for (const g of glows) g.visible = false;
    eye.visible = ruler.visible = pipette.visible = drop.visible = keys.visible = false;
    for (const b of bands) b.visible = false;
    for (const c of clips) c.visible = false;
    let extra = 0;
    const on = effect(st);
    const t = st.phase === "loop" ? st.t : 0;
    const light = (k: number, color: string, level: number) => {
      const g = glows[k];
      if (level <= 0.01) return;
      g.visible = true;
      const mat = g.material as THREE.MeshStandardMaterial;
      mat.color.set(color);
      mat.emissive.set(color);
      fade(g, level);
    };
    if (st.move && st.phase !== "idle" && on > 0) {
      if (st.move === "dna_overview") {
        extra = st.phase === "loop" ? overviewSpin(t) : 0;
        const sweep = st.phase === "loop" ? ramp(t, 0.8, 2.9) : 0;
        const fadeAll = st.phase === "loop" ? 1 - ramp(t, 3.1, DNA.overview) : 0;
        for (let k = 0; k < HELIX.steps; k++) light(k, "#59d6e8", on * fadeAll * Math.min(1, Math.max(0, sweep * (HELIX.steps + 3) - k) / 3));
      }
      if (st.move === "dna_traits") {
        const rung = pick(DNA.traitRungs, st.cycle);
        const shown = st.phase === "loop" ? ramp(t, 0.65, 1.0) * (1 - ramp(t, 2.7, DNA.traits)) : 0;
        light(rung, "#ffd45c", on * shown);
        band(0, rung, "#ffd45c", on * shown);
        const ic = st.cycle % 2 === 0 ? eye : ruler;
        if (shown > 0) {
          ic.visible = true;
          ic.position.set(DNA.icon[0], rungY(rung) + DNA.icon[1], DNA.glass + DNA.icon[2]);
          ic.scale.setScalar(DNA.iconScale * (0.6 + 0.4 * shown));
          live.root.updateMatrixWorld(true);
          ic.lookAt(ic.getWorldPosition(new THREE.Vector3()).add(ISO));
          fade(ic, shown * on);
        }
      }
      if (st.move === "dna_health_risks") {
        DNA.riskRungs.forEach((k, i) => {
          const blink = 0.7 + 0.3 * Math.sin(st.time * 7 + i * 1.3);
          const focus = st.phase === "loop" && riskGaze(t).i === i ? 1 : 0.6;
          light(k, DNA.yellow, on * blink * focus);
          band(i, k, DNA.yellow, on * blink * focus);
        });
      }
      if (st.move === "dna_clinvar") {
        DNA.clinvarRungs.forEach((k, i) => {
          light(k, DNA.red, on * (0.6 + 0.4 * Math.sin(st.time * 5)));
          band(i, k, DNA.red, on * (0.6 + 0.4 * Math.sin(st.time * 5)));
        });
        const { i, local } = clipBeat(t);
        const palm = palmLocal(live.place, st, "R");
        clips.forEach((c, j) => {
          const placed = st.phase === "loop" && (j < i || (j === i && local > 0.5));
          const carrying = st.phase === "loop" && j === i && local <= 0.5;
          if (placed) {
            c.visible = true;
            c.position.set(j % 2 === 0 ? 0.08 : -0.02, rungY(DNA.clinvarRungs[j]), DNA.glass + 0.012);
            c.rotation.set(0, 0, 0);
            fade(c, on * (1 - ramp(t, DNA.clinvar - 0.3, DNA.clinvar)));
          } else if (carrying && palm) {
            c.visible = true;
            c.position.copy(palm).add(new THREE.Vector3(0, 0.02, -0.03));
            fade(c, on * ramp(local, 0, 0.15));
          }
        });
      }
      if (st.move === "dna_drug_response") {
        const rung = pick(DNA.drugRungs, st.cycle);
        const palm = palmLocal(live.place, st, "R");
        if (palm) {
          pipette.visible = true;
          pipette.position.copy(palm).add(new THREE.Vector3(0, -0.05, -0.02));
          pipette.rotation.set(-0.3, 0, 0);
          fade(pipette, on);
        }
        if (st.phase === "loop") {
          const d = drugBeat(t);
          if (d.drop > 0 && d.drop < 1) {
            drop.visible = true;
            drop.position.set(0.04, rungY(rung) + 0.08 - 0.08 * d.drop, DNA.glass + 0.03);
            fade(drop, 1);
          }
          const react = st.cycle % 2 === 0;
          const spread = ramp(t, 1.4, 2.4) * (1 - ramp(t, 2.6, DNA.drug));
          if (react) {
            for (let k = rung - 3; k <= rung + 3; k++) if (k >= 0 && k < HELIX.steps) light(k, "#9be07a", on * Math.max(0, spread * 4 - Math.abs(k - rung)));
            band(0, rung, "#9be07a", on * spread);
          } else light(rung, "#8a93a3", on * spread * 0.6);
        }
      }
      if (st.move === "dna_lookup") {
        const rung = pick(DNA.lookupRungs, st.cycle);
        keys.visible = true;
        fade(keys, on);
        if (st.phase === "loop") {
          extra = lookupSpin(t);
          light(rung, "#ffd45c", on * ramp(t, 2.3, 2.6) * (1 - ramp(t, 2.95, DNA.lookup)));
        }
      }
    }
    const angle = st.time * HELIX.spin;
    for (const o of spinning) o.rotation.y = angle + extra;
    helix.rotation.y = angle + extra;
  };
}

export const DNA_KIT: Kit = { kind: "dna_helix", moves: [overview, traits, risks, clinvar, drug, lookup], fx: dnaFx };
