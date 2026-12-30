import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { CAMERA_HEADING } from "../../src/anim/kits/kit";
import { cutSeconds } from "../../src/anim/play";
import { rootMatrix } from "../../src/anim/frame";
import { COFFEE, DRINK } from "../../src/anim/kits/salon/kitchen";
import { SNACK } from "../../src/anim/kits/salon/fridge";
import { FRUIT } from "../../src/anim/kits/salon/seating";
import { EAT, READ } from "../../src/anim/kits/salon/multistop";
import { MUSIC, PLANTS, PUZZLE, STARGAZE } from "../../src/anim/kits/salon/living";
import { TURNTABLE } from "../../src/items/salon";
import { DESK_SIT } from "../../src/anim/kits/seat";
import { palmWorld } from "../../src/fx/held";
import { angleGap } from "../../src/items/place";
import { copiesOf } from "../../src/anim/spots";
import { holding, loopAt, part, parts, snap, visible, type Snap } from "./beat";

const MUSIC_AIM = (50 * Math.PI) / 180;
const MUSIC_PALM = 0.08;
const MUSIC_TURN = (20 * Math.PI) / 180;
const MUSIC_BACK = (135 * Math.PI) / 180;
const MUSIC_STEP = 0.2;

function joint(s: Snap, name: string): THREE.Vector3 {
  const m = (s.af.skeleton as unknown as Record<string, THREE.Matrix4>)[name];
  return new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(rootMatrix(s.af.x, s.af.y, s.af.heading, s.af.rootY));
}

function shown(s: Snap, kind: string): { opacity: number; position: THREE.Vector3 } | undefined {
  return s.held.shown().find((h) => h.kind === kind && h.opacity > 0.5);
}

function where(o: THREE.Object3D | null): THREE.Vector3 {
  const v = new THREE.Vector3();
  o?.getWorldPosition(v);
  return v;
}

function fx(s: Snap, name: string): THREE.Object3D | null {
  return s.live?.root.getObjectByName(name) ?? null;
}

function fxAll(s: Snap, name: string): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  s.live?.root.traverse((o) => {
    if (o.name === name) out.push(o);
  });
  return out;
}

function faces(s: Snap, deg = 60): boolean {
  return angleGap(s.af.heading, CAMERA_HEADING) < (deg * Math.PI) / 180;
}

