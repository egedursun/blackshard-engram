import * as THREE from "three";
import type { ActorFrame } from "../anim/actor";
import { floorAt } from "../anim/spots";
import { OUTFITS, lookFor, type BodyType } from "../character/outfit";
import { STRIDE, applyPose, idlePose, mix, walkPose } from "../character/pose";
import { GAIT_IK, runArms } from "../anim/gait";
import { frame, posture, toRoot } from "../anim/frame";
import { ANKLE } from "../anim/ik";
import { DIM, buildRig, type Rig } from "../character/rig";
import { roomOf } from "../audio/rooms";
import { house, inside } from "../house";
import { watchPresence } from "../live/visibility";
import { houseGrid, snapToFree } from "../nav";
import { passThroughDoors } from "../scene/doorway";
import { siteBox } from "../scene/exterior";
import { onStationFloor } from "../station/registry";
import type { ScreenMessage } from "../protocol";
import { SCENE_INSET_EVENT } from "../ui/scene-inset";
import { solids } from "./solids";
import { standing, stepFeet, type Feet } from "./stride";
import { ACTION_CODES, MODAL_SELECTOR, actionOf, approach, clear, ease, isShift, near, slide, wheelPixels, type Action, type Solid } from "./motion";

// The person in the world as their own body, seen through their own eyes (DUNYAYA-GIRIS.md). The body is the
// engram's rig in the plain default look, its upper body swung with the engram's walk and idle, its feet planted and
// stepped on the floor (owner/stride.ts) and its legs solved onto them; the camera sits at its eyes with no head bob.
// The keys move it through owner/motion.ts: an exact ease to the walk or the run, sliding along the house's and the
// station's walls and furniture (sorted in owner/solids.ts), slipping past small decor, and eased aside by the other
// bodies.
export const FIRST_PERSON = {
  spawn: "cryo_pod_1",
  // Walking is the engram's own walk speed; running is about 2.3 times that.
  walk: 2.0,
  run: 4.6,
  // How fast the velocity eases to what the keys ask (per second, exactly at any frame rate): `accel` while a key is
  // held (two thirds of the pace in about a tenth of a second, all of it in a third), `stop` once they are let go
  // (a walk stops in about 15 cm, a run in about 35 cm, with no glide on).
  accel: 9,
  stop: 13,
  turn: 2.3,
  // How fast Q / E ease in and out of the turn (per second).
  turnEase: 14,
  pitchKey: 1.0,
  pitchMax: 1.05,
  wheel: 0.0022,
  // How fast the look follows the wheel and R / C (per second); after the last of them (seconds) it eases back to
  // level at `level` per second.
  look: 18,
  wheelHold: 0.6,
  level: 2.4,
  // The eyes sit this far ahead of the body's centre, well inside the nearest anything may come (0.22 m for furniture,
  // 0.3 m for walls: owner/solids.ts): hugging either, the near plane stays clear of it.
  ahead: 0.06,
  fov: 68,
  near: 0.05,
  far: 320,
  fade: 0.9,
  // Nearest another body's centre may come (metres).
  reach: 0.55,
  // How fast something that came nearer than that (an engram or robot walking into the body, the station's blockers
  // loading around it) eases the body aside (m/s): faster than the engram walks, never a snap.
  push: 2.6,
  // The longest frame the body moves over (seconds): a hitch or a return to the tab moves it at most this long.
  maxDt: 0.1,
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

type Keys = Record<Action, number> & { run: boolean };

export function typingIn(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && typeof el.tagName === "string" && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

function inModal(target: EventTarget | null): boolean {
  const el = target as Element | null;
  return !!el && typeof el.closest === "function" && el.closest(MODAL_SELECTOR) !== null;
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

// The eyes' height over the floor for each body: measured once on a plain rig in the idle pose.
const eyes = new Map<BodyType, number>();

function eyeHeight(body: BodyType, look: ReturnType<typeof lookFor>): number {
  const known = eyes.get(body);
  if (known !== undefined) return known;
  const rig = buildRig(look, { merged: false });
  applyPose(rig, idlePose(0));
  rig.root.position.set(0, 0, 0);
  rig.root.rotation.set(0, 0, 0);
  rig.root.updateMatrixWorld(true);
  const head = rig.joints.head.getObjectByName("body.head") ?? rig.joints.head;
  const box = new THREE.Box3().setFromObject(head);
  const eye = Number.isFinite(box.min.y) ? box.min.y + (box.max.y - box.min.y) * 0.55 : 1.6;
  eyes.set(body, eye);
  return eye;
}

export type FirstPersonProbe = { x: number; y: number; yaw: number; pitch: number; speed: number; pace: number; floor: number; phase: number; planted: [boolean, boolean]; keys: string[]; run: boolean; viewing: boolean; dt: number; moved: number };

export class FirstPerson {
  readonly camera: THREE.PerspectiveCamera;
  readonly rig: Rig;
  x = 0;
  y = 0;
  yaw = 0;
  pitch = 0;
  // The velocity in the body's own frame (forward, to the left hand; m/s), the turn rate, and the pace the legs
  // step at (what the body really covered, so a wall it presses against stops the legs too).
  private vf = 0;
  private vs = 0;
  private spin = 0;
  private pace = 0;
  private feet: Feet;
  private sink = 0;
  private lookGoal = 0;
  private opacity = 0;
  private leaving = false;
  private gone = false;
  private readonly eye: number;
  private floor = 0;
  private readonly keys: Keys = { fwd: 0, back: 0, left: 0, right: 0, turnL: 0, turnR: 0, up: 0, down: 0, run: false };
  private lookAt = -Infinity;
  private clock = 0;
  private lastStep = -Infinity;
  private inset = 0;
  private readonly last = { dt: 0, moved: 0 };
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
    this.eye = eyeHeight(host.body, look);
    this.rig = buildRig(look, { merged: true });
    this.rig.root.name = "owner.body";
    this.rig.setOpacity(0);
    host.scene.add(this.rig.root);
    this.camera = new THREE.PerspectiveCamera(FIRST_PERSON.fov, 1, FIRST_PERSON.near, FIRST_PERSON.far);
    this.camera.layers.set(0);
    const spawn = house.items.find((i) => i.id === FIRST_PERSON.spawn);
    const at = spawn ? { x: spawn.stand[0], y: spawn.stand[1] } : { x: house.rooms.yatak?.x ?? 0, y: house.rooms.yatak?.y ?? 0 };
    const free = this.spawnAt(at);
    this.x = free.x;
    this.y = free.y;
    // Step out facing into the room (its middle), not the way the capsule's stand looks, which is the wall behind it.
    const room = spawn ? house.rooms[spawn.room] : undefined;
    this.yaw = room ? Math.atan2(room.x + room.w / 2 - this.x, room.y + room.h / 2 - this.y) : spawn ? Math.atan2(spawn.look[0] - spawn.stand[0], spawn.look[1] - spawn.stand[1]) : 0;
    this.floor = floorAt(this.x, this.y);
    this.feet = standing(this.x, this.y, this.yaw);
    this.undo.push(passThroughDoors("owner", () => (this.gone ? [] : [{ x: this.x, y: this.y }])));
    const down = (e: KeyboardEvent) => this.key(e, 1);
    const up = (e: KeyboardEvent) => this.key(e, 0);
    const release = () => this.release();
    const hidden = () => {
      if (document.visibilityState === "hidden") this.release();
    };
    // Focus going into a field or a dialog takes the keys there: whatever was held lets go.
    const focus = (e: FocusEvent) => {
      if (typingIn(e.target) || inModal(e.target)) this.release();
    };
    // A pane opening over the scene (an artifact, a game) lets go of the keys as well.
    const inset = (e: Event) => {
      const right = Number((e as CustomEvent<{ right?: number }>).detail?.right ?? 0);
      if (right > 0 && !(this.inset > 0)) this.release();
      this.inset = Number.isFinite(right) ? right : 0;
    };
    // The wheel looks up and down over the scene only; it is taken before the map camera's own zoom sees it. A pinch
    // (the wheel with Ctrl) does nothing here, and never zooms the page.
    const wheel = (e: WheelEvent) => {
      if (this.leaving || e.target !== host.canvas) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.ctrlKey) return;
      const F = FIRST_PERSON;
      this.lookGoal = Math.max(-F.pitchMax, Math.min(F.pitchMax, this.lookGoal - wheelPixels(e) * F.wheel));
      this.lookAt = this.clock;
    };
    // Keys are read in the capture phase, so a panel control that stops a key's events can never keep a key held.
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", release);
    window.addEventListener("pagehide", release);
    window.addEventListener("wheel", wheel, { capture: true, passive: false });
    document.addEventListener("visibilitychange", hidden);
    document.addEventListener("focusin", focus);
    document.addEventListener(SCENE_INSET_EVENT, inset);
    // The desktop app's window going to the back (its own events, and the page's focus as polled) lets go too.
    const unwatch = watchPresence(document, (p) => {
      if (!p.focused) this.release();
    });
    this.undo.push(() => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", release);
      window.removeEventListener("pagehide", release);
      window.removeEventListener("wheel", wheel, { capture: true });
      document.removeEventListener("visibilitychange", hidden);
      document.removeEventListener("focusin", focus);
      document.removeEventListener(SCENE_INSET_EVENT, inset);
      unwatch();
    });
    // The "Dünyaya gir" button keeps the focus after its click, where Space or Enter would press it again and take
    // the person straight out: the focus goes back to the page, and the keys to the body.
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body && !typingIn(active) && typeof active.blur === "function" && active.matches?.("button, [role='button'], a")) active.blur();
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

  /// What the probe reads (tests and the scripted drivers): where the body is, how it moves, which keys it holds.
  probe(): FirstPersonProbe {
    const keys = (Object.keys(ACTION_CODES) as string[]).map((c) => ACTION_CODES[c]).filter((a) => this.keys[a] === 1);
    return { x: this.x, y: this.y, yaw: this.yaw, pitch: this.pitch, speed: Math.hypot(this.vf, this.vs), pace: this.pace, floor: this.floor, phase: this.feet.phase, planted: [this.feet.L.planted, this.feet.R.planted], keys, run: this.keys.run, viewing: this.viewing, dt: this.last.dt, moved: this.last.moved };
  }

  private key(e: KeyboardEvent, on: number): void {
    // The Shift state rides on every key event, so a Shift let go while the window was away is seen at once.
    if (isShift(e)) this.keys.run = on === 1;
    else this.keys.run = e.shiftKey;
    // macOS sends no key-up for a letter let go while Command is held: a Command press lets go of everything.
    if (on && (e.key === "Meta" || e.code === "MetaLeft" || e.code === "MetaRight")) return this.release();
    const k = actionOf(e);
    if (!k) {
      // Space and the arrows never scroll anything under the scene while the keys walk the body.
      if (on && !this.leaving && (e.code === "Space" || (e.key ?? "").startsWith("Arrow")) && (e.target === document.body || e.target === this.host.canvas)) e.preventDefault();
      return;
    }
    if (on) {
      if (this.leaving || e.metaKey || e.ctrlKey || e.altKey || typingIn(e.target) || typingIn(document.activeElement) || inModal(e.target) || inModal(document.activeElement)) return;
      e.preventDefault();
    }
    this.keys[k] = on;
    if (!on && (k === "up" || k === "down")) this.lookAt = this.clock;
  }

  private release(): void {
    for (const k of Object.values(ACTION_CODES)) this.keys[k] = 0;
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

  /// What the body bumps into around (x, y) within `span` metres: the walls, furniture and decor (owner/solids.ts),
  /// the walkable floor, and the other bodies.
  private solid(x: number, y: number, span: number, others = this.host.others()): Solid {
    const all = solids();
    const site = siteBox();
    const reach = span + FIRST_PERSON.reach + 0.05;
    return {
      hard: near(all.hard, { x, y }, span + 0.05),
      soft: near(all.soft, { x, y }, span + 0.05),
      inBounds: (px, py) => inside(px, py, site) || onStationFloor({ x: px, y: py }),
      others: others.filter((o) => Math.abs(o.x - x) < reach && Math.abs(o.y - y) < reach),
      reach: FIRST_PERSON.reach,
    };
  }

  /// The free spot nearest `at` (the capsule's stand) clear of the walls, the items and whoever stands there.
  private spawnAt(at: { x: number; y: number }): { x: number; y: number } {
    const others = this.host.others();
    const s = this.solid(at.x, at.y, 1.6, others);
    if (clear(at, s)) return at;
    for (let r = 0.1; r <= 1.5 + 1e-9; r += 0.1)
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const p = { x: at.x + Math.sin(a) * r, y: at.y + Math.cos(a) * r };
        if (clear(p, s)) return p;
      }
    return snapToFree(houseGrid(), at, 0.6) ?? at;
  }

  /// One frame: keys to motion, the body posed, the camera at the eyes. `right` is how much of the canvas the panel
  /// covers on the right (px), so the view's centre (and the crosshair) sits in the middle of what is seen.
  update(rawDt: number, t: number, right: number): void {
    const F = FIRST_PERSON;
    const dt = Number.isFinite(rawDt) ? Math.max(0, Math.min(F.maxDt, rawDt)) : 0;
    this.clock += dt;
    const k = this.keys;
    let moved = 0;
    if (!this.leaving) {
      const turn = approach(this.spin, (k.turnL - k.turnR) * F.turn, F.turnEase, dt);
      this.spin = Math.abs(turn.v) < 1e-3 && k.turnL === k.turnR ? 0 : turn.v;
      this.yaw = wrap(this.yaw + turn.d);
      const fwd = k.fwd - k.back;
      const side = k.left - k.right;
      const len = Math.hypot(fwd, side);
      // W with A is as fast as W alone: the keys give a direction, the pace is the walk's or the run's.
      const pace = len > 0 ? (k.run ? F.run : F.walk) : 0;
      const rate = len > 0 ? F.accel : F.stop;
      const f = approach(this.vf, len > 0 ? (fwd / len) * pace : 0, rate, dt);
      const s = approach(this.vs, len > 0 ? (side / len) * pace : 0, rate, dt);
      this.vf = f.v;
      this.vs = s.v;
      if (len === 0 && Math.hypot(this.vf, this.vs) < 0.05) this.vf = this.vs = 0;
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      // Forward is +z at heading 0 (the rig's front); the left hand is +x.
      const dx = sin * f.d + cos * s.d;
      const dy = cos * f.d - sin * s.d;
      const x0 = this.x;
      const y0 = this.y;
      const span = Math.hypot(dx, dy) + F.push * dt;
      const solid = this.solid(x0, y0, span);
      let p = { x: x0, y: y0 };
      if (dx !== 0 || dy !== 0) p = slide(p, dx, dy, solid);
      // Whatever came nearer than it may (a body that walked into this one) eases it aside.
      p = ease(p, solid, F.push, dt, dx !== 0 || dy !== 0 ? { x: dx, y: dy } : null);
      this.x = p.x;
      this.y = p.y;
      moved = Math.hypot(p.x - x0, p.y - y0);
      // What a wall took off the move comes off the velocity too: pressing into a wall does not wind up speed, and a
      // glancing bump keeps only the along-wall part.
      const want = Math.hypot(dx, dy);
      if (want > 1e-6 && moved < want * 0.98 && dt > 0) {
        const mx = (p.x - x0) / dt;
        const my = (p.y - y0) / dt;
        const keep = Math.min(1, moved / want);
        this.vf = (sin * mx + cos * my) * (keep < 0.02 ? 0 : 1);
        this.vs = (cos * mx - sin * my) * (keep < 0.02 ? 0 : 1);
      }
      const look = k.up - k.down;
      if (look !== 0) {
        this.lookGoal = Math.max(-F.pitchMax, Math.min(F.pitchMax, this.lookGoal + look * F.pitchKey * dt));
        this.lookAt = this.clock;
      } else if (this.clock - this.lookAt > F.wheelHold) this.lookGoal = approach(this.lookGoal, 0, F.level, dt).v;
      if (Math.abs(this.lookGoal) < 1e-3) this.lookGoal = 0;
      this.pitch = approach(this.pitch, this.lookGoal, F.look, dt).v;
      if (Math.abs(this.pitch) < 1e-4 && this.lookGoal === 0) this.pitch = 0;
      this.report(false);
    }
    this.opacity = this.leaving ? Math.max(0, this.opacity - dt / F.fade) : Math.min(1, this.opacity + dt / F.fade);
    if (this.host.reduced) this.opacity = this.leaving ? 0 : 1;
    if (this.leaving && this.opacity <= 0) {
      this.finish();
      return;
    }
    this.last.dt = dt;
    this.last.moved = moved;
    this.pose(dt, t, moved);
    this.floor = approach(this.floor, floorAt(this.x, this.y), 10, dt).v;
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

  private pose(dt: number, t: number, moved: number): void {
    const F = FIRST_PERSON;
    // The body's pace as it really goes (what a wall took off does not count), smoothed over a few frames.
    this.pace = dt > 0 ? approach(this.pace, moved / dt, 20, dt).v : this.pace;
    if (this.pace < 0.02) this.pace = 0;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const k = this.pace > 0 ? Math.min(1, this.pace / Math.max(1e-6, Math.hypot(this.vf, this.vs))) : 0;
    const wx = (sin * this.vf + cos * this.vs) * k;
    const wy = (cos * this.vf - sin * this.vs) * k;
    // The feet: planted on the floor and stepped the way the body goes (owner/stride.ts); a footfall as each lands,
    // softer than the engram's.
    const landed = stepFeet(this.feet, this.x, this.y, this.yaw, wx, wy, dt);
    for (const side of landed)
      if (t - this.lastStep > 0.12) {
        this.lastStep = t;
        this.host.step(this.feet[side].x, this.feet[side].y, F.stepGain);
      }
    // The upper body swings with the same cycle (its arms against the legs), running arms and a slight crouch when fast.
    const run = this.feet.run;
    const amount = Math.min(1, this.pace / F.walk) * (1 + 0.35 * run);
    const still = idlePose(t);
    const upper = amount > 0.01 ? mix(still, walkPose((this.feet.phase + 0.25) * STRIDE, amount), Math.min(1, amount)) : still;
    runArms(upper, this.feet.phase, run * Math.min(1, amount));
    const f = frame(this.x, this.y, this.yaw, upper);
    // The hips sink as far as a planted foot far ahead or behind needs for the leg to reach it (as the engram's gait
    // does), eased so the body never bobs in a jerk.
    let drop = -GAIT_IK.crouch * run;
    for (const side of ["L", "R"] as const) {
      const foot = this.feet[side];
      const p = toRoot(f, [foot.x, ANKLE + foot.h, foot.y]);
      f.feet[side] = { p, knee: [side === "L" ? 0.08 : -0.08, 0, 1], toe: 0, yaw: 0 };
      if (!foot.planted) continue;
      const h = Math.hypot(p[0] - (side === "L" ? 1 : -1) * DIM.hipX, p[2]);
      const reach = GAIT_IK.reach * (DIM.thigh + DIM.shin);
      drop = Math.min(drop, p[1] + Math.sqrt(Math.max(0, reach * reach - h * h)) - (DIM.hipHeight + DIM.hipY));
    }
    this.sink = approach(this.sink, drop, 25, dt).v;
    upper.hips = [upper.hips[0], upper.hips[1] + Math.min(this.sink, drop + 0.004), upper.hips[2]];
    applyPose(this.rig, posture(f));
    this.rig.joints.head.scale.setScalar(this.leaving ? 1 : OWN_HEAD_SCALE);
    this.rig.root.position.set(this.x, this.floor, this.y);
    this.rig.root.rotation.y = this.yaw;
    this.rig.setOpacity(this.opacity);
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
    // The rig's skeleton keeps its bone matrices in a texture on the GPU: freed with the body, so coming in and going
    // out again and again holds no more memory than coming in once. The merged geometry and the materials are the
    // look's shared ones (character/rig.ts) and stay.
    const skeletons = new Set<THREE.Skeleton>();
    this.rig.root.traverse((o) => {
      const s = (o as THREE.SkinnedMesh).isSkinnedMesh ? (o as THREE.SkinnedMesh).skeleton : null;
      if (s) skeletons.add(s);
    });
    for (const s of skeletons) s.dispose();
  }
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}
