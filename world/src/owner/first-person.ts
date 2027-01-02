import * as THREE from "three";
import type { Actor, ActorFrame } from "../anim/actor";
import { floorAt, spot } from "../anim/spots";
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
import { Interact, type InteractWorld, type Lang } from "./interact";
import { OwnerPlay, goalOf, type Place, type Shift, type Use } from "./play";
import { findPath } from "../anim/planner";
import type { Point } from "../layout";
import { Bridge } from "./bridge";
import { FRAMING, anglesTo, framed, type Angles } from "./framing";
import type { TvView } from "../protocol/TvView";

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
  // While the body does something at an item (owner/play.ts), the eyes ride its head: how fast the camera follows
  // the eyes across and up (per second; up slower, so a sway never bobs the view), how fast it turns with the
  // head and how much of the head's own pitch it takes (the rest stays level: no lurch as the body sits or lies),
  // how far Q / E turn the look from the body's way (radians, at `turn`), how long the view eases back to the keys'
  // body afterwards (seconds), how fast a look let go levels again, and how far back from the face the eyes ride
  // (metres: a body leaning over a counter never puts them in it); the view takes `share` of the head's own turn
  // from the body's way, and how fast the view widens and narrows to keep the props in frame (per second).
  // The walk to an item (`approach`): a route point counts as passed this near (metres), the end as reached this
  // near; the turn to a point is steered at `steer` per radian of it, walked straight under `straight` radians off,
  // at `slow` of the pace up to `wide`, not at all beyond; the last `ease` metres slow down to at least `creep` of
  // the pace; at the end it turns to the move's way until `faced` radians off (at most `turnMax` seconds). A walk
  // that gets no nearer by `progress` in `stuck` seconds starts the move when within `near`, else gives up; within
  // `close` it starts after `wait` (a stand just inside a piece of furniture's clearance: the move's own bridge walks
  // the rest).
  way: { close: 0.45, wait: 0.6, pass: 0.3, there: 0.14, steer: 2.2, straight: 0.5, wide: 1.2, slow: 0.35, ease: 0.5, creep: 0.3, faced: 0.2, turnMax: 1.2, progress: 0.04, stuck: 2.5, near: 0.7 },
  ride: { across: 14, up: 6, turn: 6, tilt: 5, pitch: 0.45, lookMax: 1.5, back: 0.45, level: 0.8, behind: 0.06, share: 0.5, widen: 3 },
};

// In first person the head joint (and with it the head, face and hair skinned to it) is shrunk to nothing, so the
// eyes never see the inside of their own head while the hands and arms still show. The rig stays merged like every
// other body (one draw call), so first person costs no more than another person in the house.
export const OWN_HEAD_SCALE = 1e-3;

// The live world the body uses items in (main.ts): the live clock (the engram's, seconds), the world's bodies it
// joins while it plays a move (world.ts `own`), and what the crosshair needs (owner/interact.ts).
export type OwnerWorld = InteractWorld & {
  now(): number;
  join(actor: Actor, rig: Rig, look: ReturnType<typeof lookFor>): void;
  part(): void;
  frame(): ActorFrame | null;
  dispose?(): void;
};

