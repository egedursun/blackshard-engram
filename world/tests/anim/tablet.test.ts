// The tablet outside (TABLET.md; anim/kits/tablet.ts, the server's body/tablet.rs): for every pose class it is held
// over (standing, every seat, lying on a lounger, a towel, the lawn, the hammock and in the tent, a lap, a picnic's
// plate set down, the guitar, the sandcastle, the swim's climb-out), the tablet's take-out, use and put-away over the
// paused play, and the play going on after it, played as a screen does:
// - both palms on the tablet's side edges while it is out, within the arm's reach;
// - no root, joint, heading or prop snap from the paused play to the tablet and back, at 60 frames a second;
// - the paused play's own item keeps seeing that play (the hammock's bed, the café table's order);
// - a set-down thing rests on its surface, neither floating nor sunk, and is back in the hand after the pick-up;
// - the swim climbs out with its hands on the coping and stands on the deck where the server put the body.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Actor, type ActorEvent } from "../../src/anim/actor";
import { heldMatrix, palmWorld } from "../../src/fx/held";
import { worldJoint } from "../../src/anim/frame";
import { PALM } from "../../src/anim/ik";
import { GLOW, TABLET_SIZE, facing } from "../../src/fx/props/tablet";
import { buildProp } from "../../src/fx/props";
import { move } from "../../src/anim/moves";
import { LAP_HALT } from "../../src/anim/play";
import { HOLD } from "../../src/anim/kits/tablet/hold";
import { inHands, setDownSurface } from "../../src/anim/kits/tablet/setdown";
import { SET_DOWN } from "../../src/anim/kits/tablet/setdown";
import { SWIM_OUT, swimHold } from "../../src/anim/kits/tablet/swim";
import { TABLET_TIMES } from "../../src/anim/kits/tablet";
import { PLAJ_CONTACT } from "../../src/station/plaj/contact";
import { spot } from "../../src/anim/spots";
import table from "../../assets/animations.json";
import { IN_PLACE_SPOT } from "../../src/anim/scripts";
import { actorProblems } from "./snap";
import "./harness";

type Case = { name: string; base: string | null; item: string | null; setDown?: boolean; standing?: boolean; swim?: boolean };

const CASES: Case[] = [
  { name: "standing", base: null, item: null },
  { name: "park bench", base: "park_bench", item: "park_bench_1" },
  { name: "gallery bench", base: "galeri_sit_bench", item: "galeri_bench_1" },
  { name: "sunset bench", base: "plaj_sunset", item: "plaj_sunset_bench_1" },
  { name: "café table", base: "kafe_eat.pizza", item: "kafe_table_1" },
  { name: "bar stool", base: "barsokak_drink.beer", item: "bar_stool_1" },
  { name: "lounger", base: "plaj_sunbathe", item: "plaj_lounger_1" },
  { name: "lawn", base: "park_lawn", item: "park_lawn_1" },
  { name: "hammock", base: "kamp_hammock", item: "kamp_hammock_1" },
  { name: "tent", base: "kamp_sleep", item: "kamp_tent_1" },
  { name: "picnic", base: "park_picnic.pizza", item: "park_picnic_1", setDown: true },
  { name: "book on a bench", base: "read.park_bench", item: "park_bench_1", setDown: true },
  { name: "camp guitar", base: "kamp_guitar", item: "kamp_chair_1", setDown: true },
  { name: "sandcastle", base: "plaj_sandcastle", item: "plaj_sandcastle_1", setDown: true },
  { name: "lap", base: "exercise.park_run", item: "park_track_1", standing: true },
  { name: "swim", base: "exercise.plaj_swim", item: "plaj_lane_2", swim: true },
];

const USE = 5;

type Played = { actor: Actor; hold: number; ready: number; away: number; back: number; end: number; pre: number };

