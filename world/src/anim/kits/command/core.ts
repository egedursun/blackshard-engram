import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { palmWorld } from "../../../fx/held";
import { PLASMA } from "../../../items/command/komuta";
import type { Frame } from "../../frame";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { clamp01, hand, spotOf } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase } from "../types";
import { noise, overlayMesh, stepIn, toModel } from "./common";
import * as Facet from "../../../items/facet";

export const CORE = {
  enter: 1.0,
  loop: 3.3,
  exit: 0.9,
  gap: 0.25,
  palmZ: 0.51,
  palmY: 1.1,
  palmX: 0.12,
  breathe: 0.025,
  arms: 3,
  armSegments: 9,
  armJitter: 0.022,
  armWidth: 0.013,
  logo: 0.15,
  logoShade: 0.32,
  logoGlow: 0.6,
  tint: 0.85,
  face: 1.4,
};

export type LogoShape = "ring" | "triangle" | "square" | "diamond" | "hex" | "star";

export const LOGO_SHAPES: LogoShape[] = ["ring", "triangle", "square", "diamond", "hex", "star"];

export const SERVICE_COLORS = ["#f472b6", "#34d399", "#a5f3fc", "#fbbf24", "#c4b5fd", "#22d3ee", "#ff5f7e", "#8b6cff"];

export const DEFAULT_SERVICE = "mcp";

export type ServiceLook = { color: string; shape: LogoShape };

export function serviceLook(name: string): ServiceLook {
  let h = 2166136261;
  for (const ch of name.trim().toLowerCase()) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return { color: SERVICE_COLORS[h % SERVICE_COLORS.length], shape: LOGO_SHAPES[(h >>> 8) % LOGO_SHAPES.length] };
}

const services = new Map<string, string>();

export function useService(itemId: string, name: string | null): void {
  if (name) services.set(itemId, name);
  else services.delete(itemId);
}

export function serviceOf(itemId: string): string {
  return services.get(itemId) ?? DEFAULT_SERVICE;
}

function M(ctx: Ctx, x: number, y: number, z: number): Vec3 {
  return spotOf(ctx).model(x, y, z);
}

function reach(ctx: Ctx, f: Frame, t: number): Frame {
  const C = CORE;
  const pulse = Math.sin((t / C.loop) * Math.PI * 2 * 2);
  const drift = Math.sin((t / C.loop) * Math.PI * 2);
  const core = M(ctx, 0, PLASMA.coreY, 0);
  const s = spotOf(ctx);
  const dx = s.pose.x - core[0];
  const dz = s.pose.y - core[2];
  const len = Math.max(1e-6, Math.hypot(dx, dz));
  const ux = dx / len;
  const uz = dz / len;
  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? 1 : -1;
    const lat = sx * (C.palmX + 0.01 * drift);
    const out = C.palmZ + C.breathe * pulse;
    const p: Vec3 = [core[0] + ux * out - uz * lat, C.palmY + 0.02 * drift * sx, core[2] + uz * out + ux * lat];
    f.hands[side] = hand(p, 1, { elbow: [side === "L" ? 0.8 : -0.8, -0.8, -0.3], wrist: [-0.9, 0, side === "L" ? -0.9 : 0.9] });
  }
  nudge(f.body, "spine", 0.04 + 0.02 * pulse);
  nudge(f.body, "chest", -0.03 * pulse);
  f.look = { p: core, w: 0.9 };
  return f;
}

const external: MoveDef = {
  id: "external_mcp",
  group: "tool",
  item: "plasma_core",
  held: null,
  enter: CORE.enter,
  loop: CORE.loop,
  exit: CORE.exit,
  facing: "pose",
  frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
    return stepIn(ctx, phase, t, CORE.enter, CORE.exit, (f, lt) => reach(ctx, f, lt), CORE.gap, info);
  },
};

function star(points: number, outer: number, inner: number): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i <= points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? outer : inner;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  return s;
}

function polygon(n: number, r: number, turn = 0): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.PI / 2 + turn;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return s;
}

function logoGeometry(shape: LogoShape, r: number): THREE.BufferGeometry {
  if (shape === "ring") return Facet.band(r * 0.8, r * 0.22, 36);
  const s = shape === "triangle" ? polygon(3, r) : shape === "square" ? polygon(4, r, Math.PI / 4) : shape === "diamond" ? polygon(4, r) : shape === "hex" ? polygon(6, r) : star(5, r, r * 0.45);
  const g = new THREE.ExtrudeGeometry(s, { depth: r * 0.35, bevelEnabled: false });
  g.translate(0, 0, -r * 0.175);
  return g;
}

