import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { MOVES as CALM } from "../../src/anim/kits/park/calm";
import { BUDGET, CUT, D, GROUND, HANDOVER, MAT_LIFT, MAT_TOP, TRIPS, budgetAt, inHand, nearestOfSource, pickOf, releaseAt, route, tripExit } from "./calm-access";
import { strideSeconds, TURN_BACK } from "../../src/anim/kits/park/calm-trip";
import { copiesOf, nearestOf, spot } from "../../src/anim/spots";
import { BUILDS, type Build } from "../../src/character/outfit";
import { buildProp } from "../../src/fx/props";
import { heldMatrix, palmWorld } from "../../src/fx/held";
import { worldJoint } from "../../src/anim/frame";
import { stockShown } from "../../src/station/park/calm";
import { PARK_DIMS } from "../../src/station/park/dims";
import { runFor } from "../anim/harness";
import { soles } from "../anim/snap";
import { EAR_X, PHONES } from "../../src/fx/props/park-calm";
import { EAR } from "../../src/character/rig";
import { CUT as WEAR_CUT } from "../../src/character/wear-rules";
import { lowest, partLowest, pelvisBottom, posed } from "./body";
import { cuesFor } from "../../src/sfx/director";

// The park's calm pastimes, measured: every trip fits its budget at every copy, the shelf's and rack's copies hand over
// to the hand and back without a pop, hands hold what they carry, bodies sit on the bench's slats, the deck and the mat,
// nothing goes into the grass or the water, the pencil draws on the page and the headphones sit on the ears.

const BODIES = ["male", "female"] as const;
const FPS = 20;
const hair = (m: THREE.Object3D) => /hair/.test(m.name) || /hair/.test(m.parent?.name ?? "");

function frames(id: string, item: string, opts: Parameters<typeof runFor>[2] = {}): { t: number; af: ActorFrame }[] {
  const m = move(id);
  const run = runFor(m, item, opts);
  const out: { t: number; af: ActorFrame }[] = [];
  for (let i = 0; i <= Math.ceil(run.end * FPS); i++) out.push({ t: i / FPS, af: run.actor.at(i / FPS) });
  return out;
}

describe("the calm trips' walks", () => {
  it("fit every copy within the move's one budget, and a cut gets the copy home before the screen's held fade", () => {
    const problems: string[] = [];
    for (const [id, T] of Object.entries(TRIPS))
      for (const s of copiesOf(T.kind)) {
        const src = nearestOf(T.source, s.stand);
        const there = route(src.stand, s.stand).seconds;
        if (there > budgetAt(T, null) + 1e-9) problems.push(`${id}@${s.id}: walk ${there.toFixed(2)} s over the ${BUDGET[T.kind]} s budget`);
        const back = route(s.stand, src.stand).path.length;
        const need = (T.leave - TURN_BACK) * (T.cutRise ?? CUT.rise) + 0.35 + 0.55 + strideSeconds(back, CUT.pace) + T.release;
        const have = releaseAt(T, null, true);
        if (need > have - 0.25) problems.push(`${id}@${s.id}: a cut needs ${need.toFixed(2)} s to put the copy back, has ${have.toFixed(2)} s`);
        if (have > 0.7 * tripExit(T, null) - HANDOVER) problems.push(`${id}: a cut's release at ${have.toFixed(2)} s is inside the held fade`);
      }
    expect(problems).toEqual([]);
  });
});

