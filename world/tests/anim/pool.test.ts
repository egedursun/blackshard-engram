import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { BILLIARDS, at as ballAt, tableOf } from "../../src/anim/kits/gameroom/billiards";
import { POOL, ballsAt, scriptOf, tableShown, type Mode, type Side } from "../../src/anim/kits/gameroom/pool";
import { spot } from "../../src/anim/spots";
import { applyPose } from "../../src/character/pose";
import { buildRig } from "../../src/character/rig";
import { buildRobotRig } from "../../src/character/robot";
import { lookFor, type BodyType } from "../../src/character/outfit";
import { heldMatrix, palmWorld } from "../../src/fx/held";
import { GAMEROOM_GEAR, rackSpots } from "../../src/items/gameroom-gear";
import { bodiesFor, runFor } from "./harness";

const ITEM = "pool_table_1";
const STEP = 1 / 30;
const GRIP = 0.03;
const BRIDGE = 0.06;
const FELT = { below: 0.005, above: 0.025 };
const STILL = 0.01;
const TIP = 0.01;
const CLEAR = 0.3;
const P = GAMEROOM_GEAR.pool;
const M = POOL.slotMarks;

type Cue = { tip: THREE.Vector3; butt: THREE.Vector3; dir: THREE.Vector3 };

function cueOf(af: ActorFrame): Cue | null {
  const h = af.held.find((x) => x.kind === "pool_cue");
  if (!h) return null;
  const m = heldMatrix(af, h);
  const o = new THREE.Vector3().setFromMatrixPosition(m);
  const dir = new THREE.Vector3(0, 0, 1).transformDirection(m);
  return { tip: o.clone().addScaledVector(dir, POOL.tipEnd), butt: o.clone().addScaledVector(dir, -P.cue / 2), dir };
}

function toLine(p: THREE.Vector3, c: Cue): THREE.Vector3 {
  const v = p.clone().sub(c.tip);
  return v.sub(c.dir.clone().multiplyScalar(v.dot(c.dir)));
}

function segDist2(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const ax = b.x - a.x;
  const az = b.z - a.z;
  const k = Math.min(1, Math.max(0, ((p.x - a.x) * ax + (p.z - a.z) * az) / (ax * ax + az * az)));
  return Math.hypot(p.x - (a.x + ax * k), p.z - (a.z + az * k));
}

function handBottom(af: ActorFrame, robot: boolean, body: BodyType): number {
  const rig = robot ? buildRobotRig() : buildRig(lookFor(body));
  rig.root.position.set(af.x, af.rootY, af.y);
  rig.root.rotation.y = af.heading;
  applyPose(rig, af.pose);
  rig.root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(rig.joints["hand.L"]).min.y;
}

function shots(mode: Mode, side: Side): number[] {
  return POOL.shooters[mode].map((s, k) => (s === side ? k : -1)).filter((k) => k >= 0);
}

const CASES: { id: string; mode: Mode; side: Side }[] = [
  { id: "pool", mode: "alone", side: "E" },
  { id: "pool.duel", mode: "duel", side: "E" },
  { id: "pool.robot", mode: "duel", side: "R" },
];