type Tinted = { mat: THREE.MeshStandardMaterial; color: THREE.Color; emissive: THREE.Color };

function coreFx(live: Live) {
  const names = ["glow.core", "fx.swirl", "fx.shell", "fx.arc"];
  const tinted: Tinted[] = [];
  for (const n of names)
    for (const o of live.parts(n)) {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (m && !tinted.some((x) => x.mat === m)) tinted.push({ mat: m, color: m.color.clone(), emissive: m.emissive.clone() });
    }
  const logos = new Map<LogoShape, THREE.Mesh>();
  const logoMat = fxMat("#ffffff", CORE.logoGlow, 1);
  logoMat.depthTest = false;
  logoMat.transparent = true;
  for (const shape of LOGO_SHAPES) {
    const m = overlayMesh(live.overlay, logoGeometry(shape, CORE.logo), logoMat, "fx.logo");
    m.position.set(0, PLASMA.coreY, 0);
    m.renderOrder = 9;
    logos.set(shape, m);
  }
  const armMat = fxMat("#ffffff", 2.4, 0.85);
  const segGeo = Facet.cylinder(1, 1, 1, 8, 1, true);
  const arms: THREE.Mesh[][] = [];
  for (let a = 0; a < CORE.arms * 2; a++) {
    const chain: THREE.Mesh[] = [];
    for (let s = 0; s < CORE.armSegments; s++) chain.push(overlayMesh(live.overlay, segGeo, armMat, "fx.energy"));
    arms.push(chain);
  }
  const target = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  return (st: FxState) => {
    const active = st.move === "external_mcp";
    const k = !active ? 0 : st.phase === "enter" ? smooth(st.k) : st.phase === "loop" ? 1 : st.phase === "exit" ? 1 - smooth(st.k) : 0;
    const look = serviceLook(serviceOf(live.id));
    target.set(look.color);
    for (const t of tinted) {
      t.mat.color.copy(t.color).lerp(target, CORE.tint * k);
      t.mat.emissive.copy(t.emissive).lerp(target, CORE.tint * k);
    }
    for (const [shape, m] of logos) {
      m.visible = active && shape === look.shape && k > 0.02;
      if (!m.visible) continue;
      m.rotation.set(0, st.time * 0.9, 0);
      m.scale.setScalar(0.3 + 0.7 * k);
      logoMat.color.set(look.color).multiplyScalar(CORE.logoShade);
      logoMat.emissive.copy(logoMat.color);
      logoMat.emissiveIntensity = CORE.logoGlow;
    }
    armMat.color.set(look.color);
    armMat.emissive.set(look.color);
    const reachK = active && st.phase === "loop" ? 1 : active && st.phase === "enter" ? clamp01((st.k - 0.6) / 0.4) : active && st.phase === "exit" ? 1 - clamp01(st.k / 0.4) : 0;
    const palms = st.actor ? (["L", "R"] as const).map((s) => toModel(live, palmWorld(st.actor!, s))) : null;
    arms.forEach((chain, i) => {
      const side = i % 2;
      const show = reachK > 0.02 && !!palms;
      for (const m of chain) m.visible = show;
      if (!show || !palms) return;
      const p = palms[side];
      const strand = Math.floor(i / 2);
      const start = new THREE.Vector3(0, PLASMA.coreY, 0);
      const end = new THREE.Vector3(p[0], p[1], p[2]);
      const toEnd = end.clone().sub(start);
      start.addScaledVector(toEnd.clone().normalize(), 0.16);
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= CORE.armSegments; s++) {
        const u = s / CORE.armSegments;
        const q = start.clone().lerp(end, u * reachK);
        const wob = Math.sin(u * Math.PI) * CORE.armJitter * (1 + strand);
        q.x += wob * Math.sin(st.time * 17 + strand * 2.1 + u * 9);
        q.y += wob * Math.cos(st.time * 13 + strand * 1.3 + u * 7) + noise(i * 31 + s) * 0.004;
        pts.push(q);
      }
      chain.forEach((m, s) => {
        a.copy(pts[s]);
        b.copy(pts[s + 1]);
        dir.subVectors(b, a);
        const len = dir.length();
        m.position.copy(a).addScaledVector(dir, 0.5);
        m.quaternion.setFromUnitVectors(up, dir.normalize());
        const w = CORE.armWidth * (1 + 0.4 * Math.sin(st.time * 11 + s + strand));
        m.scale.set(w, len, w);
      });
    });
  };
}

export const CORE_KIT: Kit = { kind: "plasma_core", face: CORE.face, moves: [external], fx: coreFx };
