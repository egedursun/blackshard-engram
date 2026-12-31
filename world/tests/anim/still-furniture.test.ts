import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Actor, AFTER_LIVE, borrows } from "../../src/anim/actor";
import { KITS, MOVES, move } from "../../src/anim/kits";
import { chairPlan } from "../../src/anim/kits/seat";
import type { Kit, Live, MoveDef } from "../../src/anim/kits/types";
import { TABLE } from "../../src/anim/kits/meeting/table";
import { exitSeconds } from "../../src/anim/play";
import { copiesOf, spot } from "../../src/anim/spots";
import { buildLive, emptyFx } from "../../src/fx/live";
import { buildWorld } from "../../src/world";
import { useStation } from "../station-setup";

// Station items (the café tables and its WC) have furniture too.
useStation();

const FPS = 6;
const HOLD = 900;
const FX_KITS = KITS.filter((k) => k.fx);
const BORROWED = MOVES.filter(borrows);
const WAITS = ["think", "answer_wait"];
const HOLD_WAITS = ["answer_wait", "think", "agent_wait"];

const MOVING = /(door|drawer|lid|hatch|hinge|chair|stool|seat|cushion|swing|pivot|arm)/;

function pose(l: Live, only: RegExp | null = null): string[] {
  const out: string[] = [];
  const add = (o: THREE.Object3D) => out.push(`${o.name}:${o.visible ? "" : "hidden:"}${[...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray()].map((v) => (Math.abs(v) < 5e-5 ? 0 : v).toFixed(4)).join(",")}`);
  for (const e of l.extras) e.traverse(add);
  l.model.traverse((o) => {
    if (!only || only.test(o.name)) add(o);
  });
  return out;
}

function moved(a: string[], b: string[]): string[] {
  return a.flatMap((v, i) => (b[i] === v ? [] : [`${v.split(":")[0]}`])).filter((n, i, all) => all.indexOf(n) === i);
}

const lives = new Map<string, Live>();

function liveOf(id: string): Live {
  let l = lives.get(id);
  if (!l) {
    l = buildLive(spot(id).place);
    lives.set(id, l);
  }
  return l;
}

function startOf(id: string, m: MoveDef) {
  const s = spot(id);
  return m.startAt ? m.startAt(s) : { x: s.stand.x, y: s.stand.y, heading: s.look };
}

function used(kit: Kit): string {
  return copiesOf(kit.kind)[0].id;
}

function compare(actor: Actor, id: string, from: number, to: number, why: string): string[] {
  const live = liveOf(id);
  const bad: string[] = [];
  for (let t = from; t <= to; t += 1 / FPS) {
    const af = actor.at(t);
    live.update(af.items.find((x) => x.id === id) ?? emptyFx(t));
    const driven = pose(live);
    live.update(emptyFx(t));
    const diff = moved(pose(live), driven);
    if (diff.length) bad.push(`${why} t=${t.toFixed(2)} (${af.move}/${af.phase}): ${diff.slice(0, 4).join(", ")}`);
    if (bad.length > 3) break;
  }
  return bad;
}

