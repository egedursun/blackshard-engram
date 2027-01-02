import * as THREE from "three";
import type { ActorFrame } from "../anim/actor";
import { isFree } from "../anim/planner";
import { floorAt } from "../anim/spots";
import { OUTFITS, lookFor, type BodyType } from "../character/outfit";
import { STRIDE, applyPose, idlePose, mix, walkPose } from "../character/pose";
import { buildRig, type Rig } from "../character/rig";
import { roomOf } from "../audio/rooms";
import { house, inside } from "../house";
import { houseGrid, snapToFree } from "../nav";
import { passThroughDoors } from "../scene/doorway";
import { siteBox } from "../scene/exterior";
import { onStationFloor } from "../station/registry";
import type { ScreenMessage } from "../protocol";

// The person in the world as their own body, seen through their own eyes (DUNYAYA-GIRIS.md). The body is the
// engram's rig in the plain default look, walked, run and stood with the same walk and idle poses; the camera sits
// at its eyes with no head bob; the nav grid the engram paths on (walls, items, obstacles, the station) and the
// other bodies stop it.
export const FIRST_PERSON = {
  spawn: "cryo_pod_1",
  // Walking is the engram's own walk speed (STRIDE is one walk cycle at 2 m/s), so the legs keep the walk's own
  // cadence; running is about 2.3 times that.
  walk: 2.0,
  run: 4.6,
  // How fast the speed eases to what the keys ask (per second).
  accel: 7,
  turn: 2.3,
  pitchKey: 1.0,
  pitchMax: 1.05,
  wheel: 0.0022,
  // After the wheel stops (seconds), the look eases back to level at `level` per second.
  wheelHold: 0.6,
  level: 2.4,
  ahead: 0.06,
  fov: 68,
  near: 0.05,
  far: 320,
  fade: 0.9,
  // Nearest another body's centre may come (metres).
  reach: 0.55,
  substep: 0.08,
  // The run's stride is this much longer than the walk's, so the legs do not spin: a run steps about 1.45 times
  // as often as a walk.
  runStride: 1.6,
  reportMs: 1000,
  beatMs: 5000,
  moved: 0.2,
  turned: 0.2,
  stepGain: 0.45,
  greet: { near: 3.0, rearm: 5.0, hold: 3.6, rate: 3.2, max: 1.05, behind: 2.3, neck: 0.4 },
};

// In first person the head joint (and with it the head, face and hair skinned to it) is shrunk to nothing, so the
// eyes never see the inside of their own head while the hands and arms still show. The rig stays merged like every
// other body (one draw call), so first person costs no more than another person in the house.
export const OWN_HEAD_SCALE = 1e-3;

export type FirstPersonHost = {
  scene: THREE.Scene;
  canvas: HTMLCanvasElement;
  body: BodyType;
  reduced: boolean;
  send(m: ScreenMessage): boolean;
  // The other bodies on the floor this frame (engram, robots, mops).
  others(): readonly { x: number; y: number }[];
  step(x: number, y: number, gain: number): void;
};

type Keys = { fwd: number; back: number; left: number; right: number; turnL: number; turnR: number; up: number; down: number; run: boolean };

const MOVE_KEYS: Record<string, keyof Omit<Keys, "run">> = { w: "fwd", s: "back", a: "left", d: "right", q: "turnL", e: "turnR", r: "up", c: "down" };