function play(c: Case): Played {
  const base = c.base ? move(c.base) : null;
  const s = c.item ? spot(c.item) : null;
  const start = base && s ? (base.startAt ? base.startAt(s) : { x: s.stand.x, y: s.stand.y, heading: s.look }) : IN_PLACE_SPOT;
  const actor = new Actor({ start });
  // A served order is held at its loop's seam (the cup or the cutlery set down), as the server holds it.
  const served = /^(kafe_|restoran_|barsokak_)/.test(c.base ?? "");
  const hold = base ? base.enter + base.loop * (served ? 1 : 0.37) : 1;
  if (base) actor.push({ type: "animation_start", start: 0, animation: base.id, item: c.item });
  let swim: { seconds: number } | null = null;
  if (c.swim && s && base) {
    const t = Math.floor((hold - base.enter) / SWIM_OUT.step) * SWIM_OUT.step;
    swim = { seconds: swimHold(s, t).swim };
  }
  const pre = swim ? swim.seconds + SWIM_OUT.climb : c.setDown ? SET_DOWN.span : 0;
  // A lap is held half its braking time further on, as the server holds it (body/tablet.rs), and laps on from there.
  const holdFrom = c.standing ? hold + LAP_HALT / 2 : hold;
  const tablet = (tool: string | null): Extract<ActorEvent, { type: "animation_start" }> => ({
    type: "animation_start",
    start: hold,
    animation: "tablet",
    item: c.item,
    tablet: { tool, waiting: null, since: hold, base: base ? { animation: base.id, start: 0, item: c.item } : null, holdFrom: base ? holdFrom : null, setDown: !!c.setDown, standing: !!c.standing, swim },
  });
  actor.push(tablet(null));
  const ready = hold + pre + TABLET_TIMES.enter;
  actor.push({ ...tablet("web_search"), tablet: { ...tablet("web_search").tablet!, since: ready } });
  const away = ready + USE;
  actor.push({ type: "animation_stop", at: away, animation: "tablet", cut: false });
  const back = away + TABLET_TIMES.exit + pre;
  const end = back + 4;
  if (base) actor.push({ type: "animation_start", start: back, animation: base.id, item: c.item, resumed: holdFrom });
  else actor.push({ type: "animation_start", start: back, animation: "idle", item: null });
  return { actor, hold, ready, away, back, end, pre };
}

function grips(f: ReturnType<Actor["at"]>): THREE.Vector3[] | null {
  const tab = f.held.find((h) => h.kind === "tablet");
  if (!tab) return null;
  const m = heldMatrix(f, tab);
  return [-1, 1].map((s) => new THREE.Vector3(s * HOLD.grip.side, -HOLD.grip.behind, HOLD.grip.bottom).applyMatrix4(m));
}

// How far a point is from the tablet's slab (0 on or in it).
function onScreen(f: ReturnType<Actor["at"]>, p: THREE.Vector3): number {
  const tab = f.held.find((h) => h.kind === "tablet")!;
  const local = p.clone().applyMatrix4(heldMatrix(f, tab).invert());
  const dx = Math.max(0, Math.abs(local.x) - TABLET_SIZE.w / 2);
  const dy = Math.max(0, Math.abs(local.y) - TABLET_SIZE.h / 2 - 0.02);
  const dz = Math.max(0, Math.abs(local.z) - TABLET_SIZE.d / 2);
  return Math.hypot(dx, dy, dz);
}

describe("the tablet held over every pose outside", () => {
  for (const c of CASES) {
    describe(c.name, () => {
      const p = play(c);

      it("holds the tablet in both hands while it is out", () => {
        const misses: string[] = [];
        for (let t = p.ready + 0.2; t < p.away; t += 0.25) {
          const f = p.actor.at(t);
          const g = grips(f);
          if (!g) {
            misses.push(`${t.toFixed(2)}: no tablet`);
            continue;
          }
          (["L", "R"] as const).forEach((side) => {
            // The left palm on its edge; the right one on its edge or on the screen, tapping and swiping.
            const palm = worldJoint(f, `hand.${side}`, [0, -PALM, 0]);
            const d = side === "L" ? palm.distanceTo(g[0]) : Math.min(palm.distanceTo(g[1]), onScreen(f, palm));
            if (d > 0.015) misses.push(`${t.toFixed(2)} ${side}: palm ${(d * 100).toFixed(1)} cm off the tablet`);
            if ((f.reach[side] ?? 0) > 0.012) misses.push(`${t.toFixed(2)} ${side}: out of reach by ${((f.reach[side] ?? 0) * 1000).toFixed(0)} mm`);
          });
        }
        expect(misses).toEqual([]);
      });

      it("never snaps from the paused play to the tablet and back", () => {
        expect(actorProblems(p.actor, p.end, Math.max(0, p.hold - 1))).toEqual([]);
      });

      it("shows the tablet's screen only while it is out", () => {
        expect(p.actor.at(p.hold - 0.05).held.some((h) => h.kind === "tablet")).toBe(false);
        expect(p.actor.at(p.ready + 1).held.some((h) => h.kind === "tablet_screen")).toBe(true);
        expect(p.actor.at(p.back + 0.5).held.some((h) => h.kind === "tablet")).toBe(false);
      });

      if (c.base && !c.swim && !c.standing)
        it("keeps the paused play's item on that play", () => {
          const f = p.actor.at(p.ready + 1);
          const own = f.items.find((x) => x.id === c.item);
          expect(own?.move).toBe(c.base);
        });

      if (c.setDown)
        it("sets what the hands hold down on a surface and takes it back after", () => {
          const before = p.actor.at(p.hold);
          const carried = inHands(before.frame);
          expect(carried.length).toBeGreaterThan(0);
          const down = p.actor.at(p.ready - TABLET_TIMES.enter * 0.5);
          const problems: string[] = [];
          for (const h of carried) {
            const kind = h.held.kind;
            const now = down.held.find((x) => x.kind === kind);
            if (!now) {
              problems.push(`${kind}: gone while set down`);
              continue;
            }
            const o = buildProp(kind);
            o.applyMatrix4(heldMatrix(down, now));
            o.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(o);
            const surface = setDownSurface(before.frame, h);
            if (Math.abs(box.min.y - surface) > 0.004) problems.push(`${kind}: rests ${((box.min.y - surface) * 1000).toFixed(1)} mm off its surface`);
          }
          const after = p.actor.at(p.back + 0.3);
          for (const h of carried) if (!after.held.some((x) => x.kind === h.held.kind)) problems.push(`${h.held.kind}: not picked up again`);
          expect(problems).toEqual([]);
        });

      if (c.swim)
        it("climbs out over the nearest edge, hands on the coping, and stands on the deck", () => {
          const s = spot(c.item!);
          const base = move(c.base!);
          const t = Math.floor((p.hold - base.enter) / SWIM_OUT.step) * SWIM_OUT.step;
          const edges = (table.animations as { id: string; edges?: { lanes: Record<string, number[][]> } }[]).find((a) => a.id === c.base)?.edges;
          const row = edges?.lanes[c.item!][Math.floor(t / SWIM_OUT.step)];
          expect(row).toBeDefined();
          const deck = p.actor.at(p.ready + 1);
          expect(Math.hypot(deck.x - row![0], deck.y - row![1])).toBeLessThan(0.05);
          expect(Math.abs(deck.rootY)).toBeLessThan(0.02);
          const push = p.actor.at(p.hold + swimHold(s, t).swim + SWIM_OUT.climb * 0.3);
          for (const side of ["L", "R"] as const) expect(Math.abs(palmWorld(push, side).y - PLAJ_CONTACT.pool.coping)).toBeLessThan(0.06);
        });
    });
  }
});

