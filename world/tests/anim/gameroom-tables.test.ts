import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { ballAt as footBall, FOOS, foosGame, foosLayoutOf, handsOf, kicksOf, rodsAt } from "../../src/anim/kits/gameroom/foosball";
import { ballAt as tennisBall, hitsOf, tennisGame, TENNIS } from "../../src/anim/kits/gameroom/tennis";
import { worldJoint } from "../../src/anim/frame";
import { PALM } from "../../src/anim/ik";
import { heldMatrix } from "../../src/fx/held";
import { PADDLE } from "../../src/fx/props/tennis";
import { GAMEROOM_GEAR } from "../../src/items/gameroom-gear";
import { bodiesFor, FPS, runFor } from "./harness";

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;
const want = (id: string) => !pick || pick.has(id);

const IN_FIST = 0.03;
const AT_PADDLE = 0.03;
const ON_GRIP = 0.04;
const AT_FOOT = 0.012;
const TOUCH = 0.004;
const STEP = 1 / 120;

const TT = "ping_pong_table_1";
const FB = "foosball_table_1";

function palm(af: ActorFrame, side: "L" | "R"): THREE.Vector3 {
  return worldJoint(af, `hand.${side}`, [0, -PALM, 0]);
}

function vec(p: number[]): THREE.Vector3 {
  return new THREE.Vector3(p[0], p[1], p[2]);
}

function worldPoint(item: string, p: number[]): THREE.Vector3 {
  const s = runFor(move("table_tennis"), item).spot!;
  const w = s.model(p[0], p[1], p[2]);
  return vec(w);
}

function blade(af: ActorFrame, kind: string): { c: THREE.Vector3; n: THREE.Vector3; grip: THREE.Vector3 } | null {
  const h = af.held.find((x) => x.kind === kind && x.opacity > 0.5);
  if (!h) return null;
  const m = heldMatrix(af, h);
  return { c: new THREE.Vector3(0, 0, PADDLE.reach).applyMatrix4(m), n: new THREE.Vector3(0, 1, 0).transformDirection(m), grip: new THREE.Vector3().setFromMatrixPosition(m) };
}

describe("table tennis: the paddle sits in the right fist and the ball meets it", () => {
  for (const id of ["table_tennis", "table_tennis.duel", "table_tennis.robot"].filter(want)) {
    it(`${id} keeps its paddle handle in the right fist through the loop`, () => {
      const m = move(id);
      const kind = id.endsWith(".robot") ? "paddle_black" : "paddle_red";
      const problems: string[] = [];
      for (const body of bodiesFor(m)) {
        const run = runFor(m, TT, { body, loops: 2 });
        for (let t = m.enter; t < m.enter + m.loop * 2; t += 1 / FPS) {
          const af = run.actor.at(t);
          const b = blade(af, kind);
          if (!b) {
            problems.push(`${body} no ${kind} at ${t.toFixed(2)}`);
            break;
          }
          const d = palm(af, "R").distanceTo(b.grip);
          if (d > IN_FIST) {
            problems.push(`${body} handle ${d.toFixed(3)} m from the right palm at ${t.toFixed(2)}`);
            break;
          }
        }
      }
      expect(problems).toEqual([]);
    });
  }

  it("a duel and its robot side share the enter and loop and play the same ball", () => {
    const duel = move("table_tennis.duel");
    const robot = move("table_tennis.robot");
    expect(robot.enter).toBe(duel.enter);
    expect(robot.loop).toBe(duel.loop);
    const s = runFor(duel, TT).spot!;
    for (let t = 0; t < duel.loop; t += 0.05)
      for (const cycle of [0, 1]) {
        const a = tennisBall(s, t, cycle, tennisGame(duel.id)!).p;
        const b = tennisBall(s, t, cycle, tennisGame(robot.id)!).p;
        expect(vec(a).distanceTo(vec(b))).toBeLessThan(1e-9);
      }
  });

  for (const id of ["table_tennis", "table_tennis.duel"].filter(want)) {
    it(`${id}: at every hit the ball is on the face of the hitting paddle`, () => {
      const m = move(id);
      const game = tennisGame(id)!;
      const s = runFor(m, TT).spot!;
      const problems: string[] = [];
      const runs = { 0: runFor(m, TT, { loops: 2 }), 1: runFor(move("table_tennis.robot"), TT, { loops: 2, robot: true }) };
      for (const cycle of [0, 1])
        for (const h of hitsOf(s, cycle, game)) {
          const af = runs[h.who].actor.at(m.enter + cycle * m.loop + h.t);
          const b = blade(af, h.who === 0 ? "paddle_red" : "paddle_black");
          if (!b) {
            problems.push(`cycle ${cycle} hit ${h.t}: no paddle`);
            continue;
          }
          const ball = worldPoint(TT, tennisBall(s, h.t, cycle, game).p);
          const face = Math.abs(ball.clone().sub(b.c).dot(b.n));
          const off = ball.clone().sub(b.c).sub(b.n.clone().multiplyScalar(ball.clone().sub(b.c).dot(b.n))).length();
          if (Math.abs(face - TENNIS.face) > AT_PADDLE || off > AT_PADDLE) problems.push(`cycle ${cycle} hit ${h.t} by ${h.who}: ${face.toFixed(3)} off the face, ${off.toFixed(3)} off the centre`);
        }
      expect(problems).toEqual([]);
    });

    it(`${id}: the ball never passes through the net or the table`, () => {
      const m = move(id);
      const game = tennisGame(id)!;
      const s = runFor(m, TT).spot!;
      const G = GAMEROOM_GEAR.table;
      const w = s.place.w / 2;
      const d = s.place.d / 2;
      const r = G.ball;
      const problems: string[] = [];
      for (const cycle of [0, 1]) {
        let prev: number[] | null = null;
        for (let t = 0; t <= m.loop; t += STEP) {
          const p = tennisBall(s, t, cycle, game).p;
          if (Math.abs(p[0]) <= w + r && Math.abs(p[2]) <= d + r && p[1] < G.height + r - TOUCH) problems.push(`cycle ${cycle} in the table at ${t.toFixed(3)} (${p.map((v) => v.toFixed(3)).join(",")})`);
          if (prev && Math.sign(prev[2]) !== Math.sign(p[2]) && Math.abs(p[0]) <= w && p[1] - r < G.height + G.net) problems.push(`cycle ${cycle} through the net at ${t.toFixed(3)}`);
          prev = p;
        }
      }
      expect(problems.slice(0, 6)).toEqual([]);
    });
  }
});