export function typingIn(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && typeof el.tagName === "string" && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function eyeHeight(rig: Rig): number {
  applyPose(rig, idlePose(0));
  rig.root.position.set(0, 0, 0);
  rig.root.rotation.set(0, 0, 0);
  rig.root.updateMatrixWorld(true);
  const head = rig.joints.head.getObjectByName("body.head") ?? rig.joints.head;
  const box = new THREE.Box3().setFromObject(head);
  return Number.isFinite(box.min.y) ? box.min.y + (box.max.y - box.min.y) * 0.55 : 1.6;
}

export class FirstPerson {
  readonly camera: THREE.PerspectiveCamera;
  readonly rig: Rig;
  x = 0;
  y = 0;
  yaw = 0;
  pitch = 0;
  private speed = 0;
  private dir = { f: 1, s: 0 };
  private stride = 0;
  private lastStep = 0;
  private opacity = 0;
  private leaving = false;
  private gone = false;
  private readonly eye: number;
  private floor = 0;
  private readonly keys: Keys = { fwd: 0, back: 0, left: 0, right: 0, turnL: 0, turnR: 0, up: 0, down: 0, run: false };
  private wheelAt = -Infinity;
  private clock = 0;
  private reported = { at: -Infinity, x: NaN, y: NaN, yaw: NaN };
  private readonly beat: ReturnType<typeof setInterval>;
  private readonly crosshair: HTMLDivElement;
  private readonly flash: HTMLDivElement;
  private readonly undo: (() => void)[] = [];
  private greetW = 0;
  private greetUntil = -Infinity;
  private greetArmed = true;
  private sameRoom = false;

  constructor(private readonly host: FirstPersonHost) {
    const look = lookFor(host.body, OUTFITS[host.body]);
    this.eye = eyeHeight(buildRig(look, { merged: false }));
    this.rig = buildRig(look, { merged: true });
    this.rig.root.name = "owner.body";
    this.rig.setOpacity(0);
    host.scene.add(this.rig.root);
    this.camera = new THREE.PerspectiveCamera(FIRST_PERSON.fov, 1, FIRST_PERSON.near, FIRST_PERSON.far);
    this.camera.layers.set(0);
    const spawn = house.items.find((i) => i.id === FIRST_PERSON.spawn);
    const at = spawn ? { x: spawn.stand[0], y: spawn.stand[1] } : { x: house.rooms.yatak?.x ?? 0, y: house.rooms.yatak?.y ?? 0 };
    const free = snapToFree(houseGrid(), at, 0.6) ?? at;
    this.x = free.x;
    this.y = free.y;
    this.yaw = spawn ? Math.atan2(spawn.look[0] - spawn.stand[0], spawn.look[1] - spawn.stand[1]) : 0;
    this.floor = floorAt(this.x, this.y);
    this.undo.push(passThroughDoors("owner", () => (this.gone ? [] : [{ x: this.x, y: this.y }])));
    const down = (e: KeyboardEvent) => this.key(e, 1);
    const up = (e: KeyboardEvent) => this.key(e, 0);
    const blur = () => this.release();
    // The wheel looks up and down over the scene only; it is taken before the map camera's own zoom sees it.
    const wheel = (e: WheelEvent) => {
      if (this.leaving || e.target !== host.canvas) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.pitch = Math.max(-FIRST_PERSON.pitchMax, Math.min(FIRST_PERSON.pitchMax, this.pitch - e.deltaY * FIRST_PERSON.wheel));
      this.wheelAt = this.clock;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    window.addEventListener("wheel", wheel, { capture: true, passive: false });
    this.undo.push(() => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      window.removeEventListener("wheel", wheel, { capture: true });
    });
    this.crosshair = document.createElement("div");
    this.crosshair.dataset.crosshair = "";
    Object.assign(this.crosshair.style, { position: "fixed", width: "6px", height: "6px", margin: "-3px 0 0 -3px", borderRadius: "50%", background: "rgba(255,255,255,0.9)", boxShadow: "0 0 0 1.5px rgba(10,12,20,0.45), 0 0 6px rgba(120,220,255,0.55)", pointerEvents: "none", zIndex: "2" });
    this.flash = document.createElement("div");
    Object.assign(this.flash.style, { position: "fixed", inset: "0", pointerEvents: "none", zIndex: "2", background: "radial-gradient(circle at 50% 50%, rgba(140,235,255,0.55), rgba(40,90,160,0.35) 60%, rgba(8,10,20,0.6))", opacity: "1", transition: host.reduced ? "none" : `opacity ${FIRST_PERSON.fade}s ease-out` });
    document.body.append(this.crosshair, this.flash);
    requestAnimationFrame(() => requestAnimationFrame(() => (this.flash.style.opacity = "0")));
    this.beat = setInterval(() => this.report(false), FIRST_PERSON.beatMs);
    this.report(true);
  }

  /// Whether the camera is the person's eyes (in, and not on the way out).
  get viewing(): boolean {
    return !this.leaving;
  }

  /// Whether the body has faded out after `leave` and the module can be dropped.
  get done(): boolean {
    return this.gone;
  }

  private key(e: KeyboardEvent, on: number): void {
    if (e.key === "Shift") {
      this.keys.run = on === 1;
      return;
    }
    const k = MOVE_KEYS[e.key.toLowerCase()];
    if (!k) return;
    if (on) {
      if (this.leaving || e.metaKey || e.ctrlKey || e.altKey || e.repeat || typingIn(e.target) || typingIn(document.activeElement)) return;
      e.preventDefault();
    }
    this.keys[k] = on;
  }

  private release(): void {
    for (const k of Object.values(MOVE_KEYS)) this.keys[k] = 0;
    this.keys.run = false;
  }

  /// Tells the server where the body is: at once when `now`, else when it moved or turned enough since the last
  /// report and a second has gone, or every few seconds as a heartbeat.
  report(now: boolean): void {
    if (this.leaving) return;
    const r = this.reported;
    const t = performance.now();
    const changed = !(Math.hypot(this.x - r.x, this.y - r.y) < FIRST_PERSON.moved) || Math.abs(wrap(this.yaw - r.yaw)) >= FIRST_PERSON.turned;
    if (!now && !(changed && t - r.at >= FIRST_PERSON.reportMs) && t - r.at < FIRST_PERSON.beatMs - 50) return;
    if (this.host.send({ type: "presence", x: round(this.x), y: round(this.y), yaw: round(wrap(this.yaw)) })) Object.assign(r, { at: t, x: this.x, y: this.y, yaw: this.yaw });
  }

  private free(x: number, y: number): boolean {
    const p = { x, y };
    if (!inside(x, y, siteBox()) && !onStationFloor(p)) return false;
    return isFree(houseGrid(), p);
  }

  private clear(x: number, y: number, others: readonly { x: number; y: number }[]): boolean {
    for (const o of others) {
      const d = Math.hypot(x - o.x, y - o.y);
      if (d < FIRST_PERSON.reach && d < Math.hypot(this.x - o.x, this.y - o.y)) return false;
    }
    return true;
  }

  private moveBy(dx: number, dy: number): void {
    const others = this.host.others();
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / FIRST_PERSON.substep));
    const sx = dx / n;
    const sy = dy / n;
    const ok = (x: number, y: number) => this.free(x, y) && this.clear(x, y, others);
    for (let i = 0; i < n; i++) {
      if (ok(this.x + sx, this.y + sy)) {
        this.x += sx;
        this.y += sy;
      } else if (sx !== 0 && ok(this.x + sx, this.y)) this.x += sx;
      else if (sy !== 0 && ok(this.x, this.y + sy)) this.y += sy;
      else {
        this.speed *= 0.5;
        return;
      }
    }
  }

  /// One frame: keys to motion, the body posed, the camera at the eyes. `right` is how much of the canvas the panel
  /// covers on the right (px), so the view's centre (and the crosshair) sits in the middle of what is seen.
  update(dt: number, t: number, right: number): void {
    this.clock += dt;
    const F = FIRST_PERSON;
    const k = this.keys;
    if (!this.leaving) {
      this.yaw = wrap(this.yaw + (k.turnL - k.turnR) * F.turn * dt);
      const fwd = k.fwd - k.back;
      const side = k.left - k.right;
      const len = Math.hypot(fwd, side);
      const goal = len > 0 ? (k.run ? F.run : F.walk) : 0;
      this.speed += (goal - this.speed) * Math.min(1, dt * F.accel);
      if (this.speed < 0.02 && goal === 0) this.speed = 0;
      if (len > 0) this.dir = { f: fwd / len, s: side / len };
      if (this.speed > 0) {
        const { f, s } = this.dir;
        const sin = Math.sin(this.yaw);
        const cos = Math.cos(this.yaw);
        // Forward is +z at heading 0 (the rig's front); the left hand is +x. Letting go of the keys glides to a stop.
        this.moveBy((sin * f + cos * s) * this.speed * dt, (cos * f - sin * s) * this.speed * dt);
      }
      const look = k.up - k.down;
      if (look !== 0) this.pitch = Math.max(-F.pitchMax, Math.min(F.pitchMax, this.pitch + look * F.pitchKey * dt));
      else if (this.clock - this.wheelAt > F.wheelHold) this.pitch *= Math.max(0, 1 - dt * F.level);
      if (Math.abs(this.pitch) < 1e-3) this.pitch = 0;
      this.report(false);
    }
    this.opacity = this.leaving ? Math.max(0, this.opacity - dt / F.fade) : Math.min(1, this.opacity + dt / F.fade);
    if (this.host.reduced) this.opacity = this.leaving ? 0 : 1;
    if (this.leaving && this.opacity <= 0) {
      this.finish();
      return;
    }
    this.pose(dt, t);
    this.floor += (floorAt(this.x, this.y) - this.floor) * Math.min(1, dt * 10);
    const w = this.host.canvas.clientWidth || window.innerWidth;
    const h = this.host.canvas.clientHeight || window.innerHeight;
    const shift = Math.max(0, Math.min(right, w * 0.6)) / 2;
    if (this.camera.aspect !== w / h) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    const view = this.camera.view;
    if (shift > 0.5 && (!view || view.offsetX !== shift || view.fullWidth !== w || view.fullHeight !== h)) this.camera.setViewOffset(w, h, shift, 0, w, h);
    else if (shift <= 0.5 && view?.enabled) this.camera.clearViewOffset();
    const rect = this.host.canvas.getBoundingClientRect();
    this.crosshair.style.left = `${rect.left + (w - shift * 2) / 2}px`;
    this.crosshair.style.top = `${rect.top + h / 2}px`;
    this.crosshair.style.display = this.leaving ? "none" : "";
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const eye = this.floor + this.eye;
    this.camera.position.set(this.x + sin * F.ahead, eye, this.y + cos * F.ahead);
    const cp = Math.cos(this.pitch);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.camera.position.x + sin * cp, eye + Math.sin(this.pitch), this.camera.position.z + cos * cp);
    this.camera.updateMatrixWorld();
  }

  private pose(dt: number, t: number): void {
    const F = FIRST_PERSON;
    const run = Math.max(0, Math.min(1, (this.speed - F.walk) / (F.run - F.walk)));
    const before = this.stride;
    this.stride += (this.speed * dt) / (1 + (F.runStride - 1) * run);
    const amount = Math.min(1, this.speed / F.walk) * (1 + 0.35 * run);
    const still = idlePose(t);
    const pose = amount > 0.01 ? mix(still, walkPose(this.stride, amount), Math.min(1, amount)) : still;
    applyPose(this.rig, pose);
    this.rig.joints.head.scale.setScalar(this.leaving ? 1 : OWN_HEAD_SCALE);
    this.rig.root.position.set(this.x, this.floor, this.y);
    this.rig.root.rotation.y = this.yaw;
    this.rig.setOpacity(this.opacity);
    // A footfall at each half stride, softer than the engram's.
    const half = STRIDE / 2;
    if (this.speed > 0.3 && Math.floor(this.stride / half) !== Math.floor(before / half) && t - this.lastStep > 0.18) {
      this.lastStep = t;
      this.host.step(this.x, this.y, F.stepGain);
    }
  }

  /// The engram's motor greeting (DUNYAYA-GIRIS.md "Karşılama"): the first time the person comes into its room or
  /// within a few metres, it turns its head to them for a few seconds without stopping what it does. Added on top of
  /// the pose the engram was drawn with this frame.
  greet(rig: Rig | null, f: ActorFrame | null, t: number, dt: number): void {
    const G = FIRST_PERSON.greet;
    if (!rig || !f || !rig.joints?.head) return;
    const d = Math.hypot(this.x - f.x, this.y - f.y);
    const mine = roomOf({ x: this.x, z: this.y });
    const same = !!mine && mine === roomOf({ x: f.x, z: f.y });
    const entered = same && !this.sameRoom;
    this.sameRoom = same;
    if (!this.leaving && this.greetArmed && (entered || d < G.near)) {
      this.greetUntil = t + G.hold;
      this.greetArmed = false;
    }
    if (!same && d > G.rearm) this.greetArmed = true;
    const want = t < this.greetUntil && !this.leaving ? 1 : 0;
    this.greetW += (want - this.greetW) * Math.min(1, dt * G.rate);
    if (this.greetW < 0.01 || f.opacity < 0.5) return;
    const diff = wrap(Math.atan2(this.x - f.x, this.y - f.y) - f.heading);
    if (Math.abs(diff) > G.behind) return;
    const turn = Math.max(-G.max, Math.min(G.max, diff)) * this.greetW;
    rig.joints.neck.rotation.y += turn * G.neck;
    rig.joints.head.rotation.y += turn * (1 - G.neck);
  }

  /// Leaves the world where the body stands: the camera goes back at once and the body fades out on the spot.
  leave(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.release();
    this.host.send({ type: "presence_gone" });
    this.crosshair.remove();
  }

  private finish(): void {
    if (this.gone) return;
    this.gone = true;
    this.dispose();
  }

  dispose(): void {
    this.gone = true;
    clearInterval(this.beat);
    for (const u of this.undo.splice(0)) u();
    this.crosshair.remove();
    this.flash.remove();
    this.rig.root.removeFromParent();
  }
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}