describe("the stock copies hand over to the hand and back", () => {
  // The copy in hand in its every form: the book shut or open in halves, the pad, the mat rolled or spread.
  const kinds: Record<string, RegExp> = { "read.park_bench": /^book(_half)?(\.|$)/, "read.park_lawn": /^book(_half)?(\.|$)/, park_sketch: /^sketchbook$/, park_yoga: /^mat_(roll|flat)$/, park_meditation: /^mat_(roll|flat)$/ };
  for (const id of Object.keys(TRIPS))
    it(`${id}: the held copy's opacity is the stock copy's complement at every frame, cut or not`, () => {
      const m = move(id);
      const item = copiesOf(m.item!)[0].id;
      const problems: string[] = [];
      for (const opts of [{}, { stop: m.enter * 0.5, cut: true }, { stop: m.enter + m.loop * 0.4, cut: true }]) {
        for (const { t, af } of frames(id, item, opts)) {
          const st = af.items.find((x) => x.id === item);
          if (!st || st.phase === "idle") continue;
          // A copy crossfading between its forms (shut book into halves, roll into spread mat) is there as a whole.
          const per = new Map<string, number>();
          for (const h of af.held.filter((x) => kinds[id].test(x.kind))) per.set(h.kind, Math.max(per.get(h.kind) ?? 0, Math.min(1, h.opacity)));
          const held = Math.min(1, [...per.values()].reduce((a, b) => a + b, 0));
          const shown = stockShown(st);
          if (Math.abs(held + shown - 1) > 0.02 && !(st.phase === "exit" && shown >= 0.999 && held < 0.02)) problems.push(`${JSON.stringify(opts)} ${t.toFixed(2)} ${st.phase}: held ${held.toFixed(2)} + stock ${shown.toFixed(2)}`);
        }
      }
      expect(problems.slice(0, 6)).toEqual([]);
    });
  it("takes each copy from where the stock layer drew it: the held copy starts on the stock place", () => {
    const problems: string[] = [];
    for (const id of Object.keys(TRIPS)) {
      const m = move(id);
      const s = copiesOf(m.item!)[0];
      const pick = pickOf(id, s)!;
      const T = TRIPS[id];
      const af = runFor(m, s.id).actor.at(T.grip + HANDOVER / 2);
      const h = af.held.find((x) => kinds[id].test(x.kind) && x.kind !== "mat_flat");
      if (!h || !h.at) {
        problems.push(`${id}: nothing in hand at the grip`);
        continue;
      }
      const want = nearestOfSource(pick, id);
      const d = Math.hypot(h.at[0] - want[0], h.at[1] - want[1], h.at[2] - want[2]);
      if (d > 0.004) problems.push(`${id}: held copy ${d.toFixed(3)} m from its stock place at the grip`);
    }
    expect(problems).toEqual([]);
  });
});

describe("hands hold what they carry", () => {
  const props: Record<string, RegExp> = { "read.park_bench": /^book\./, "read.park_lawn": /^book\./, park_sketch: /^sketchbook$/, park_yoga: /^mat_roll$/, park_meditation: /^mat_roll$/, "park_listen_music.park_bench": /^park_headphones$/, "park_listen_music.park_lawn": /^park_headphones$/ };
  for (const [id, re] of Object.entries(props))
    it(`${id}: a palm touches the carried prop whenever it moves with the body`, () => {
      const m = move(id);
      const item = copiesOf(m.item!)[0].id;
      const problems: string[] = [];
      for (const body of BODIES)
        for (const { t, af } of frames(id, item, { body })) {
          if (af.phase === "loop" && !/^park_listen_music/.test(id)) continue;
          for (const h of af.held.filter((x) => re.test(x.kind) && x.opacity >= 0.99)) {
            const o = buildProp(h.kind);
            o.applyMatrix4(heldMatrix(af, h));
            o.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(o);
            // On the head or lying on the grass a prop rests by itself; elsewhere a hand is on it.
            const head = worldJoint(af, "head");
            const resting = box.min.y < MAT_TOP + 0.02 || (/headphones/.test(h.kind) && box.getCenter(new THREE.Vector3()).distanceTo(head) < 0.3);
            if (resting) continue;
            const d = Math.min(...(["L", "R"] as const).map((side) => box.distanceToPoint(palmWorld(af, side))));
            if (d > 0.035) problems.push(`${body} ${t.toFixed(2)} ${af.phase}: ${h.kind} ${d.toFixed(3)} m from both palms`);
          }
        }
      expect(problems.slice(0, 6)).toEqual([]);
    });
});