describe("foosball: hands on the grips, the ball on the field and kicked by a player", () => {
  for (const id of ["foosball", "foosball.duel", "foosball.robot"].filter(want)) {
    it(`${id} closes both hands on its own grips through the play`, () => {
      const m = move(id);
      const game = foosGame(id)!;
      const side = id.endsWith(".robot") ? 1 : 0;
      const problems: string[] = [];
      for (const body of bodiesFor(m)) {
        const run = runFor(m, FB, { body, loops: 2 });
        const s = run.spot!;
        const L = foosLayoutOf(s);
        let on = 0;
        let all = 0;
        for (let t = m.enter; t < m.enter + m.loop * 2; t += 1 / FPS) {
          const lt = (t - m.enter) % m.loop;
          const cycle = Math.floor((t - m.enter) / m.loop);
          const af = run.actor.at(t);
          const h = handsOf(s, game, side as 0 | 1, lt, cycle);
          const rods = rodsAt(s, game, lt, cycle);
          const serving = lt > m.loop - FOOS.serve.leave || lt < FOOS.serve.back;
          for (const [hand, rod] of [["L", h.rodL], ["R", h.rodR]] as const) {
            if (!(serving && hand === "R")) all++;
            if (rod === null) continue;
            if (!(serving && hand === "R")) on++;
            if (L.rods[rod].team !== side) problems.push(`${body} ${hand} on the other team's rod ${rod} at ${t.toFixed(2)}`);
            const g = vec(s.model(L.rods[rod].x, L.rodY, (side === 0 ? 1 : -1) * L.grip + rods[rod].slide));
            const d = palm(af, hand).distanceTo(g);
            if (d > ON_GRIP) problems.push(`${body} ${hand} ${d.toFixed(3)} m from the grip of rod ${rod} at ${t.toFixed(2)}`);
          }
          if (problems.length > 4) break;
        }
        if (on / all < 0.85) problems.push(`${body} hands on grips only ${((100 * on) / all).toFixed(0)}% of the play`);
      }
      expect(problems.slice(0, 6)).toEqual([]);
    });
  }

  it("a duel and its robot side share the enter and loop and the same rods and ball", () => {
    const duel = move("foosball.duel");
    const robot = move("foosball.robot");
    expect(robot.enter).toBe(duel.enter);
    expect(robot.loop).toBe(duel.loop);
  });

  for (const id of ["foosball", "foosball.duel"].filter(want)) {
    it(`${id}: the ball stays on the field and every kick meets a player of the kicking rod`, () => {
      const m = move(id);
      const game = foosGame(id)!;
      const s = runFor(m, FB).spot!;
      const L = foosLayoutOf(s);
      const F = GAMEROOM_GEAR.foos;
      const r = F.ball;
      const problems: string[] = [];
      const feet = (rods: ReturnType<typeof rodsAt>) =>
        L.rods.flatMap((rod, k) =>
          rod.players.map((z) => {
            const a = rods[k].spin;
            const drop = L.rodY - (L.fieldY + 0.022);
            return { k, x: rod.x + drop * Math.sin(a), y: L.rodY - drop * Math.cos(a), z: z + rods[k].slide, a };
          }),
        );
      for (const cycle of [0, 1]) {
        const kicks = kicksOf(game, cycle);
        for (const k of kicks) {
          const b = footBall(s, game, k.t, cycle).p;
          const rods = rodsAt(s, game, k.t, cycle);
          const near = feet(rods).filter((f) => f.k === k.rod).map((f) => ({ dx: Math.abs(Math.abs(b[0] - f.x) - 0.032), dz: Math.abs(b[2] - f.z) }));
          const best = near.sort((a, c) => a.dx + a.dz - (c.dx + c.dz))[0];
          if (!best || best.dx > AT_FOOT || best.dz > AT_FOOT) problems.push(`cycle ${cycle} kick by rod ${k.rod} at ${k.t}: ball ${best ? `${best.dx.toFixed(3)}/${best.dz.toFixed(3)}` : "far"} from its player`);
        }
        for (let t = 0; t <= m.loop; t += STEP) {
          const st = footBall(s, game, t, cycle);
          if (st.o < 0.5 || st.p[1] > L.fieldY + 0.05) continue;
          const [x, , z] = st.p;
          const mouth = Math.abs(z) < L.goal - r;
          if (Math.abs(z) > L.field[1] - r + 1e-6 || (!mouth && Math.abs(x) > L.field[0] - r + 1e-6)) problems.push(`cycle ${cycle} off the field at ${t.toFixed(3)}`);
          const rods = rodsAt(s, game, t, cycle);
          const kicking = kicks.find((k) => Math.abs(k.t - t) < 0.05);
          for (const f of feet(rods)) {
            if (kicking && kicking.rod === f.k) continue;
            const lx = (x - f.x) * Math.cos(f.a) + (st.p[1] - f.y) * Math.sin(f.a);
            const ly = -(x - f.x) * Math.sin(f.a) + (st.p[1] - f.y) * Math.cos(f.a);
            const qx = Math.max(Math.abs(lx) - 0.015, 0);
            const qy = Math.max(Math.abs(ly) - 0.015, 0);
            const qz = Math.max(Math.abs(z - f.z) - 0.01, 0);
            if (Math.hypot(qx, qy, qz) < r - TOUCH) problems.push(`cycle ${cycle} through a player of rod ${f.k} at ${t.toFixed(3)}`);
          }
        }
      }
      expect([...new Set(problems)].slice(0, 8)).toEqual([]);
    });

    it(`${id}: a rod only slides or swings up with a hand on it and otherwise only falls back to hanging`, () => {
      const m = move(id);
      const game = foosGame(id)!;
      const s = runFor(m, FB).spot!;
      const L = foosLayoutOf(s);
      const problems: string[] = [];
      for (const cycle of [0, 1]) {
        let prev = rodsAt(s, game, 0, cycle);
        for (let t = STEP; t <= m.loop; t += STEP) {
          const now = rodsAt(s, game, t, cycle);
          const held = new Set<number>();
          for (const side of game.solo ? [0] : [0, 1]) {
            const h = handsOf(s, game, side as 0 | 1, t, cycle);
            if (h.rodL !== null) held.add(h.rodL);
            if (h.rodR !== null) held.add(h.rodR);
          }
          now.forEach((r, k) => {
            const slid = Math.abs(r.slide - prev[k].slide) > 1e-5;
            const raised = Math.abs(r.spin) - Math.abs(prev[k].spin) > 1e-4 || (Math.sign(r.spin) !== Math.sign(prev[k].spin) && Math.abs(r.spin) > 1e-3);
            if ((slid || raised) && !held.has(k)) problems.push(`cycle ${cycle} rod ${k} (team ${L.rods[k].team}) moves without a hand at ${t.toFixed(2)}`);
          });
          prev = now;
        }
      }
      expect([...new Set(problems.map((p) => p.replace(/ at .*/, "")))].map((p) => problems.find((q) => q.startsWith(p))).slice(0, 8)).toEqual([]);
    });
  }
});