export type FirstPersonHost = {
  scene: THREE.Scene;
  canvas: HTMLCanvasElement;
  body: BodyType;
  reduced: boolean;
  send(m: ScreenMessage): boolean;
  // The other bodies on the floor this frame (engram, robots, mops).
  others(): readonly { x: number; y: number }[];
  step(x: number, y: number, gain: number): void;
  world?: OwnerWorld;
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

// The eyes' height over the floor for each body, and how far over the head joint they sit (the camera rides the
// head there while the body plays a move): measured once on a plain rig in the idle pose.
const eyes = new Map<BodyType, number>();
const eyesOverHead = new Map<BodyType, number>();

function eyeOverHead(body: BodyType, look: ReturnType<typeof lookFor>): number {
  const known = eyesOverHead.get(body);
  if (known !== undefined) return known;
  const eye = eyeHeight(body, look);
  const rig = buildRig(look, { merged: false });
  applyPose(rig, idlePose(0));
  rig.root.position.set(0, 0, 0);
  rig.root.rotation.set(0, 0, 0);
  rig.root.updateMatrixWorld(true);
  const lift = eye - rig.joints.head.getWorldPosition(new THREE.Vector3()).y;
  eyesOverHead.set(body, lift);
  return lift;
}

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

export type FirstPersonProbe = { x: number; y: number; yaw: number; pitch: number; speed: number; pace: number; floor: number; phase: number; planted: [boolean, boolean]; keys: string[]; run: boolean; viewing: boolean; dt: number; moved: number; doing: string | null; item: string | null; target: string | null; walking: boolean; hipsY: number; headY: number; camY: number; props: number; propsSeen: number };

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
  private reported = { at: -Infinity, x: NaN, y: NaN, yaw: NaN, act: "" };
  private readonly beat: ReturnType<typeof setInterval>;
  private readonly crosshair: HTMLDivElement;
  private readonly flash: HTMLDivElement;
  private readonly undo: (() => void)[] = [];
  private greetW = 0;
  private greetUntil = -Infinity;
  private greetArmed = true;
  private sameRoom = false;
  private readonly look: ReturnType<typeof lookFor>;
  private readonly interact: Interact | null;
  private readonly world: OwnerWorld | null;
  private play: OwnerPlay | null = null;
  // The camera as drawn (the eyes, or the head they ride while the body plays), and how long it still eases to the
  // keys' body after a play.
  private readonly cam = { p: new THREE.Vector3(), yaw: 0, pitch: 0, seen: false, fov: FIRST_PERSON.fov };
  private easeBack = 0;
  private lookYaw = 0;
  // The engram's game the body last joined (followGame).
  private game = "";
  private gameSeen = false;
  // The walk to an item before its move (or to a game's side): by the keys' own motion along the nav grid's route,
  // sliding along what it meets and yielding to the other bodies; then the move starts where the body arrived.
  private way: { path: Point[]; i: number; use: Use; place: Place; heading: number; best: number; since: number; turnFrom: number | null } | null = null;
  private readonly head = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), f: new THREE.Vector3() };

  constructor(private readonly host: FirstPersonHost) {
    const self = this;
    const look = lookFor(host.body, OUTFITS[host.body]);
    this.look = look;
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
    // The live world, when the scene is live (main.ts keeps it on `window.__engram`): the body uses items there.
    const live = typeof window !== "undefined" ? window.__engram?.live : null;
    const world = host.world ?? (live ? new Bridge(live, window.__engram?.bus ?? null, host.scene) : null);
    this.world = world;
    this.interact = world
      ? new Interact(document, world, {
          get x() {
            return self.x;
          },
          get y() {
            return self.y;
          },
          lang: () => (document.documentElement.lang === "en" ? "en" : "tr") as Lang,
          doing: () => self.doing(),
          start: (use, shift) => self.start(use, shift),
          stop: () => self.stopUse(),
          retune: (tv, activity) => self.retune(tv, activity),
        })
      : null;
    // A click on an item in reach opens its menu too (the mouse stays free for the panels: a click elsewhere does
    // nothing here).
    const click = (e: MouseEvent) => {
      if (!this.interact || this.leaving || e.target !== host.canvas || e.button !== 0) return;
      const r = host.canvas.getBoundingClientRect();
      const nx = ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1;
      const ny = -(((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1);
      this.interact.click(this.camera, nx, ny);
    };
    host.canvas.addEventListener("click", click);
    this.undo.push(() => host.canvas.removeEventListener("click", click));
    requestAnimationFrame(() => requestAnimationFrame(() => (this.flash.style.opacity = "0")));
    // The scripted drivers (`?probe`) reach the body itself, to place it and to read it.
    if (typeof location !== "undefined" && new URLSearchParams(location.search).has("probe")) (window as { __ownerBody?: FirstPerson }).__ownerBody = this;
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
    return { x: this.x, y: this.y, yaw: this.yaw, pitch: this.pitch, speed: Math.hypot(this.vf, this.vs), pace: this.pace, floor: this.floor, phase: this.feet.phase, planted: [this.feet.L.planted, this.feet.R.planted], keys, run: this.keys.run, viewing: this.viewing, dt: this.last.dt, moved: this.last.moved, doing: this.play?.use.move ?? null, item: this.play?.use.item ?? null, target: this.interact?.aimed() ?? null, walking: !!this.way, ...this.heights() };
  }

  /// How high the body's hips and head and the eyes are, and how many of the props in its hands the eyes see.
  private heights(): { hipsY: number; headY: number; camY: number; props: number; propsSeen: number } {
    this.rig.root.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    // (Props at the face, a cup at the lips or a toothbrush in the mouth, are not in a person's view: as the framing,
    // the probe leaves out what is nearer the eyes than FRAMING.near.)
    const props = (this.world instanceof Bridge ? this.world.props() : []).filter((p) => p.position.distanceTo(this.camera.position) >= FRAMING.near);
    // A prop is in view when any of it is (its middle or a corner of its bounds).
    const seen = props.filter((p) => {
      const b = p.box;
      const corners = [p.position, ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => new THREE.Vector3(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z))];
      return corners.some((c) => {
        const q = c.clone().project(this.camera);
        return Math.abs(q.x) <= 1 && Math.abs(q.y) <= 1 && q.z > -1 && q.z < 1;
      });
    }).length;
    return { hipsY: round(this.rig.joints.hips.getWorldPosition(v).y), headY: round(this.rig.joints.head.getWorldPosition(v).y), camY: round(this.camera.position.y), props: props.length, propsSeen: seen };
  }

  private key(e: KeyboardEvent, on: number): void {
    // The Shift state rides on every key event, so a Shift let go while the window was away is seen at once.
    if (isShift(e)) this.keys.run = on === 1;
    else this.keys.run = e.shiftKey;
    // macOS sends no key-up for a letter let go while Command is held: a Command press lets go of everything.
    if (on && (e.key === "Meta" || e.code === "MetaLeft" || e.code === "MetaRight")) return this.release();
    const free = !this.leaving && !e.metaKey && !e.ctrlKey && !e.altKey && !typingIn(e.target) && !typingIn(document.activeElement) && !inModal(e.target) && !inModal(document.activeElement);
    // The item menu takes its keys first (numbers, arrows, Enter, Esc, F): nothing under it sees them.
    if (on && free && this.interact?.menu.key(e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (on && free && !e.repeat && (e.code === "KeyF" || (e.code === "KeyT" && this.play))) {
      e.preventDefault();
      if (e.code === "KeyF") this.interact?.press();
      else this.interact?.retune();
      return;
    }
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
    // A step away ends what the body does at the item (it gets up, the props go), and a walk closes the menu.
    if (on && (k === "fwd" || k === "back" || k === "left" || k === "right")) {
      this.interact?.menu.close();
      if ((this.play && !this.play.stopping) || this.way) this.stopUse();
    }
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
    // The item the body uses and what it does there (the move, and its channel), while it does (owner/play.ts).
    const use = this.play && !this.play.stopping ? this.play.use : null;
    const act = use ? `${use.item}|${use.activity}` : "";
    const changed = !(Math.hypot(this.x - r.x, this.y - r.y) < FIRST_PERSON.moved) || Math.abs(wrap(this.yaw - r.yaw)) >= FIRST_PERSON.turned;
    if (!now && act === r.act && !(changed && t - r.at >= FIRST_PERSON.reportMs) && t - r.at < FIRST_PERSON.beatMs - 50) return;
    const m: ScreenMessage = use ? { type: "presence", x: round(this.x), y: round(this.y), yaw: round(wrap(this.yaw)), item: use.item, activity: use.activity } : { type: "presence", x: round(this.x), y: round(this.y), yaw: round(wrap(this.yaw)) };
    if (this.host.send(m)) Object.assign(r, { at: t, x: this.x, y: this.y, yaw: this.yaw, act });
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
    if (!this.play && !this.leaving) this.followGame();
    if (this.play && !this.leaving) this.playing(dt);
    else if (!this.leaving) {
      // The keys, or the walk to an item steering as the keys would.
      const drive = this.way ? this.steer() : { fwd: k.fwd - k.back, side: k.left - k.right, turn: k.turnL - k.turnR, gain: k.run ? F.run / F.walk : 1 };
      const turn = approach(this.spin, drive.turn * F.turn, F.turnEase, dt);
      this.spin = Math.abs(turn.v) < 1e-3 && drive.turn === 0 ? 0 : turn.v;
      this.yaw = wrap(this.yaw + turn.d);
      const fwd = drive.fwd;
      const side = drive.side;
      const len = Math.hypot(fwd, side);
      // W with A is as fast as W alone: the keys give a direction, the pace is the walk's or the run's.
      const pace = len > 0 ? F.walk * drive.gain : 0;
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
      } else if (this.clock - this.lookAt > F.wheelHold && !(this.interact?.aimed() && this.lookGoal !== 0)) this.lookGoal = approach(this.lookGoal, 0, F.level, dt).v;
      // (A look held on an item, down at a bench or up at a shelf, stays on it until it leaves the item.)
      if (Math.abs(this.lookGoal) < 1e-3) this.lookGoal = 0;
      this.pitch = approach(this.pitch, this.lookGoal, F.look, dt).v;
      if (Math.abs(this.pitch) < 1e-4 && this.lookGoal === 0) this.pitch = 0;
      if (this.way) this.arrive();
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
    if (this.play) this.rig.joints.head.scale.setScalar(OWN_HEAD_SCALE);
    else this.pose(dt, t, moved);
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
    this.aim(dt);
    this.interact?.frame(this.camera, rect.left + (w - shift * 2) / 2, rect.top + h / 2, !this.leaving);
  }

  /// The camera: at the eyes over the body the keys walk, or riding the head of the body that plays a move, eased
  /// (never snapped) between the two.
  private aim(dt: number): void {
    const F = FIRST_PERSON;
    const R = F.ride;
    const c = this.cam;
    let yaw: number;
    let pitch: number;
    let fov = F.fov;
    let framing: Angles[] = [];
    const goal = new THREE.Vector3();
    if (this.play) {
      const hd = this.head;
      this.rig.root.updateMatrixWorld(true);
      this.rig.joints.head.matrixWorld.decompose(hd.p, hd.q, hd.s);
      hd.f.set(0, 0, 1).applyQuaternion(hd.q);
      // The way the head looks, across; lying on the back (the head looking up) the body's own way.
      // (Half of the head's own turn from the body's way: the view follows a glance without swinging with it.)
      const across = Math.abs(hd.f.y) < 0.8 ? wrap(this.yaw + wrap(Math.atan2(hd.f.x, hd.f.z) - this.yaw) * R.share) : this.yaw;
      // Over the head joint, a little back from the face: a body leaning over a counter never puts the eyes in it.
      goal.set(hd.p.x - Math.sin(across) * R.behind, hd.p.y + eyeOverHead(this.host.body, this.look), hd.p.z - Math.cos(across) * R.behind);
      yaw = across + this.lookYaw;
      pitch = Math.max(-F.pitchMax, Math.min(F.pitchMax, Math.asin(Math.max(-1, Math.min(1, hd.f.y))) * R.pitch + this.pitch + lookDown(this.play.use.move)));
      // The props in the hands and what the move is about stay in frame (owner/framing.ts).
      const f = this.frameFor(goal, { yaw, pitch });
      yaw = f.yaw;
      pitch = Math.max(-F.pitchMax, Math.min(F.pitchMax, f.pitch));
      fov = f.fov;
      framing = f.points;
    } else {
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      goal.set(this.x + sin * F.ahead, this.floor + this.eye, this.y + cos * F.ahead);
      yaw = this.yaw;
      pitch = this.pitch;
    }
    const smooth = (this.play || this.easeBack > 0) && c.seen && !this.host.reduced;
    if (smooth) {
      const kAcross = this.play ? R.across : 1 / Math.max(0.05, R.back) * 3;
      const kUp = this.play ? R.up : kAcross;
      const a = 1 - Math.exp(-kAcross * dt);
      const u = 1 - Math.exp(-kUp * dt);
      c.p.x += (goal.x - c.p.x) * a;
      c.p.z += (goal.z - c.p.z) * a;
      c.p.y += (goal.y - c.p.y) * u;
      const turn = 1 - Math.exp(-(this.play ? R.turn : kAcross) * dt);
      c.yaw = wrap(c.yaw + wrap(yaw - c.yaw) * turn);
      c.pitch += (pitch - c.pitch) * (1 - Math.exp(-(this.play ? R.tilt : kAcross) * dt));
      this.easeBack = Math.max(0, this.easeBack - dt);
    } else {
      c.p.copy(goal);
      c.yaw = yaw;
      c.pitch = pitch;
    }
    c.seen = true;
    c.fov = this.host.reduced ? fov : approach(c.fov, fov, R.widen, dt).v;
    // The eased look never leaves a framed prop behind: where a prop moves faster than the easing follows, the look
    // is held just far enough to keep it in frame, and the view widens at once when it must (it narrows slowly).
    if (framing.length) {
      const held = framed({ yaw: c.yaw, pitch: c.pitch }, framing, c.fov, this.camera.aspect || 1.6);
      c.yaw = held.yaw;
      c.pitch = held.pitch;
      c.fov = held.fov;
    }
    if (Math.abs(this.camera.fov - c.fov) > 0.01) {
      this.camera.fov = c.fov;
      this.camera.updateProjectionMatrix();
    }
    const sin = Math.sin(c.yaw);
    const cos = Math.cos(c.yaw);
    const cp = Math.cos(c.pitch);
    this.camera.position.copy(c.p);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(c.p.x + sin * cp, c.p.y + Math.sin(c.pitch), c.p.z + cos * cp);
    this.camera.updateMatrixWorld();
  }

  /// The look that keeps the held props and what the move is about in frame, from the eyes at `eye` (FRAMING_FOR).
  private frameFor(eye: THREE.Vector3, view: Angles): Angles & { fov: number; points: Angles[] } {
    const play = this.play!;
    const points: Angles[] = [];
    for (const p of this.world instanceof Bridge ? this.world.props() : []) {
      const a = anglesTo(eye, p.position);
      if (a.d >= FRAMING.near) points.push(a);
    }
    const s = subjectOf(play.use, this.yaw, this.x, this.y, (id) => this.world?.height(id) ?? 1);
    let base = view;
    if (s) {
      const a = anglesTo(eye, s.at);
      points.push(a);
      if (s.look) base = { yaw: a.yaw, pitch: a.pitch };
    }
    return { ...framed(base, points, FIRST_PERSON.fov, this.camera.aspect || 1.6), points };
  }

  /// One frame of a play: the body is where the engram's player draws it; Q / E turn the look, R / C and the wheel
  /// tilt it as ever; once the exit has played out the body is the keys' again, where it stands.
  private playing(dt: number): void {
    const F = FIRST_PERSON;
    const play = this.play!;
    const world = this.world!;
    const k = this.keys;
    this.lookYaw = Math.max(-F.ride.lookMax, Math.min(F.ride.lookMax, this.lookYaw + (k.turnL - k.turnR) * F.turn * dt));
    const look = k.up - k.down;
    if (look !== 0) {
      this.lookGoal = Math.max(-F.pitchMax, Math.min(F.pitchMax, this.lookGoal + look * F.pitchKey * dt));
      this.lookAt = this.clock;
    } else if (this.clock - this.lookAt > F.wheelHold) this.lookGoal = approach(this.lookGoal, 0, F.ride.level, dt).v;
    this.pitch = approach(this.pitch, this.lookGoal, F.look, dt).v;
    const f = world.frame();
    if (f) {
      this.x = f.x;
      this.y = f.y;
      this.yaw = f.heading;
    }
    // A game the body sat in on ends with the engram's game (once the engram has been seen playing it).
    if (play.use.game && !play.stopping) {
      const theirs = world.engram()?.move === play.use.move;
      if (theirs) this.gameSeen = true;
      else if (this.gameSeen) this.stopUse();
    }
    if (play.done(f, world.now())) this.endUse();
    this.report(false);
  }

  /// A game with the engram started from the panel while the body is in (DUNYAYA-GIRIS.md "Oyunlar"): the body goes
  /// to its side once per game: at a table it sits in the game's other seat in the engram's own seated game pose
  /// (the board games: across the table; the bar: the next stool), at the lanes, the dartboard and the beer pong and
  /// pool tables it stands (beside the engram, or across the table).
  private followGame(): void {
    const e = this.world?.engram();
    if (!e?.move || !e.move.endsWith("_game") || (e.phase !== "enter" && e.phase !== "loop")) return;
    const item = e.items.find((i) => i.actor && i.move === e.move)?.id;
    if (!item || this.way) return;
    const key = `${e.move}|${item}`;
    if (key === this.game) return;
    this.game = key;
    this.joinGame(item, e.move, e);
  }

  /// Joins the engram's game `move` at `item`, the engram at `e` (also the scripted drivers').
  joinGame(item: string, move: string, e: { x: number; y: number; heading: number }): void {
    const seat = gameSeat(item, move, e, { x: this.x, y: this.y });
    if (!seat) return;
    if (seat.place) this.start({ move, item, activity: move, game: true }, seat.place);
    else this.start({ move: "", item, activity: "", to: seat.to, face: seat.face }, { x: 0, y: 0 });
  }

  /// What the menu's F and the probe see the body doing (on its way there too), or null.
  doing(): Use | null {
    if (this.play && !this.play.stopping) return this.play.use;
    return this.way && this.way.use.move ? this.way.use : null;
  }

  /// Starts what the person chose at an item (owner/interact.ts): the walk there, then the engram's move.
  private start(use: Use, place: Shift): void {
    const world = this.world;
    if (!world || this.leaving || this.play) return;
    let goal;
    try {
      goal = goalOf(use, place);
    } catch {
      return;
    }
    if (!goal) return;
    this.release();
    const path = routeTo({ x: this.x, y: this.y }, goal.at);
    this.way = { path, i: 1, use, place, heading: goal.heading, best: Infinity, since: this.clock, turnFrom: null };
    this.report(true);
  }

  /// The walk's keys: along the route, turning to the next point first, at the walk's pace; at the end, turned to
  /// the move's way.
  private steer(): { fwd: number; side: number; turn: number; gain: number } {
    const w = this.way!;
    const W = FIRST_PERSON.way;
    while (w.i < w.path.length - 1 && Math.hypot(w.path[w.i].x - this.x, w.path[w.i].y - this.y) < W.pass) w.i++;
    const to = w.path[Math.min(w.i, w.path.length - 1)];
    const d = Math.hypot(to.x - this.x, to.y - this.y);
    const last = w.i >= w.path.length - 1;
    if (last && d < W.there) {
      const diff = wrap(w.heading - this.yaw);
      return { fwd: 0, side: 0, turn: Math.max(-1, Math.min(1, diff * W.steer)), gain: 1 };
    }
    const diff = wrap(Math.atan2(to.x - this.x, to.y - this.y) - this.yaw);
    const a = Math.abs(diff);
    const gain = a < W.straight ? 1 : a < W.wide ? W.slow : 0;
    // The last half metre is walked slower, so the body stops on the point instead of past it.
    const near = last ? Math.max(W.creep, Math.min(1, d / W.ease)) : 1;
    return { fwd: gain > 0 ? 1 : 0, side: 0, turn: Math.max(-1, Math.min(1, diff * W.steer)), gain: gain * near };
  }

  /// After a frame of the walk: arrived (and turned) starts the move; a walk that stopped getting nearer (the engram
  /// or a robot in the way for long, a route the body cannot pass) starts it from near enough, or gives up.
  private arrive(): void {
    const w = this.way!;
    const W = FIRST_PERSON.way;
    const goal = w.path[w.path.length - 1];
    const d = Math.hypot(goal.x - this.x, goal.y - this.y);
    if (d < w.best - W.progress) {
      w.best = d;
      w.since = this.clock;
    }
    const there = d < W.there;
    if (there && w.turnFrom === null) w.turnFrom = this.clock;
    const turned = there && (Math.abs(wrap(w.heading - this.yaw)) < W.faced || this.clock - (w.turnFrom ?? this.clock) > W.turnMax);
    const stuck = this.clock - w.since > W.stuck;
    const close = this.clock - w.since > W.wait && d < W.close;
    if (!turned && !close && !(stuck && d < W.near)) {
      if (stuck) {
        this.way = null;
        this.report(true);
      }
      return;
    }
    this.way = null;
    this.vf = this.vs = this.spin = 0;
    if (!w.use.move) {
      this.report(true);
      return;
    }
    const world = this.world;
    if (!world) return;
    try {
      this.play = new OwnerPlay(w.use, { x: this.x, y: this.y, heading: this.yaw }, this.host.body, this.look.build, world.now(), w.place);
    } catch {
      this.play = null;
      return;
    }
    world.join(this.play.actor, this.rig, this.look);
    this.lookYaw = 0;
    this.gameSeen = false;
    this.report(true);
  }

  /// F or a step: the body gets up (the move's exit), then walks by the keys again; on the way there, it stops.
  private stopUse(): void {
    if (this.way) {
      this.way = null;
      this.report(true);
      return;
    }
    if (!this.play || !this.world) return;
    this.play.stop(this.world.now());
    this.report(true);
  }

  private retune(tv: TvView, activity: string): void {
    this.play?.retune(tv, activity);
    this.report(true);
  }

  /// The play is over: the rig is the keys' again, standing where the exit left it.
  private endUse(): void {
    if (!this.play) return;
    this.play = null;
    this.world?.part();
    this.feet = standing(this.x, this.y, this.yaw);
    this.pace = 0;
    this.sink = 0;
    this.easeBack = FIRST_PERSON.ride.back;
    this.lookYaw = 0;
    this.report(true);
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
    this.way = null;
    if (this.play) {
      this.play = null;
      this.world?.part();
      this.feet = standing(this.x, this.y, this.yaw);
    }
    this.interact?.clear();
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
    if (this.play) this.world?.part();
    this.play = null;
    this.interact?.dispose();
    if (!this.host.world) this.world?.dispose?.();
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

// Where the person goes for a game with the engram at `item` (DUNYAYA-GIRIS.md "Oyunlar"): at the board games' tables
// into the game's other seat, the engram's own seated play turned half round the table; at the bar counter onto the
// next stool, the same play moved along the counter; at the lanes, the dartboard and archery standing beside the
// engram; at the pool and beer pong tables standing across from it. A standing spot is a free one of the nav grid.
export const GAME_SIDE = { turns: [Math.PI, Math.PI / 2, -Math.PI / 2], reach: 0.35, seated: new Set(["chess_table", "go_table"]), along: new Set(["bar_counter"]), lanes: new Set(["bowling_lane", "bow_rack", "archery_target", "dartboard"]), stool: 0.75, beside: 1.1, free: 0.8, ahead: 3 };

export function gameSeat(item: string, move: string, e: { x: number; y: number; heading: number }, body: Point = { x: e.x, y: e.y }): { place?: Place; to?: Point; face?: Point } | null {
  let s;
  try {
    s = spot(item);
  } catch {
    return null;
  }
  const c = { x: (s.box[0] + s.box[2]) / 2, y: (s.box[1] + s.box[3]) / 2 };
  if (GAME_SIDE.seated.has(s.kind)) {
    // Across the table; where that side cannot be walked to from where the body is (the corridor's chess table
    // stands in a nook), the side beside, or the nearest side with room.
    const g = houseGrid();
    const from = snapToFree(g, body, ROUTE.snap);
    let near: { place: Place; d: number } | null = null;
    for (const turn of GAME_SIDE.turns) {
      const place = { x: 0, y: 0, turn, pivot: c };
      let goal: Point | null = null;
      try {
        goal = goalOf({ move, item, activity: move }, place)?.at ?? null;
      } catch {
        goal = null;
      }
      const to = goal ? snapToFree(g, goal, GAME_SIDE.reach) : null;
      if (!goal || !to) continue;
      if (from && findPath(g, from, to)) return { place };
      const d = Math.hypot(goal.x - body.x, goal.y - body.y);
      if (!near || d < near.d) near = { place, d };
    }
    // No side on the map's way from here (the body off the map, a nook): the nearest side with room to sit.
    if (near) return { place: near.place };
  }
  if (GAME_SIDE.along.has(s.kind)) {
    const g = houseGrid();
    const r = { x: -Math.cos(s.poseLook), y: Math.sin(s.poseLook) };
    for (const k of [1, -1]) {
      const at = { x: s.stand.x + r.x * GAME_SIDE.stool * k, y: s.stand.y + r.y * GAME_SIDE.stool * k };
      const free = snapToFree(g, at, 0.3);
      if (free && Math.hypot(free.x - at.x, free.y - at.y) < 0.2) return { place: { x: r.x * GAME_SIDE.stool * k, y: r.y * GAME_SIDE.stool * k } };
    }
  }
  const lane = GAME_SIDE.lanes.has(s.kind) || GAME_SIDE.seated.has(s.kind);
  const want = lane ? { x: e.x - Math.cos(e.heading) * GAME_SIDE.beside, y: e.y + Math.sin(e.heading) * GAME_SIDE.beside } : { x: 2 * c.x - e.x, y: 2 * c.y - e.y };
  const to = snapToFree(houseGrid(), want, GAME_SIDE.free) ?? want;
  const face = lane ? { x: to.x + Math.sin(e.heading) * GAME_SIDE.ahead, y: to.y + Math.cos(e.heading) * GAME_SIDE.ahead } : c;
  return { to, face };
}

// How far the eyes look down while the body does something (radians): what the hands hold (a cup, a book, a plate,
// an instrument, the remote, the pieces on a board) sits in the view as it would for a person, who glances down at
// it. By the move's family; the rest a little.
export const LOOK_DOWN: Record<string, number> = {
  read: 0.5, eat: 0.5, drink: 0.38, coffee: 0.38, tea: 0.38, turkish_coffee: 0.38, wine: 0.34, snack: 0.42, fruit: 0.42, ice_cream: 0.38, popcorn: 0.38,
  handheld: 0.55, video_game: 0.5, guitar: 0.45, violin: 0.3, flute: 0.28, piano: 0.45, harp: 0.3, listen_music: 0.25,
  knitting: 0.55, sewing: 0.55, jewellery: 0.55, calligraphy: 0.55, origami: 0.55, pottery: 0.5, scale_model: 0.55, wood_carving: 0.55, painting: 0.35, run_model_train: 0.45, jigsaw: 0.6, block_building: 0.6, puzzle: 0.55,
  board_game: 0.6, go_game: 0.6, chess: 0.55, go: 0.55, never_game: 0.35, water_plants: 0.45, prune: 0.45, sow: 0.5, repot: 0.5, harvest: 0.5, pick_flowers: 0.45, plants: 0.2, planter: 0.4,
  tv: 0.5, film: 0.08, series: 0.08, documentary: 0.08, lounge: 0.25, nap: 0.1, sleep: 0, shower: 0.15, brush: 0.12, toilet: 0.3,
  exercise: 0.3, yoga: 0.2, meditation: 0.3, swim: 0, dance: 0.05, karaoke: 0.1, darts: 0.05, pool: 0.45, table_tennis: 0.2, foosball: 0.4, arcade: 0.15, pinball: 0.35, cigarette: 0.2, cigar: 0.2,
};
export const LOOK_DOWN_REST = 0.2;

export function lookDown(move: string): number {
  const dot = move.indexOf(".");
  return -(LOOK_DOWN[dot < 0 ? move : move.slice(0, dot)] ?? LOOK_DOWN_REST);
}

// The walk's route on the nav grid (the engram's own map), from and to the nearest free cells within `snap`: a seat's
// start that lies in a piece of furniture's clearance on the map is still reached (the last steps slide there, as
// the keys' walk does). Straight on when the map has no way.
export const ROUTE = { snap: 0.6 };

export function routeTo(from: Point, to: Point): Point[] {
  const g = houseGrid();
  const a = snapToFree(g, from, ROUTE.snap);
  const b = snapToFree(g, to, ROUTE.snap);
  const found = a && b ? findPath(g, a, b) : null;
  return found ? [from, ...found.slice(1, -1), to] : [from, to];
}

// What a move is about, kept in frame with the props (owner/framing.ts): the TV's screen and the console's (the
// remote and the pad in the lap come into the lower frame, the view widening a little when both cannot fit), and,
// looked at, the canvas at the easel (the brush hand works on it), the pour point at a plant bed, and the aim line
// down the cue at the pool table (a metre ahead at the table's height). By the move's family: `up` is the point's
// height as a share of the item's, `look` whether the view turns to it.
export const SUBJECTS: Record<string, { up?: number; ahead?: number; y?: number; look: boolean }> = {
  tv: { up: 0.72, look: false },
  video_game: { up: 0.7, look: false },
  painting: { up: 0.7, look: true },
  pool: { ahead: 1.0, y: 0.8, look: true },
  water_plants: { up: 0.5, look: true },
  prune: { up: 0.5, look: true },
  sow: { up: 0.4, look: true },
  repot: { up: 0.5, look: true },
  harvest: { up: 0.5, look: true },
  pick_flowers: { up: 0.5, look: true },
  plants: { up: 0.5, look: true },
  planter: { up: 0.5, look: true },
};

export function subjectOf(use: Use, heading: number, x: number, y: number, height: (id: string) => number): { at: { x: number; y: number; z: number }; look: boolean } | null {
  const dot = use.move.indexOf(".");
  const s = SUBJECTS[dot < 0 ? use.move : use.move.slice(0, dot)];
  if (!s) return null;
  if (s.ahead !== undefined) return { at: { x: x + Math.sin(heading) * s.ahead, y: s.y ?? 0.8, z: y + Math.cos(heading) * s.ahead }, look: s.look };
  let b: [number, number, number, number];
  try {
    b = spot(use.item).box;
  } catch {
    return null;
  }
  return { at: { x: (b[0] + b[2]) / 2, y: floorAt((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) + height(use.item) * (s.up ?? 0.5), z: (b[1] + b[3]) / 2 }, look: s.look };
}