describe("bodies rest on the park's surfaces", () => {
  const seated = (af: ActorFrame) => af.phase === "loop";
  it("sits the pelvis on the bench's slats (PARK_DIMS.bench.seat), 0 to 3 cm over, every body and build, every bench move", () => {
    const problems: string[] = [];
    for (const id of ["park_bench", "read.park_bench", "park_sketch", "park_listen_music.park_bench"])
      for (const body of BODIES)
        for (const build of BUILDS as Build[]) {
          const m = move(id);
          const run = runFor(m, copiesOf("park_bench")[0].id, { body, build, loops: 1 });
          for (let t = m.enter + 0.5; t < m.enter + m.loop; t += 1.5) {
            const af = run.actor.at(t);
            if (!seated(af)) continue;
            const gap = pelvisBottom(posed(af, body, build)) - PARK_DIMS.bench.seat;
            if (gap <= 0 || gap >= 0.03) problems.push(`${id} ${body} ${build} ${t.toFixed(1)}: pelvis ${gap.toFixed(3)} m over the slats`);
          }
        }
    expect(problems.slice(0, 8)).toEqual([]);
  });

  it("never puts skin or clothes into the grass: lying, sitting and getting up on the lawn, every lawn", () => {
    const problems: string[] = [];
    for (const id of ["park_lawn", "read.park_lawn", "park_listen_music.park_lawn"])
      for (const s of copiesOf("park_lawn"))
        for (const body of BODIES) {
          let worst = { y: Infinity, part: "", t: 0 };
          let hairLow = Infinity;
          for (const { t, af } of frames(id, s.id, { body, loops: 1 })) {
            if (af.pose.hips[1] > -0.3) continue;
            const r = posed(af, body);
            const lo = lowest(r, (mm) => !hair(mm));
            if (lo.y < worst.y) worst = { ...lo, t };
            hairLow = Math.min(hairLow, lowest(r, (mm) => hair(mm)).y);
          }
          if (worst.y < GROUND.lawn - 0.001) problems.push(`${id}@${s.id} ${body}: ${worst.part} ${(GROUND.lawn - worst.y).toFixed(3)} m into the grass at ${worst.t.toFixed(2)}`);
          if (hairLow < GROUND.lawn - 0.008) problems.push(`${id}@${s.id} ${body}: hair ${(GROUND.lawn - hairLow).toFixed(3)} m into the grass`);
        }
    expect(problems).toEqual([]);
  });

  // The classic way of lying on the grass: the pelvis and the upper back down on it (each part's lowest skin within
  // 1.5 cm of the grass top), the head on the hands behind it, and nothing (skin, clothes, long hair) in the turf, for
  // every body and build, through the loop, the way down and the way up, cut or not.
  it("lies with the pelvis and the upper back on the grass and the head on the hands, nothing in the turf, every body and build", () => {
    const problems: string[] = [];
    const m = move("park_lawn");
    const item = copiesOf("park_lawn")[0].id;
    const G = GROUND.lawn;
    for (const body of BODIES)
      for (const build of BUILDS as Build[])
        for (const opts of [{ loops: 1 }, { stop: m.enter + m.loop * 0.4, cut: true }]) {
          const run = runFor(m, item, { body, build, ...opts });
          for (let i = 0; i <= Math.ceil(run.end * 10); i++) {
            const t = i / 10;
            const af = run.actor.at(t);
            if (af.phase === "idle" || af.pose.hips[1] > -0.3) continue;
            const r = posed(af, body, build);
            const lo = lowest(r);
            const at = `${body} ${build}${opts.cut ? " cut" : ""} ${af.phase} ${t.toFixed(1)}`;
            if (lo.y < G - 0.001) problems.push(`${at}: ${lo.part} ${(G - lo.y).toFixed(3)} m into the grass`);
            if (af.phase !== "loop") continue;
            const hips = partLowest(r, "hips") - G;
            const back = Math.min(partLowest(r, "chest"), partLowest(r, "spine")) - G;
            if (hips < -0.001 || hips > 0.015) problems.push(`${at}: the pelvis ${hips.toFixed(3)} m over the grass`);
            if (back < -0.001 || back > 0.015) problems.push(`${at}: the upper back ${back.toFixed(3)} m over the grass`);
          }
        }
    expect(problems.slice(0, 10)).toEqual([]);
  });

  it("sits at the jetty's end on the deck with the legs over the water: the pelvis on the planks, the soles well above the water", () => {
    const problems: string[] = [];
    const m = move("park_pond");
    const s = copiesOf("park_jetty")[0];
    for (const body of BODIES) {
      const run = runFor(m, s.id, { body, loops: 1 });
      for (let t = m.enter + 0.2; t < m.enter + m.loop; t += 0.7) {
        const af = run.actor.at(t);
        const gap = pelvisBottom(posed(af, body)) - D.jetty.deck;
        if (gap <= 0 || gap >= 0.03) problems.push(`${body} ${t.toFixed(1)}: pelvis ${gap.toFixed(3)} m over the deck`);
        const low = Math.min(...soles(af).map((p) => p.y));
        if (low < D.pond.water + 0.02) problems.push(`${body} ${t.toFixed(1)}: a sole ${(low - D.pond.water).toFixed(3)} m over the water`);
        const end = s.model(0, 0, D.jetty.end);
        const beyond = soles(af).every((p) => (p.x - end[0]) * Math.sin(s.poseLook) + (p.z - end[2]) * Math.cos(s.poseLook) > 0.05);
        if (!beyond) problems.push(`${body} ${t.toFixed(1)}: the feet are not out past the deck's end`);
      }
    }
    expect(problems.slice(0, 6)).toEqual([]);
  });

  it("spreads the mat over its patch without a gap or a shared plane, and keeps the yoga feet and the meditating pelvis on it", () => {
    expect(MAT_LIFT).toBeGreaterThanOrEqual(0.001);
    expect(MAT_LIFT).toBeLessThanOrEqual(0.003);
    expect(MAT_TOP - D.mat.thick - MAT_LIFT).toBeCloseTo(D.floor.mat, 9);
    const problems: string[] = [];
    for (const body of BODIES) {
      const y = move("park_yoga");
      const run = runFor(y, copiesOf("park_mat")[0].id, { body, loops: 1 });
      for (let t = y.enter + 0.5; t < y.enter + y.loop; t += 1.3) {
        const af = run.actor.at(t);
        const low = Math.min(...soles(af).map((p) => p.y));
        if (low < MAT_TOP - 0.003) problems.push(`yoga ${body} ${t.toFixed(1)}: a sole ${(MAT_TOP - low).toFixed(3)} m into the mat`);
      }
      const md = move("park_meditation");
      const r2 = runFor(md, copiesOf("park_mat")[0].id, { body, loops: 1 });
      for (let t = md.enter + 0.5; t < md.enter + md.loop; t += 2) {
        const gap = pelvisBottom(posed(r2.actor.at(t), body)) - MAT_TOP;
        if (gap <= 0 || gap >= 0.03) problems.push(`meditation ${body} ${t.toFixed(1)}: pelvis ${gap.toFixed(3)} m over the mat`);
      }
    }
    expect(problems.slice(0, 6)).toEqual([]);
  });
});

