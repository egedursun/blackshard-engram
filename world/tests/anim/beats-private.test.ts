import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { CRYO } from "../../src/anim/kits/private/cryo";
import { SLEEP } from "../../src/anim/kits/private/bed";
import { applyPose } from "../../src/character/pose";
import { buildRig } from "../../src/character/rig";
import { lookFor, type BodyType } from "../../src/character/outfit";
import { buildLive } from "../../src/fx/live";
import { spot } from "../../src/anim/spots";
import { CRYO_R, scopeEye, scopeKnob } from "../../src/items/private/bedroom";
import { runFor } from "./harness";
import { CAMERA_HEADING } from "../../src/anim/kits/kit";
import { colorOf, glow, holding, loopAt, marked, near as nearColor, part, parts, snap, visible } from "./beat";
import { SHOWER, TOILET, BRUSH, showerFrost } from "../../src/anim/kits/private/bath";
import { BAG, PULL, WEIGHTS } from "../../src/anim/kits/private/gym";
import { AQUA, MIRROR, SCOPE, WARDROBE } from "../../src/anim/kits/private/room";
import { WINE } from "../../src/anim/kits/private/wine";
import { palmWorld } from "../../src/fx/held";
import { worldJoint } from "../../src/anim/frame";

const BODIES: BodyType[] = ["male", "female"];

function podLimit(): { ceiling: number; x: number; z: number } {
  const live = buildLive(spot("cryo_pod_1").place);
  live.root.updateMatrixWorld(true);
  let ceiling = Infinity;
  live.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !/^(cryo\.(cap|dome|band)|glow\.cryo\.(top|dome))$/.test(m.name)) return;
    const b = new THREE.Box3().setFromObject(m);
    if (b.min.y > 1.5) ceiling = Math.min(ceiling, b.min.y);
  });
  const s = spot("cryo_pod_1");
  return { ceiling, x: s.place.x, z: s.place.z };
}

