import * as THREE from "three";
import { castRigShadows } from "../skill3d/rig";
import { ball, ring } from "../../../items/facet";
import { POOL_TONES } from "../../../scene/theme";
import { applyPose } from "../../../character/pose";
import { buildRig, type Rig } from "../../../character/rig";
import { lookFor } from "../../../character/outfit";
import { character } from "../../../settings/character";
import type { SkillHost } from "../skill3d/host";
import { playCue, preloadCues } from "../skill3d/sound";
import { ballAtlas, ballMaterial, buildBalls, buildCue, buildLamp, buildRest, buildTable, cueMaterial, pockets, tableToScene } from "./props";
import { stanceFor, strokePose, type Stance } from "./pose";
import { CAMERA, GUIDE, LIGHT, PACE, ROUTINE, SOUNDS, TABLE, contactGain, voiceGate } from "./rules";

export type Ball = { id: number; x: number; y: number };

export type ShotEvent = { t: number; hit: string; a: number; b: number; speed: number };

export type Replay = { frames: number[][]; fps: number; events: ShotEvent[]; angle: number; by: "owner" | "engram" };

export type View = "behind" | "top";

export type Phase = { kind: "idle" } | { kind: "routine"; t: number; total: number; plan: Routine } | { kind: "roll"; t: number; replay: Replay; done: () => void };

type Routine = { orbit: number; settle: number; sweep: number; feathers: number; featherS: number; featherM: number; pause: number; stroke: number; from: number; to: number; done: () => void; replay: Replay };

export type Aimed = { first: number | null; ghost: boolean };

export type Region = "aim" | "pull" | "ball";

const up = new THREE.Vector3(0, 1, 0);
const R = TABLE.ball;
const FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const ONE = new THREE.Vector3(1, 1, 1);
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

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
  const k = Math.max(ROUTINE.fit[0], Math.min(ROUTINE.fit[1], totalMs / 1000 / sum));
  return { ...base, orbit: base.orbit * k, settle: base.settle * k, sweep: base.sweep * k, featherS: base.featherS * k, pause: base.pause * k };
}

export function routineSeconds(p: Omit<Routine, "from" | "to" | "done" | "replay">): number {
  return p.orbit + p.settle + p.sweep + p.feathers * p.featherS + p.pause + p.stroke;
}

export function paceOf(r: Replay): Float32Array {
  const out = new Float32Array(r.frames.length);
  for (let i = 0; i < r.frames.length; i++) {
    const a = r.frames[i];
    const b = r.frames[Math.min(r.frames.length - 1, i + 1)];
    let top = 0;
    for (let j = 0; j + 2 < a.length; j += 3)
      for (let q = 0; q + 2 < b.length; q += 3)
        if (b[q] === a[j]) {
          top = Math.max(top, Math.hypot(b[q + 1] - a[j + 1], b[q + 2] - a[j + 2]) * r.fps);
          break;
        }
    let k = i + 1;
    while (k < r.frames.length && k <= i + 3) {
      const c = r.frames[k];
      if (c.length < a.length) top = Math.max(top, PACE.tailSpeed);
      k++;
    }
    out[i] = top;
  }
  return out;
}

export class PoolScene {
  readonly root = new THREE.Group();
  private balls: THREE.InstancedMesh;
  private quats = new Map<number, THREE.Quaternion>();
  private now: Ball[] = [];
  private spare: Ball[] = [];
  private cue: THREE.Group;
  private cueMine: THREE.Group;
  private cueTheirs: THREE.Group;
  private guide: THREE.Mesh;
  private objLine: THREE.Mesh;
  private cueLine: THREE.Mesh;
  private ghost: THREE.Mesh;
  private ring: THREE.Mesh;
  private flash: THREE.Mesh;
  private flashMat: THREE.MeshBasicMaterial;
  private guideWhite: THREE.MeshBasicMaterial;
  private guideWarn: THREE.MeshBasicMaterial;
  private handRing: THREE.Mesh;
  private pocketRings: THREE.InstancedMesh;
  private lamp: THREE.Group;
  private rest: THREE.Group;
  private rig: Rig | null = null;
  private stance: Stance | null = null;
  view: View = "behind";
  aim = 0;
  draw = 0;
  guideOn = true;
  showCue = true;
  legal: (id: number) => boolean = () => true;
  speed = 1;
  phase: Phase = { kind: "idle" };
  aimed: Aimed = { first: null, ghost: false };
  private thrust = -1;
  private flashT = -1;
  private pace: Float32Array = new Float32Array(0);
  private struck = false;
  private side = 1;
  private cam = { pos: new THREE.Vector3(0, 2, 2), look: new THREE.Vector3() };
  private camGoal = { pos: new THREE.Vector3(0, 2, 2), look: new THREE.Vector3() };
  private fov: number = CAMERA.behind.fov;
  zoom = 1;
  onPhase: (p: Phase) => void = () => {};
  onPocket: (ball: number, pocket: number) => void = () => {};
  readonly tick = (dt: number): boolean => this.step(dt);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = [0, 1, 2, 3, 4, 5, 6, 7].map(() => new THREE.Vector3());
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private plane = new THREE.Plane(up, -R);

