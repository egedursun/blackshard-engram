import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import { MOVES } from "../../src/anim/kits";
import { applyPose } from "../../src/character/pose";
import { buildRig } from "../../src/character/rig";
import { lookFor, type BodyType } from "../../src/character/outfit";
import { heldMatrix } from "../../src/fx/held";
import { buildProp } from "../../src/fx/props";
import { bodiesFor, itemsFor, runFor } from "./harness";

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;
const UP: [number, number, number] = [0, 1, 0];
const FRONT: [number, number, number] = [0, 0, 1];
const VIEW: [RegExp, [number, number, number]][] = [
  [/^book_half(\.|$)/, UP],
  [/^handheld$/, UP],
  [/^phone$/, UP],
  [/^phone_case$/, UP],
  [/^remote$/, UP],
  [/^note_pad$/, UP],
  [/^sticky_note$/, UP],
  [/^mail_card$/, UP],
  [/^file_sheet$/, UP],
  [/^page$/, FRONT],
  [/^card$/, FRONT],
  [/^sketchbook$/, UP],
];
const STEP = 1 / 10;
const LOOKED = { near: 0.18, weight: 0.5, opacity: 0.5, gaze: (25 * Math.PI) / 180, reach: 0.65 };
const READERS = ["read", "read.bed", "read.park_bench", "read.park_lawn", "park_sketch", "handheld", "tv", "task_create", "artifact_list.typewriter", "artifact_view.typewriter", "ask_user", "stay_silent", "reach_out", "reach_out_list", "proactive_update"];
const FACING = (75 * Math.PI) / 180;

const viewOf = (kind: string) => VIEW.find(([re]) => re.test(kind))?.[1] ?? null;
const holds = (kind: string | null) => kind === "book" || (kind !== null && viewOf(kind) !== null);

const rigs = new Map<BodyType, ReturnType<typeof buildRig>>();

function eyesAt(body: BodyType, af: ActorFrame): { at: THREE.Vector3; forward: THREE.Vector3 } {
  let r = rigs.get(body);
  if (!r) {
    r = buildRig(lookFor(body));
    rigs.set(body, r);
  }
  r.root.position.set(af.x, af.rootY, af.y);
  r.root.rotation.y = af.heading;
  applyPose(r, af.pose);
  r.root.updateMatrixWorld(true);
  const eyes: THREE.Vector3[] = [];
  r.root.traverse((o) => {
    if (o.name === "body.eye") eyes.push(new THREE.Vector3().setFromMatrixPosition(o.matrixWorld));
  });
  return { at: eyes.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(1 / eyes.length), forward: new THREE.Vector3(0, 0, 1).transformDirection(r.joints.head.matrixWorld) };
}

function centerOf(kind: string, m: THREE.Matrix4): THREE.Vector3 {
  const o = buildProp(kind);
  o.applyMatrix4(m);
  o.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
}

describe("a held thing the engram looks at shows it its viewing side", () => {
  const moves = MOVES.filter((m) => READERS.includes(m.id) && (!pick || pick.has(m.id)));
  it("covers every move that reads, watches or types on what it holds", () => {
    expect(MOVES.filter((m) => READERS.includes(m.id)).map((m) => m.id).sort()).toEqual([...READERS].sort());
    for (const id of READERS) expect(holds(MOVES.find((m) => m.id === id)!.held), id).toBe(true);
  });
  for (const m of moves)
    it(`${m.id} turns the viewing side of what it reads toward the eyes`, () => {
      const problems: string[] = [];
      let looked = 0;
      for (const body of bodiesFor(m))
        for (const item of itemsFor(m).slice(0, 1)) {
          const run = runFor(m, item, { loops: 1, body });
          for (let t = 0; t <= run.end; t += STEP) {
            const af = run.actor.at(t);
            const look = af.frame.look;
            const target = look && look.w >= LOOKED.weight ? new THREE.Vector3(look.p[0], look.p[1], look.p[2]) : null;
            const shown = af.held.filter((h) => viewOf(h.kind) && h.opacity >= LOOKED.opacity);
            if (!shown.length) continue;
            const eyes = eyesAt(body, af);
            for (const h of shown) {
              const mx = heldMatrix(af, h);
              const center = centerOf(h.kind, mx);
              const to = center.clone().sub(eyes.at);
              const watched = target ? center.distanceTo(target) <= LOOKED.near : to.length() <= LOOKED.reach && eyes.forward.angleTo(to) <= LOOKED.gaze;
              if (!watched) continue;
              looked++;
              const normal = new THREE.Vector3(...viewOf(h.kind)!).transformDirection(mx);
              const off = normal.angleTo(to.clone().negate());
              if (off > FACING) problems.push(`${body} ${t.toFixed(1)}: ${h.kind} shows its back to the eyes (${((off * 180) / Math.PI).toFixed(0)}°)`);
            }
          }
        }
      expect([...new Set(problems)].slice(0, 8)).toEqual([]);
      expect(looked, `${m.id} never looks at what it holds`).toBeGreaterThan(0);
    });
});
