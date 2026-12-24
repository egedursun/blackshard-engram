import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Actor } from "../../src/anim/actor";
import { IN_PLACE } from "../../src/anim/ekb";
import { MOVES } from "../../src/anim/kits";
import { pathOf, WALK } from "../../src/anim/kits/kit";
import { cutSeconds } from "../../src/anim/play";
import { copiesOf, walkRoute } from "../../src/anim/spots";
import { JOINTS } from "../../src/character/rig";
import { JUMP, LEG_JUMP, ROOT_JUMP, STEP_POP } from "./harness";

const FPS = 30;
const APPROACH = 2.2;
const WINDOW = 0.6;
const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;

function freePoint(stand: { x: number; y: number }, heading: number): { x: number; y: number } {
  for (const turn of [Math.PI, Math.PI / 2, -Math.PI / 2, 0]) {
    const h = heading + turn;
    const p = { x: stand.x + Math.sin(h) * APPROACH, y: stand.y + Math.cos(h) * APPROACH };
    const r = walkRoute(stand, p);
    if (r.length >= 2 && Math.hypot(r[r.length - 1].x - p.x, r[r.length - 1].y - p.y) < 0.05 && pathOf(r).length < APPROACH * 3) return p;
  }
  return stand;
}

describe("transitions stay smooth: walk in, enter, loop, interrupt, exit, walk away", () => {
  const moves = MOVES.filter((m) => m.item !== null && m.item !== IN_PLACE && m.group !== "robot" && (!pick || pick.has(m.id)));
  for (const m of moves) {
    it(`${m.id} has no pose pops around its transitions`, () => {
      const s = m.startAt ? null : copiesOf(m.item!)[0];
      if (!s) return;
      const from = freePoint(s.stand, s.look);
      const actor = new Actor({ start: { ...from, heading: s.look + Math.PI } });
      const inPath = walkRoute(from, s.stand);
      const arrive = 0.2 + pathOf(inPath).length / WALK;
      actor.push({ type: "actor_move", start: 0.2, duration: arrive - 0.2, path: inPath });
      actor.push({ type: "animation_start", start: arrive, animation: m.id, item: s.id });
      const stop = arrive + m.enter + m.loop * 0.43;
      actor.push({ type: "animation_stop", at: stop, animation: m.id, cut: true });
      const leave = stop + cutSeconds(m);
      const here = actor.frameAt(leave);
      const outPath = walkRoute({ x: here.x, y: here.y }, from);
      actor.push({ type: "actor_move", start: leave, duration: pathOf(outPath).length / WALK, path: outPath });
      const marks = [0.2, arrive, arrive + m.enter, stop, leave];
      const problems: string[] = [];
      for (const mark of marks) {
        let prev: { pts: THREE.Vector3[]; world: THREE.Vector3[]; root: THREE.Vector3; walking: boolean } | null = null;
        let before: THREE.Vector3[] | null = null;
        for (let t = Math.max(0, mark - WINDOW); t <= mark + WINDOW; t += 1 / FPS) {
          const a = actor.at(t);
          const pts = JOINTS.map((j) => new THREE.Vector3().setFromMatrixPosition(a.skeleton[j]));
          const root = new THREE.Vector3(a.x, a.rootY, a.y);
          const walking = a.phase === "walking" || !!a.frame.planted;
          const place = new THREE.Matrix4().compose(root, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a.heading), new THREE.Vector3(1, 1, 1));
          const world = pts.map((p) => p.clone().applyMatrix4(place));
          if (prev && a.opacity > 0.99) {
            JOINTS.forEach((j, i) => {
              const leg = /^(foot|shin)/.test(j);
              const stepping = leg && walking && prev!.walking;
              if (stepping && before === null) return;
              const d = stepping ? world[i].clone().sub(prev!.world[i]).sub(prev!.world[i].clone().sub(before![i])).length() : pts[i].distanceTo(prev!.pts[i]);
              if (d > (stepping ? STEP_POP : leg ? LEG_JUMP : JUMP)) problems.push(`${j} ${d.toFixed(3)} at ${t.toFixed(2)} (${a.phase}${process.env.DEBUG_T ? ` marks ${marks.map((x) => x.toFixed(2)).join(",")}` : ""})`);
            });
            const rd = root.distanceTo(prev.root);
            if (rd > ROOT_JUMP) problems.push(`root ${rd.toFixed(3)} at ${t.toFixed(2)}`);
          }
          before = prev ? prev.world : null;
          prev = { pts, world, root, walking };
        }
      }
      expect(problems.slice(0, 6)).toEqual([]);
    });
  }
});
