import * as THREE from "three";
import { castRigShadows } from "../skill3d/rig";
import { ring } from "../../../items/facet";
import { applyPose } from "../../../character/pose";
import { buildRig, type Rig } from "../../../character/rig";
import { lookFor } from "../../../character/outfit";
import { character } from "../../../settings/character";
import { mat } from "../../../items/kit";
import type { SkillHost } from "../skill3d/host";
import { loopCue, playCue, preloadCues, type LoopHandle } from "../skill3d/sound";
import { buildBall, buildLanes, buildMasking, buildPins, buildSweep, boardX, laneX, pinMaterial, pinSpots, placePin } from "./props";
import { deliveryPose } from "./pose";
import { AIM_GUIDE, APPROACH, BALL, BOWL_PACE, BOWL_SOUNDS, CAM, LANE, PINSETTER } from "./rules";
import { BOWL_TONES } from "../../../scene/theme";

export type BowlEvent = { t: number; cue: string; n: number; speed: number };

export type Roll = { ball: number[]; pins: number[][]; pinsFrom: number; fps: number; events: BowlEvent[]; stand: number; left: boolean; by: "owner" | "engram"; before: boolean[]; after: boolean[]; routine?: number };

export type Rack = { standing: boolean[]; at: number[][] };

export type Phase = { kind: "idle" } | { kind: "release"; t: number } | { kind: "approach"; t: number; total: number; engram: boolean } | { kind: "roll"; t: number } | { kind: "sweep"; t: number };

const up = new THREE.Vector3(0, 1, 0);
const LANES = 3;

function ease(t: number): number {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
}

export function hookShift(z: number, hook: number, power: number): number {
  const H = AIM_GUIDE.hook;
  if (z <= H.from) return 0;
  const k = (z - H.from) / (H.at - H.from);
  return -hook * Math.max(0, H.base - H.perPower * power) * k * k;
}

