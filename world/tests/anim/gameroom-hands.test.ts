import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import { rootMatrix } from "../../src/anim/frame";
import { move } from "../../src/anim/kits";
import { spot } from "../../src/anim/spots";
import { ARCADE, pressAt, stickAt, stickGrip, buttonTop } from "../../src/anim/kits/gameroom/arcade";
import { PINBALL, ballPlan, ballAt, buttonAt, flipperAngle, knobAt, pullAt } from "../../src/anim/kits/gameroom/pinball";
import { CONSOLE } from "../../src/anim/kits/gameroom/console";
import { lookFor, proportionsFor, type BodyType } from "../../src/character/outfit";
import { heldMatrix } from "../../src/fx/held";
import { GAME_PAD, PINBALL_FIELD, pinballLayout } from "../../src/items/gameroom-gear";
import { angleGap } from "../../src/items/place";
import { FPS, bodiesFor, itemsFor, runFor } from "./harness";

const TOUCH = 0.012;
const BUTTON = 0.022;
const FACING = 0.2;
const USE_TURN = (95 * Math.PI) / 180;
const STEP = 2;
const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;

function handGap(af: ActorFrame, body: BodyType, side: "L" | "R", p: THREE.Vector3, r = 0): number {
  const look = lookFor(body);
  const B = proportionsFor(look.body, look.build).hand;
  const m = rootMatrix(af.x, af.y, af.heading, af.rootY).multiply(af.skeleton[`hand.${side}`]);
  const local = p.clone().applyMatrix4(m.clone().invert());
  const box = new THREE.Box3(new THREE.Vector3(-B.w / 2, -B.y - B.h / 2, 0.004 - B.d / 2), new THREE.Vector3(B.w / 2, -B.y + B.h / 2, 0.004 + B.d / 2));
  return Math.max(0, box.distanceToPoint(local) - r);
}

function v(p: [number, number, number]): THREE.Vector3 {
  return new THREE.Vector3(p[0], p[1], p[2]);
}

function loopFrames(id: string, item: string, body: BodyType, loops = 2): { af: ActorFrame; lt: number; cycle: number }[] {
  const m = move(id);
  const run = runFor(m, item, { body, loops: id === "video_game" ? loops : 1, stop: null });
  const out: { af: ActorFrame; lt: number; cycle: number }[] = [];
  for (let i = 0; i <= Math.round(m.loop * (id === "video_game" ? loops : 1) * FPS); i += STEP) {
    const lt = i / FPS;
    const af = run.actor.at(m.enter + lt);
    if (af.phase !== "loop") continue;
    const round = id === "arcade" ? ARCADE.loop : id === "pinball" ? PINBALL.loop : m.loop;
    out.push({ af, lt: lt % round, cycle: Math.floor(lt / round) });
  }
  return out;
}

function worst(list: number[]): string {
  return Math.max(...list).toFixed(3);
}

function facingProblems(id: string, item: string, body: BodyType): string[] {
  const s = spot(item);
  const out: string[] = [];
  for (const { af, lt } of loopFrames(id, item, body, 1)) {
    if (angleGap(af.heading, s.poseLook) > FACING) out.push(`${body} ${item}: heading ${af.heading.toFixed(2)} not the pose look ${s.poseLook.toFixed(2)} at ${lt.toFixed(2)}`);
    if (angleGap(af.heading - s.place.yaw, Math.PI) > USE_TURN) out.push(`${body} ${item}: turned away from the use side at ${lt.toFixed(2)}`);
  }
  return out.slice(0, 3);
}

const run = (id: string) => (!pick || pick.has(id) ? it : it.skip);

