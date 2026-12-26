import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { applyPose } from "../src/character/pose";
import { BODIES, lookFor } from "../src/character/outfit";
import { buildRig } from "../src/character/rig";
import { stanceFor, strokePose } from "../src/panel/games/pool/pose";
import { STANCE, TABLE } from "../src/panel/games/pool/rules";
import { shrink } from "./models";
import { intersects, partsOf, type OBB } from "./obb";
import { BODY_SHRINK } from "./anim/harness";
import shots from "./fixtures/pool-shots.json";

const W = TABLE.w;
const H = TABLE.h;
const K = TABLE.cushion;
const RAIL = TABLE.rail;
const R = TABLE.ball;

function box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): OBB {
  return { center: new THREE.Vector3(cx, cy, cz), axes: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)], half: [sx / 2, sy / 2, sz / 2] };
}

function tableSolids(): { name: string; obb: OBB }[] {
  const out: { name: string; obb: OBB }[] = [];
  const bottom = -0.06 - TABLE.apron;
  out.push({ name: "bed", obb: box(0, (bottom + 0) / 2, 0, W, -bottom, H) });
  for (const zs of [-1, 1]) {
    out.push({ name: "cushion", obb: box(0, (bottom + TABLE.cushionTop) / 2, zs * (H / 2 + K / 2), W, TABLE.cushionTop - bottom, K) });
    out.push({ name: "rail", obb: box(0, (bottom + TABLE.railTop) / 2, zs * (H / 2 + K + RAIL / 2), W + 2 * (K + RAIL), TABLE.railTop - bottom, RAIL) });
  }
  for (const xs of [-1, 1]) {
    out.push({ name: "cushion", obb: box(xs * (W / 2 + K / 2), (bottom + TABLE.cushionTop) / 2, 0, K, TABLE.cushionTop - bottom, H) });
    out.push({ name: "rail", obb: box(xs * (W / 2 + K + RAIL / 2), (bottom + TABLE.railTop) / 2, 0, RAIL, TABLE.railTop - bottom, H + 2 * K) });
  }
  const legH = TABLE.height + bottom;
  for (const xs of [-1, 1]) for (const zs of [-1, 1]) out.push({ name: "leg", obb: box(xs * (W / 2 - 0.12), bottom - legH / 2, zs * (H / 2 - 0.02), TABLE.leg, legH, TABLE.leg) });
  return out;
}

const SPOTS: [string, number, number][] = [
  ["near", 0.25, 0.22],
  ["near-side", W / 2, H - 0.12],
  ["corner", 0.15, 0.15],
  ["centre", W / 2, H / 2],
  ["far", W * 0.7, H * 0.4],
];

const ANGLES = [0, 40, 90, 135, 180, 225, 270, 320];

const SWEEP: [string, number, number, number][] = [
  ...SPOTS.flatMap(([name, x, y]) => ANGLES.map((deg): [string, number, number, number] => [name, x, y, deg])),
  ...(shots as [number, number, number][]).filter((_, i) => i % 6 === 0).map(([x, y, deg], i): [string, number, number, number] => [`rack shot ${i}`, x, y, deg]),
];

describe("the engram at the pool table", () => {
  const solids = tableSolids();
  const rig = buildRig(lookFor(BODIES[0]));

  it("never puts any part of its body inside the table for a sweep of cue-ball positions, shot angles, real rack positions and stroke keyframes", () => {
    const hits: string[] = [];
    for (const [name, x, y, deg] of SWEEP) {
        const a = (deg * Math.PI) / 180;
        const ball = new THREE.Vector3(x - W / 2, R, y - H / 2);
        const stance = stanceFor(ball, new THREE.Vector2(Math.cos(a), Math.sin(a)));
        for (const stroke of [-1, 0, 1]) {
          const posed = strokePose(stance, stroke);
          applyPose(rig, posed.pose);
          rig.root.position.copy(posed.root);
          rig.root.rotation.set(0, posed.yaw, 0);
          rig.root.updateMatrixWorld(true);
          rig.root.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh || !mesh.visible) return;
            for (const part of partsOf(mesh)) {
              const body = shrink(part, BODY_SHRINK);
              for (const s of solids) if (intersects(body, s.obb)) hits.push(`${name} ${deg}° ${stance.mode} stroke ${stroke}: ${mesh.name} into ${s.name}`);
            }
          });
        }
      }
    expect([...new Set(hits)].slice(0, 20)).toEqual([]);
  });

  it("reaches the grip at every stroke keyframe and keeps the bridge 15–25 cm from the cue ball, longer only on a stretch or on the rail", () => {
    for (const [, x, y, deg] of SWEEP) {
        const a = (deg * Math.PI) / 180;
        const ball = new THREE.Vector3(x - W / 2, R, y - H / 2);
        const stance = stanceFor(ball, new THREE.Vector2(Math.cos(a), Math.sin(a)));
        for (const stroke of [-1, 0, 1]) expect(strokePose(stance, stroke).reach).toBeLessThan(0.006);
        if (stance.mode === "bridge") {
          const d = stance.bridge.clone().setY(0).distanceTo(ball.clone().setY(0));
          expect(d).toBeGreaterThan(0.15 + R);
          expect(d).toBeLessThan(Math.max(0.25, STANCE.railBridge.max) + R + 0.05);
        }
      }
  });
});