describe("furniture moves only while an actor at that piece drives it", () => {
  it("after every move of every kit, the waits that follow it (think, answer_wait) leave that item's furniture exactly at rest", () => {
    const bad: string[] = [];
    for (const kit of FX_KITS)
      for (const m of kit.moves) {
        const id = used(kit);
        const actor = new Actor({ start: startOf(id, m), robot: m.group === "robot" });
        const stop = m.enter + m.loop * 1.5;
        actor.push({ type: "animation_start", start: 0, animation: m.id, item: id });
        let at = stop;
        for (const w of WAITS) {
          actor.push({ type: "animation_start", start: at, animation: w, item: null });
          at += 6;
        }
        bad.push(...compare(actor, id, stop + exitSeconds(m, true) + AFTER_LIVE, at, `${kit.kind}/${m.id}`));
      }
    expect(bad).toEqual([]);
  });

  it("every in-place or general move borrowing an item's spot leaves its furniture at rest, for every kit with moving parts", () => {
    const bad: string[] = [];
    for (const kit of FX_KITS) {
      // A kit whose furniture only other moves drive (the camp's cooler, grill and chests, the stops of moves played
      // at a camp chair or the fire) has no move of its own to start with: the body stands at it and only borrows it.
      const m = kit.moves[0] ?? null;
      const id = used(kit);
      const s = spot(id);
      const actor = new Actor({ start: m ? startOf(id, m) : { x: s.stand.x, y: s.stand.y, heading: s.look }, robot: m?.group === "robot" });
      const stop = m ? m.enter + m.loop : 0;
      if (m) actor.push({ type: "animation_start", start: 0, animation: m.id, item: id });
      let at = stop;
      for (const w of BORROWED) {
        actor.push({ type: "animation_start", start: at, animation: w.id, item: null });
        at += Math.min(4, w.enter + w.loop * 0.6);
      }
      bad.push(...compare(actor, id, stop + (m ? exitSeconds(m, true) : 0) + AFTER_LIVE, at, `${kit.kind}/${m?.id ?? "borrowed"}`));
    }
    expect(BORROWED.map((m) => m.id)).toEqual(expect.arrayContaining(["think", "answer_wait", "approval", "error", "ask_user", "agent_wait"]));
    expect(bad).toEqual([]);
  });

  // One test per kit with copies, so each stays well inside the test timeout on a busy machine.
  for (const kit of FX_KITS.filter((k) => k.moves.length && copiesOf(k.kind).length >= 2))
    it(`every move played at one copy of ${kit.kind} never reaches the other copies of its kind, and they stay still`, () => {
      const bad: string[] = [];
      const all = copiesOf(kit.kind);
      for (const m of kit.moves) {
        const id = all[1].id;
        const actor = new Actor({ start: startOf(id, m), robot: m.group === "robot" });
        const stop = m.enter + m.loop;
        actor.push({ type: "animation_start", start: 0, animation: m.id, item: id });
        actor.push({ type: "animation_stop", at: stop, animation: m.id });
        const end = stop + m.exit + AFTER_LIVE;
        for (let t = 0; t <= end; t += 1 / FPS) {
          const others = actor.at(t).items.filter((x) => x.id !== id && spot(x.id).kind === kit.kind);
          if (others.length) bad.push(`${kit.kind}/${m.id} t=${t.toFixed(2)} reached ${others.map((x) => x.id).join(",")}`);
        }
        bad.push(...compare(actor, all[0].id, 0, end, `${kit.kind}/${m.id} other copy`));
      }
      expect(bad).toEqual([]);
    });

  it("a robot seated at a copy drives its chair even while the agent, who left it, waits beside it", () => {
    const id = copiesOf("obsidian_table")[0].id;
    const s = spot(id);
    const plan = chairPlan(s, 0, TABLE.seat);
    const ask = move("engram_room_ask");
    const agent = new Actor({ start: startOf(id, ask) });
    agent.push({ type: "animation_start", start: 0, animation: ask.id, item: id });
    agent.push({ type: "animation_start", start: 6, animation: "think", item: null });
    const robot = new Actor({ start: startOf(id, ask), robot: true });
    robot.push({ type: "animation_start", start: 12, animation: ask.id, item: id });
    const world = buildWorld(null);
    world.sync([
      { name: "agent", actor: agent },
      { name: "robot-1", actor: robot },
    ]);
    const at = (t: number) => {
      world.update(t);
      const c = world.lives.get(id)!.extras[0].position;
      return [c.x, c.z];
    };
    expect(at(10)).toEqual([plan.tucked.x, plan.tucked.y]);
    const seated = 12 + ask.enter + 1;
    expect(at(seated)[0]).toBeCloseTo(plan.work.x, 6);
    expect(at(seated)[1]).toBeCloseTo(plan.work.y, 6);
  });
});

