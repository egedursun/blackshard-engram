import * as THREE from "three";
import { G, M, mat, put } from "../../../items/kit";
import { DIM, buildRig, type Rig } from "../../../character/rig";
import { applyPose, emptyPose } from "../../../character/pose";
import type { Look } from "../../../character/outfit";
import { PONG, rackLocal, rimY, type Side } from "../../../items/pong/dims";
import { partyCup, pongBall, pongTableBody } from "../../../items/pong/models";
import { AIM_LIGHT, AIM_TONES, FLOORS, TONES } from "../../../scene/theme";
import { PONG_TONES } from "../../../scene/theme-venues";
import type { SkillHost } from "../skill3d/host";
import { flatten, instanced, type Pool } from "./common";
import { elbowFor, pointHand, reach } from "./props/reach";
import { PONG_FOLLOW, PONG_SCENE as S } from "./rules";

// Beer pong's pane scene, in the table's own frame (items/pong/dims.ts: the owner's end -z, the engram's +z): the
// terrace at night round the very table the World draws (items/pong/models.ts), the cups instanced, the engram behind
// its rack with the rig the darts pane uses, the owner's hand and ball in the foreground, and the reticle lying on the
// far rack's rim plane.

export type Tone = "mine" | "theirs";

/// A standing cup: its side's rack frame place (mm), how far it is lifted (m), tipped (rad, toward its thrower) and
/// shrunk (0..1), and its wobble (rad).
export type CupDraw = { side: Side; x: number; y: number; lift?: number; tip?: number; wobble?: number; scale?: number };

/// The engram's body: idle at its end, throwing (`k` through its routine's steps) or drinking (`u` 0..1 through the
/// reach, lift, tip and set-down, the cup it drinks at `cup`, rack mm).
/// A reaction the engram's body plays over its idle: a cheer for its own cup, a shrug for its miss, a wince for a cup
/// of its own going in; `k` 0..1..0 over the reaction.
export type React = { kind: "cheer" | "shrug" | "wince"; k: number };

export type RigState =
  | { do: "idle"; holding: boolean; t?: number; look?: [number, number, number] | null; react?: React | null }
  | { do: "throw"; step: "settle" | "aim" | "draw" | "push" | "follow"; k: number }
  | { do: "drink"; u: number; cup: [number, number] };

export type PongFrame = {
  cups: CupDraw[];
  /// The cup being drunk or taken off, drawn on its own at its beer level (0..1).
  active: { side: Side; x: number; y: number; level: number; lift: number; tip: number; fade: number } | null;
  ball: [number, number, number] | null;
  reticle: { x: number; y: number; scale: number } | null;
  splash: { at: [number, number, number]; t: number } | null;
  rig: RigState;
  hand: { pose: "aim" | "cocked" | "pushed"; k: number; holding: boolean } | null;
  /// The camera: aiming close at the engram's rack, pulled back to see the engram's reaction and drink, or over the
  /// table watching the engram's throw come down on the owner's cups.
  look: "owner" | "react" | "watch";
  /// A missed ball the camera follows to where it comes to rest (over `look` while set): the ball and which way along
  /// the table it was thrown (+1 the owner's, toward the engram's end; -1 the engram's).
  follow?: { at: [number, number, number]; dir: 1 | -1 } | null;
  /// Seconds since the last frame, for the camera's easing; null snaps it.
  dt: number | null;
};

export type PongScene = {
  draw(f: PongFrame): void;
  /// The rack point (mm, the engram's cups) under a point on the canvas, or null.
  aimAt(ndc: THREE.Vector2): [number, number] | null;
  /// Where the engram's hand holds the drunk cup, for the frame's active cup (world, with its tip).
  cupInHand(): { at: THREE.Vector3; tip: number } | null;
  /// Whether the camera is still easing toward its view.
  settling(): boolean;
  dispose(): void;
};

const T = PONG.table;
const W = TONES.terrace;

const smooth = (k: number) => k * k * (3 - 2 * k);

