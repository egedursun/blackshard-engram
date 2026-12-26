import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { copiesOf } from "../../src/anim/spots";
import { buildProp } from "../../src/fx/props";
import { heldMatrix, palmWorld } from "../../src/fx/held";
import { runFor } from "./harness";

const ON = 0.06;
const SAMPLES = 16;

type Rule = { id: string; right: string[]; left?: string[]; only?: string[]; when?: string };

const RULES: Rule[] = [
  { id: "sweep", right: ["chore_broom"] },
  { id: "mop", right: ["chore_mop"] },
  { id: "dust", right: ["chore_cloth"], only: ["chore_cloth"] },
  { id: "windows", right: ["chore_squeegee"] },
  { id: "dishes", right: ["sponge"], left: ["dish_dirty", "dish_clean"], only: ["sponge"] },
  { id: "wipe_table", right: ["sponge"], only: ["sponge"] },
  { id: "iron", right: ["iron"], only: ["iron"] },
  { id: "clean_bathroom", right: ["scrub_brush"], only: ["scrub_brush"] },
  { id: "clean_bathroom", right: ["spray_bottle"], only: ["spray_bottle"], when: "spray_mist" },
];

const boxes = new Map<string, THREE.Box3>();

function boxOf(kind: string): THREE.Box3 {
  const hit = boxes.get(kind);
  if (hit) return hit;
  const b = new THREE.Box3().setFromObject(buildProp(kind));
  boxes.set(kind, b);
  return b;
}

type Solved = Parameters<typeof palmWorld>[0];
type HeldOf = Solved["held"][number];

function gap(s: Solved, h: HeldOf, side: "L" | "R"): number {
  const local = palmWorld(s, side).applyMatrix4(heldMatrix(s, h).invert());
  return boxOf(h.kind).distanceToPoint(local);
}

export function handProblems(id: string, body: "male" | "female", robot = false): string[] {
  const m = move(id);
  const run = runFor(m, copiesOf(m.item!)[0].id, { body, robot });
  const out: string[] = [];
  for (let k = 0; k < SAMPLES; k++) {
    const t = m.enter + (m.loop * (k + 0.5)) / SAMPLES;
    const s = run.actor.at(t) as Solved;
    const shown = s.held.filter((h) => h.opacity > 0.5);
    for (const rule of RULES.filter((r) => r.id === id)) {
      if (rule.when && !shown.some((h) => h.kind === rule.when)) continue;
      for (const h of shown) {
        if (rule.right.includes(h.kind) && gap(s, h, "R") > ON) out.push(`${id} ${body}${robot ? " robot" : ""} t=${t.toFixed(2)}: ${h.kind} is not in the right hand`);
        if (rule.only?.includes(h.kind) && gap(s, h, "L") <= ON && gap(s, h, "R") > ON) out.push(`${id} ${body}${robot ? " robot" : ""} t=${t.toFixed(2)}: ${h.kind} is held by the left hand alone`);
        if (rule.left?.includes(h.kind) && gap(s, h, "L") > ON) out.push(`${id} ${body}${robot ? " robot" : ""} t=${t.toFixed(2)}: ${h.kind} is not steadied by the left hand`);
      }
    }
  }
  return out;
}

describe("chores are done right-handed: the right hand works the tool and the left holds or steadies", () => {
  for (const id of [...new Set(RULES.map((r) => r.id))]) {
    it(`${id} works its tool with the right hand on both bodies and on a robot`, () => {
      const found = [...handProblems(id, "male"), ...handProblems(id, "female"), ...handProblems(id, "male", true)];
      expect(found).toEqual([]);
    });
  }
});