  constructor(
    private host: SkillHost,
    tintMine: string,
    tintTheirs: string,
  ) {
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
    const cueMat = h.track(cueMaterial());
    this.cueMine = buildCue(tintMine, cueMat);
    this.cueTheirs = buildCue(tintTheirs, cueMat);
    for (const c of [this.cueMine, this.cueTheirs]) for (const o of c.children) if ((o as THREE.Mesh).geometry) h.track((o as THREE.Mesh).geometry);
    this.cueTheirs.visible = false;
    this.cue = this.cueMine;
    this.root.add(this.cueMine, this.cueTheirs);
    this.rest = buildRest(cueMat);
    this.rest.visible = false;
    this.root.add(this.rest);
    const glow = (color: string, o: number) => h.track(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: o, depthWrite: false }));
    this.guideWhite = glow(POOL_TONES.guide, GUIDE.opacity);
    this.guideWarn = glow(h.tokens.warning, GUIDE.opacity);
    const bar = h.track(new THREE.PlaneGeometry(1, GUIDE.width));
    bar.rotateX(-Math.PI / 2);
    bar.translate(0.5, 0, 0);
    const thin = h.track(new THREE.PlaneGeometry(1, GUIDE.width * 0.8));
    thin.rotateX(-Math.PI / 2);
    thin.translate(0.5, 0, 0);
    this.guide = new THREE.Mesh(bar, this.guideWhite);
    this.guide.name = "glow.guide";
    this.objLine = new THREE.Mesh(thin, glow(POOL_TONES.guide, GUIDE.stubOpacity));
    this.objLine.name = "glow.guide.object";
    this.cueLine = new THREE.Mesh(thin, glow(tintMine, GUIDE.stubOpacity));
    this.cueLine.name = "glow.guide.cue";
    this.root.add(this.guide, this.objLine, this.cueLine);
    this.ghost = new THREE.Mesh(h.track(ball(R)), glow(POOL_TONES.guide, 0.22));
    this.ghost.name = "glow.ghost";
    this.root.add(this.ghost);
    this.ring = new THREE.Mesh(h.track(ring(R * 0.96, R * 1.05, 8)), glow(POOL_TONES.guide, 0.85));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.name = "glow.ghost.ring";
    this.root.add(this.ring);
    this.handRing = new THREE.Mesh(h.track(ring(R * 1.35, R * 1.6, 8)), glow(tintMine, 0.9));
    this.handRing.rotation.x = -Math.PI / 2;
    this.handRing.visible = false;
    this.handRing.name = "glow.hand";
    this.root.add(this.handRing);
    this.flashMat = glow(tintMine, 0);
    this.flash = new THREE.Mesh(h.track(ring(0.05, 0.1, 8)), this.flashMat);
    this.flash.rotation.x = -Math.PI / 2;
    this.flash.visible = false;
    this.flash.name = "glow.pocket.flash";
    this.root.add(this.flash);
    this.pocketRings = new THREE.InstancedMesh(h.track(ring(0.07, 0.085, 8)), glow(h.tokens.warning, 0.95), 6);
    this.pocketRings.name = "glow.pockets";
    this.pocketRings.visible = false;
    this.root.add(this.pocketRings);
    this.showPockets(false);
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
    this.placeBalls(list, false);
  }

  placeCue(x: number, y: number): void {
    const c = this.now.find((b) => b.id === 0);
    if (c) {
      c.x = x;
      c.y = y;
    }
    this.placeBalls(this.now, false);
  }

  private placeBalls(list: Ball[], roll: boolean): void {
    const m = this.m;
    let seen = 0;
    for (const b of list) {
      seen |= 1 << b.id;
      let q = this.quats.get(b.id);
      if (!q) {
        q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4 + b.id, b.id * 1.3, 0.2));
        this.quats.set(b.id, q);
      }
      if (roll) {
        const was = this.now.find((p) => p.id === b.id);
        if (was) {
          const dx = b.x - was.x;
          const dz = b.y - was.y;
          const d = Math.hypot(dx, dz);
          if (d > 1e-6) q.premultiply(this.q.setFromAxisAngle(this.v[7].set(dz / d, 0, -dx / d), d / R));
        }
      }
      const at = this.v[6].set(b.x - TABLE.w / 2, R, b.y - TABLE.h / 2);
      m.compose(at, q, ONE);
      this.balls.setMatrixAt(b.id, m);
    }
    for (let id = 0; id < 16; id++) if (!(seen & (1 << id))) this.balls.setMatrixAt(id, HIDDEN);
    this.balls.instanceMatrix.needsUpdate = true;
    while (this.spare.length < list.length) this.spare.push({ id: 0, x: 0, y: 0 });
    const next = this.spare;
    next.length = list.length;
    for (let i = 0; i < list.length; i++) {
      next[i] = next[i] ?? { id: 0, x: 0, y: 0 };
      next[i].id = list[i].id;
      next[i].x = list[i].x;
      next[i].y = list[i].y;
    }
    this.spare = this.now;
    this.now = next;
  }

  cueBall(): Ball | null {
    return this.now.find((b) => b.id === 0) ?? null;
  }

  setTint(engram: boolean): void {
    this.cue = engram ? this.cueTheirs : this.cueMine;
    this.cueMine.visible = false;
    this.cueTheirs.visible = false;
  }

  showPockets(on: boolean, called: number | null = null): void {
    this.pocketRings.visible = on;
    pockets().forEach((p, i) => {
      const s = called === null || called === p.id ? 1 : 0.6;
      this.m.compose(this.v[0].set(p.x - TABLE.w / 2, TABLE.railTop + 0.004, p.y - TABLE.h / 2), FLAT, this.v[1].set(s, s, s));
      this.pocketRings.setMatrixAt(i, this.m);
    });
    this.pocketRings.instanceMatrix.needsUpdate = true;
  }

  showHand(on: boolean): void {
    this.handRing.visible = on;
    const cb = this.cueBall();
    if (on && cb) this.handRing.position.set(cb.x - TABLE.w / 2, 0.0016, cb.y - TABLE.h / 2);
  }

  private firstContact(fx: number, fz: number, dx: number, dz: number): { t: number; id: number } | null {
    let bestT = Infinity;
    let bestId = -1;
    for (const b of this.now) {
      if (b.id === 0) continue;
      const ox = fx - (b.x - TABLE.w / 2);
      const oz = fz - (b.y - TABLE.h / 2);
      const bq = ox * dx + oz * dz;
      const cq = ox * ox + oz * oz - 4 * R * R;
      const disc = bq * bq - cq;
      if (disc < 0) continue;
      const t = -bq - Math.sqrt(disc);
      if (t > 0 && t < bestT) {
        bestT = t;
        bestId = b.id;
      }
    }
    return bestId < 0 ? null : { t: bestT, id: bestId };
  }

  private toCushion(fx: number, fz: number, dx: number, dz: number): number {
    const hx = TABLE.w / 2 - R;
    const hz = TABLE.h / 2 - R;
    const tx = dx > 1e-9 ? (hx - fx) / dx : dx < -1e-9 ? (-hx - fx) / dx : Infinity;
    const tz = dz > 1e-9 ? (hz - fz) / dz : dz < -1e-9 ? (-hz - fz) / dz : Infinity;
    return Math.max(0, Math.min(tx, tz));
  }

  private bar(mesh: THREE.Mesh, x: number, z: number, dx: number, dz: number, len: number, y: number): void {
    mesh.visible = len > 0.002;
    mesh.position.set(x, y, z);
    mesh.rotation.set(0, -Math.atan2(dz, dx), 0);
    mesh.scale.set(Math.max(0.001, len), 1, 1);
  }

  private layGuide(): void {
    const cb = this.cueBall();
    const show = this.guideOn && !!cb && this.phase.kind === "idle" && this.thrust < 0;
    this.guide.visible = show;
    this.ghost.visible = false;
    this.ring.visible = false;
    this.objLine.visible = false;
    this.cueLine.visible = false;
    this.aimed.first = null;
    this.aimed.ghost = false;
    if (!show || !cb) return;
    const a = THREE.MathUtils.degToRad(this.aim);
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const fx = cb.x - TABLE.w / 2;
    const fz = cb.y - TABLE.h / 2;
    const hit = this.firstContact(fx, fz, dx, dz);
    const wall = this.toCushion(fx, fz, dx, dz);
    const len = hit ? Math.min(hit.t, wall + R) : wall;
    this.guide.material = hit && !this.legal(hit.id) ? this.guideWarn : this.guideWhite;
    this.bar(this.guide, fx + dx * R, fz + dz * R, dx, dz, len - R, 0.0012);
    if (!hit || hit.t > wall + R) return;
    this.aimed.first = hit.id;
    this.aimed.ghost = true;
    const gx = fx + dx * hit.t;
    const gz = fz + dz * hit.t;
    this.ghost.position.set(gx, R, gz);
    this.ring.position.set(gx, 0.0014, gz);
    this.ghost.visible = true;
    this.ring.visible = true;
    const ob = this.now.find((b) => b.id === hit.id);
    if (!ob) return;
    const ox = ob.x - TABLE.w / 2;
    const oz = ob.y - TABLE.h / 2;
    let nx = ox - gx;
    let nz = oz - gz;
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl;
    nz /= nl;
    const cut = dx * nx + dz * nz;
    this.bar(this.objLine, ox + nx * R, oz + nz * R, nx, nz, Math.min(GUIDE.object * (0.35 + 0.65 * cut), this.toCushion(ox, oz, nx, nz)), 0.0013);
    let tx = dx - nx * cut;
    let tz = dz - nz * cut;
    const tl = Math.hypot(tx, tz);
    if (tl > 0.08) {
      tx /= tl;
      tz /= tl;
      this.bar(this.cueLine, gx + tx * R, gz + tz * R, tx, tz, Math.min(GUIDE.cue * tl, this.toCushion(gx, gz, tx, tz)), 0.0013);
    }
  }

  private layCue(stroke: number, draw: number): void {
    const cb = this.cueBall();
    this.cue.visible = this.showCue && !!cb;
    if (!cb) return;
    if (this.rig && this.stance) {
      const posed = strokePose(this.stance, stroke);
      applyPose(this.rig, posed.pose);
      this.rig.root.position.copy(posed.root);
      this.rig.root.rotation.y = posed.yaw;
      this.cue.position.copy(posed.tip);
      this.cue.lookAt(this.v[5].copy(posed.tip).add(posed.dir));
      return;
    }
    const a = THREE.MathUtils.degToRad(this.aim);
    const elev = THREE.MathUtils.degToRad(4);
    const along = this.v[4].set(Math.cos(a) * Math.cos(elev), -Math.sin(elev), Math.sin(a) * Math.cos(elev));
    const tip = this.v[5].set(cb.x - TABLE.w / 2, R, cb.y - TABLE.h / 2).addScaledVector(along, -(R + 0.012 + draw));
    this.cue.position.copy(tip);
    this.cue.lookAt(tip.add(along));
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
    const C = CAMERA;
    const ball = this.v[0].set(cb ? cb.x - TABLE.w / 2 : 0, 0, cb ? cb.y - TABLE.h / 2 : 0);
    this.lamp.visible = this.view !== "top";
    if (this.view === "top") {
      this.camGoal.pos.set(0, C.top.height, 0.0001);
      this.camGoal.look.set(0, 0, 0);
      this.fov = C.top.fov;
      return;
    }
    const a = THREE.MathUtils.degToRad(this.aim);
    const d = this.v[1].set(Math.cos(a), 0, Math.sin(a));
    if (this.phase.kind === "roll") {
      const O = C.overview;
      this.camGoal.pos.set(0, O.height, this.side * O.back);
      this.camGoal.look.set(0, O.look, this.side * O.lean);
      this.fov = O.fov;
      return;
    }
    if (this.rig && this.rig.root.visible) {
      const right = this.v[2].crossVectors(d, up).normalize();
      const E = C.engram;
      const root = this.stance ? this.stance.root : this.v[3].copy(ball).addScaledVector(d, -E.near);
      const pts = [ball.clone(), ball.clone().addScaledVector(d, E.ahead), root.clone().setY(root.y + E.head), root.clone().setY(root.y + E.knee)];
      const box = new THREE.Box3().setFromPoints(pts);
      const centre = box.getCenter(new THREE.Vector3());
      const radius = Math.max(...pts.map((p) => p.distanceTo(centre)));
      const view = d.clone().multiplyScalar(-E.back).addScaledVector(right, E.side).addScaledVector(up, E.height).normalize();
      this.fov = C.behind.fov;
      const fov = THREE.MathUtils.degToRad(this.fov) / 2;
      this.camGoal.pos.copy(centre).addScaledVector(view, Math.max(E.min, (radius / Math.sin(fov)) * E.fit));
      this.camGoal.look.copy(centre);
      return;
    }
    const dist = C.behind.dist * this.zoom;
    this.camGoal.pos.copy(ball).addScaledVector(d, -dist * Math.cos(C.behind.pitch)).setY(dist * Math.sin(C.behind.pitch) + R);
    this.camGoal.look.copy(ball).addScaledVector(d, C.behind.ahead).setY(0);
    this.fov = C.behind.fov;
  }

  private frame: Ball[] = [];

  private frameAt(r: Replay, t: number): Ball[] {
    const i = Math.max(0, t * r.fps);
    const a = Math.min(r.frames.length - 1, Math.floor(i));
    const b = Math.min(r.frames.length - 1, a + 1);
    const k = i - a;
    const fa = r.frames[a];
    const fb = r.frames[b];
    const out = this.frame;
    let n = 0;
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
      const o = out[n] ?? (out[n] = { id: 0, x: 0, y: 0 });
      o.id = id;
      o.x = x;
      o.y = y;
      n++;
    }
    out.length = n;
    return out;
  }

  strike(): void {
    if (this.phase.kind !== "idle") return;
    this.thrust = 0;
    this.struck = true;
    playCue(SOUNDS.strike[(Math.random() * SOUNDS.strike.length) | 0], { gain: 0.4 + this.draw * 2 });
    this.refresh();
  }

  unstrike(): void {
    this.thrust = -1;
    this.struck = false;
    this.draw = 0;
    this.refresh();
  }

  startRoutine(replay: Replay, routineMs: number, seed: number, done: () => void): void {
    const base = routinePlan(seed, routineMs);
    this.speed = 1;
    this.setEngram(true);
    this.setTint(true);
    this.showCue = true;
    this.placeBalls(this.frameAt(replay, 0), false);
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
    this.refresh();
  }

  roll(replay: Replay, done: () => void): void {
    this.phase = { kind: "roll", t: 0, replay, done };
    this.aim = replay.angle;
    this.thrust = -1;
    const a = THREE.MathUtils.degToRad(replay.angle);
    const cb = replay.frames[0];
    const cz = cb ? cb[2] - TABLE.h / 2 : 0;
    this.side = Math.abs(Math.sin(a)) > 0.35 ? (Math.sin(a) > 0 ? -1 : 1) : cz >= 0 ? 1 : -1;
    this.placeBalls(this.frameAt(replay, 0), false);
    this.pace = paceOf(replay);
    this.onPhase(this.phase);
    this.refresh();
  }

  skip(): void {
    const p = this.phase;
    if (p.kind === "routine") p.t = Math.max(p.t, p.total);
    else if (p.kind === "roll") this.speed = PACE.skip;
    this.refresh();
  }

  private clacks = voiceGate();

  private sounds(r: Replay, from: number, to: number): void {
    const quiet = this.speed > 1;
    for (const e of r.events) {
      if (e.t < from || e.t >= to) continue;
      const g = contactGain(e.speed);
      if (e.hit === "pocket") {
        playCue(SOUNDS.pocket[0], { gain: 0.6 });
        this.flashAt(e.b);
        this.onPocket(e.a, e.b);
      }
      if (quiet) continue;
      if (e.hit === "cue" && !this.struck) playCue(SOUNDS.strike[(Math.random() * SOUNDS.strike.length) | 0], { gain: g });
      else if (e.hit === "ball" && this.clacks(e.t)) playCue(SOUNDS.clack[0], { gain: g, rate: 0.95 + Math.random() * 0.1 });
      else if (e.hit === "rail") playCue(SOUNDS.cushion[0], { gain: g * 0.8 });
    }
  }

  private flashAt(pocket: number): void {
    const p = pockets().find((q) => q.id === pocket);
    if (!p) return;
    this.flash.position.set(p.x - TABLE.w / 2, TABLE.railTop + 0.006, p.y - TABLE.h / 2);
    this.flashT = 0;
  }

  private stepFlash(dt: number): boolean {
    if (this.flashT < 0) {
      this.flash.visible = false;
      return false;
    }
    this.flashT += dt;
    const k = this.flashT / PACE.flash;
    this.flash.visible = k < 1;
    this.flashMat.opacity = Math.max(0, 1 - k) * 0.95;
    const s = 1 + k * 0.8;
    this.flash.scale.set(s, s, s);
    if (k >= 1) this.flashT = -1;
    return k < 1;
  }

  step(dt: number): boolean {
    const p = this.phase;
    const flashing = this.stepFlash(dt);
    if (p.kind === "routine") {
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
      this.follow(dt, t < P.orbit ? 3 : 4.5);
      this.onPhase(p);
      if (t >= p.total) {
        this.roll(P.replay, P.done);
        return true;
      }
      this.layGuide();
      return true;
    }
    if (p.kind === "roll") {
      const before = p.t;
      const fi = Math.min(this.pace.length - 1, Math.floor(p.t * p.replay.fps));
      const tail = this.speed === 1 && fi >= 0 && this.pace[fi] < PACE.tailSpeed ? PACE.tailRate : 1;
      p.t += dt * this.speed * tail;
      const end = (p.replay.frames.length - 1) / p.replay.fps;
      this.sounds(p.replay, before, p.t);
      this.placeBalls(this.frameAt(p.replay, Math.min(p.t, end)), true);
      if (this.rig && this.stance && p.t < 0.4) this.layCue(1, 0);
      else if (p.t < PACE.cueHold && !this.rig) this.layCue(0, -PACE.thrustM);
      else this.cue.visible = false;
      this.cameraGoal();
      this.follow(dt, PACE.overviewRate);
      if (p.t >= end + (this.speed > 1 ? 0 : PACE.beat)) {
        this.phase = { kind: "idle" };
        this.speed = 1;
        this.struck = false;
        this.draw = 0;
        this.setEngram(false);
        this.setTint(false);
        this.onPhase(this.phase);
        p.done();
        return true;
      }
      return true;
    }
    let striking = false;
    if (this.thrust >= 0) {
      this.thrust += dt;
      const k = Math.min(1, this.thrust / PACE.thrust);
      this.layCue(0, this.draw + (-PACE.thrustM - this.draw) * k * k);
      striking = true;
    } else this.layCue(0, this.draw);
    this.layGuide();
    this.cameraGoal();
    return this.follow(dt, PACE.aimRate) || flashing || striking;
  }

  private follow(dt: number, rate: number): boolean {
    const near = this.phase.kind === "idle" && this.cam.pos.distanceTo(this.camGoal.pos) < CAMERA.snap && this.cam.look.distanceTo(this.camGoal.look) < CAMERA.snap;
    const k = this.host.reduced || dt === 0 || near ? 1 : 1 - Math.exp(-rate * dt);
    this.cam.pos.lerp(this.camGoal.pos, k);
    this.cam.look.lerp(this.camGoal.look, k);
    const c = this.host.camera;
    c.position.copy(this.cam.pos);
    c.up.set(0, 1, 0);
    if (this.view === "top") c.up.set(0, 0, -1);
    if (c.fov !== this.fov) {
      c.fov = this.fov;
      c.updateProjectionMatrix();
    }
    c.lookAt(this.cam.look);
    return this.cam.pos.distanceToSquared(this.camGoal.pos) > 4e-6 || this.cam.look.distanceToSquared(this.camGoal.look) > 4e-6;
  }

  refresh(): void {
    this.host.animate(this.tick);
  }

  snap(): void {
    this.cameraGoal();
    this.cam.pos.copy(this.camGoal.pos);
    this.cam.look.copy(this.camGoal.look);
    this.step(0);
    this.host.request();
  }

  tableFromScreen(nx: number, ny: number): { x: number; y: number } | null {
    this.ray.setFromCamera(this.ndc.set(nx, ny), this.host.camera);
    const p = this.v[7];
    if (!this.ray.ray.intersectPlane(this.plane, p)) return null;
    return { x: p.x + TABLE.w / 2, y: p.z + TABLE.h / 2 };
  }

  nearCue(nx: number, ny: number): boolean {
    const t = this.tableFromScreen(nx, ny);
    const cb = this.cueBall();
    return !!t && !!cb && Math.hypot(t.x - cb.x, t.y - cb.y) < R * GUIDE.grab;
  }

  regionAt(nx: number, ny: number, hand: boolean): Region {
    if (hand && this.nearCue(nx, ny)) return "ball";
    const cb = this.cueBall();
    if (this.view === "top" || !cb) return "aim";
    const p = this.v[6].set(cb.x - TABLE.w / 2, R, cb.y - TABLE.h / 2).project(this.host.camera);
    return ny < p.y - GUIDE.pullGap && Math.abs(nx - p.x) < GUIDE.pullBand ? "pull" : "aim";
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