function terrace(): THREE.Group {
  const g = new THREE.Group();
  const floor = mat(FLOORS.teras, { rough: 0.8 });
  const plank = mat(W.walnutDeep, { rough: 0.85 });
  put(g, G.box(9, 0.02, 12), floor, [0, -0.01, 0]);
  for (let i = -14; i <= 14; i++) put(g, G.box(0.006, 0.002, 12), plank, [i * 0.32, 0.001, 0], { shadow: false });
  const wood = mat(W.walnut, { rough: 0.6 });
  const deep = mat(W.walnutDeep, { rough: 0.6 });
  const leaf = mat(W.olive, { rough: 0.8 });
  const leafDeep = mat(W.oliveDeep, { rough: 0.8 });
  // Behind the engram: the terrace's flower box, its railing and the string of bulbs over it.
  put(g, G.bev(2.6, 0.4, 0.42, 0.02), wood, [0, 0.2, S.back + 0.35]);
  for (let k = 0; k < 7; k++) put(g, G.bev(0.34, 0.26 + (k % 3) * 0.06, 0.3, 0.05), k % 2 ? leaf : leafDeep, [-1.1 + k * 0.37, 0.5, S.back + 0.35 + (k % 2 ? 0.04 : -0.03)]);
  for (let k = -3; k <= 3; k++) put(g, G.bev(0.05, 1.0, 0.05, 0.008), deep, [k * 0.92, 0.5, S.back + 0.62]);
  put(g, G.bev(6, 0.05, 0.06, 0.01), deep, [0, 1.0, S.back + 0.62]);
  const bulb = M.glow(W.bulb, 2.2);
  const wire = mat(W.walnutDeep, { rough: 0.6 });
  for (let k = 0; k <= 12; k++) {
    const x = -2.76 + k * 0.46;
    const sag = 2.3 - 0.18 * Math.sin((k / 12) * Math.PI * 2) ** 2;
    put(g, G.sphere(0.028), bulb, [x, sag, S.back + 0.62], { name: "glow.bulb", shadow: false });
    if (k < 12) put(g, G.box(0.46, 0.006, 0.006), wire, [x + 0.23, sag + 0.03, S.back + 0.62], { shadow: false });
  }
  // A lantern on the floor at either side of the engram's end.
  for (const sx of [-1, 1]) {
    const brass = mat(W.brass, { rough: 0.35, metal: 0.6 });
    const x = sx * 1.05;
    const z = S.rig.z + 0.1;
    put(g, G.bev(0.2, 0.03, 0.2, 0.01), brass, [x, 0.015, z]);
    put(g, G.bev(0.16, 0.3, 0.16, 0.01), mat(W.cream, { rough: 0.5 }), [x, 0.18, z]);
    put(g, G.cyl(0.035, 0.035, 0.1, 8), M.glow(W.candle, 2), [x, 0.12, z], { name: "glow.candle", shadow: false });
    put(g, G.bev(0.2, 0.03, 0.2, 0.01), brass, [x, 0.345, z]);
  }
  return flatten(g, "pong.terrace");
}

function reticleMesh(tone: string): THREE.Mesh {
  const g = new THREE.Group();
  const m = M.glow(tone, 2.4);
  const R = S.reticle;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      put(g, G.box(R.bar, 0.002, R.line), m, [sx * (R.size - R.bar / 2), 0, sz * R.size], { shadow: false });
      put(g, G.box(R.line, 0.002, R.bar), m, [sx * R.size, 0, sz * (R.size - R.bar / 2)], { shadow: false });
    }
  put(g, G.box(0.006, 0.002, 0.006), m, [0, 0, 0], { shadow: false });
  put(g, G.ring(R.ring - R.band, R.ring, 24), m, [0, 0, 0], { rot: [-Math.PI / 2, 0, 0], shadow: false });
  const flat = flatten(g, "fx.reticle");
  const mesh = flat.children[0] as THREE.Mesh;
  mesh.name = "fx.reticle";
  const material = (mesh.material as THREE.Material).clone();
  material.depthTest = false;
  material.transparent = true;
  mesh.material = material;
  mesh.renderOrder = 10;
  return mesh;
}

// The most of its length the drinking arm reaches: short of straight, where the elbow's bend turns fastest.
const REACH_MOST = 0.97;