describe("drawing and listening", () => {
  it("puts the pencil's point on the page while it draws a stroke", () => {
    const m = move("park_sketch");
    const s = copiesOf("park_bench")[0];
    const run = runFor(m, s.id, { loops: 1 });
    const problems: string[] = [];
    let drawn = 0;
    for (let t = 1.0; t < 20.6; t += 0.25) {
      const x = (t - 0.6) / 2.0;
      const within = (x - Math.floor(x)) * 2.0;
      if (within < 0.75 || within > 1.95) continue;
      const af = run.actor.at(m.enter + t);
      const pen = af.held.find((h) => h.kind === "sketch_pencil");
      const pad = af.held.find((h) => h.kind === "sketchbook");
      if (!pen || !pad) {
        problems.push(`${t.toFixed(2)}: no pencil or pad`);
        continue;
      }
      const o = buildProp("sketch_pencil");
      o.applyMatrix4(heldMatrix(af, pen));
      o.updateMatrixWorld(true);
      const tip = new THREE.Vector3();
      o.getObjectByName("prop.tip")!.getWorldPosition(tip);
      const pm = heldMatrix(af, pad);
      const normal = new THREE.Vector3(0, 1, 0).transformDirection(pm);
      const top = new THREE.Vector3(0, D.bookShelf.sketchbook.t / 2, 0).applyMatrix4(pm);
      const d = tip.clone().sub(top).dot(normal);
      drawn++;
      if (Math.abs(d) > 0.006) problems.push(`${t.toFixed(2)}: the point ${d.toFixed(4)} m off the page`);
    }
    expect(drawn).toBeGreaterThan(20);
    expect(problems.slice(0, 6)).toEqual([]);
  });

  it("wears the headphones on the ears while it listens, the pads against both ears", () => {
    const problems: string[] = [];
    for (const id of ["park_listen_music.park_bench", "park_listen_music.park_lawn"]) {
      const m = move(id);
      for (const body of BODIES) {
        const run = runFor(m, copiesOf(m.item!)[0].id, { body, loops: 1 });
        for (let t = m.enter + 0.2; t < m.enter + m.loop; t += 0.8) {
          const af = run.actor.at(t);
          const h = af.held.find((x) => x.kind === "park_headphones");
          if (!h || h.opacity < 0.99) {
            problems.push(`${id} ${body} ${t.toFixed(1)}: no headphones on`);
            continue;
          }
          const r = posed(af, body);
          const ears: THREE.Vector3[] = [];
          r.root.traverse((o) => {
            if (o.name === "body.ear") ears.push(new THREE.Vector3().setFromMatrixPosition(o.matrixWorld));
          });
          for (const e of ears) {
            const x = Math.abs(e.clone().applyMatrix4(r.joints.head.matrixWorld.clone().invert()).x);
            if (Math.abs(x - EAR_X) > 0.004) problems.push(`${body}: the rig's ear is ${x.toFixed(4)} m out, the pair is cut for ${EAR_X}`);
          }
          const pm = heldMatrix(af, h);
          for (const sx of [-1, 1]) {
            const pad = new THREE.Vector3(sx * PHONES.pad, 0, 0).applyMatrix4(pm);
            const d = Math.min(...ears.map((e) => e.distanceTo(pad)));
            // The pad's face against the ear's: centres apart by the ear's half width, the pad's half thickness and the cut's
            // gap, to within 1.2 cm.
            if (d > EAR.w / 2 + WEAR_CUT.headphones.pad / 2 + WEAR_CUT.headphones.cup.gap + 0.012) problems.push(`${id} ${body} ${t.toFixed(1)}: a pad ${d.toFixed(3)} m from its ear`);
          }
        }
      }
    }
    expect(problems.slice(0, 6)).toEqual([]);
  });
});

