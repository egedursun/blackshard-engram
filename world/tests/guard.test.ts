import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { move } from "../src/anim/kits";
import { BODIES, SERVED, lookFor, outfitOf, type BodyType } from "../src/character/outfit";
import { applyPose, idlePose, walkPose, STRIDE } from "../src/character/pose";
import { buildRig, type Rig } from "../src/character/rig";
import { REST } from "../src/character/wear-rules";
import type { Look, Worn } from "../src/protocol";
import { depth, loopPlaces } from "./anim/clip";
import { partsOf } from "./obb";

const worn = (piece: string, colour: string | null): Worn => ({ piece, colour, pattern: "plain", tone: null });
const hair = (style: string) => ({ style, colour: "brown", tone: null });
const rigOf = (body: BodyType, look: Partial<Look>) => buildRig(lookFor(body, outfitOf({ ...SERVED[body], top: worn("tshirt", "white"), outer: null, ...look }, body), "medium"));

function on(rig: Rig, joint: string, name: RegExp): THREE.Mesh[] {
  return rig.joints[joint as "head"].children.filter((c) => (c as THREE.Mesh).isMesh && name.test(c.name)) as THREE.Mesh[];
}

function deepest(a: THREE.Mesh[], b: THREE.Mesh[]): number {
  let d = 0;
  for (const x of a) for (const y of b) for (const p of partsOf(x)) for (const q of partsOf(y)) d = Math.max(d, depth(p, q));
  return d;
}

const ARM = /./;

const WEAR: [string, Partial<Look>][] = [
  ["hat", { head: worn("hat", "grey") }],
  ["beanie", { head: worn("beanie", "grey") }],
  ["headphones", { extras: [worn("headphones", "black")] }],
];

describe("head wear and gear meet the body", () => {
  it("rests the hands on a hat or headphones in hand-to-head gestures, no deeper than they meet the bare head", () => {
    const out: string[] = [];
    for (const body of BODIES)
      for (const [id, item] of [["shower", "shower_1"], ["stretch", null], ["CountTool", "orb_cabinet_1"]] as const)
        for (const [name, wear] of WEAR) {
          const bare = rigOf(body, { hair: hair("short") });
          const dressed = rigOf(body, { hair: hair("short"), ...wear });
          for (const at of loopPlaces(move(id), item, body)) {
            for (const r of [bare, dressed]) {
              applyPose(r, at.pose);
              r.root.updateMatrixWorld(true);
            }
            for (const side of ["L", "R"]) {
              const arm = (r: Rig) => [...on(r, `forearm.${side}`, ARM), ...on(r, `hand.${side}`, ARM)];
              const today = deepest(on(bare, "head", /^body\.head$/), arm(bare));
              const now = deepest(on(dressed, "head", /^body\.(hat|headphones)$/), arm(dressed));
              if (now > today + REST.give) out.push(`${body} ${id} ${name} ${at.t.toFixed(1)} ${side}: ${(now * 1000).toFixed(0)} mm into the wear, ${(today * 1000).toFixed(0)} mm into the bare head`);
            }
          }
        }
    expect(out).toEqual([]);
  });

  it("lays long hair over a backpack, standing, walking and seated against a chair back, and never through it", () => {
    let checked = 0;
    for (const body of BODIES) {
      const rig = rigOf(body, { hair: hair("long"), extras: [worn("backpack", "green")] });
      const poses = [idlePose(0), walkPose(STRIDE / 3, 1), ...["shell_output", "eat"].flatMap((id) => loopPlaces(move(id), id === "eat" ? "synthesizer_food_1" : "hacker_station_4", body).map((p) => p.pose))];
      const hang = rig.joints.head.children.find((c) => c.name === "body.hair.hang")!;
      for (const pose of poses) {
        applyPose(rig, pose);
        rig.root.updateMatrixWorld(true);
        const drape: THREE.Mesh[] = [];
        hang.traverse((c) => {
          if (c.name === "body.hair.drape") drape.push(c as THREE.Mesh);
        });
        checked += drape.length;
        expect(deepest(drape, on(rig, "chest", /^body\.backpack$/)), body).toBe(0);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("leaves today's looks posed exactly as the move asks", () => {
    for (const body of BODIES) {
      const rig = buildRig(lookFor(body));
      for (const at of loopPlaces(move("shower"), "shower_1", body)) {
        applyPose(rig, at.pose);
        for (const side of ["L", "R"] as const) expect(rig.joints[`upperArm.${side}`].rotation.toArray().slice(0, 3)).toEqual(at.pose.joints[`upperArm.${side}`]);
      }
    }
  });
});
