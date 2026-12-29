import * as THREE from "three";
import type { Actor, ActorFrame } from "../../src/anim/actor";
import { heldLayer } from "../../src/fx/held";
import { JOINTS } from "../../src/character/rig";
import { stationFloorAt } from "../../src/station/registry";
import { rule } from "../rules";
import { SLIDES } from "./pending";
import { Motion, type Trail } from "../../src/live/hitch";
import { knownHitch } from "./hitches";

export const SNAP = { fps: rule("FRAME_HZ"), root: rule("ROOT_FRAME_MM") / 1000, rootSpeed: 3, joint: 0.12, jointSpeed: 7, heading: (17 * Math.PI) / 180, alpha: 0.25, slip: 0.002, contact: 0.004 };

const POINTS = [-0.06, 0.045, 0.15];

function place(f: ActorFrame): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(f.x, f.rootY, f.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.heading), new THREE.Vector3(1, 1, 1));
}

function joints(f: ActorFrame): THREE.Vector3[] {
  const m = place(f);
  return JOINTS.map((j) => new THREE.Vector3().setFromMatrixPosition(f.skeleton[j]).applyMatrix4(m));
}

export function soles(f: ActorFrame): THREE.Vector3[] {
  const m = place(f);
  return (["L", "R"] as const).flatMap((s) => POINTS.map((z) => new THREE.Vector3(0, -0.061, z).applyMatrix4(f.skeleton[`foot.${s}`]).applyMatrix4(m)));
}

// Each frame also goes through the screen's hitch detector (src/live/hitch.ts): a start or stop with no ease, a
// speed spike, a sharp corner or turn, a pose pop, a sliding planted sole or a missing play-walk blend fails as
// `hitch <kind> <part>`, with the same limits the running screen logs at, unless the ratchet lists it (hitches.ts).
export function snapSampler(): { push(f: ActorFrame, t: number, trail?: Trail | null): void; reset(): void; out: string[] } {
  const held = heldLayer();
  const dt = 1 / SNAP.fps;
  const out: string[] = [];
  const once = (key: string, msg: string) => {
    if (!out.some((x) => x.startsWith(key))) out.push(`${key} ${msg}`);
  };
  let prev: { f: ActorFrame; j: THREE.Vector3[]; s: THREE.Vector3[]; a: Map<string, number> } | null = null;
  const motion = new Motion();
  return {
    out,
    reset() {
      prev = null;
      motion.reset();
    },
    push(f: ActorFrame, t: number, trail?: Trail | null) {
      const slides = { L: !!SLIDES[f.move ?? ""] && !!f.frame.feet.L?.slide, R: !!SLIDES[f.move ?? ""] && !!f.frame.feet.R?.slide };
      for (const h of motion.push(t, { x: f.x, y: f.y, heading: f.heading, opacity: f.opacity, rootY: f.rootY, skeleton: f.skeleton, planted: !!f.frame.planted || f.phase === "walking", slides }, trail))
        if (!knownHitch(`hitch ${h.kind} ${h.part}`)) once(`hitch ${h.kind} ${h.part}`, `${h.value.toFixed(1)} over ${h.limit.toFixed(1)} at ${t.toFixed(3)} (${f.phase}${f.move ? ` ${f.move}` : ""})`);
      held.update(f);
      const a = new Map<string, number>();
      for (const h of held.shown()) a.set(h.kind, Math.max(a.get(h.kind) ?? 0, h.opacity));
      const j = joints(f);
      const s = soles(f);
      if (prev && f.opacity > 0.99 && prev.f.opacity > 0.99) {
        const rd = Math.hypot(f.x - prev.f.x, f.y - prev.f.y, f.rootY - prev.f.rootY);
        if (rd > Math.max(SNAP.root, SNAP.rootSpeed * dt)) once("root", `${rd.toFixed(3)} m at ${t.toFixed(3)} (${f.phase})`);
        j.forEach((p, k) => {
          const d = p.distanceTo(prev!.j[k]);
          if (d > Math.max(SNAP.joint, SNAP.jointSpeed * dt)) once(`joint ${JOINTS[k]}`, `${d.toFixed(3)} m at ${t.toFixed(3)} (${f.phase})`);
        });
        const turn = Math.abs(Math.atan2(Math.sin(f.heading - prev.f.heading), Math.cos(f.heading - prev.f.heading)));
        if (turn > SNAP.heading) once("heading", `${((turn * 180) / Math.PI).toFixed(0)}° at ${t.toFixed(3)} (${f.phase})`);
        for (const k of new Set([...a.keys(), ...prev.a.keys()])) {
          const d = Math.abs((a.get(k) ?? 0) - (prev.a.get(k) ?? 0));
          if (d > SNAP.alpha) once(`prop ${k}`, `alpha jumps ${d.toFixed(2)} at ${t.toFixed(3)} (${f.phase})`);
        }
        if ((f.phase === "loop" && prev.f.phase === "loop") || (f.phase === "walking" && prev.f.phase === "walking"))
          s.forEach((p, k) => {
            const q = prev!.s[k];
            // On the floor under it: the station's raised floors (the park's lanes, paths and turf) count as floor.
            if (Math.abs(p.y - stationFloorAt(p.x, p.z)) > SNAP.contact || Math.abs(q.y - stationFloorAt(q.x, q.z)) > SNAP.contact) return;
            const foot = k < POINTS.length ? "L" : "R";
            if (SLIDES[f.move ?? ""] && (f.frame.feet[foot]?.slide || prev!.f.frame.feet[foot]?.slide)) return;
            const d = Math.hypot(p.x - q.x, p.z - q.z);
            if (d > SNAP.slip) once("slip", `${(d * 1000).toFixed(1)} mm at ${t.toFixed(3)}`);
          });
      }
      prev = { f, j, s, a };
    },
  };
}

export function actorProblems(actor: Actor, end: number, from = 0): string[] {
  const s = snapSampler();
  const n = Math.ceil(end * SNAP.fps);
  for (let i = Math.floor(from * SNAP.fps); i <= n; i++) {
    const t = i / SNAP.fps;
    s.push(actor.at(t), t, actor.trail(t));
  }
  return s.out;
}