/// The right arm to a wrist target with the elbow a true hinge: the upper arm aimed at the elbow (DIM's bones, the pole
/// setting the bend's plane) and rolled so the forearm bends only about the elbow's axis, as the World's arms are solved
/// (anim/ik.ts solveArm). The shared aiming (props/reach.ts) turns each bone the shortest way, which leaves the upper
/// arm's roll free: with the hand up at the face that roll flips between frames and the forearm bends sideways.
function hinged(rig: Rig, side: "L" | "R", wrist: THREE.Vector3, pole: THREE.Vector3): void {
  rig.root.updateMatrixWorld(true);
  const upper = rig.joints[`upperArm.${side}`];
  const fore = rig.joints[`forearm.${side}`];
  const shoulder = upper.getWorldPosition(new THREE.Vector3());
  // Never quite straight: a target past the reach is met with the elbow a little bent, so it never snaps through.
  const span = wrist.clone().sub(shoulder);
  const most = (DIM.upperArm + DIM.forearm) * REACH_MOST;
  if (span.length() > most) wrist = shoulder.clone().add(span.setLength(most));
  const elbow = elbowFor(shoulder, wrist, pole);
  const down = elbow.clone().sub(shoulder).normalize();
  const y = down.clone().negate();
  const reachDir = wrist.clone().sub(elbow).normalize();
  // The way the forearm bends, off the upper arm: toward the wrist, and (as the arm straightens and that way fades)
  // away from the pole's side, which is where a bent elbow points, so the roll never flips through a straight arm.
  const toPole = pole.clone().sub(shoulder);
  const w = toPole.addScaledVector(down, -toPole.dot(down)).normalize();
  const z = reachDir.clone().addScaledVector(down, -reachDir.dot(down)).addScaledVector(w, -0.05).normalize();
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  const want = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  upper.parent!.updateMatrixWorld(true);
  upper.quaternion.copy(upper.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(want));
  const bend = Math.acos(THREE.MathUtils.clamp(down.dot(reachDir), -1, 1));
  fore.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -bend);
  rig.root.updateMatrixWorld(true);
}

