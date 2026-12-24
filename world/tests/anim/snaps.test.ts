import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Actor, type ActorFrame } from "../../src/anim/actor";
import { MOVES } from "../../src/anim/kits";
import type { MoveDef } from "../../src/anim/kits/types";
import { heldLayer } from "../../src/fx/held";
import { JOINTS } from "../../src/character/rig";
import { bodiesFor, itemsFor, runFor } from "./harness";
import { pending } from "./pending";

export const SNAP = { fps: 60, root: 0.08, rootSpeed: 3, joint: 0.12, jointSpeed: 7, heading: (17 * Math.PI) / 180, alpha: 0.25, slip: 0.002, contact: 0.004 };

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;
const POINTS = [-0.06, 0.045, 0.15];

function place(f: ActorFrame): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(f.x, f.rootY, f.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.heading), new THREE.Vector3(1, 1, 1));
}

function joints(f: ActorFrame): THREE.Vector3[] {
  const m = place(f);
  return JOINTS.map((j) => new THREE.Vector3().setFromMatrixPosition(f.skeleton[j]).applyMatrix4(m));
}

function soles(f: ActorFrame): THREE.Vector3[] {
  const m = place(f);
  return (["L", "R"] as const).flatMap((s) => POINTS.map((z) => new THREE.Vector3(0, -0.061, z).applyMatrix4(f.skeleton[`foot.${s}`]).applyMatrix4(m)));
}

export function snapProblems(m: MoveDef, item: string | null, body: "male" | "female", opts: { stop?: number; cut?: boolean; robot?: boolean }): string[] {
  const run = runFor(m, item, { body, loops: 2, ...opts });
  return actorProblems(run.actor, run.end);
}

export function actorProblems(actor: Actor, end: number, from = 0): string[] {
  const run = { actor, end };
  const held = heldLayer();
  const dt = 1 / SNAP.fps;
  const out: string[] = [];
  const once = (key: string, msg: string) => {
    if (!out.some((x) => x.startsWith(key))) out.push(`${key} ${msg}`);
  };
  let prev: { f: ActorFrame; j: THREE.Vector3[]; s: THREE.Vector3[]; a: Map<string, number> } | null = null;
  const n = Math.ceil(run.end * SNAP.fps);
  for (let i = Math.floor(from * SNAP.fps); i <= n; i++) {
    const t = i * dt;
    const f = run.actor.at(t);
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
          if (p.y > SNAP.contact || q.y > SNAP.contact) return;
          const d = Math.hypot(p.x - q.x, p.z - q.z);
          if (d > SNAP.slip) once("slip", `${(d * 1000).toFixed(1)} mm at ${t.toFixed(3)}`);
        });
    }
    prev = { f, j, s, a };
  }
  return out;
}

const WALKS: { name: string; path: { x: number; y: number }[]; heading: number; seconds: number }[] = [
  { name: "straight", path: [{ x: 22, y: 16 }, { x: 22, y: 20 }], heading: 0, seconds: 2 },
  { name: "brisk short", path: [{ x: 22, y: 16 }, { x: 22, y: 19 }], heading: 0, seconds: 1.5 },
  { name: "corners", path: [{ x: 22, y: 16 }, { x: 22, y: 18 }, { x: 24, y: 18.4 }, { x: 24.2, y: 20.5 }], heading: Math.PI / 2, seconds: 3.2 },
  { name: "turn back", path: [{ x: 22, y: 16 }, { x: 22, y: 18.2 }], heading: Math.PI, seconds: 1.45 },
  { name: "step", path: [{ x: 22, y: 16 }, { x: 22.5, y: 16.2 }], heading: 0, seconds: 0.5 },
];

describe("walks on the human and the robot rig: straight, corners, turning back, short steps and stops", () => {
  for (const robot of [false, true])
    for (const w of WALKS) {
      it(`${robot ? "robot" : "agent"} walk ${w.name} has no snaps or sliding feet`, () => {
        const actor = new Actor({ robot, start: { x: w.path[0].x, y: w.path[0].y, heading: w.heading } });
        actor.push({ type: "actor_move", start: 0.3, duration: w.seconds, path: w.path });
        expect(actorProblems(actor, 0.3 + w.seconds + 1)).toEqual([]);
      });
      it(`${robot ? "robot" : "agent"} walk ${w.name} stops into a pose without snaps or sliding feet`, () => {
        const actor = new Actor({ robot, start: { x: w.path[0].x, y: w.path[0].y, heading: w.heading } });
        actor.push({ type: "actor_move", start: 0.3, duration: w.seconds, path: w.path });
        const at = 0.3 + w.seconds * 0.6;
        actor.push({ type: "animation_start", start: at, animation: "stopped", item: null });
        expect(actorProblems(actor, at + 2, at - 0.3)).toEqual([]);
      });
    }
});

describe("no snaps, pops or foot slips at 60 fps through enter, loop, exit and cut", () => {
  for (const m of MOVES.filter((x) => (!pick || pick.has(x.id)))) {
    it.skipIf(pending(m.id, "snaps"))(`${m.id} moves without snaps, prop pops or sliding feet`, () => {
      const item = itemsFor(m)[0];
      const problems: string[] = [];
      for (const body of bodiesFor(m)) {
        problems.push(...snapProblems(m, item, body, {}).map((p) => `${body}: ${p}`));
        problems.push(...snapProblems(m, item, body, { stop: m.enter + m.loop * 0.5, cut: true }).map((p) => `${body} cut: ${p}`));
        if (m.enter > 0.3) problems.push(...snapProblems(m, item, body, { stop: m.enter * 0.6, cut: true }).map((p) => `${body} cut in enter: ${p}`));
      }
      if (m.group === "general") {
        problems.push(...snapProblems(m, item, "male", { robot: true }).map((p) => `robot: ${p}`));
        problems.push(...snapProblems(m, item, "male", { robot: true, stop: m.enter + m.loop * 0.5, cut: true }).map((p) => `robot cut: ${p}`));
      }
      expect(problems).toEqual([]);
    });
  }
});