function chevron(): THREE.BufferGeometry {
  const w = AIM_GUIDE.chevronW;
  const l = AIM_GUIDE.chevronL;
  const t = AIM_GUIDE.chevronT;
  const pts = [
    [-w, 0],
    [0, -l],
    [w, 0],
    [w - t, 0],
    [0, -l + t * 1.6],
    [-w + t, 0],
  ];
  const tri = [0, 1, 4, 0, 4, 5, 1, 2, 3, 1, 3, 4];
  const pos: number[] = [];
  for (const i of tri) pos.push(pts[i][0], 0, pts[i][1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export class BowlingScene {
  readonly root = new THREE.Group();
  private pins: THREE.InstancedMesh;
  private ballOwner: THREE.Group;
  private ballEngram: THREE.Group;
  private ball: THREE.Group;
  private sweep: THREE.Group;
  private rig: Rig | null = null;
  private targetRing: THREE.Mesh;
  private arrows: THREE.InstancedMesh;
  private rolling: LoopHandle | null = null;
  phase: Phase = { kind: "idle" };
  lay = 19;
  target = 15;
  hook = 0.45;
  power = 0.55;
  left = false;
  stand = 25;
  speed = 1;
  private standing: boolean[] = Array(10).fill(true);
  private placed: number[][] = pinSpots().map(([x, y]) => [x, y]);
  private shown: boolean[] = Array(10).fill(true);
  private roll: Roll | null = null;
  private done: () => void = () => {};
  private camMode: "setup" | "behind" | "follow" | "pins" = "setup";
  private cam = { pos: new THREE.Vector3(0, 2, 7), look: new THREE.Vector3(0, 0, -8) };
  private goal = { pos: new THREE.Vector3(0, 2, 7), look: new THREE.Vector3(0, 0, -8) };
  private fov: number = CAM.setup.fov;
  private settled = false;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = [0, 1, 2, 3].map(() => new THREE.Vector3());
  private col = new THREE.Color();
  private tint: THREE.Color;
  private warn: THREE.Color;
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private plane = new THREE.Plane(up, 0);
  readonly tick = (dt: number): boolean => this.step(dt);
  onPhase: (p: Phase) => void = () => {};
  onImpact: () => void = () => {};
  onRack: (standing: boolean[]) => void = () => {};
  nextRack: () => Rack | null = () => null;
  private plan: { from: number[] | null; keep: boolean[]; next: Rack; renew: boolean } | null = null;

  constructor(
    private host: SkillHost,
    mine: string,
    theirs: string,
  ) {
    const h = host;
    this.tint = new THREE.Color(mine);
    this.warn = new THREE.Color(host.tokens.warning);
    h.scene.add(this.root);
    h.scene.fog = new THREE.Fog(h.tokens.backdrop, 18, 36);
    const lanes = buildLanes(LANES, [mine, BOWL_TONES.laneGlow, BOWL_TONES.laneGlow]);
    for (const t of lanes.textures) h.track(t);
    this.root.add(lanes.group);
    this.root.add(buildMasking(LANES, [mine, theirs, theirs]));
    const floor = new THREE.Mesh(h.track(new THREE.PlaneGeometry(12, 7)), mat(BOWL_TONES.floor, { rough: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -0.012, 7.2);
    floor.name = "room.floor";
    this.root.add(floor);
    this.pins = buildPins(LANES * 10, h.track(pinMaterial()));
    h.track(this.pins.geometry);
    this.root.add(this.pins);
    const own = buildBall(mine);
    const their = buildBall(theirs);
    for (const b of [own, their]) {
      h.track(b.texture);
      for (const m of b.materials) h.track(m);
    }
    for (const b of [own, their]) for (const c of b.group.children) c.rotation.y = Math.PI / 2;
    this.ballOwner = own.group;
    this.ballEngram = their.group;
    this.ball = this.ballOwner;
    this.root.add(this.ballOwner, this.ballEngram);
    this.ballEngram.visible = false;
    this.sweep = buildSweep();
    this.sweep.position.set(0, BOWL_PACE.sweepUp, -(LANE.head - PINSETTER.front));
    this.root.add(this.sweep);
    const glow = h.track(new THREE.MeshBasicMaterial({ color: mine, transparent: true, opacity: 0.95, depthWrite: false }));
    this.targetRing = new THREE.Mesh(h.track(ring(0.06, 0.095, 8)), glow);
    this.targetRing.rotation.x = -Math.PI / 2;
    this.targetRing.name = "glow.target";
    this.root.add(this.targetRing);
    const arrowMat = h.track(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.arrows = new THREE.InstancedMesh(h.track(chevron()), arrowMat, AIM_GUIDE.count);
    this.arrows.name = "glow.aim";
    this.arrows.frustumCulled = false;
    for (let i = 0; i < AIM_GUIDE.count; i++) this.arrows.setColorAt(i, this.tint);
    this.root.add(this.arrows);
    h.scene.add(new THREE.HemisphereLight(BOWL_TONES.hemiSky, BOWL_TONES.hemiGround, 0.75));
    const key = new THREE.DirectionalLight(BOWL_TONES.key, 1.1);
    key.position.set(2, 6, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -3, right: 3, top: 6, bottom: -6 });
    h.scene.add(key);
    const deck = new THREE.SpotLight(BOWL_TONES.deckLight, 60, 6, 0.75, 0.5, 1.4);
    deck.position.set(0, 1.4, -LANE.head + 0.7);
    deck.target.position.set(0, 0, -LANE.head - 0.5);
    deck.castShadow = true;
    deck.shadow.mapSize.set(512, 512);
    h.scene.add(deck, deck.target);
    for (const z of [-4, -9, -14]) {
      const l = new THREE.PointLight(BOWL_TONES.strip, 2.2, 7, 1.6);
      l.position.set(0, 2.4, z);
      h.scene.add(l);
    }
    preloadCues(Object.values(BOWL_SOUNDS).flat());
    this.layPins();
  }

  setRack(standing: boolean[], placed: number[][]): void {
    this.respot({ standing, at: pinSpots().map((spot, i) => placed[i] ?? spot) });
    this.layPins();
  }

  rack(): boolean[] {
    return [...this.shown];
  }

  private respot(rack: Rack): void {
    this.standing = [...rack.standing];
    this.placed = rack.at.map((p) => [...p]);
    this.onRack([...this.standing]);
  }

  private layPins(frame: number[] | null = null): void {
    const spots = pinSpots();
    for (let i = 0; i < 10; i++) {
      if (frame) {
        const x = frame[i * 4];
        const y = frame[i * 4 + 1];
        const tilt = frame[i * 4 + 2];
        const dir = frame[i * 4 + 3];
        this.shown[i] = Number.isFinite(x);
        placePin(this.pins, i, 0, Number.isFinite(x) ? { x, y, tilt, dir, lift: tilt > 1.2 ? 0.06 * (tilt / (Math.PI / 2)) : 0 } : null);
      } else {
        this.shown[i] = this.standing[i];
        placePin(this.pins, i, 0, this.standing[i] ? { x: this.placed[i]?.[0] ?? spots[i][0], y: this.placed[i]?.[1] ?? spots[i][1], tilt: 0, dir: 0 } : null);
      }
    }
    for (let l = 1; l < LANES; l++) for (let i = 0; i < 10; i++) placePin(this.pins, l * 10 + i, laneX(l), { x: spots[i][0], y: spots[i][1], tilt: 0, dir: 0 });
    this.pins.instanceMatrix.needsUpdate = true;
  }

  layX(): number {
    return boardX(this.lay, this.left);
  }

  private layAim(show: boolean): void {
    this.targetRing.visible = show;
    this.arrows.visible = show;
    if (!show) return;
    const bx = this.layX();
    const tx = boardX(this.target, this.left);
    this.targetRing.position.set(tx, 0.002, -LANE.arrowTarget);
    const slope = (tx - bx) / LANE.arrowTarget;
    const n = AIM_GUIDE.count;
    const side = this.left ? -1 : 1;
    const edge = LANE.width / 2 - BALL.radius;
    for (let i = 0; i < n; i++) {
      const k = (i + 0.6) / n;
      const z = AIM_GUIDE.from + (LANE.head - 0.6 - AIM_GUIDE.from) * Math.pow(k, AIM_GUIDE.spread);
      const x0 = bx + slope * z + side * hookShift(z, this.hook, this.power);
      const z1 = z + 0.25;
      const x1 = bx + slope * z1 + side * hookShift(z1, this.hook, this.power);
      const out = Math.abs(x0) > edge;
      const x = Math.max(-edge - LANE.gutter * 0.6, Math.min(edge + LANE.gutter * 0.6, x0));
      const yaw = Math.atan2(-(x1 - x0), 0.25);
      const s = AIM_GUIDE.grow[0] + (AIM_GUIDE.grow[1] - AIM_GUIDE.grow[0]) * k;
      this.q.setFromAxisAngle(up, yaw);
      this.m.compose(this.v[0].set(x, 0.003, -z), this.q, this.v[1].set(s, 1, s));
      this.arrows.setMatrixAt(i, this.m);
      const H = AIM_GUIDE.hook.from;
      const fade = z > H ? AIM_GUIDE.fadeHook * (1 - (z - H) / (LANE.head - H)) + 0.15 : 1 - k * 0.3;
      this.arrows.setColorAt(i, this.col.copy(out ? this.warn : this.tint).multiplyScalar(out ? 0.9 : Math.max(0, fade)));
    }
    this.arrows.instanceMatrix.needsUpdate = true;
    if (this.arrows.instanceColor) this.arrows.instanceColor.needsUpdate = true;
  }

  private restBall(lift: number): void {
    this.ballOwner.position.set(this.layX(), BALL.radius + lift, BOWL_PACE.restZ);
    this.ballOwner.rotation.set(0, 0, 0);
  }

  private setEngram(on: boolean): void {
    if (on && !this.rig) {
      this.rig = buildRig(lookFor(character.get()), { merged: true });
      this.rig.root.name = "engram.rig";
      castRigShadows(this.rig.root);
      this.root.add(this.rig.root);
    }
    if (this.rig) this.rig.root.visible = on;
  }

  idle(mine: boolean, engram: boolean): void {
    this.phase = { kind: "idle" };
    this.ball = engram ? this.ballEngram : this.ballOwner;
    this.ballOwner.visible = !engram && mine;
    this.ballEngram.visible = false;
    this.setEngram(engram);
    if (engram && this.rig) {
      const d = deliveryPose(0, this.v[2].set(boardX(this.stand), 0, APPROACH.start), Math.PI);
      applyPose(this.rig, d.pose);
      this.rig.root.position.copy(d.root);
      this.rig.root.rotation.y = d.yaw;
    }
    this.camMode = engram ? "behind" : "setup";
    this.layAim(mine);
    if (mine) this.restBall(0);
    this.sweep.position.y = BOWL_PACE.sweepUp;
  }

  release(): void {
    if (this.phase.kind !== "idle") return;
    this.phase = { kind: "release", t: 0 };
    this.layAim(false);
    this.onPhase(this.phase);
    this.refresh();
  }

  unrelease(mine: boolean): void {
    this.idle(mine, false);
    this.onPhase(this.phase);
    this.refresh();
  }

  beginApproach(totalS: number): void {
    this.phase = { kind: "approach", t: 0, total: this.host.reduced ? 0.3 : totalS, engram: true };
    this.ball = this.ballEngram;
    this.ballEngram.visible = true;
    this.ballOwner.visible = false;
    this.setEngram(true);
    this.camMode = "behind";
    this.layAim(false);
    this.onPhase(this.phase);
    this.refresh();
  }

  play(roll: Roll, done: () => void): void {
    this.roll = roll;
    this.done = done;
    this.speed = 1;
    this.settled = false;
    this.plan = null;
    this.respot({ standing: roll.before, at: rackAt(roll.pins[0]) });
    this.layPins(null);
    this.refresh();
    if (roll.by === "engram" && this.phase.kind !== "approach") {
      this.stand = roll.stand;
      this.beginApproach(roll.routine || BOWL_PACE.approach);
    } else if (this.phase.kind !== "approach") this.startRoll();
  }

  skip(): void {
    const p = this.phase;
    if (p.kind === "approach") p.t = p.total;
    else if (p.kind === "roll" || p.kind === "sweep") this.speed = BOWL_PACE.skip;
    this.refresh();
  }

  private startRoll(): void {
    this.phase = { kind: "roll", t: 0 };
    this.camMode = "follow";
    if (this.roll?.by === "owner") {
      this.ball = this.ballOwner;
      this.ballOwner.visible = true;
      this.ballEngram.visible = false;
    }
    this.onPhase(this.phase);
    this.rolling = loopCue(BOWL_SOUNDS.roll[0], { gain: 0.5, rate: BOWL_PACE.ball });
    this.refresh();
  }

  private ballAt(r: Roll, t: number, out: THREE.Vector3): boolean {
    const n = r.ball.length / 2;
    const i = t * r.fps;
    if (i >= n - 1) return false;
    const a = Math.floor(i);
    const k = i - a;
    const x = r.ball[a * 2] + (r.ball[a * 2 + 2] - r.ball[a * 2]) * k;
    const y = r.ball[a * 2 + 1] + (r.ball[a * 2 + 3] - r.ball[a * 2 + 1]) * k;
    out.set(x, BALL.radius, -y);
    return true;
  }

  private spin(dist: number): void {
    this.ball.rotateOnWorldAxis(this.v[3].set(1, 0, 0), -dist / BALL.radius);
  }

  private endOf(r: Roll): number {
    const pinsEnd = r.pinsFrom + Math.min(r.pins.length / r.fps, BOWL_PACE.pinHold);
    return Math.max(pinsEnd, r.pins.length ? 0 : r.ball.length / 2 / r.fps);
  }

  step(dt: number): boolean {
    const p = this.phase;
    if (p.kind === "release") {
      p.t += dt;
      const k = Math.min(1, p.t / BOWL_PACE.release);
      this.ballOwner.position.set(this.layX(), BALL.radius + Math.sin(k * Math.PI) * 0.04, BOWL_PACE.restZ - ease(k) * (BOWL_PACE.restZ - 0.05));
      this.goalFor();
      this.follow(dt, 4);
      return true;
    }
    if (p.kind === "approach") {
      p.t += dt;
      const k = p.t / p.total;
      const phaseKey = Math.min(5, k * 5.2);
      if (this.rig) {
        const d = deliveryPose(phaseKey, this.v[2].set(boardX(this.stand), 0, APPROACH.start), Math.PI);
        applyPose(this.rig, d.pose);
        this.rig.root.position.copy(d.root);
        this.rig.root.rotation.y = d.yaw;
        this.ball.position.copy(d.ball);
        const stepIdx = Math.floor(phaseKey);
        if (stepIdx !== Math.floor(Math.min(5, ((p.t - dt) / p.total) * 5.2)) && stepIdx >= 1 && stepIdx <= 4) playCue(BOWL_SOUNDS.step[stepIdx - 1], { gain: 0.25 });
      }
      this.goalFor();
      this.follow(dt, 3.5);
      this.onPhase(p);
      if (k >= 1 && this.roll) this.startRoll();
      return true;
    }
    if (p.kind === "roll" && this.roll) {
      const r = this.roll;
      const before = p.t;
      const rate = (p.t < r.pinsFrom - BOWL_PACE.slowBefore ? BOWL_PACE.ball : 1) * this.speed;
      p.t += dt * rate;
      const at = this.v[0];
      const was = this.v[1].copy(this.ball.position);
      if (this.ballAt(r, p.t, at)) {
        this.ball.position.copy(at);
        this.spin(was.distanceTo(at));
        this.ball.visible = true;
        if (at.z < -LANE.head + CAM.pinsFrom) this.camMode = "pins";
      } else {
        this.ball.visible = false;
        this.rolling?.stop();
        this.rolling = null;
        this.camMode = "pins";
      }
      const end = this.endOf(r);
      const pt = Math.min(p.t, end) - r.pinsFrom;
      if (pt >= 0 && r.pins.length) {
        const i = Math.min(r.pins.length - 1, Math.floor(pt * r.fps));
        this.layPins(p.t >= end ? r.pins[r.pins.length - 1] : r.pins[i]);
      }
      if (this.speed === 1) for (const e of r.events) if (e.t >= before && e.t < p.t) this.cueFor(e);
      if (!this.settled && p.t >= r.pinsFrom + BOWL_PACE.callAfter) {
        this.settled = true;
        this.onImpact();
      }
      this.goalFor();
      this.follow(dt, this.camMode === "pins" ? 4 : 5);
      if (p.t >= end) {
        if (!this.settled) {
          this.settled = true;
          this.onImpact();
        }
        if (r.pins.length) this.layPins(r.pins[r.pins.length - 1]);
        this.rolling?.stop();
        this.rolling = null;
        const last = r.pins.length ? r.pins[r.pins.length - 1] : null;
        const next = this.nextRack() ?? { standing: r.after, at: rackAt(last ?? undefined) };
        const keep = r.after.map((up, i) => up && next.standing[i]);
        const renew = next.standing.some((up, i) => up !== keep[i]);
        this.plan = { from: last, keep: renew ? Array(10).fill(false) : keep, next, renew };
        this.onRack(r.after);
        this.phase = { kind: "sweep", t: 0 };
        playCue(BOWL_SOUNDS.sweep[0], { gain: 0.3 });
        this.onPhase(this.phase);
      }
      return true;
    }
    if (p.kind === "sweep") {
      p.t += dt * this.speed;
      const u = this.host.reduced ? 1 : Math.min(1, p.t / BOWL_PACE.sweep);
      this.pinsetter(u);
      this.goalFor();
      this.follow(dt, 3);
      if (u >= 1) {
        const next = this.plan?.next;
        this.plan = null;
        this.sweep.position.set(0, BOWL_PACE.sweepUp, -(LANE.head - PINSETTER.front));
        if (next) this.respot(next);
        this.layPins(null);
        this.phase = { kind: "idle" };
        this.speed = 1;
        this.onPhase(this.phase);
        const d = this.done;
        this.done = () => {};
        d();
        return true;
      }
      return true;
    }
    this.goalFor();
    return this.follow(dt, 5);
  }

  private pinsetter(u: number): void {
    const plan = this.plan;
    if (!plan) return;
    const P = PINSETTER;
    const span = (w: [number, number]) => ease(Math.max(0, Math.min(1, (u - w[0]) / (w[1] - w[0]))));
    const spots = pinSpots();
    const front = LANE.head - P.front;
    const pit = spots[9][1] + P.pit;
    const drop = span(P.drop);
    const rise = span(P.rise);
    const push = span(P.push);
    const barY = front + (pit - front) * push * (1 - rise);
    this.sweep.position.set(0, BOWL_PACE.sweepUp + (P.barLow - BOWL_PACE.sweepUp) * (drop - rise), -barY);
    const lifted = P.liftM * (span(P.lift) - span(P.set));
    const lowered = P.liftM * (1 - span(P.set));
    const from = plan.from;
    for (let i = 0; i < 10; i++) {
      if (plan.keep[i]) {
        const at = this.placed[i] ?? spots[i];
        this.shown[i] = true;
        placePin(this.pins, i, 0, { x: at[0], y: at[1], tilt: 0, dir: 0, lift: lifted });
        continue;
      }
      if (plan.renew && u >= P.set[0] && plan.next.standing[i]) {
        const at = plan.next.at[i] ?? spots[i];
        this.shown[i] = true;
        placePin(this.pins, i, 0, { x: at[0], y: at[1], tilt: 0, dir: 0, lift: lowered });
        continue;
      }
      const x = from ? from[i * 4] : NaN;
      const y = from ? from[i * 4 + 1] : NaN;
      const swept = !Number.isFinite(x) || !Number.isFinite(y) || push * (1 - rise) <= 0 ? y : Math.max(y, barY + P.nudge);
      const gone = !Number.isFinite(x) || swept >= pit || (rise > 0 && push >= 1);
      this.shown[i] = !gone;
      placePin(this.pins, i, 0, gone ? null : { x, y: swept, tilt: from![i * 4 + 2], dir: from![i * 4 + 3], lift: 0 });
    }
    this.pins.instanceMatrix.needsUpdate = true;
  }

  private full(): boolean {
    return this.standing.filter(Boolean).length >= 7;
  }

  private cueFor(e: BowlEvent): void {
    if (e.cue === "pin") playCue(this.full() ? BOWL_SOUNDS.crash[0] : BOWL_SOUNDS.clatter[0], { gain: Math.min(1, 0.4 + e.speed / 10) });
    else if (e.cue === "gutter") this.rolling?.set(0.3, 0.8 * BOWL_PACE.ball);
  }

  private goalFor(): void {
    const bx = this.layX();
    if (this.camMode === "setup") {
      const S = CAM.setup;
      this.goal.pos.set(bx * S.follow, S.height, S.back);
      this.goal.look.set(bx * S.follow * 0.5, 0, -S.look);
      this.fov = S.fov;
    } else if (this.camMode === "behind") {
      const B = CAM.behind;
      const sx = boardX(this.stand);
      this.goal.pos.set(sx + B.side, B.height, B.back);
      this.goal.look.set(sx * 0.4, 0.3, -B.look);
      if (this.rig && this.rig.root.visible) {
        const z = this.rig.root.position.z;
        this.goal.pos.z = z + B.trail;
        this.goal.look.z = z - B.ahead;
      }
      this.fov = B.fov;
    } else if (this.camMode === "follow") {
      const b = this.ball.position;
      const F = CAM.follow;
      this.goal.pos.set(b.x * 0.6, F.height, b.z + F.back);
      this.goal.look.set(b.x * 0.3, 0.1, b.z - F.ahead);
      this.fov = F.fov;
    } else {
      const P = CAM.pins;
      this.goal.pos.set(P.side, P.height, -LANE.head + P.front);
      this.goal.look.set(0, P.lookY, -LANE.head - 0.35);
      this.fov = P.fov;
    }
  }

  private follow(dt: number, rate: number): boolean {
    const near = this.phase.kind === "idle" && this.cam.pos.distanceTo(this.goal.pos) < CAM.snap && this.cam.look.distanceTo(this.goal.look) < CAM.snap;
    const k = this.host.reduced || dt === 0 || near ? 1 : 1 - Math.exp(-rate * dt);
    this.cam.pos.lerp(this.goal.pos, k);
    this.cam.look.lerp(this.goal.look, k);
    const c = this.host.camera;
    if (c.fov !== this.fov) {
      c.fov += (this.fov - c.fov) * k;
      if (Math.abs(c.fov - this.fov) < 0.05) c.fov = this.fov;
      c.updateProjectionMatrix();
    }
    c.position.copy(this.cam.pos);
    c.lookAt(this.cam.look);
    return this.cam.pos.distanceToSquared(this.goal.pos) > 4e-6 || this.cam.look.distanceToSquared(this.goal.look) > 4e-6 || c.fov !== this.fov;
  }

  refresh(): void {
    if (this.phase.kind === "idle" && this.ballOwner.visible) this.restBall(0);
    this.layAim(this.targetRing.visible);
    this.host.animate(this.tick);
  }

  snap(): void {
    this.goalFor();
    this.cam.pos.copy(this.goal.pos);
    this.cam.look.copy(this.goal.look);
    this.host.camera.fov = this.fov;
    this.host.camera.updateProjectionMatrix();
    this.follow(0, 1);
    this.host.request();
  }

  laneAt(nx: number, ny: number): THREE.Vector3 | null {
    this.ray.setFromCamera(this.ndc.set(nx, ny), this.host.camera);
    const p = this.v[3];
    return this.ray.ray.intersectPlane(this.plane, p) ? p : null;
  }

  boardOf(x: number): number {
    const b = (LANE.width / 2 - (this.left ? -x : x)) / (LANE.width / LANE.boards) + 0.5;
    return Math.max(1, Math.min(LANE.boards, b));
  }

  targetFor(nx: number, ny: number): number | null {
    const p = this.laneAt(nx, ny);
    if (!p || p.z > -0.6) return null;
    const bx = this.layX();
    const tx = bx + (p.x - bx) * (LANE.arrowTarget / -p.z);
    return Math.round(this.boardOf(tx));
  }

  nearBall(nx: number, ny: number): boolean {
    const p = this.laneAt(nx, ny);
    return !!p && p.z > -1.2 && Math.abs(p.x - this.layX()) < AIM_GUIDE.grab;
  }

  dispose(): void {
    this.rolling?.stop();
    this.host.scene.remove(this.root);
  }
}

export function rackAt(frame: number[] | undefined): number[][] {
  return pinSpots().map(([sx, sy], i) => {
    const x = frame?.[i * 4];
    const y = frame?.[i * 4 + 1];
    return typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y) ? [x, y] : [sx, sy];
  });
}