/// The engram at its end of the table: stands behind its rack facing the owner, lobs the ball from the release point
/// the engine throws from, and drinks a cup from its rack.
export function makePongRig(look: Look): { rig: Rig; set(s: RigState): void; palm(): THREE.Vector3; drinking(): { at: THREE.Vector3; tip: number } | null } {
  const rig = buildRig(look, { merged: true });
  rig.root.position.set(0, 0, S.rig.z);
  rig.root.rotation.y = Math.PI;
  const release = new THREE.Vector3(0, PONG.release.height, T.length / 2 + PONG.release.back);
  const palm = new THREE.Vector3();
  let held: { at: THREE.Vector3; tip: number } | null = null;
  const pose = emptyPose();
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpC = new THREE.Vector3();
  const world = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const set = (s: RigState) => {
    const p = pose;
    for (const k of Object.keys(p.joints) as (keyof typeof p.joints)[]) p.joints[k] = [0, 0, 0];
    p.joints["thigh.R"] = [-0.12, 0, -0.04];
    p.joints["thigh.L"] = [0.1, 0, 0.05];
    p.joints["shin.R"] = [0.14, 0, 0];
    p.joints["upperArm.L"] = [0.12, 0, 0.16];
    p.joints["forearm.L"] = [-0.35, 0, 0];
    p.joints.chest = [0.1, 0, 0];
    p.joints.neck = [0.08, 0, 0];
    p.joints.head = [0.12, 0, 0];
    held = null;
    let wrist: THREE.Vector3 | null = null;
    // A target that needs the posed head (the cup's rim at the lips): worked out once the pose is on.
    let late: ((lips: THREE.Vector3) => THREE.Vector3) | null = null;
    // The held cup's offset from the palm to its axis (the drink holds it by its wall).
    let wall: THREE.Vector3 | null = null;
    let pole = world(0.55, 0.9, S.rig.z + 0.1);
    let point = world(0, -0.2, -1);
    rig.root.position.set(0, 0, S.rig.z);
    if (s.do === "idle") {
      // Waiting, alive: it breathes, shifts its weight from foot to foot and keeps its eyes on the play.
      const t = s.t ?? 0;
      const shift = Math.sin(t * S.rig.idle.shift);
      rig.root.position.x = S.rig.idle.sway * shift;
      p.joints.hips = [0, 0, S.rig.idle.hips * shift];
      p.joints["thigh.R"] = [-0.12, 0, -0.04 - S.rig.idle.hips * shift];
      p.joints["thigh.L"] = [0.1, 0, 0.05 - S.rig.idle.hips * shift];
      p.joints.chest = [0.1 + S.rig.idle.breath * Math.sin(t * S.rig.idle.breathRate), 0, -S.rig.idle.hips * 0.6 * shift];
      if (s.look) {
        // The head turns to what it watches: the ball in flight, or the thrower.
        const lx = -(s.look[0] - rig.root.position.x);
        const lz = -(s.look[2] - S.rig.z);
        const ly = s.look[1] - 1.55;
        const yaw = THREE.MathUtils.clamp(Math.atan2(lx, lz), -0.9, 0.9);
        const pitch = THREE.MathUtils.clamp(Math.atan2(-ly, Math.hypot(lx, lz)), -0.6, 0.7);
        p.joints.neck = [0.4 * pitch, 0.45 * yaw, 0];
        p.joints.head = [0.6 * pitch, 0.55 * yaw, 0];
      }
      if (s.react?.kind === "cheer") rig.root.position.y = Math.max(0, Math.sin(t * 9)) * 0.035 * s.react.k;
      if (s.react?.kind === "wince") p.joints.chest = [0.1 - 0.22 * s.react.k, 0, 0];
      if (s.react?.kind === "shrug") p.joints.head = [p.joints.head[0] + 0.15 * s.react.k, p.joints.head[1], 0.2 * s.react.k];
      // Its turn, it holds the ball up in front of it.
      if (s.holding) {
        wrist = world(0.19, 1.14, S.rig.z - 0.27);
        point = world(0, 0.4, -1);
      } else {
        p.joints["upperArm.R"] = [0.05, 0, -0.12];
        p.joints["forearm.R"] = [-0.35, 0, 0];
      }
      p.joints["upperArm.L"] = [0.05, 0, 0.12];
      p.joints["forearm.L"] = [-0.35, 0, 0];
    } else if (s.do === "throw") {
      const R = S.rig.throw;
      const lerp = (a: number[], b: number[], k: number) => world(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
      const at = (o: number[]) => [o[0], o[1], S.rig.z + o[2]];
      const k = s.k;
      if (s.step === "settle") wrist = lerp(at(R.low), at(R.aim), k * 0.5);
      else if (s.step === "aim") wrist = lerp(at(R.low), at(R.aim), 0.5 + k * 0.5);
      else if (s.step === "draw") wrist = lerp(at(R.aim), at(R.back), k);
      else if (s.step === "push") wrist = lerp(at(R.back), [release.x, release.y, release.z], k);
      else wrist = lerp([release.x, release.y, release.z], at(R.follow), k);
      // The lob: the elbow lifts and the wrist cocks back on the draw, the forearm drives forward and the wrist flicks
      // the ball off the fingertips at the release, then the hand follows through, fingers down toward the cups. The
      // right shoulder turns back a little on the draw and the knees give.
      const cock = s.step === "draw" ? smooth(k) : s.step === "push" ? 1 - smooth(k) : 0;
      const flick = s.step === "push" ? smooth(k) : s.step === "follow" ? 1 : 0;
      p.joints.chest = [0.16 + 0.08 * flick, -0.18 * cock, 0];
      p.joints.spine = [0.04 * flick, -0.08 * cock, 0];
      p.joints.head = [0.18, 0.12 * cock, 0];
      p.joints["shin.R"] = [0.14 + 0.16 * cock, 0, 0];
      p.joints["shin.L"] = [0.12 * cock, 0, 0];
      p.joints["thigh.R"] = [-0.12 - 0.1 * cock, 0, -0.04];
      point = world(0, 0.35 + 0.75 * cock - 0.95 * (s.step === "follow" ? smooth(k) : 0), -1 + 1.2 * cock);
      pole = world(0.5, 0.85 + 0.6 * cock + 0.25 * flick, S.rig.z + 0.15 - 0.2 * cock);
    } else {
      const D = S.rig.drink;
      const u = s.u;
      const seg = (a: number, b: number) => Math.min(1, Math.max(0, (u - a) / (b - a)));
      const ease = (k: number) => k * k * (3 - 2 * k);
      const [reachEnd, liftEnd, tipEnd, downEnd] = D.marks;
      // It steps in to the table and leans over for the cup, straightens to drink, leans to set it down and steps back.
      const stepIn = u < tipEnd ? ease(seg(0, reachEnd)) : 1 - ease(seg(downEnd, 1));
      const bend = u < liftEnd ? Math.sin((Math.PI / 2) * Math.min(1, seg(0, reachEnd) * 1.2)) * (1 - ease(seg(reachEnd, liftEnd))) : u >= tipEnd ? Math.sin((Math.PI / 2) * seg(tipEnd, downEnd)) * (1 - ease(seg(downEnd, 1))) : 0;
      const [cx, cz] = rackLocal("engram", s.cup[0], s.cup[1]);
      // It steps to the cup's side of the table, so its right hand takes it.
      // Setting the empty down at the table's corner it bows to it and shifts across behind it (its right shoulder over
      // the corner), so the corner is in reach whichever cup it drank.
      const setting = u >= tipEnd ? bend : 0;
      const across = cx - D.side + (D.aside[0] - D.set - (cx - D.side)) * setting;
      rig.root.position.set(across * stepIn, 0, S.rig.z - D.step * stepIn);
      // The bend is from the hips (the legs kept upright under it), the spine and the chest.
      const [hips, spine, chest] = D.bend;
      p.joints.hips = [hips * bend, 0, 0];
      p.joints["thigh.R"] = [-0.12 - hips * bend, 0, -0.04];
      p.joints["thigh.L"] = [0.1 - hips * bend, 0, 0.05];
      p.joints.spine = [spine * bend, 0, 0];
      const z0 = rig.root.position.z;
      // The palm holds the cup by its outer wall (the side toward its right hand, world +x as it faces the owner), so the
      // hand never reaches round the cup or across the face: each target is the cup's axis at the grip, moved out to it.
      wall = world(D.wall, 0, 0);
      const table = world(cx, T.height + D.grip, cz).add(wall);
      const aside = world(D.aside[0], T.height + D.grip, T.length / 2 + D.aside[2]).add(wall);
      const tip = u < liftEnd || u >= downEnd ? 0 : u < tipEnd ? D.tip * ease(Math.min(1, seg(liftEnd, tipEnd) * 3)) : D.tip * (1 - Math.min(1, ease(seg(tipEnd, downEnd)) * 2.5));
      // The grip that puts the cup's rim on the lips at this tip (the cup turns toward the face about its grip).
      const rim = PONG.cup.h - D.grip;
      const at = (lips: THREE.Vector3) => lips.clone().sub(world(0, Math.cos(tip) * rim, Math.sin(tip) * rim)).add(wall!);
      if (u < reachEnd) wrist = world(0.2, 1.05, z0 - 0.2).lerp(table, ease(seg(0, reachEnd)));
      else if (u < liftEnd) late = (lips) => table.clone().lerp(at(lips), ease(seg(reachEnd, liftEnd)));
      else if (u < tipEnd) late = (lips) => at(lips);
      else if (u < downEnd) late = (lips) => at(lips).lerp(aside, ease(seg(tipEnd, downEnd)));
      // The cup set down, the hand lets go of it and comes back to where it started as the body steps back.
      else wrist = aside.clone().lerp(world(0.2, 1.05, z0 - 0.2), ease(seg(downEnd, 1)));
      const back = u >= liftEnd && u < tipEnd ? ease(Math.min(1, seg(liftEnd, tipEnd) * 3)) * (1 - ease(Math.max(0, seg(liftEnd, tipEnd) * 3 - 2))) : 0;
      // Bent over the table the head keeps looking ahead at the cup, not down at its feet.
      p.joints.neck = [0.08 - back * 0.32 - 0.38 * bend, 0, 0];
      p.joints.head = [0.12 - back * 0.42 - 0.22 * bend, 0, 0];
      p.joints.chest = [0.12 - back * 0.12 + chest * bend, 0, 0];
      // The elbow: out at the side and a little back while the hand is down at the table (taking the cup, setting it
      // down), down and forward of the shoulder under the hand once it is up at the face, as the house's drinks hold it
      // (anim/kits/bar/never.ts elbowDrink); the fingers round the cup's front, turning with it as it tips to the face.
      const up = u < reachEnd ? 0 : u < liftEnd ? ease(seg(reachEnd, liftEnd)) : u < tipEnd ? 1 : 1 - ease(seg(tipEnd, downEnd));
      const [low, high] = D.pole;
      pole = world(rig.root.position.x + low[0] + (high[0] - low[0]) * up, low[1] + (high[1] - low[1]) * up, rig.root.position.z + low[2] + (high[2] - low[2]) * up);
      const [fx, fy, fz] = D.fingers;
      point = world(fx, fy * Math.cos(tip) - fz * Math.sin(tip), fy * Math.sin(tip) + fz * Math.cos(tip));
      held = { at: new THREE.Vector3(), tip };
    }
    applyPose(rig, p);
    rig.root.updateMatrixWorld(true);
    if (late) wrist = late(rig.joints.head.localToWorld(new THREE.Vector3(...S.rig.drink.lips)));
    // The targets are where the palm holds the ball or the cup: the wrist is moved until the palm is there.
    const dir = point.normalize();
    const measure = () => {
      rig.root.updateMatrixWorld(true);
      rig.joints["hand.R"].localToWorld(palm.set(...S.rig.palm));
    };
    if (wrist) {
      const target = wrist.clone();
      const w = wrist.clone();
      for (let i = 0; i < 3; i++) {
        (s.do === "drink" ? hinged : reach)(rig, "R", w, pole);
        pointHand(rig, "R", dir);
        measure();
        w.add(target.clone().sub(palm));
      }
    } else measure();
    if (s.do === "idle" && s.react && s.react.k > 0.001) {
      // Both arms go to the reaction's places from wherever they hang: up over the head, out at the sides palms up,
      // or in to the face.
      const R = S.rig.react[s.react.kind];
      const x0 = rig.root.position.x;
      for (const side of ["R", "L"] as const) {
        if (side === "R" && s.holding) continue;
        const sx = side === "R" ? 1 : -1;
        rig.root.updateMatrixWorld(true);
        const from = rig.joints[`hand.${side}`].getWorldPosition(tmpA);
        const to = tmpB.set(x0 + sx * R.wrist[0], R.wrist[1] + rig.root.position.y, S.rig.z + R.wrist[2]);
        reach(rig, side, from.lerp(to, s.react.k), tmpC.set(x0 + sx * R.pole[0], R.pole[1], S.rig.z + R.pole[2]));
      }
      measure();
    }
    if (held) held.at.copy(palm).sub(wall ?? tmpA.set(0, 0, 0));
  };
  set({ do: "idle", holding: false });
  return {
    rig,
    set,
    palm: () => palm.clone(),
    drinking: () => held,
  };
}

export function createPongScene(host: SkillHost, look: Look, tones: { mine: string; theirs: string }): PongScene {
  const scene = host.scene;
  const camera = host.camera;
  scene.background = new THREE.Color(AIM_TONES.wall);
  scene.fog = new THREE.Fog(AIM_TONES.wall, 6, 13);
  scene.add(new THREE.HemisphereLight(AIM_LIGHT.sky, AIM_LIGHT.ground, S.light.hemi));
  const spot = new THREE.SpotLight(AIM_LIGHT.spot, S.light.spot, 7, 0.62, 0.7, 1.4);
  spot.position.set(0.25, 3.2, 0.3);
  spot.target.position.set(0, T.height, 0.3);
  scene.add(spot, spot.target);
  const key = new THREE.DirectionalLight(AIM_LIGHT.key, S.light.key);
  key.position.set(-1.5, 3, -3);
  scene.add(key);
  const warm = new THREE.PointLight(W.bulb, S.light.warm, 5, 1.6);
  warm.position.set(0, 2.2, S.back + 0.3);
  scene.add(warm);
  scene.add(terrace());
  scene.add(flatten(pongTableBody({ w: T.width, d: T.length }), "pong.table"));
  const proto = new THREE.Group();
  partyCup(proto, 1, "pong.cup.proto");
  const cups: Pool = instanced(proto, () => false, S.cups, "pong.cup");
  for (const m of cups.mesh) scene.add(m);
  const levels: THREE.Group[] = [];
  for (let n = 0; n <= S.levels; n++) {
    const g = new THREE.Group();
    partyCup(g, n / S.levels, `pong.cup.active.${n}`);
    const flat = flatten(g, `pong.cup.level.${n}`);
    flat.visible = false;
    levels.push(flat);
    scene.add(flat);
  }
  const fadeMats = new Map<THREE.Material, THREE.Material>();
  for (const l of levels)
    l.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const own = (m.material as THREE.Material).clone();
      own.transparent = true;
      fadeMats.set(own, m.material as THREE.Material);
      m.material = own;
    });
  const ball = pongBall(scene, "pong.ball");
  ball.castShadow = false;
  const rimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -rimY());
  const marks = reticleMesh(tones.mine);
  marks.visible = false;
  scene.add(marks);
  const drops = new THREE.InstancedMesh(G.sphere(S.splash.r), mat(PONG_TONES.beer, { rough: 0.2 }), S.splash.drops);
  drops.name = "fx.splash.drop";
  drops.frustumCulled = false;
  scene.add(drops);
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < S.splash.drops; i++) drops.setMatrixAt(i, hidden);
  const who = makePongRig(look);
  who.rig.root.traverse((o) => (o.castShadow = false));
  scene.add(who.rig.root);
  // The owner's ball, held up in the foreground of the aiming view (no hand: the ball alone reads cleaner and never
  // hides the rack).
  const holder = new THREE.Group();
  holder.name = "pong.held";
  holder.visible = false;
  camera.add(holder);
  scene.add(camera);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const tilt = new THREE.Euler();
  const lens = { fov: 0 };
  const eye = new THREE.Vector3();
  const goal = new THREE.Vector3();
  let goalFov = 0;
  const at = new THREE.Vector3();
  const caster = new THREE.Raycaster();
  const hit = new THREE.Vector3();
  const HP = { aim: S.hand.aim, cocked: S.hand.cocked, pushed: S.hand.pushed };
  const place = (c: { side: Side; x: number; y: number; lift?: number; tip?: number; wobble?: number; scale?: number }, out: THREE.Matrix4) => {
    const [lx, lz] = rackLocal(c.side, c.x, c.y);
    const toward = c.side === "engram" ? 1 : -1;
    tilt.set((c.tip ?? 0) * toward + (c.wobble ?? 0), 0, (c.wobble ?? 0) * 0.6);
    q.setFromEuler(tilt);
    const s = c.scale ?? 1;
    out.compose(v.set(lx, T.height + (c.lift ?? 0), lz), q, one.set(s, s, s));
    return out;
  };
  let inHand: { at: THREE.Vector3; tip: number } | null = null;
  return {
    aimAt(ndc) {
      caster.setFromCamera(ndc, camera);
      if (!caster.ray.intersectPlane(rimPlane, hit)) return null;
      return [-hit.x * 1000, (T.length / 2 - hit.z) * 1000];
    },
    cupInHand: () => inHand,
    settling: () => goal.distanceTo(eye) > 0.002 || Math.abs(goalFov - lens.fov) > 0.02,
    draw(f) {
      const C = f.look === "watch" ? S.watch : f.look === "react" ? S.react : S.owner;
      const F = PONG_FOLLOW;
      const chase = f.follow ?? null;
      // Following a missed ball (as the archery pane chases its arrow): the view stands back along the ball's way and
      // to the side, raised over it and never below `floor`, its aim on the ball itself, so a ball that sails long
      // past the rack, off the table and onto the terrace floor stays in the middle of the frame as it bounces and
      // rolls; then it eases back to the play's own view.
      const want = chase ? v.set(chase.at[0] * 0.35 + F.side, Math.max(F.floor, chase.at[1] + F.up), chase.at[2] - chase.dir * F.back) : v.set(...C.eye);
      goal.copy(want);
      goalFov = chase ? F.fov : C.fov;
      // The camera eases between the aiming and the watching view; the first frame (and reduced motion) snaps.
      const snap = lens.fov === 0 || f.dt === null;
      const k = snap ? 1 : 1 - Math.exp(-f.dt! / (chase ? F.eye : S.blend));
      const kAt = snap ? 1 : 1 - Math.exp(-f.dt! / (chase ? F.look : S.blend));
      eye.lerp(goal, k);
      if (chase) at.lerp(v.set(...chase.at), kAt);
      else at.lerp(v.set(...C.at), kAt);
      const fov = lens.fov === 0 ? goalFov : lens.fov + (goalFov - lens.fov) * k;
      camera.position.copy(eye);
      if (Math.abs(lens.fov - fov) > 1e-4) {
        lens.fov = fov;
        camera.fov = fov;
        camera.near = 0.02;
        camera.far = 30;
        camera.updateProjectionMatrix();
      }
      camera.lookAt(at);
      camera.updateMatrixWorld(true);
      for (let i = 0; i < S.cups; i++) {
        const c = f.cups[i];
        cups.set(i, c ? place(c, m4) : null);
      }
      who.set(f.rig);
      inHand = who.drinking();
      for (const l of levels) l.visible = false;
      if (f.active) {
        const n = Math.max(0, Math.min(S.levels, Math.round(f.active.level * S.levels)));
        const g = levels[n];
        g.visible = f.active.fade > 0.01;
        const D = S.rig.drink;
        const held = inHand && f.rig.do === "drink" && f.rig.u >= D.marks[0] && f.rig.u < D.marks[3];
        if (held) {
          // In the hand from the moment it takes the cup off the table until it sets it down at the table's corner.
          g.rotation.set(inHand!.tip, 0, 0);
          g.scale.setScalar(1);
          g.position.copy(inHand!.at).sub(v.set(0, D.grip, 0).applyEuler(g.rotation));
        } else if (f.rig.do === "drink" && f.rig.u >= D.marks[3]) {
          g.rotation.set(0, 0, 0);
          g.scale.setScalar(1);
          g.position.set(D.aside[0], T.height, T.length / 2 + D.aside[2]);
        } else {
          place({ side: f.active.side, x: f.active.x, y: f.active.y, lift: f.active.lift, tip: f.active.tip }, m4);
          m4.decompose(g.position, g.quaternion, g.scale);
        }
        g.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) (m.material as THREE.Material).opacity = f.active!.fade;
        });
      }
      ball.visible = !!f.ball || (f.rig.do === "idle" && f.rig.holding) || f.rig.do === "throw" || (!!f.hand && f.hand.holding);
      holder.visible = !!f.hand && f.look === "owner";
      if (f.hand && holder.visible) {
        const a = HP[f.hand.pose === "cocked" ? "aim" : f.hand.pose === "pushed" ? "cocked" : "aim"];
        const b = HP[f.hand.pose];
        const k = f.hand.k;
        const squash = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(S.hand.fov / 2));
        holder.position.set((a.pos[0] + (b.pos[0] - a.pos[0]) * k) * squash, (a.pos[1] + (b.pos[1] - a.pos[1]) * k) * squash, a.pos[2] + (b.pos[2] - a.pos[2]) * k);
        holder.scale.set(squash, squash, 1);
      }
      ball.scale.setScalar(1);
      if (f.ball) ball.position.set(...f.ball);
      else if (f.rig.do === "throw" || (f.rig.do === "idle" && f.rig.holding)) ball.position.copy(who.palm());
      else if (f.hand?.holding && holder.visible) {
        holder.updateMatrixWorld(true);
        ball.position.copy(holder.localToWorld(v.set(0, 0, 0)));
        ball.scale.setScalar(holder.scale.x);
      }
      marks.visible = !!f.reticle;
      if (f.reticle) {
        const [lx, lz] = rackLocal("engram", f.reticle.x, f.reticle.y);
        marks.position.set(lx, rimY() + 0.003, lz);
        marks.scale.setScalar(f.reticle.scale);
      }
      for (let i = 0; i < S.splash.drops; i++) {
        if (!f.splash || f.splash.t > S.splash.life) {
          drops.setMatrixAt(i, hidden);
          continue;
        }
        const a = (i / S.splash.drops) * Math.PI * 2 + 0.4;
        const up = S.splash.up * (0.7 + 0.3 * Math.sin(i * 2.3));
        const out = S.splash.out * (0.6 + 0.4 * Math.cos(i * 1.7));
        const t = f.splash.t;
        const y = f.splash.at[1] + up * t - 0.5 * PONG.gravity * t * t;
        const s = Math.max(0.2, 1 - t / S.splash.life);
        m4.compose(v.set(f.splash.at[0] + Math.cos(a) * out * t, Math.max(T.height + 0.05, y), f.splash.at[2] + Math.sin(a) * out * t), q.identity(), one.set(s, s, s));
        drops.setMatrixAt(i, m4);
      }
      drops.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      scene.remove(who.rig.root);
      for (const own of fadeMats.keys()) own.dispose();
    },
  };
}
