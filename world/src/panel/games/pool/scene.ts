import * as THREE from "three";
import { castRigShadows } from "../skill3d/rig";
import { POOL_TONES } from "../../../scene/theme";
import { applyPose } from "../../../character/pose";
import { buildRig, type Rig } from "../../../character/rig";
import { lookFor } from "../../../character/outfit";
import { character } from "../../../settings/character";
import type { SkillHost } from "../skill3d/host";
import { playCue, preloadCues } from "../skill3d/sound";
import { ballAtlas, ballMaterial, buildBalls, buildCue, buildLamp, buildRest, buildTable, cueMaterial, pockets, tableToScene } from "./props";
import { stanceFor, strokePose, type Stance } from "./pose";
import { CAMERA, GUIDE, LIGHT, ROUTINE, SOUNDS, TABLE } from "./rules";

export type Ball = { id: number; x: number; y: number };

export type ShotEvent = { t: number; hit: string; a: number; b: number; speed: number };

export type Replay = { frames: number[][]; fps: number; events: ShotEvent[]; angle: number; by: "owner" | "engram" };

export type View = "behind" | "top";

export type Phase = { kind: "idle" } | { kind: "routine"; t: number; total: number; plan: Routine } | { kind: "roll"; t: number; replay: Replay; done: () => void };

type Routine = { orbit: number; settle: number; sweep: number; feathers: number; featherS: number; featherM: number; pause: number; stroke: number; from: number; to: number; done: () => void; replay: Replay };

const up = new THREE.Vector3(0, 1, 0);
const R = TABLE.ball;