describe("the tablet's screen and its light", () => {
  it("every screen state stays on the glass, inside the bezel", () => {
    const o = buildProp("tablet_screen")!;
    const w = TABLET_SIZE.w / 2 - TABLET_SIZE.bezel;
    const d = TABLET_SIZE.d / 2 - TABLET_SIZE.bezel;
    const out: string[] = [];
    for (const s of o.children) {
      const b = new THREE.Box3().setFromObject(s);
      if (b.max.x > w + 1e-4 || b.min.x < -w - 1e-4 || b.max.z > d + 1e-4 || b.min.z < -d - 1e-4)
        out.push(`${s.name}: x ${b.min.x.toFixed(4)}..${b.max.x.toFixed(4)}, z ${b.min.z.toFixed(4)}..${b.max.z.toFixed(4)}`);
    }
    expect(o.children.length).toBeGreaterThan(20);
    expect(out).toEqual([]);
  });

  it("the night glow is a cool additive wash over the face and hands that always turns to the camera", () => {
    const o = buildProp("tablet_glow")!;
    expect(o.userData.night).toBe(true);
    const wash = o.getObjectByName("glow.face") as THREE.Mesh;
    const m = wash.material as THREE.MeshBasicMaterial;
    expect(m.blending).toBe(THREE.AdditiveBlending);
    expect(m.depthWrite).toBe(false);
    expect(m.color.b).toBeGreaterThan(m.color.r);
    expect(GLOW.size).toBeGreaterThanOrEqual(0.4);
    // Wherever the camera stands, the wash faces it and keeps its place.
    o.position.set(1, 1.3, -2);
    o.rotation.set(0.6, 2.1, 0.2);
    o.updateMatrixWorld(true);
    const at = new THREE.Vector3().setFromMatrixPosition(wash.matrixWorld);
    const camera = new THREE.OrthographicCamera();
    camera.position.set(8, 9, 6);
    camera.lookAt(at);
    camera.updateMatrixWorld(true);
    facing(wash, camera);
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    wash.matrixWorld.decompose(p, q, new THREE.Vector3());
    expect(p.distanceTo(at)).toBeLessThan(1e-9);
    expect(q.angleTo(camera.getWorldQuaternion(new THREE.Quaternion()))).toBeLessThan(1e-6);
  });

  it("the glow sits between the eyes and the screen, so it lights the face and the hands", () => {
    expect(HOLD.face.ahead).toBeGreaterThan(0.3);
    expect(HOLD.face.ahead).toBeLessThan(0.7);
  });
});