describe("game room hands stay on the controls they play", () => {
  run("video_game")("video_game keeps the pad in both hands, each fist on its grip, through the loop, facing the TV", () => {
    const problems: string[] = [];
    const m = move("video_game");
    const S = GAME_PAD.scale;
    const G = GAME_PAD.grip;
    for (const body of bodiesFor(m))
      for (const item of itemsFor(m) as string[]) {
        const gaps: Record<string, number[]> = { L: [], R: [] };
        for (const { af, lt } of loopFrames("video_game", item, body)) {
          const h = af.held.find((x) => x.kind === "game_pad" && x.opacity > 0.5);
          if (!h) {
            problems.push(`${body} ${item}: no pad in hand at ${lt.toFixed(2)}`);
            break;
          }
          const mx = heldMatrix(af, h);
          for (const side of ["L", "R"] as const) {
            const sx = side === "L" ? 1 : -1;
            const grip = new THREE.Vector3(sx * G.x * S, G.y * S, G.z * S).applyMatrix4(mx);
            gaps[side].push(handGap(af, body, side, grip, G.r * S));
          }
        }
        for (const side of ["L", "R"] as const) if (gaps[side].some((g) => g > TOUCH)) problems.push(`${body} ${item}: ${side} fist ${worst(gaps[side])} m off its grip`);
        problems.push(...facingProblems("video_game", item, body));
      }
    expect(problems).toEqual([]);
  });

  run("video_game")("video_game holds the pad between the pick-up and the put-down", () => {
    const problems: string[] = [];
    const m = move("video_game");
    const item = itemsFor(m)[0]!;
    for (const body of bodiesFor(m)) {
      const r = runFor(m, item, { body, loops: 1 });
      for (let t = CONSOLE.reach[1] + 0.15; t < m.enter + m.loop + CONSOLE.put.release - 0.05; t += 0.1) {
        const af = r.actor.at(t);
        if (!af.held.some((h) => h.kind === "game_pad" && h.opacity > 0.5)) problems.push(`${body}: no pad at ${t.toFixed(2)}`);
      }
      for (const t of [CONSOLE.reach[0] - 0.1, m.enter + m.loop + CONSOLE.put.release + 0.2]) {
        const af = r.actor.at(t);
        if (af.held.some((h) => h.kind === "game_pad" && h.opacity > 0.01)) problems.push(`${body}: pad in hand at ${t.toFixed(2)} while it rests on the seat`);
      }
    }
    expect(problems.slice(0, 6)).toEqual([]);
  });

  run("arcade")("arcade keeps the left fist on the stick and the right hand on the buttons, facing the cabinet", () => {
    const problems: string[] = [];
    const m = move("arcade");
    for (const body of bodiesFor(m))
      for (const item of itemsFor(m) as string[]) {
        const s = spot(item);
        const stick: number[] = [];
        const keys: number[] = [];
        for (const { af, lt, cycle } of loopFrames("arcade", item, body)) {
          stick.push(handGap(af, body, "L", v(stickGrip(s, stickAt(lt, cycle)))));
          const pressed = pressAt(lt, cycle).filter((p) => p.k > 0.5);
          const targets = pressed.length ? pressed.map((p) => p.index) : ARCADE.keys;
          keys.push(Math.min(...targets.map((i) => handGap(af, body, "R", v(buttonTop(s, i, pressed.length ? 1 : 0))))));
        }
        if (stick.some((g) => g > TOUCH)) problems.push(`${body} ${item}: left fist ${worst(stick)} m off the stick`);
        if (keys.some((g) => g > BUTTON)) problems.push(`${body} ${item}: right hand ${worst(keys)} m off the buttons`);
        problems.push(...facingProblems("arcade", item, body));
      }
    expect(problems).toEqual([]);
  });

  run("pinball")("pinball keeps both hands on the flipper buttons in play and the right hand on the plunger while it pulls, facing the machine", () => {
    const problems: string[] = [];
    const m = move("pinball");
    const Q = PINBALL.plunge;
    for (const body of bodiesFor(m))
      for (const item of itemsFor(m) as string[]) {
        const s = spot(item);
        const gaps: Record<string, number[]> = { L: [], R: [], knob: [] };
        for (const { af, lt } of loopFrames("pinball", item, body)) {
          if (lt >= Q.reach[1] && lt <= Q.back[0]) gaps.knob.push(handGap(af, body, "R", v(knobAt(s, pullAt(lt)))));
          else if (lt >= Q.back[1] || lt <= Q.reach[0] + 0.01) {
            gaps.R.push(handGap(af, body, "R", v(buttonAt(s, 1))));
            gaps.L.push(handGap(af, body, "L", v(buttonAt(s, 0))));
          }
        }
        for (const [k, list] of Object.entries(gaps)) if (list.some((g) => g > TOUCH)) problems.push(`${body} ${item}: ${k} hand ${worst(list)} m off`);
        problems.push(...facingProblems("pinball", item, body));
      }
    expect(problems).toEqual([]);
  });

  run("pinball")("every pinball ball is plunged, flipped by both flippers, stays on the field and drains before the next ball", () => {
    const problems: string[] = [];
    const s = spot(itemsFor(move("pinball"))[0]!);
    const L = pinballLayout(s.place.w, s.place.d);
    PINBALL.balls.forEach((_, n) => {
      const b = ballPlan(s.place.w, s.place.d, n);
      if (b.drain > PINBALL.loop - 1) problems.push(`ball ${n} drains at ${b.drain.toFixed(2)}`);
      if (b.flips.length < 3 || new Set(b.flips.map((f) => f[0])).size < 2) problems.push(`ball ${n} has ${b.flips.length} flips`);
      if (b.flips.some((f) => f[1] < PINBALL.plunge.free)) problems.push(`ball ${n} flips before the hand is back`);
      for (let t = PINBALL.plunge.launch; t < b.drain; t += 0.05) {
        const p = ballAt(b, t);
        if (Math.abs(p.x) > L.hx || Math.abs(p.z) > L.hz) problems.push(`ball ${n} leaves the field at ${t.toFixed(2)}`);
      }
      const launch = ballAt(b, PINBALL.plunge.launch + 0.3);
      if (!(launch.z < L.rest[1] - 0.2) || Math.abs(launch.x - L.rest[0]) > 0.02) problems.push(`ball ${n} is not shot up the lane`);
      for (const [side, t0] of b.flips) {
        const sx = side === 0 ? -1 : 1;
        const a = flipperAngle(side, t0, b.flips).a;
        const c = flipperAngle(side, t0 + 0.02, b.flips).a;
        if (Math.abs(c - a) > 1e-6 && Math.sign(c - a) !== -sx) problems.push(`ball ${n} flipper ${side} turns the wrong way at ${t0.toFixed(2)}`);
        if (flipperAngle(side, t0 + 0.06, b.flips).a !== -sx * PINBALL_FIELD.flipper.up && Math.abs(c - a) < 1e-6) problems.push(`ball ${n} flipper ${side} does not flick at ${t0.toFixed(2)}`);
      }
    });
    expect(problems.slice(0, 8)).toEqual([]);
  });
});