describe("the calm moves' sounds", () => {
  it("gives every calm move house cues, and a trip's cues after its walk move with the walk's pace", () => {
    for (const m of CALM) expect(cuesFor(m.id).length, m.id).toBeGreaterThan(0);
    for (const id of Object.keys(TRIPS)) {
      const slow = cuesFor(id, null, 1000).filter((c) => c.kind === "once");
      const base = cuesFor(id).filter((c) => c.kind === "once");
      const m = move(id);
      for (const [i, c] of base.entries()) {
        const d = slow[i] as typeof c;
        expect(c.kind === "once" && c.at <= (c.when === "enter" ? m.enter : m.exit), `${id} cue ${i} inside its phase`).toBe(true);
        // The take is before the walk, so it does not move; everything after the walk does, by the walk's change.
        if (c.kind === "once" && d.kind === "once" && c.at > (c.when === "enter" ? TRIPS[id].core + TRIPS[id].pivot : TRIPS[id].leave)) expect(d.at - c.at, `${id} cue ${i}`).toBeCloseTo(budgetAt(TRIPS[id], 1000) - budgetAt(TRIPS[id], null), 6);
      }
    }
  });
});

describe("the calm moves' registry", () => {
  it("lists every calm move once, on the park's items, with the server's stops", () => {
    expect(CALM.map((m) => m.id).sort()).toEqual(["park_bench", "park_lawn", "park_listen_music.park_bench", "park_listen_music.park_lawn", "park_meditation", "park_pond", "park_sketch", "park_yoga", "read.park_bench", "read.park_lawn"]);
    for (const [id, T] of Object.entries(TRIPS)) expect(move(id).stops, id).toEqual([T.source, T.kind, T.source]);
    for (const m of CALM) expect(spot(copiesOf(m.item!)[0].id).kind).toBe(m.item);
    void inHand;
  });
});
