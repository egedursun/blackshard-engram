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
import { BOARD, buildBall, buildLanes, buildMasking, buildPins, buildSweep, boardX, laneX, pinMaterial, pinSpots, placePin } from "./props";
import { deliveryPose } from "./pose";
import { APPROACH, BALL, BOWL_SOUNDS, CAM, LANE, SWING } from "./rules";
import { BOWL_TONES } from "../../../scene/theme";

export type BowlEvent = { t: number; cue: string; n: number; speed: number };

export type Roll = { ball: number[]; pins: number[][]; pinsFrom: number; fps: number; events: BowlEvent[]; stand: number; left: boolean; by: "owner" | "engram"; before: boolean[] };

export type Phase = { kind: "idle" } | { kind: "approach"; t: number; total: number; engram: boolean } | { kind: "roll"; t: number } | { kind: "sweep"; t: number };

const up = new THREE.Vector3(0, 1, 0);
const LANES = 3;

function ease(t: number): number {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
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
  private dashes: THREE.InstancedMesh;
  private rolling: LoopHandle | null = null;
  phase: Phase = { kind: "idle" };
  stand = 25;
  target = 10;
  left = false;
  swing = 0;
  private standing: boolean[] = Array(10).fill(true);
  private placed: number[][] = pinSpots().map(([x, y]) => [x, y]);
  private roll: Roll | null = null;
  private done: () => void = () => {};
  private camMode: "stance" | "behind" | "follow" | "pins" = "stance";
  private cam = { pos: new THREE.Vector3(0, 2, 7), look: new THREE.Vector3(0, 0, -8) };
  private goal = { pos: new THREE.Vector3(0, 2, 7), look: new THREE.Vector3(0, 0, -8) };
  onPhase: (p: Phase) => void = () => {};

  constructor(
    private host: SkillHost,
    mine: string,
    theirs: string,
  ) {
    const h = host;
    h.scene.add(this.root);
    h.scene.fog = new THREE.Fog(h.tokens.backdrop, 16, 34);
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
    this.ballOwner = own.group;
    this.ballEngram = their.group;
    this.ball = this.ballOwner;
    this.root.add(this.ballOwner, this.ballEngram);
    this.ballEngram.visible = false;
    this.sweep = buildSweep();
    this.sweep.position.set(0, 0.9, -(LANE.head - 0.3));
    this.root.add(this.sweep);
    const glow = h.track(new THREE.MeshBasicMaterial({ color: mine, transparent: true, opacity: 0.9, depthWrite: false }));
    this.targetRing = new THREE.Mesh(h.track(ring(0.05, 0.072, 8)), glow);
    this.targetRing.rotation.x = -Math.PI / 2;
    this.targetRing.name = "glow.target";
    this.root.add(this.targetRing);
    const dash = h.track(new THREE.PlaneGeometry(0.012, 0.13));
    dash.rotateX(-Math.PI / 2);
    this.dashes = new THREE.InstancedMesh(dash, glow, 14);
    this.dashes.name = "glow.line";
    this.root.add(this.dashes);
    h.scene.add(new THREE.HemisphereLight(BOWL_TONES.hemiSky, BOWL_TONES.hemiGround, 0.7));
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
    deck.shadow.mapSize.set(1024, 1024);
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
    this.standing = [...standing];
    this.placed = placed.map((p) => [...p]);
    this.layPins();
  }

  private layPins(frame: number[] | null = null): void {
    const spots = pinSpots();
    for (let i = 0; i < 10; i++) {
      if (frame) {
        const [x, y, tilt, dir] = frame.slice(i * 4, i * 4 + 4);
        placePin(this.pins, i, 0, Number.isFinite(x) ? { x, y, tilt, dir, lift: tilt > 1.2 ? 0.06 * (tilt / (Math.PI / 2)) : 0 } : null);
      } else placePin(this.pins, i, 0, this.standing[i] ? { x: this.placed[i]?.[0] ?? spots[i][0], y: this.placed[i]?.[1] ?? spots[i][1], tilt: 0, dir: 0 } : null);
    }
    for (let l = 1; l < LANES; l++) for (let i = 0; i < 10; i++) placePin(this.pins, l * 10 + i, laneX(l), { x: spots[i][0], y: spots[i][1], tilt: 0, dir: 0 });
    this.pins.instanceMatrix.needsUpdate = true;
  }

  private stanceX(): number {
    return boardX(this.stand, this.left);
  }

  private laydownX(): number {
    return boardX(this.stand - 6, this.left);
  }

  private layAim(show: boolean): void {
    this.targetRing.visible = show;
    this.dashes.visible = show;
    if (!show) return;
    const tx = boardX(this.target, this.left);
    this.targetRing.position.set(tx, 0.002, -LANE.arrowTarget);
    const from = new THREE.Vector3(this.laydownX(), 0.0015, -0.2);
    const to = new THREE.Vector3(tx, 0.0015, -LANE.arrowTarget);
    const yaw = Math.atan2(to.x - from.x, to.z - from.z);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 14; i++) {
      const p = from.clone().lerp(to, (i + 0.5) / 14);
      m.compose(p, new THREE.Quaternion().setFromAxisAngle(up, yaw), new THREE.Vector3(1, 1, 1));
      this.dashes.setMatrixAt(i, m);
    }
    this.dashes.instanceMatrix.needsUpdate = true;
  }

  private heldBall(): THREE.Vector3 {
    const side = this.left ? -0.2 : 0.2;
    const k = this.phase.kind === "approach" ? this.phase.t / this.phase.total : 0;
    const z = APPROACH.start + 1.0 - k * (APPROACH.start - 0.1);
    const swing = Math.sin(this.swing * Math.PI * 2) * 0.5;
    return new THREE.Vector3(this.stanceX() + side, 0.55 - Math.abs(swing) * 0.2, z - swing * 0.5);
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
      const d = deliveryPose(0, new THREE.Vector3(boardX(this.stand), 0, APPROACH.start), Math.PI);
      applyPose(this.rig, d.pose);
      this.rig.root.position.copy(d.root);
      this.rig.root.rotation.y = d.yaw;
    }
    this.camMode = engram ? "behind" : "stance";
    this.layAim(mine);
    if (mine) this.ballOwner.position.copy(this.heldBall());
    this.sweep.position.y = 0.9;
  }

  beginApproach(engram: boolean, totalS: number): void {
    this.phase = { kind: "approach", t: 0, total: this.host.reduced ? 0.4 : totalS, engram };
    this.ball = engram ? this.ballEngram : this.ballOwner;
    this.ballEngram.visible = engram;
    this.ballOwner.visible = !engram;
    this.setEngram(engram);
    this.camMode = engram ? "behind" : "stance";
    this.layAim(false);
    this.onPhase(this.phase);
    this.host.animate((dt) => this.step(dt));
  }

  play(roll: Roll, done: () => void): void {
    this.roll = roll;
    this.done = done;
    this.standing = [...roll.before];
    if (roll.by === "engram" && this.phase.kind !== "approach") this.beginApproach(true, SWING.approachS);
    else if (this.phase.kind !== "approach") this.startRoll();
  }

  private startRoll(): void {
    this.phase = { kind: "roll", t: 0 };
    this.camMode = "follow";
    this.onPhase(this.phase);
    this.rolling = loopCue(BOWL_SOUNDS.roll[0], { gain: 0.5 });
    this.host.animate((dt) => this.step(dt));
  }

  private ballAt(r: Roll, t: number): THREE.Vector3 | null {
    const n = r.ball.length / 2;
    const i = t * r.fps;
    if (i >= n - 1) return null;
    const a = Math.floor(i);
    const k = i - a;
    const x = r.ball[a * 2] + (r.ball[a * 2 + 2] - r.ball[a * 2]) * k;
    const y = r.ball[a * 2 + 1] + (r.ball[a * 2 + 3] - r.ball[a * 2 + 1]) * k;
    return new THREE.Vector3(x, BALL.radius, -y);
  }

  private spin(dist: number): void {
    const ax = new THREE.Vector3(1, 0, 0);
    this.ball.rotateOnWorldAxis(ax, -dist / BALL.radius);
  }

  step(dt: number): boolean {
    const p = this.phase;
    if (p.kind === "approach") {
      p.t += dt;
      const k = p.t / p.total;
      const phaseKey = Math.min(5, k * 5.2);
      if (p.engram && this.rig) {
        const d = deliveryPose(phaseKey, new THREE.Vector3(boardX(this.stand), 0, APPROACH.start), Math.PI);
        applyPose(this.rig, d.pose);
        this.rig.root.position.copy(d.root);
        this.rig.root.rotation.y = d.yaw;
        this.ball.position.copy(d.ball);
        const stepIdx = Math.floor(phaseKey);
        if (stepIdx !== Math.floor(Math.min(5, ((p.t - dt) / p.total) * 5.2)) && stepIdx >= 1 && stepIdx <= 4) playCue(BOWL_SOUNDS.step[stepIdx - 1], { gain: 0.25 });
      } else {
        this.ball.position.copy(this.heldBall());
      }
      this.goalFor();
      this.follow(dt, 3);
      this.onPhase(p);
      if (k >= 1 && this.roll) this.startRoll();
      return true;
    }
    if (p.kind === "roll" && this.roll) {
      const r = this.roll;
      p.t += dt;
      const at = this.ballAt(r, p.t);
      if (at) {
        const was = this.ball.position.clone();
        this.ball.position.copy(at);
        this.spin(was.distanceTo(at));
        this.ball.visible = true;
        if (at.z < -LANE.head + 1.5) this.camMode = "pins";
      } else {
        this.ball.visible = false;
        this.rolling?.stop();
        this.rolling = null;
        this.camMode = "pins";
      }
      const pt = p.t - r.pinsFrom;
      if (pt >= 0 && r.pins.length) {
        const i = Math.min(r.pins.length - 1, Math.floor(pt * r.fps));
        this.layPins(r.pins[i]);
      }
      for (const e of r.events) if (e.t >= p.t - dt && e.t < p.t) this.cueFor(e);
      this.goalFor();
      this.follow(dt, this.camMode === "pins" ? 2.4 : 4);
      const end = r.pinsFrom + r.pins.length / r.fps;
      if (p.t >= end + 0.6) {
        this.phase = { kind: "sweep", t: 0 };
        playCue(BOWL_SOUNDS.sweep[0], { gain: 0.35 });
        this.onPhase(this.phase);
      }
      return true;
    }
    if (p.kind === "sweep") {
      p.t += dt;
      const k = this.host.reduced ? 1 : p.t / 1.4;
      this.sweep.position.y = 0.9 - Math.sin(Math.min(1, k) * Math.PI) * 0.62;
      if (k >= 0.5 && this.roll) {
        const r = this.roll;
        const last = r.pins[r.pins.length - 1];
        const next: boolean[] = this.standing.map((s, i) => s && last && Number.isFinite(last[i * 4]) && last[i * 4 + 2] < 0.3);
        this.layPins(null);
        void next;
      }
      this.goalFor();
      this.follow(dt, 2);
      if (k >= 1) {
        this.phase = { kind: "idle" };
        this.onPhase(this.phase);
        const d = this.done;
        this.done = () => {};
        d();
        return false;
      }
      return true;
    }
    this.goalFor();
    return this.follow(dt, 5);
  }

  private full(): boolean {
    return this.standing.filter(Boolean).length >= 7;
  }

  private cueFor(e: BowlEvent): void {
    if (e.cue === "pin") playCue(this.full() ? BOWL_SOUNDS.crash[0] : BOWL_SOUNDS.clatter[0], { gain: Math.min(1, 0.4 + e.speed / 10) });
    else if (e.cue === "gutter") this.rolling?.set(0.3, 0.8);
  }

  private goalFor(): void {
    const sx = this.stanceX();
    const tx = boardX(this.target, this.left);
    if (this.camMode === "stance") {
      const k = this.phase.kind === "approach" ? ease(this.phase.t / this.phase.total) : 0;
      this.goal.pos.set(sx * 0.6, CAM.stance.height - k * 0.25, CAM.stance.back - k * 3.2);
      this.goal.look.set(sx * 0.3 + tx * 0.2, 0, -CAM.stance.look);
    } else if (this.camMode === "behind") {
      this.goal.pos.set(sx + CAM.behind.side, CAM.behind.height, CAM.behind.back);
      this.goal.look.set(sx * 0.4, 0.3, -CAM.behind.look);
      if (this.rig && this.rig.root.visible) {
        const z = this.rig.root.position.z;
        this.goal.pos.z = z + CAM.behind.trail;
        this.goal.look.z = z - CAM.behind.ahead;
      }
    } else if (this.camMode === "follow") {
      const b = this.ball.position;
      this.goal.pos.set(b.x * 0.6 + 0.1, CAM.follow.height, b.z + CAM.follow.back);
      this.goal.look.set(b.x * 0.3, 0.1, b.z - CAM.follow.ahead);
    } else {
      this.goal.pos.set(CAM.pins.side, CAM.pins.height, -LANE.head + CAM.pins.front);
      this.goal.look.set(0, 0.16, -LANE.head - 0.35);
    }
    const fov = this.camMode === "stance" ? CAM.stance.fov : this.camMode === "behind" ? CAM.behind.fov : this.camMode === "follow" ? CAM.follow.fov : CAM.pins.fov;
    const c = this.host.camera;
    if (c.fov !== fov) {
      c.fov = fov;
      c.updateProjectionMatrix();
    }
  }

  private follow(dt: number, rate: number): boolean {
    const k = this.host.reduced || dt === 0 ? 1 : 1 - Math.exp(-rate * dt);
    this.cam.pos.lerp(this.goal.pos, k);
    this.cam.look.lerp(this.goal.look, k);
    this.host.camera.position.copy(this.cam.pos);
    this.host.camera.lookAt(this.cam.look);
    return this.cam.pos.distanceTo(this.goal.pos) > 0.002;
  }

  refresh(): void {
    if (this.phase.kind === "idle" && this.ballOwner.visible) this.ballOwner.position.copy(this.heldBall());
    this.layAim(this.targetRing.visible);
    this.host.animate((dt) => this.step(dt));
  }

  snap(): void {
    this.goalFor();
    this.cam.pos.copy(this.goal.pos);
    this.cam.look.copy(this.goal.look);
    this.follow(0, 1);
    this.host.request();
  }

  boardAtScreen(nx: number, ny: number): number | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(nx, ny), this.host.camera);
    const p = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(up, 0), p)) return null;
    const b = (LANE.width / 2 - (this.left ? -p.x : p.x)) / BOARD + 0.5;
    return b >= 1 && b <= 39 ? Math.round(b) : null;
  }

  dispose(): void {
    this.rolling?.stop();
    this.host.scene.remove(this.root);
  }
}