describe("salon beats (Ek B.1)", () => {
  it("eat forms the plate in light at the synth, carries it to the table, eats seated and the plate vanishes on the table when cut", () => {
    const m = move("eat");
    const forming = snap("eat", (EAT.plate.form[0] + EAT.plate.form[1]) / 2);
    expect(visible(fx(forming, "fx.plate"), 0.2)).toBe(true);
    expect(visible(fx(forming, "fx.meal"), 0.2)).toBe(true);
    const walking = snap("eat", EAT.synth + EAT.walk * 0.5);
    expect(holding(walking, "meal", "L", 0.2)).toBe(true);
    const eating = snap("eat", loopAt("eat", 0.4));
    expect(eating.af.pose.hips[1]).toBeLessThan(-0.2);
    expect(shown(eating, "meal")).toBeTruthy();
    expect(holding(eating, "fork", "R", 0.12)).toBe(true);
    const table = copiesOf("dining_table")[0];
    const plate = shown(eating, "meal")!.position;
    expect(plate.x).toBeGreaterThan(table.box[0]);
    expect(plate.x).toBeLessThan(table.box[2]);
    const stop = loopAt("eat", 0.5);
    const gone = snap("eat", stop + cutSeconds(m) - 0.05, { stop, cut: true });
    expect(shown(gone, "meal")).toBeFalsy();
  });

  it("drink fills the glass at the synth slot and drinks it standing", () => {
    const filling = snap("drink", (DRINK.fill[0] + DRINK.fill[1]) / 2);
    expect(visible(fx(filling, "fx.stream"))).toBe(true);
    const water = parts(filling, "synth.water")[0];
    expect(water.scale.y).toBeGreaterThan(0.2);
    expect(water.scale.y).toBeLessThan(0.9);
    const sip = snap("drink", loopAt("drink", 0.47));
    expect(sip.af.pose.hips[1]).toBeGreaterThan(-0.12);
    expect(holding(sip, "tall_glass", "R", 0.12)).toBe(true);
    expect(visible(parts(sip, "synth.glass")[0])).toBe(false);
    expect(faces(sip, 100)).toBe(true);
  });

  it("coffee places the cup, presses the button, fills it, sniffs the steam and drinks, without a duplicate cup on a cut", () => {
    const T = COFFEE.t;
    const carry = snap("coffee", (T.carry[0] + T.carry[1]) / 2);
    expect(holding(carry, "espresso", "R", 0.12)).toBe(true);
    expect(visible(part(carry, "coffee.cup"))).toBe(false);
    const press = snap("coffee", (T.press[0] + T.press[1]) / 2);
    expect(palmWorld(press.af, "R").distanceTo(where(parts(press, "coffee.button")[0]))).toBeLessThan(0.1);
    const fill = snap("coffee", (T.fill[0] + T.fill[1]) / 2);
    expect(visible(fx(fill, "fx.coffee.stream"))).toBe(true);
    expect(visible(part(fill, "coffee.cup"))).toBe(true);
    const sniff = snap("coffee", loopAt("coffee", 0.2));
    expect(holding(sniff, "espresso", "R", 0.12)).toBe(true);
    expect(fxAll(sniff, "fx.steam").some((m) => visible(m, 0.05))).toBe(true);
    expect(visible(part(sniff, "coffee.cup"))).toBe(false);
    expect(faces(sniff, 100)).toBe(true);
    const m = move("coffee");
    const stop = loopAt("coffee", 0.5);
    const early = snap("coffee", stop + cutSeconds(m) * 0.3, { stop, cut: true });
    expect(visible(part(early, "coffee.cup"), 0.05)).toBe(false);
    const late = snap("coffee", stop + cutSeconds(m) + 0.05, { stop, cut: true });
    expect(visible(part(late, "coffee.cup"))).toBe(true);
    expect(shown(late, "espresso")).toBeFalsy();
  });

  it("snack opens the fridge, takes a small snack, closes it and eats", () => {
    const T = SNACK.t;
    const door = (t: number) => part(snap("snack", t), "fridge.door")!.position.x;
    const shut = door(0);
    expect(Math.abs(door(T.take[0]) - shut)).toBeGreaterThan(SNACK.slide * 0.8);
    const taken = snap("snack", T.lift[1]);
    expect(holding(taken, "snack_bar", "R", 0.12)).toBe(true);
    expect(Math.abs(door(T.rest[1]) - shut)).toBeLessThan(0.01);
    const bite = snap("snack", loopAt("snack", 0.32));
    expect(holding(bite, "snack_bar", "R", 0.12)).toBe(true);
    expect(faces(bite, 100)).toBe(true);
  });

  it("fruit sits on the stool, takes fruit from the bowl, tosses and catches it, then eats", () => {
    const sit = DESK_SIT.steps.sit;
    const P = FRUIT.pick;
    const pick = snap("fruit", FRUIT.enter * (sit + (1 - sit) * (P.take[1] + 0.1)));
    expect(holding(pick, "fruit", "L", 0.15)).toBe(true);
    expect(pick.af.pose.hips[1]).toBeLessThan(-0.12);
    const [a, b] = FRUIT.toss[0];
    const top = snap("fruit", move("fruit").enter + (a + b) / 2);
    const fruit = shown(top, "fruit")!.position;
    expect(fruit.y - palmWorld(top.af, "R").y).toBeGreaterThan(FRUIT.height * 0.6);
    const bite = snap("fruit", move("fruit").enter + (FRUIT.bite[0] + FRUIT.bite[1]) / 2);
    expect(shown(bite, "fruit")!.position.distanceTo(joint(bite, "head"))).toBeLessThan(0.3);
    expect(faces(bite)).toBe(true);
  });

  it("lounge drops into the sofa, stretches the legs and puts the hands behind the head", () => {
    const s = snap("lounge", loopAt("lounge", 0.5));
    const head = joint(s, "head");
    expect(palmWorld(s.af, "L").distanceTo(head)).toBeLessThan(0.3);
    expect(palmWorld(s.af, "R").distanceTo(head)).toBeLessThan(0.3);
    expect(joint(s, "foot.L").y).toBeGreaterThan(0.3);
    expect(joint(s, "foot.L").distanceTo(joint(s, "hips"))).toBeGreaterThan(0.7);
    expect(faces(s)).toBe(true);
  });

  it("spin sits, pushes off with a foot and turns the chair around", () => {
    const m = move("spin");
    const push = snap("spin", m.enter + 0.35);
    const rest = snap("spin", m.enter + 0.02);
    const fp = (s: Snap) => joint(s, "foot.R").sub(new THREE.Vector3(s.af.x, 0, s.af.y));
    expect(fp(push).distanceTo(fp(rest))).toBeGreaterThan(0.06);
    const chair = (t: number) => snap("spin", t).live!.model.rotation.y;
    expect(Math.abs(chair(loopAt("spin", 0.5)) - chair(loopAt("spin", 0.02)))).toBeGreaterThan(1);
    expect(snap("spin", loopAt("spin", 0.5)).af.pose.hips[1]).toBeLessThan(-0.12);
  });

  it("puzzle picks up the lit cube from the coffee table and twists it", () => {
    const s = snap("puzzle", loopAt("puzzle", (PUZZLE.twist[0][0] + PUZZLE.twist[0][1]) / 2 / PUZZLE.loop));
    expect(holding(s, "puzzle_base", "L", 0.12)).toBe(true);
    expect(visible(part(s, "puzzle.cube"))).toBe(false);
    expect(s.af.pose.hips[1]).toBeGreaterThan(-0.12);
    const before = snap("puzzle", 0.05);
    expect(visible(part(before, "puzzle.cube"))).toBe(true);
    expect(shown(before, "puzzle_base")).toBeFalsy();
    const top = (t: number) => snap("puzzle", t).af.held.find((h) => h.kind === "puzzle_top")?.rot?.[1] ?? 0;
    expect(Math.abs(top(loopAt("puzzle", 0.95)) - top(loopAt("puzzle", 0.02)))).toBeGreaterThan(2);
  });

  it("music switches the player on, then dances small at the turntable with a hand on the record, turned three-quarters to the camera", () => {
    const s = snap("listen_music", loopAt("listen_music", 0.5));
    expect(fxAll(s, "fx.eq").some((b) => visible(b))).toBe(true);
    expect(fxAll(s, "fx.note").some((b) => visible(b, 0.05))).toBe(true);
    const a = snap("listen_music", loopAt("listen_music", 0.1));
    const b = snap("listen_music", loopAt("listen_music", 0.6));
    expect(Math.hypot(a.af.x - b.af.x, a.af.y - b.af.y)).toBeLessThan(0.01);
    const record = part(s, "turntable.record")!.getWorldPosition(new THREE.Vector3());
    expect(angleGap(s.af.heading, Math.atan2(record.x - s.af.x, record.z - s.af.y))).toBeLessThan(MUSIC_AIM);
    const palm = palmWorld(s.af, "L");
    expect(Math.hypot(palm.x - record.x, palm.z - record.z)).toBeLessThan(TURNTABLE.r + MUSIC_PALM);
    expect(palm.y - record.y).toBeLessThan(MUSIC.deck.hover + MUSIC_PALM);
    const head = new THREE.Vector3(0, 0, 1).transformDirection(rootMatrix(s.af.x, s.af.y, s.af.heading, s.af.rootY).multiply(s.af.skeleton.head));
    const away = angleGap(s.af.heading, CAMERA_HEADING);
    expect(away).toBeLessThan(MUSIC_BACK);
    expect(angleGap(Math.atan2(head.x, head.z), CAMERA_HEADING)).toBeLessThan(away - MUSIC_TURN);
    const point = snap("listen_music", 0.8);
    expect(Math.hypot(point.af.x - s.af.x, point.af.y - s.af.y)).toBeGreaterThan(MUSIC_STEP);
  });

  it("stargaze puts a hand on the glass, fogs it and draws on it with a finger", () => {
    const s = snap("stargaze", loopAt("stargaze", 0.1));
    expect(Math.abs(palmWorld(s.af, "R").x - STARGAZE.glass)).toBeLessThan(0.15);
    const fog = snap("stargaze", loopAt("stargaze", 2.4 / STARGAZE.loop));
    expect(visible(fx(fog, "fx.fog"), 0.2)).toBe(true);
    const drawn = snap("stargaze", loopAt("stargaze", 3.4 / STARGAZE.loop));
    expect(fxAll(drawn, "fx.trace").filter((o) => o.visible).length).toBeGreaterThan(20);
    expect(faces(s, 100)).toBe(true);
  });

  it("plants sprays water at the plant wall and wipes a leaf with a finger", () => {
    const idle = snap("plants", 0.05);
    expect(visible(fx(idle, "fx.bottle"))).toBe(true);
    const spray = snap("plants", loopAt("plants", 0.8 / PLANTS.loop));
    expect(holding(spray, "spray", "L", 0.12)).toBe(true);
    expect(visible(fx(spray, "fx.bottle"))).toBe(false);
    expect(fxAll(spray, "fx.mist").some((o) => o.visible)).toBe(true);
    const wipe = snap("plants", loopAt("plants", (PLANTS.wipe[0] + PLANTS.wipe[1]) / 2 / PLANTS.loop));
    const plant = copiesOf("plant_wall")[0];
    const tip = palmWorld(wipe.af, "R");
    const [x0, z0, x1, z1] = plant.box;
    expect(Math.hypot(Math.max(x0 - tip.x, 0, tip.x - x1), Math.max(z0 - tip.z, 0, tip.z - z1))).toBeLessThan(0.12);
    expect(tip.y).toBeGreaterThan(1.1);
    expect(holding(wipe, "spray", "L", 0.12)).toBe(true);
  });

  it("handheld throws a leg over the armchair arm and plays the small console", () => {
    const s = snap("handheld", loopAt("handheld", 0.5));
    expect(holding(s, "handheld", "L", 0.15)).toBe(true);
    const foot = joint(s, "foot.L");
    expect(foot.y).toBeGreaterThan(0.3);
    expect(foot.z).toBeLessThan(s.af.y - 0.4);
    expect(faces(s)).toBe(true);
  });

  it("read picks a book from the shelf, reads it in the armchair, and a cut book is closed and put down before the shelf copy comes back", () => {
    const taken = snap("read", READ.t.lift[1]);
    expect(holding(taken, "book", "R", 0.2)).toBe(true);
    expect(visible(parts(taken, "shelf.stack").at(-1))).toBe(false);
    const reading = snap("read", loopAt("read", 0.3));
    expect(shown(reading, "book_half")).toBeTruthy();
    expect(reading.af.pose.hips[1]).toBeLessThan(-0.12);
    const chair = copiesOf("armchair")[0];
    expect(reading.af.x).toBeGreaterThan(chair.box[0]);
    expect(reading.af.x).toBeLessThan(chair.box[2]);
    const m = move("read");
    const stop = loopAt("read", 0.5);
    const back = snap("read", stop + cutSeconds(m) + 0.05, { stop, cut: true });
    expect(visible(parts(back, "shelf.stack").at(-1))).toBe(true);
    expect(shown(back, "book")).toBeFalsy();
    expect(shown(back, "book_half")).toBeFalsy();
  });
});