describe("pool: the cue in both hands and the bridge hand on the felt", () => {
  const L = tableOf(spot(ITEM).place.w, spot(ITEM).place.d);
  for (const c of CASES) {
    const m = move(c.id);
    for (const body of bodiesFor(m))
      it(`${c.id} ${body}: grip on the butt, bridge on the felt beside the cue through every stroke`, () => {
        const run = runFor(m, ITEM, { body, loops: 1 });
        const robot = m.group === "robot";
        const bad: string[] = [];
        for (const k of shots(c.mode, c.side)) {
          const from = m.enter + k * POOL.slot + M[2] + 0.05;
          const to = m.enter + k * POOL.slot + M[8];
          let first: THREE.Vector3 | null = null;
          for (let t = from; t <= to; t += STEP) {
            const af = run.actor.at(t);
            const cue = cueOf(af);
            if (!cue) {
              bad.push(`no cue at ${t.toFixed(2)}`);
              continue;
            }
            const r = palmWorld(af, "R");
            const l = palmWorld(af, "L");
            const grip = toLine(r, cue).length();
            if (grip > GRIP) bad.push(`right palm ${grip.toFixed(3)} m off the cue at ${t.toFixed(2)}`);
            const off = toLine(l, cue);
            const side = Math.hypot(off.x, off.z);
            if (side > BRIDGE) bad.push(`bridge ${side.toFixed(3)} m beside the cue at ${t.toFixed(2)}`);
            if (l.y < L.bedTop - FELT.below || l.y > L.bedTop + FELT.above) bad.push(`bridge palm at ${l.y.toFixed(3)}, felt at ${L.bedTop.toFixed(3)} at ${t.toFixed(2)}`);
            const low = handBottom(af, robot, body);
            if (low < L.bedTop - FELT.below) bad.push(`bridge hand ${(L.bedTop - low).toFixed(3)} m into the felt at ${t.toFixed(2)}`);
            if (!first) first = l.clone();
            else if (l.distanceTo(first) > STILL) bad.push(`bridge hand slides ${l.distanceTo(first).toFixed(3)} m at ${t.toFixed(2)}`);
          }
        }
        expect(bad.slice(0, 10)).toEqual([]);
      });
  }
});