function rand(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

function between(r: () => number, [a, b]: readonly [number, number]): number {
  return a + (b - a) * r();
}

function ease(t: number): number {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
}

export function routinePlan(seed: number, totalMs: number): Omit<Routine, "from" | "to" | "done" | "replay"> {
  const r = rand(seed);
  const base = {
    orbit: between(r, ROUTINE.orbit),
    settle: between(r, ROUTINE.settle),
    sweep: between(r, ROUTINE.sweep),
    feathers: Math.round(between(r, [ROUTINE.feather[0], ROUTINE.feather[1]])),
    featherS: between(r, ROUTINE.featherS),
    featherM: between(r, ROUTINE.featherM),
    pause: between(r, ROUTINE.pause),
    stroke: between(r, ROUTINE.stroke),
  };
  const sum = base.orbit + base.settle + base.sweep + base.feathers * base.featherS + base.pause + base.stroke;
  const k = Math.max(0.6, Math.min(1.6, totalMs / 1000 / sum));
  return { ...base, orbit: base.orbit * k, settle: base.settle * k, sweep: base.sweep * k, featherS: base.featherS * k, pause: base.pause * k };
}

export function routineSeconds(p: Omit<Routine, "from" | "to" | "done" | "replay">): number {
  return p.orbit + p.settle + p.sweep + p.feathers * p.featherS + p.pause + p.stroke;
}

export class PoolScene {
  readonly root = new THREE.Group();
  private balls: THREE.InstancedMesh;
  private quats = new Map<number, THREE.Quaternion>();
  private now: Ball[] = [];
  private cue: THREE.Group;
  private cueMat: THREE.MeshStandardMaterial;
  private guide: THREE.Mesh;
  private ghost: THREE.Mesh;
  private ring: THREE.Mesh;
  private handRing: THREE.Mesh;
  private pocketRings: THREE.InstancedMesh;
  private lamp: THREE.Group;
  private rest: THREE.Group;
  private rig: Rig | null = null;
  private stance: Stance | null = null;
  private tint: string;
  view: View = "behind";
  aim = 0;
  draw = 0;
  guideOn = true;
  showCue = true;
  phase: Phase = { kind: "idle" };
  private cam = { pos: new THREE.Vector3(0, 2, 2), look: new THREE.Vector3() };
  private camGoal = { pos: new THREE.Vector3(0, 2, 2), look: new THREE.Vector3() };
  zoom = 1;
  onPhase: (p: Phase) => void = () => {};

  constructor(
    private host: SkillHost,
    tintMine: string,
    private tintTheirs: string,
  ) {
    this.tint = tintMine;
    const h = host;
    h.scene.add(this.root);
    h.scene.fog = new THREE.Fog(h.tokens.backdrop, 4, 10);
    this.root.add(buildTable());
    this.lamp = buildLamp();
    this.root.add(this.lamp);
    const floor = new THREE.Mesh(h.track(new THREE.PlaneGeometry(14, 14)), h.track(new THREE.MeshStandardMaterial({ color: POOL_TONES.floor, roughness: 0.95 })));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -TABLE.height;
    floor.receiveShadow = true;
    floor.name = "room.floor";
    this.root.add(floor);
    const atlas = h.track(ballAtlas());
    const ballMat = h.track(ballMaterial(atlas));
    this.balls = buildBalls(atlas, ballMat);
    h.track(this.balls.geometry);
    this.root.add(this.balls);
    this.cueMat = h.track(cueMaterial());
    this.cue = buildCue(tintMine, this.cueMat);
    this.root.add(this.cue);
    this.rest = buildRest(this.cueMat);
    this.rest.visible = false;
    this.root.add(this.rest);
    const white = (o: number) => h.track(new THREE.MeshBasicMaterial({ color: POOL_TONES.guide, transparent: true, opacity: o, depthWrite: false }));
    this.guide = new THREE.Mesh(h.track(new THREE.PlaneGeometry(1, GUIDE.width)), white(GUIDE.opacity));
    this.guide.rotation.x = -Math.PI / 2;
    this.guide.name = "glow.guide";
    this.root.add(this.guide);
    this.ghost = new THREE.Mesh(h.track(new THREE.SphereGeometry(R, 24, 16)), white(0.22));
    this.ghost.name = "glow.ghost";
    this.root.add(this.ghost);
    this.ring = new THREE.Mesh(h.track(new THREE.RingGeometry(R * 0.96, R * 1.05, 32)), white(0.85));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.name = "glow.ghost.ring";
    this.root.add(this.ring);
    this.handRing = new THREE.Mesh(h.track(new THREE.RingGeometry(R * 1.35, R * 1.6, 32)), h.track(new THREE.MeshBasicMaterial({ color: tintMine, transparent: true, opacity: 0.9, depthWrite: false })));
    this.handRing.rotation.x = -Math.PI / 2;
    this.handRing.visible = false;
    this.handRing.name = "glow.hand";
    this.root.add(this.handRing);
    this.pocketRings = new THREE.InstancedMesh(h.track(new THREE.RingGeometry(0.07, 0.085, 8)), h.track(new THREE.MeshBasicMaterial({ color: h.tokens.warning, transparent: true, opacity: 0.95, depthWrite: false })), 6);
    this.pocketRings.name = "glow.pockets";
    this.pocketRings.visible = false;
    this.root.add(this.pocketRings);
    const m = new THREE.Matrix4();
    pockets().forEach((p, i) => {
      const at = tableToScene(p.x, p.y);
      m.compose(new THREE.Vector3(at.x, TABLE.railTop + 0.004, at.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), new THREE.Vector3(1, 1, 1));
      this.pocketRings.setMatrixAt(i, m);
    });
    h.scene.add(new THREE.HemisphereLight(POOL_TONES.hemiSky, POOL_TONES.hemiGround, LIGHT.hemi));
    const spot = new THREE.SpotLight(POOL_TONES.spot, LIGHT.spot, 4, LIGHT.spotAngle, LIGHT.spotPenumbra, LIGHT.spotDecay);
    spot.position.set(0, 1.0, 0);
    spot.target.position.set(0, 0, 0);
    spot.castShadow = true;
    spot.shadow.mapSize.set(LIGHT.shadowMap, LIGHT.shadowMap);
    spot.shadow.bias = -0.0004;
    h.scene.add(spot, spot.target);
    for (const xs of [-1, 1]) {
      const l = new THREE.PointLight(POOL_TONES.fill, LIGHT.fill, 2.4, 1.5);
      l.position.set(xs * 0.6, 0.9, 0);
      h.scene.add(l);
    }
    preloadCues(Object.values(SOUNDS).flat());
  }

  setBalls(list: Ball[]): void {
    this.now = list.map((b) => ({ ...b }));
    this.placeBalls(list, null);
  }

  private placeBalls(list: Ball[], prev: Ball[] | null): void {
    const m = new THREE.Matrix4();
    const one = new THREE.Vector3(1, 1, 1);
    const seen = new Set<number>();
    for (const b of list) {
      seen.add(b.id);
      let q = this.quats.get(b.id);
      if (!q) {
        q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4 + b.id, b.id * 1.3, 0.2));
        this.quats.set(b.id, q);
      }
      const was = prev?.find((p) => p.id === b.id);
      if (was) {
        const dx = b.x - was.x;
        const dz = b.y - was.y;
        const d = Math.hypot(dx, dz);
        if (d > 1e-6) {
          const axis = new THREE.Vector3(dz, 0, -dx).normalize();
          q.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, d / R));
        }
      }
      const at = tableToScene(b.x, b.y);
      m.compose(new THREE.Vector3(at.x, R, at.z), q, one);
      this.balls.setMatrixAt(b.id, m);
    }
    m.makeScale(0, 0, 0);
    for (let id = 0; id < 16; id++) if (!seen.has(id)) this.balls.setMatrixAt(id, m);
    this.balls.instanceMatrix.needsUpdate = true;
    this.now = list.map((b) => ({ ...b }));
  }

  cueBall(): Ball | null {
    return this.now.find((b) => b.id === 0) ?? null;
  }

  setTint(engram: boolean): void {
    this.tint = engram ? this.tintTheirs : this.tint;
    const g = buildCue(engram ? this.tintTheirs : this.host.tokens.mine, this.cueMat);
    this.root.remove(this.cue);
    for (const c of this.cue.children) (c as THREE.Mesh).geometry?.dispose();
    this.cue = g;
    this.root.add(g);
  }

  showPockets(on: boolean, called: number | null = null): void {
    this.pocketRings.visible = on;
    const m = new THREE.Matrix4();
    pockets().forEach((p, i) => {
      const at = tableToScene(p.x, p.y);
      const s = called === null || called === p.id ? 1 : 0.6;
      m.compose(new THREE.Vector3(at.x, TABLE.railTop + 0.004, at.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), new THREE.Vector3(s, s, s));
      this.pocketRings.setMatrixAt(i, m);
    });
    this.pocketRings.instanceMatrix.needsUpdate = true;
  }

  showHand(on: boolean): void {
    this.handRing.visible = on;
  }

  private firstContact(from: THREE.Vector3, dir: THREE.Vector3): { t: number } | null {
    let best: { t: number } | null = null;
    for (const b of this.now) {
      if (b.id === 0) continue;
      const c = tableToScene(b.x, b.y);
      const oc = from.clone().sub(c);
      const bq = oc.dot(dir);
      const cq = oc.lengthSq() - 4 * R * R;
      const disc = bq * bq - cq;
      if (disc < 0) continue;
      const t = -bq - Math.sqrt(disc);
      if (t > 0 && (!best || t < best.t)) best = { t };
    }
    return best;
  }

  private dir(): THREE.Vector3 {
    const a = THREE.MathUtils.degToRad(this.aim);
    return new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
  }

  private layGuide(): void {
    const cb = this.cueBall();
    const show = this.guideOn && !!cb && this.phase.kind === "idle";
    this.guide.visible = show;
    this.ghost.visible = false;
    this.ring.visible = false;
    if (!show || !cb) return;
    const from = tableToScene(cb.x, cb.y).setY(0);
    const d = this.dir();
    const hit = this.firstContact(from, d);
    const len = Math.min(GUIDE.length, hit ? hit.t : GUIDE.length);
    const mid = from.clone().addScaledVector(d, R + (len - R) / 2);
    this.guide.scale.set(Math.max(0.001, len - R), 1, 1);
    this.guide.position.set(mid.x, 0.0012, mid.z);
    this.guide.rotation.set(-Math.PI / 2, 0, -THREE.MathUtils.degToRad(this.aim));
    if (hit && hit.t <= GUIDE.length) {
      const g = from.clone().addScaledVector(d, hit.t);
      this.ghost.position.set(g.x, R, g.z);
      this.ring.position.set(g.x, 0.0014, g.z);
      this.ghost.visible = true;
      this.ring.visible = true;
    }
  }

  private layCue(stroke: number, draw: number): void {
    const cb = this.cueBall();
    this.cue.visible = this.showCue && !!cb;
    if (!cb) return;
    const ball = tableToScene(cb.x, cb.y).setY(R);
    if (this.rig && this.stance) {
      const posed = strokePose(this.stance, stroke);
      applyPose(this.rig, posed.pose);
      this.rig.root.position.copy(posed.root);
      this.rig.root.rotation.y = posed.yaw;
      this.cue.position.copy(posed.tip);
      this.cue.lookAt(posed.tip.clone().add(posed.dir));
      return;
    }
    const d = this.dir();
    const elev = THREE.MathUtils.degToRad(4);
    const along = d.clone().multiplyScalar(Math.cos(elev)).addScaledVector(up, -Math.sin(elev));
    const tip = ball.clone().addScaledVector(along, -(R + 0.012 + draw));
    this.cue.position.copy(tip);
    this.cue.lookAt(tip.clone().add(along));
  }

  setEngram(on: boolean): void {
    if (on && !this.rig) {
      this.rig = buildRig(lookFor(character.get()), { merged: true });
      this.rig.root.name = "engram.rig";
      castRigShadows(this.rig.root);
      this.root.add(this.rig.root);
    }
    if (this.rig) this.rig.root.visible = on;
    if (!on) {
      this.stance = null;
      this.rest.visible = false;
    }
  }

  private standFor(angle: number): void {
    const cb = this.cueBall();
    if (!cb || !this.rig) return;
    const a = THREE.MathUtils.degToRad(angle);
    this.stance = stanceFor(tableToScene(cb.x, cb.y).setY(R), new THREE.Vector2(Math.cos(a), Math.sin(a)));
    const rest = this.stance.rest;
    this.rest.visible = !!rest;
    if (rest) {
      this.rest.position.copy(rest.head);
      this.rest.lookAt(rest.head.clone().add(rest.head.clone().sub(rest.handle)));
    }
  }

  private cameraGoal(): void {
    const cb = this.cueBall();
    const ball = cb ? tableToScene(cb.x, cb.y) : new THREE.Vector3();
    const C = CAMERA;
    this.lamp.visible = this.view !== "top";
    if (this.view === "top") {
      this.camGoal.pos.set(0, C.top.height, 0.0001);
      this.camGoal.look.set(0, 0, 0);
      return;
    }
    const d = this.dir();
    if (this.phase.kind === "roll") {
      const p = this.phase;
      const f = this.frameAt(p.replay, p.t);
      const c = new THREE.Vector3();
      for (const b of f) c.add(tableToScene(b.x, b.y));
      c.multiplyScalar(1 / Math.max(1, f.length));
      const back = d.clone().multiplyScalar(-C.roll.dist * Math.cos(C.roll.pitch));
      this.camGoal.pos.copy(c).add(back).setY(C.roll.dist * Math.sin(C.roll.pitch));
      this.camGoal.look.copy(c);
      return;
    }
    if (this.rig && this.rig.root.visible) {
      const right = new THREE.Vector3().crossVectors(d, up).normalize();
      const E = C.engram;
      const root = this.stance ? this.stance.root : ball.clone().addScaledVector(d, -E.near);
      const pts = [ball, ball.clone().addScaledVector(d, E.ahead), root.clone().setY(root.y + E.head), root.clone().setY(root.y + E.knee)];
      const box = new THREE.Box3().setFromPoints(pts);
      const centre = box.getCenter(new THREE.Vector3());
      const radius = Math.max(...pts.map((p) => p.distanceTo(centre)));
      const view = d.clone().multiplyScalar(-E.back).addScaledVector(right, E.side).addScaledVector(up, E.height).normalize();
      const fov = THREE.MathUtils.degToRad(this.host.camera.fov) / 2;
      this.camGoal.pos.copy(centre).addScaledVector(view, Math.max(E.min, (radius / Math.sin(fov)) * E.fit));
      this.camGoal.look.copy(centre);
      return;
    }
    const dist = C.behind.dist * this.zoom;
    this.camGoal.pos.copy(ball).addScaledVector(d, -dist * Math.cos(C.behind.pitch)).setY(dist * Math.sin(C.behind.pitch) + R);
    this.camGoal.look.copy(ball).addScaledVector(d, C.behind.ahead).setY(0);
  }

  private frameAt(r: Replay, t: number): Ball[] {
    const i = t * r.fps;
    const a = Math.min(r.frames.length - 1, Math.floor(i));
    const b = Math.min(r.frames.length - 1, a + 1);
    const k = i - a;
    const fa = r.frames[a];
    const fb = r.frames[b];
    const out: Ball[] = [];
    for (let j = 0; j + 2 < fa.length; j += 3) {
      const id = fa[j];
      let x = fa[j + 1];
      let y = fa[j + 2];
      for (let q = 0; q + 2 < fb.length; q += 3)
        if (fb[q] === id) {
          x += (fb[q + 1] - x) * k;
          y += (fb[q + 2] - y) * k;
          break;
        }
      out.push({ id, x, y });
    }
    return out;
  }

  startRoutine(replay: Replay, routineMs: number, seed: number, done: () => void): void {
    const base = routinePlan(seed, routineMs);
    this.setEngram(true);
    this.setTint(true);
    const first = this.frameAt(replay, 0);
    this.placeBalls(first, null);
    this.standFor(replay.angle);
    const r = rand(seed + 7);
    const off = between(r, [ROUTINE.sweepDeg[0], ROUTINE.sweepDeg[1]]) * (r() < 0.5 ? -1 : 1);
    const plan: Routine = { ...base, from: replay.angle + off, to: replay.angle, done, replay };
    if (this.host.reduced) {
      plan.orbit = 0.1;
      plan.settle = 0.1;
      plan.sweep = 0.1;
      plan.feathers = 0;
      plan.pause = 0.2;
    }
    this.phase = { kind: "routine", t: 0, total: routineSeconds(plan), plan };
    this.aim = plan.from;
    this.onPhase(this.phase);
    this.host.animate((dt) => this.step(dt));
  }

  roll(replay: Replay, done: () => void): void {
    this.phase = { kind: "roll", t: 0, replay, done };
    this.aim = replay.angle;
    this.placeBalls(this.frameAt(replay, 0), null);
    this.onPhase(this.phase);
    this.host.animate((dt) => this.step(dt));
  }

  private sounds(r: Replay, from: number, to: number): void {
    for (const e of r.events) {
      if (e.t < from || e.t >= to) continue;
      const g = Math.min(1, 0.25 + e.speed / 4);
      if (e.hit === "cue") playCue(SOUNDS.strike[(Math.random() * SOUNDS.strike.length) | 0], { gain: g });
      else if (e.hit === "ball") playCue(SOUNDS.clack[0], { gain: g, rate: 0.95 + Math.random() * 0.1 });
      else if (e.hit === "rail") playCue(SOUNDS.cushion[0], { gain: g * 0.8 });
      else if (e.hit === "pocket") playCue(SOUNDS.pocket[0], { gain: 0.6 });
    }
  }

  step(dt: number): boolean {
    const p = this.phase;
    if (p.kind === "routine") {
      const before = p.t;
      p.t += dt;
      const P = p.plan;
      const t = p.t;
      const tA = P.orbit + P.settle;
      const tB = tA + P.sweep;
      const tC = tB + P.feathers * P.featherS;
      const tD = tC + P.pause;
      if (t < tA) this.aim = P.from;
      else if (t < tB) this.aim = P.from + (P.to - P.from) * ease((t - tA) / P.sweep);
      else this.aim = P.to;
      let stroke = 0;
      if (t >= tB && t < tC) {
        const k = ((t - tB) % P.featherS) / P.featherS;
        stroke = -Math.sin(k * Math.PI) * (P.featherM / 0.12);
      } else if (t >= tC && t < tD) stroke = -1;
      else if (t >= tD) stroke = -1 + 2 * ease((t - tD) / P.stroke);
      this.layCue(Math.max(-1, Math.min(1, stroke)), 0);
      this.cameraGoal();
      this.follow(dt, t < P.orbit ? 2.2 : 3.5);
      this.onPhase(p);
      void before;
      if (t >= p.total) {
        const replay = P.replay;
        const done = P.done;
        this.roll(replay, done);
        return true;
      }
      this.layGuide();
      return true;
    }
    if (p.kind === "roll") {
      const before = p.t;
      p.t += dt;
      const end = (p.replay.frames.length - 1) / p.replay.fps;
      this.sounds(p.replay, before, p.t);
      this.placeBalls(this.frameAt(p.replay, Math.min(p.t, end)), this.now);
      if (this.rig && this.stance && p.t < 0.4) this.layCue(1, 0);
      else this.cue.visible = false;
      this.cameraGoal();
      this.follow(dt, 1 / CAMERA.roll.ease);
      if (p.t >= end + ROUTINE.beat) {
        this.phase = { kind: "idle" };
        this.setEngram(false);
        this.onPhase(this.phase);
        p.done();
        return false;
      }
      return true;
    }
    this.layGuide();
    this.layCue(0, this.draw);
    this.cameraGoal();
    return this.follow(dt, 6);
  }

  private follow(dt: number, rate: number): boolean {
    const k = this.host.reduced || dt === 0 ? 1 : 1 - Math.exp(-rate * dt);
    this.cam.pos.lerp(this.camGoal.pos, k);
    this.cam.look.lerp(this.camGoal.look, k);
    const c = this.host.camera;
    c.position.copy(this.cam.pos);
    c.up.set(0, 1, 0);
    if (this.view === "top") c.up.set(0, 0, -1);
    c.fov = this.view === "top" ? CAMERA.top.fov : CAMERA.behind.fov;
    c.updateProjectionMatrix();
    c.lookAt(this.cam.look);
    return this.cam.pos.distanceTo(this.camGoal.pos) > 0.002 || this.cam.look.distanceTo(this.camGoal.look) > 0.002;
  }

  refresh(): void {
    this.host.animate((dt) => this.step(dt));
  }

  snap(): void {
    this.cameraGoal();
    this.cam.pos.copy(this.camGoal.pos);
    this.cam.look.copy(this.camGoal.look);
    this.step(0);
    this.host.request();
  }

  tableFromScreen(nx: number, ny: number): { x: number; y: number } | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(nx, ny), this.host.camera);
    const p = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(up, -R), p)) return null;
    return { x: p.x + TABLE.w / 2, y: p.z + TABLE.h / 2 };
  }

  pocketAt(nx: number, ny: number): number | null {
    const t = this.tableFromScreen(nx, ny);
    if (!t) return null;
    let best: { id: number; d: number } | null = null;
    for (const p of pockets()) {
      const d = Math.hypot(p.x - t.x, p.y - t.y);
      if (d < 0.14 && (!best || d < best.d)) best = { id: p.id, d };
    }
    return best?.id ?? null;
  }

  dispose(): void {
    this.host.scene.remove(this.root);
  }
}