describe("long waits hold a natural pose", () => {
  it("an obsidian table call that waits fifteen minutes keeps the engram seated in its own chair, and neither chair slides or turns", () => {
    const id = copiesOf("obsidian_table")[0].id;
    const s = spot(id);
    const own = chairPlan(s, 0, TABLE.seat);
    const other = chairPlan(s, 1, TABLE.seat);
    for (const m of ["engram_room_ask", "engram_contact"].map(move)) {
      const actor = new Actor({ start: startOf(id, m) });
      actor.push({ type: "animation_start", start: 0, animation: m.id, item: id });
      const live = liveOf(id);
      const first = actor.at(m.enter + 0.05);
      const bad: string[] = [];
      for (let t = m.enter + 0.05; t <= HOLD; t += 0.5) {
        const af = actor.at(t);
        live.update(af.items.find((x) => x.id === id)!);
        const [a, b] = live.extras;
        if (Math.hypot(a.position.x - own.work.x, a.position.z - own.work.y) > 1e-9 || Math.abs(a.rotation.y - own.work.heading) > 1e-9) bad.push(`own chair at ${t}`);
        if (Math.hypot(b.position.x - other.tucked.x, b.position.z - other.tucked.y) > 1e-9 || Math.abs(b.rotation.y - other.tucked.heading) > 1e-9) bad.push(`other chair at ${t}`);
        if (af.phase !== "loop" || Math.hypot(af.x - first.x, af.y - first.y) > 1e-9 || af.frame.body.hips[1] > -0.3) bad.push(`${m.id} not seated at ${t}: ${af.phase} hips ${af.frame.body.hips[1].toFixed(2)}`);
        if (bad.length > 3) break;
      }
      expect(bad).toEqual([]);
    }
  });

  it("a long wait after leaving the table stands the engram at the table with both chairs tucked", () => {
    const id = copiesOf("obsidian_table")[0].id;
    const s = spot(id);
    const tucked = [0, 1].map((k) => chairPlan(s, k, TABLE.seat).tucked);
    const m = move("engram_room_ask");
    for (const w of HOLD_WAITS) {
      const actor = new Actor({ start: startOf(id, m) });
      actor.push({ type: "animation_start", start: 0, animation: m.id, item: id });
      actor.push({ type: "animation_start", start: 8, animation: w, item: null });
      const live = liveOf(id);
      const free = 8 + exitSeconds(m, true) + AFTER_LIVE + move(w).enter;
      const bad: string[] = [];
      for (let t = free; t <= HOLD; t += 0.5) {
        const af = actor.at(t);
        live.update(af.items.find((x) => x.id === id) ?? emptyFx(t));
        live.extras.forEach((c, k) => {
          if (Math.hypot(c.position.x - tucked[k].x, c.position.z - tucked[k].y) > 1e-9 || Math.abs(c.rotation.y - tucked[k].heading) > 1e-9) bad.push(`${w}: chair ${k} moved at ${t}`);
        });
        if (af.move !== w || Math.abs(af.frame.body.hips[1]) > 0.05) bad.push(`${w}: not standing at ${t} (${af.move} hips ${af.frame.body.hips[1].toFixed(2)})`);
        if (bad.length > 3) break;
      }
      expect(bad).toEqual([]);
    }
  });

  it("every move of every kit holds its furniture to the same loop pose after a fifteen-minute wait as in its first cycle", () => {
    const bad: string[] = [];
    for (const kit of FX_KITS)
      for (const m of kit.moves) {
        const id = used(kit);
        const actor = new Actor({ start: startOf(id, m), robot: m.group === "robot" });
        actor.push({ type: "animation_start", start: 0, animation: m.id, item: id });
        const live = liveOf(id);
        const late = Math.floor((HOLD - m.enter) / m.loop) - 1;
        for (const k of [0.1, 0.5, 0.9]) {
          const t0 = m.enter + m.loop * (1 + k);
          const t1 = m.enter + m.loop * (late + k);
          live.update(actor.at(t0).items.find((x) => x.id === id)!);
          const a = pose(live, MOVING);
          live.update(actor.at(t1).items.find((x) => x.id === id)!);
          const diff = moved(a, pose(live, MOVING));
          if (diff.length) bad.push(`${kit.kind}/${m.id} loop ${k}: ${diff.slice(0, 4).join(", ")}`);
        }
      }
    expect(bad).toEqual([]);
  });
});