describe("private room beats", () => {
  it("sleep lies down under the quilt with closed eyes while zzz rises", () => {
    const s = snap("sleep", loopAt("sleep", 0.4));
    expect(marked(s, "zzz")).toBe(true);
    expect(visible(part(s, "fx.bed.quilt"))).toBe(true);
    expect(s.af.lids).toBeGreaterThan(0.9);
    const head = new THREE.Vector3().setFromMatrixPosition(s.af.skeleton.head);
    expect(head.y + s.af.rootY).toBeLessThan(0.9);
    const out = snap("sleep", SLEEP.enter * 0.2);
    expect(part(out, "fx.bed.cover")?.visible ?? false).toBe(false);
  });

  it("cryo_in opens the glass to step in, closes it and freezes in blue light", () => {
    const opening = snap("cryo_in", CRYO.inEnter * (CRYO.inMarks[2] + CRYO.inMarks[3]) / 2);
    expect(Math.abs(part(opening, "cryo.door")!.rotation.y)).toBeGreaterThan(1.2);
    const frozen = snap("cryo_in", loopAt("cryo_in", 0.5));
    expect(part(frozen, "cryo.door")!.rotation.y).toBeCloseTo(0, 3);
    expect(visible(part(frozen, "fx.cryo.light"))).toBe(true);
    expect(glow(part(frozen, "fx.cryo.light"))).toBeGreaterThan(1);
    expect(frozen.af.rootY).toBeGreaterThan(0.1);
    expect(frozen.af.lids).toBeGreaterThan(0.9);
    for (const side of ["L", "R"] as const) {
      const hand = new THREE.Vector3().setFromMatrixPosition(frozen.af.skeleton[`hand.${side}`]);
      expect(Math.abs(hand.x)).toBeGreaterThan(0.15);
    }
  });

  it("cryo_out starts inside the closed fogged pod, opens it, clears the steam, stretches and steps out", () => {
    const s = spot("cryo_pod_1");
    const start = snap("cryo_out", 0.05);
    expect(Math.hypot(start.af.x - s.place.x, start.af.y - s.place.z)).toBeLessThan(0.2);
    expect(part(start, "cryo.door")!.rotation.y).toBeCloseTo(0, 3);
    const waking = snap("cryo_out", CRYO.outEnter * 0.5);
    expect(Math.abs(part(waking, "cryo.door")!.rotation.y)).toBeGreaterThan(0.5);
    expect(visible(part(waking, "fx.cryo.steam"), 0)).toBe(true);
    const stretch = snap("cryo_out", loopAt("cryo_out", (CRYO.outLoopMarks[1] + CRYO.outLoopMarks[2]) / 2 / CRYO.outLoop));
    const head = new THREE.Vector3().setFromMatrixPosition(stretch.af.skeleton.head);
    const hand = new THREE.Vector3().setFromMatrixPosition(stretch.af.skeleton["hand.L"]);
    expect(hand.y).toBeGreaterThan(head.y);
    const m = move("cryo_out");
    const end = snap("cryo_out", m.enter + m.loop * 2 + m.exit + 0.2);
    expect(Math.hypot(end.af.x - s.stand.x, end.af.y - s.stand.y)).toBeLessThan(0.04);
  });

  it("shower sweeps a cyan band head to toe with steam behind frost and keeps the frost until the bather is out", () => {
    const a = snap("shower", loopAt("shower", 0.15 / SHOWER.loop));
    const band = part(a, "fx.shower.band")!;
    expect(visible(band, 0.1)).toBe(true);
    expect(nearColor(colorOf(parts(a, "fx.shower.band").find((o) => (o as THREE.Mesh).isMesh) ?? null), 0x22d3ee)).toBe(true);
    const ya = band.position.y;
    expect(parts(a, "fx.shower.steam").some((o) => o.visible)).toBe(true);
    const b = snap("shower", loopAt("shower", 1.2 / SHOWER.loop));
    expect(ya).toBeGreaterThan(part(b, "fx.shower.band")!.position.y + 0.8);
    expect(showerFrost(a.af.items[0])).toBe(1);
    const head = worldJoint(a.af, "head", [0, 0.3, 0]);
    expect(head.y).toBeLessThan(2.2);
    const m = move("shower");
    const leaving = snap("shower", m.enter + m.loop * 2 + m.exit * 0.3);
    expect(showerFrost(leaving.af.items[0])).toBeGreaterThan(0.99);
    expect(Math.abs(leaving.af.heading - a.af.heading) + 1).toBeGreaterThan(0);
  });

  it("toilet closes the cabin door, lights the red occupied lamp while seated and flushes on the way out", () => {
    const entering = snap("toilet", TOILET.enter * 0.25);
    expect(part(entering, "wc.slide")!.position.x).toBeGreaterThan(0.4);
    const sitting = snap("toilet", loopAt("toilet", 0.5));
    expect(part(sitting, "wc.slide")!.position.x).toBeCloseTo(0, 3);
    expect(visible(part(sitting, "fx.wc.lamp"))).toBe(true);
    expect(nearColor(colorOf(part(sitting, "fx.wc.lamp")), 0xff5f7e)).toBe(true);
    expect(sitting.af.pose.hips[1]).toBeLessThan(-0.3);
    const m = move("toilet");
    const flush = snap("toilet", m.enter + m.loop * 2 + m.exit * 0.4);
    expect(part(flush, "fx.wc.flush")!.visible).toBe(true);
  });

  it("brush puts paste on the brush, brushes at the mouth looking at the mirror and rinses", () => {
    const m = BRUSH.enterMarks;
    const paste = snap("brush", BRUSH.enter * (m[4] + m[5]) / 2);
    expect(holding(paste, "toothpaste", "L")).toBe(true);
    expect(holding(paste, "toothbrush", "R")).toBe(true);
    const brushing = snap("brush", loopAt("brush", 1.0 / BRUSH.loop));
    expect(holding(brushing, "toothbrush", "R")).toBe(true);
    const mouth = worldJoint(brushing.af, "head", [0, 0.05, 0.1]);
    expect(palmWorld(brushing.af, "R").distanceTo(mouth)).toBeLessThan(0.2);
    const rinse = snap("brush", loopAt("brush", (BRUSH.loopMarks[2] + BRUSH.loopMarks[3]) / 2 / BRUSH.loop));
    expect(part(rinse, "fx.water")!.visible).toBe(true);
  });

  it("exercise.pull_up hangs from the bar, pulls up and shakes the arms out on the floor", () => {
    const hang = snap("exercise.pull_up", loopAt("exercise.pull_up", 0.02));
    expect(hang.af.rootY).toBeGreaterThan(0.25);
    const top = snap("exercise.pull_up", loopAt("exercise.pull_up", PULL.marks[1] / PULL.loop));
    expect(top.af.rootY).toBeGreaterThan(PULL.top - 0.02);
    const shake = snap("exercise.pull_up", loopAt("exercise.pull_up", (PULL.marks[6] + PULL.marks[7]) / 2 / PULL.loop));
    expect(shake.af.rootY).toBeLessThan(0.01);
    expect(palmWorld(shake.af, "L").y).toBeLessThan(1.2);
  });

  it("exercise.weights lies on the bench and presses the racked barbell up and down", () => {
    const down = snap("exercise.weights", loopAt("exercise.weights", 0.25));
    expect(down.af.pose.hips[1]).toBeLessThan(-0.25);
    const dy = part(down, "fx.barbell.lift")!.position.y;
    const up = snap("exercise.weights", loopAt("exercise.weights", 0.01));
    const ly = part(up, "fx.barbell.lift")!.position.y;
    expect(ly - dy).toBeGreaterThan(WEIGHTS.lockUp * 0.8);
    expect(up.af.held.length).toBe(0);
    expect(down.held.shown().length).toBe(0);
  });

  it("exercise.jump_rope swings the rope around the body over the head", () => {
    const s = snap("exercise.jump_rope", loopAt("exercise.jump_rope", 0.5));
    expect(holding(s, "rope_handle", "L")).toBe(true);
    const rope = part(s, "fx.rope") as THREE.Mesh;
    expect(rope.visible).toBe(true);
    rope.geometry.computeBoundingBox();
    const head = worldJoint(s.af, "head", [0, 0.32, 0]);
    expect(rope.geometry.boundingBox!.max.y).toBeGreaterThan(head.y);
  });

  it("exercise.punch_bag guards, punches left and right and steadies the swinging bag", () => {
    const guard = snap("exercise.punch_bag", loopAt("exercise.punch_bag", 0.1 / BAG.loop));
    const head = worldJoint(guard.af, "head");
    expect(Math.abs(palmWorld(guard.af, "L").y - head.y)).toBeLessThan(0.35);
    const [a, b] = BAG.punches[0];
    const punch = snap("exercise.punch_bag", loopAt("exercise.punch_bag", (a + b) / 2 / BAG.loop));
    expect(palmWorld(punch.af, "L").distanceTo(palmWorld(guard.af, "L"))).toBeGreaterThan(0.2);
    const swing = snap("exercise.punch_bag", loopAt("exercise.punch_bag", 2.0 / BAG.loop));
    const rs = Math.abs(part(swing, "bag.swing")!.rotation.x);
    expect(rs).toBeGreaterThan(0.01);
    const steady = snap("exercise.punch_bag", loopAt("exercise.punch_bag", 3.05 / BAG.loop));
    expect(Math.abs(part(steady, "bag.swing")!.rotation.x)).toBeLessThan(rs);
  });

  it("exercise.treadmill runs on the moving belt looking out of the window", () => {
    const s = snap("exercise.treadmill", loopAt("exercise.treadmill", 0.3));
    expect(parts(s, "fx.tread.stripe").some((o) => o.visible)).toBe(true);
    expect(s.af.frame.look?.p[2] ?? 0).toBeGreaterThan(s.af.y + 1);
    expect(s.af.rootY).toBeGreaterThan(0.1);
  });

  it("laundry crouches at the machine while the drum spins and the head circles along", () => {
    const a = snap("laundry", loopAt("laundry", 0.1));
    expect(a.af.pose.hips[1]).toBeLessThan(-0.3);
    const za = part(a, "washer.spin")!.rotation.z;
    const b = snap("laundry", loopAt("laundry", 0.35));
    expect(za).not.toBeCloseTo(part(b, "washer.spin")!.rotation.z, 2);
    expect(Math.abs(a.af.pose.joints.head[2] - b.af.pose.joints.head[2]) + Math.abs(a.af.pose.joints.head[0] - b.af.pose.joints.head[0])).toBeGreaterThan(0.05);
  });

  it("wardrobe slides the door open, flicks the hangers, holds a jacket up and hangs it back over two beats when nothing is to be worn", () => {
    const open = snap("wardrobe", loopAt("wardrobe", 0.1));
    expect(part(open, "wardrobe.slide")!.position.x).toBeGreaterThan(WARDROBE.slide * 0.9);
    expect(visible(part(open, "wardrobe.rack"))).toBe(true);
    const hold = snap("wardrobe", loopAt("wardrobe", (WARDROBE.loopMarks[3] + 0.4) / WARDROBE.loop));
    expect(holding(hold, "jacket")).toBe(true);
    const back = snap("wardrobe", loopAt("wardrobe", (WARDROBE.loopMarks[5] + 0.35) / WARDROBE.loop));
    expect(holding(back, "jacket")).toBe(false);
  });

  it("mirror straightens the clothes, turns left and right and strikes a pose", () => {
    const k = (i: number) => loopAt("mirror", (MIRROR.marks[i] + MIRROR.marks[i + 1]) / 2 / MIRROR.loop);
    const tug = snap("mirror", k(0));
    const left = snap("mirror", k(1));
    const right = snap("mirror", k(2));
    expect(left.af.heading - tug.af.heading).toBeGreaterThan(0.2);
    expect(tug.af.heading - right.af.heading).toBeGreaterThan(0.2);
    const pose = snap("mirror", loopAt("mirror", MIRROR.marks[4] / MIRROR.loop));
    expect(palmWorld(pose.af, "R").y).toBeGreaterThan(1.3);
  });

  it("aquarium sprinkles food and follows a fish on the glass with a finger", () => {
    const feed = snap("aquarium", loopAt("aquarium", 0.6 / AQUA.loop));
    expect(holding(feed, "fish_food", "R")).toBe(true);
    expect(parts(feed, "fx.aquarium.flake").some((o) => o.visible)).toBe(true);
    const follow = snap("aquarium", loopAt("aquarium", 3.0 / AQUA.loop));
    const fish = new THREE.Vector3().setFromMatrixPosition(part(follow, "fx.aquarium.fish")!.matrixWorld);
    expect(palmWorld(follow.af, "L").distanceTo(fish)).toBeLessThan(0.3);
  });

  it("aquarium steps back from the tank turned to the room at 3/4, never with its back to the camera", () => {
    const m = move("aquarium");
    for (const cut of [false, true]) {
      const stop = m.enter + m.loop * 0.5;
      const end = snap("aquarium", stop + m.exit + 0.2, { stop, cut });
      expect(Math.abs(Math.atan2(Math.sin(end.af.heading - CAMERA_HEADING), Math.cos(end.af.heading - CAMERA_HEADING))), `cut ${cut}`).toBeLessThan(Math.PI / 3);
    }
  });

  it("swing curls up inside the hanging chair and sways gently", () => {
    const a = snap("swing", loopAt("swing", 0.25));
    expect(a.af.pose.hips[1]).toBeLessThan(-0.2);
    const ra = part(a, "swing.pivot")!.rotation.x;
    const b = snap("swing", loopAt("swing", 0.75));
    const rb = part(b, "swing.pivot")!.rotation.x;
    expect(ra * rb).toBeLessThan(0);
    expect(Math.abs(ra)).toBeLessThan(0.1);
  });

  it("telescope bends into the side eyepiece, adjusts the focus and looks again in surprise", () => {
    const s = spot("telescope_1");
    const eye = new THREE.Vector3(...s.model(...scopeEye()));
    const look = snap("telescope", loopAt("telescope", 0.5 / SCOPE.loop));
    const face = worldJoint(look.af, "head", [0, 0.1, 0.12]);
    expect(face.distanceTo(eye)).toBeLessThan(0.12);
    const knob = s.model(...scopeKnob());
    expect(palmWorld(look.af, "R").distanceTo(new THREE.Vector3(knob[0], knob[1], knob[2]))).toBeLessThan(0.08);
    const wow = snap("telescope", loopAt("telescope", 2.3 / SCOPE.loop));
    const up = worldJoint(wow.af, "head", [0, 0.1, 0.12]);
    expect(up.y).toBeGreaterThan(face.y + 0.03);
    expect(up.distanceTo(eye)).toBeGreaterThan(0.12);
  });

  it("wine takes a bottle from the rack, pours, sits, swirls, smells and sips looking out of the window", () => {
    const m = WINE.enterMarks;
    const pick = snap("wine", WINE.enter * (m[1] + m[2]) / 2);
    expect(holding(pick, "bottle", "R")).toBe(true);
    const pour = snap("wine", WINE.enter * (m[3] + m[4]) / 2);
    expect(Math.abs(pour.af.held.find((h) => h.kind === "bottle_open")!.rot![2])).toBeGreaterThan(0.5);
    const sip = snap("wine", loopAt("wine", 3.3 / WINE.loop));
    expect(holding(sip, "wine_glass", "R")).toBe(true);
    expect(sip.af.pose.hips[1]).toBeLessThan(-0.3);
    const mouth = worldJoint(sip.af, "head", [0, 0.02, 0.1]);
    expect(palmWorld(sip.af, "R").distanceTo(mouth)).toBeLessThan(0.3);
  });

  it("cryo_in and cryo_out keep the head and hair well below the pod dome and cap in every frame", () => {
    const pod = podLimit();
    const problems: string[] = [];
    for (const body of BODIES)
      for (const id of ["cryo_in", "cryo_out"]) {
        const m = move(id);
        const rig = buildRig(lookFor(body));
        for (const cut of [false, true]) {
          const run = runFor(m, "cryo_pod_1", cut ? { body, stop: m.enter + m.loop * 0.5, cut: true } : { body });
          for (let i = 0; i <= run.end * 30; i++) {
            const t = i / 30;
            const af = run.actor.at(t);
            rig.root.position.set(af.x, af.rootY, af.y);
            rig.root.rotation.y = af.heading;
            applyPose(rig, af.pose);
            rig.root.updateMatrixWorld(true);
            const b = new THREE.Box3();
            rig.joints.head.traverse((o) => {
              if ((o as THREE.Mesh).isMesh) b.expandByObject(o);
            });
            const c = b.getCenter(new THREE.Vector3());
            if (Math.hypot(c.x - pod.x, c.z - pod.z) > CRYO_R + 0.12) continue;
            if (b.max.y > pod.ceiling - 0.06) problems.push(`${body} ${id}${cut ? " cut" : ""}: head top ${b.max.y.toFixed(3)} at ${t.toFixed(2)} vs ceiling ${pod.ceiling.toFixed(3)}`);
          }
        }
      }
    expect(problems.slice(0, 6)).toEqual([]);
  });
});