describe("pool: the balls follow one shared clock and real motion", () => {
  const s = spot(ITEM);
  const L = tableOf(s.place.w, s.place.d);

  it("duel and robot sides start and loop in lock-step", () => {
    const a = move("pool.duel");
    const b = move("pool.robot");
    expect([a.enter, a.loop]).toEqual([b.enter, b.loop]);
  });

  it("both sides of a duel show the same table at every instant", () => {
    const a = move("pool.duel");
    const run = runFor(a, ITEM, { loops: 1 });
    const other = runFor(move("pool.robot"), ITEM, { loops: 1 });
    for (let t = 0; t <= a.enter + a.loop; t += 0.25) {
      const x = run.actor.at(t).items.find((i) => i.id === ITEM)!;
      const y = other.actor.at(t).items.find((i) => i.id === ITEM)!;
      expect(tableShown(s, y).balls, `at ${t.toFixed(2)}`).toEqual(tableShown(s, x).balls);
    }
  });

  it("each strike meets the cue ball where the striking actor's cue tip is, and the other actor stays clear of the shot line", () => {
    const duel = move("pool.duel");
    const runs: Record<Side, ReturnType<typeof runFor>> = { E: runFor(duel, ITEM, { loops: 1 }), R: runFor(move("pool.robot"), ITEM, { loops: 1 }) };
    const sc = scriptOf(L, "duel");
    const bad: string[] = [];
    POOL.shooters.duel.forEach((side, k) => {
      const t = duel.enter + sc.strikes[k];
      const af = runs[side].actor.at(t);
      const cue = cueOf(af)!;
      const b = ballsAt(sc, sc.strikes[k])[0];
      const before = ballsAt(sc, sc.strikes[k] - 0.05)[0];
      const after = ballsAt(sc, sc.strikes[k] + 0.1)[0];
      if (Math.hypot(before.x - b.x, before.z - b.z) > 1e-6) bad.push(`shot ${k}: cue ball moves before the strike`);
      if (Math.hypot(after.x - b.x, after.z - b.z) < 0.02) bad.push(`shot ${k}: cue ball does not move after the strike`);
      const center = new THREE.Vector3(...s.model(b.x, L.ballY, b.z));
      const contact = center.clone().addScaledVector(cue.dir, -P.ball);
      if (cue.tip.distanceTo(contact) > TIP) bad.push(`shot ${k}: tip ${cue.tip.distanceTo(contact).toFixed(3)} m from the cue ball`);
      const target = sc.starts[k][POOL.shots.duel[k].target];
      const aim = L.aims[POOL.shots.duel[k].pocket];
      const path = [cue.butt, center, new THREE.Vector3(...s.model(target[0], 0, target[1])), new THREE.Vector3(...s.model(aim[0], 0, aim[1]))];
      const watcher = side === "E" ? runs.R : runs.E;
      for (let u = t - (M[7] - M[2]); u <= t + 0.6; u += STEP) {
        const w = watcher.actor.at(u);
        const place = new THREE.Matrix4().compose(new THREE.Vector3(w.x, w.rootY, w.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), w.heading), new THREE.Vector3(1, 1, 1));
        for (const j of Object.values(w.skeleton)) {
          const p = new THREE.Vector3().setFromMatrixPosition(j).applyMatrix4(place);
          for (let i = 1; i < path.length; i++) {
            const d = segDist2(p, path[i - 1], path[i]);
            if (d < CLEAR) {
              bad.push(`shot ${k}: the other actor is ${d.toFixed(2)} m from the shot line at ${u.toFixed(2)}`);
              return;
            }
          }
        }
      }
    });
    expect(bad).toEqual([]);
  });

  for (const mode of ["alone", "duel"] as Mode[])
    it(`${mode}: balls stay on the felt, never overlap, the rack never moves and struck balls roll the struck way`, () => {
      const sc = scriptOf(L, mode);
      const r = P.ball;
      const rack = rackSpots();
      const bad: string[] = [];
      sc.tracks.forEach((tr, k) => {
        for (let t = 0; t <= tr.length; t += BILLIARDS.sample) {
          const st = tr.start.map((_, i) => ballAt(tr, i, t));
          st.forEach((b, i) => {
            if (!b.shown || b.sink > 0) return;
            if (Math.abs(b.x) > L.xc - r + 1e-3 && Math.abs(b.z) < L.endSpan) bad.push(`shot ${k}: ball ${i} through an end cushion at ${t.toFixed(2)}`);
            if (Math.abs(b.z) > L.zc - r + 1e-3 && Math.abs(b.x) < L.longSpan && Math.abs(b.x) > L.gap) bad.push(`shot ${k}: ball ${i} through a side cushion at ${t.toFixed(2)}`);
            for (let j = i + 1; j < st.length; j++) {
              const o = st[j];
              if (!o.shown || o.sink > 0) continue;
              if (Math.hypot(b.x - o.x, b.z - o.z) < 2 * r - 2e-3) bad.push(`shot ${k}: balls ${i} and ${j} overlap at ${t.toFixed(2)}`);
            }
          });
        }
        rack.forEach((p, n) => {
          const e = tr.end[1 + P.play.length + n];
          if (Math.hypot(e[0] - p[0], e[1] - p[1]) > 1e-6) bad.push(`shot ${k}: rack ball ${n} moved`);
        });
        const target = POOL.shots[mode][k].target;
        const o0 = tr.start[target];
        const hit = tr.samples.get(target)!;
        const moved = hit.find((p) => Math.hypot(p[0] - o0[0], p[1] - o0[1]) > 0.02)!;
        const contact = (() => {
          const cue = tr.samples.get(0)!;
          for (let i = 0; i < hit.length; i++) if (Math.hypot(hit[i][0] - o0[0], hit[i][1] - o0[1]) > 1e-4) return cue[Math.max(0, i - 1)];
          return cue[0];
        })();
        const line = Math.atan2(o0[1] - contact[1], o0[0] - contact[0]);
        const went = Math.atan2(moved[1] - o0[1], moved[0] - o0[0]);
        const gap = Math.abs(Math.atan2(Math.sin(line - went), Math.cos(line - went)));
        if (gap > 0.2) bad.push(`shot ${k}: object ball leaves ${gap.toFixed(2)} rad off the line of centres`);
      });
      expect(bad.slice(0, 10)).toEqual([]);
    });
});
