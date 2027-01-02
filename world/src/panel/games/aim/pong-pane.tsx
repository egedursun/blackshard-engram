import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { GameView, PongCup, PongThrowView, PongView } from "../../../protocol";
import { lookFor } from "../../../character/outfit";
import { character } from "../../../settings/character";
import { PONG, flightAt, launchLocal, releaseLocal } from "../../../items/pong/dims";
import { ballAt, pathOf, shotOf, type Path } from "../../../items/pong/path";
import { Button } from "../../../ui/button";
import { cn } from "../../../ui/utils";
import { useSkillHost } from "../skill3d/use-host";
import { useGame, useGameStore } from "../store";
import { fillIn } from "../words";
import { usePongWords, type PongWords } from "../pong-words";
import { Callout, HintCard, PowerMeter, SkipButton, useFirstHint, usePowerMeter } from "../skill3d/controls";
import { useCharge } from "../skill3d/charge";
import { HudFrame } from "../skill3d/hud-frame";
import { publishPlaying } from "../skill3d/playing";
import { ease, hashOf, stepAt, type Routine } from "./routine";
import { seeded, amplitude, makeSway } from "./sway";
import { AIM_BUDGET, PONG_BEATS as B, PONG_INPUT as I, PONG_SCENE as S, PONG_SWAY } from "./rules";
import { createPongScene, type CupDraw, type PongFrame, type PongScene } from "./pong-scene";
import { hit, lobTo, naturalSpeed, publishShown, racksAt, saidOf, speedOf, sweetOf, type Racks } from "./pong-state";
import { Timeline, followOf, tauOf, verdictOf } from "./pong-timeline";
import { cue, preloadPong } from "./sounds";

// Beer pong's pane: the owner aims at the engram's cups across the terrace table and throws with the shared skill
// controls (the reticle on the far rack's rim plane, the power meter, the hand's sway, the aimed lob in profile); every
// throw, the owner's and the engram's, is played from the engine's own launch along the one ball path
// (items/pong/path.ts), and what follows a cup going in plays after it: the engram drinks its own, the owner's comes
// off the table, a re-rack slides the last three together, overtime sets three each.

type Who = "owner" | "engram";

/// A drawn frame, for the stills and the play-through checks (e2e reads `window.__pongTrace` when it sets it to an
/// array): the moment, the throw playing (or -1 while aiming and -2 for the owner's ball before the engine's answer),
/// the ball's place in the table's frame, and what the engine scored the throw.
export type PongTrace = { now: number; i: number; tau: number; ball: [number, number, number] | null; landing: string | null; cup: number | null; look: string; splash: boolean };

/// The timeline's beats, for the play-through checks (set `window.__pongBeats` to an array): each throw's play starting
/// and ending, its callout, and the owner's controls unlocking, on the pane's clock (ms).
export type PongBeat = { now: number; i: number; by: string; what: "start" | "verdict" | "end" | "unlock" | "lock" | "release"; rate?: number; follow?: number };

declare global {
  interface Window {
    __pongTrace?: PongTrace[];
    __pongBeats?: PongBeat[];
  }
}

function beat(b: PongBeat): void {
  const out = typeof window !== "undefined" ? window.__pongBeats : undefined;
  if (out) out.push(b);
}

function traced(f: PongFrame, now: number, p: Play | null, i: number): void {
  const out = typeof window !== "undefined" ? window.__pongTrace : undefined;
  if (!out) return;
  out.push({ now, i: p ? p.i : i, tau: p ? tauOf(p, now) : 0, ball: f.ball ? [f.ball[0], f.ball[1], f.ball[2]] : null, landing: p ? p.t.landing : null, cup: p?.t.cup?.n ?? null, look: f.look, splash: !!f.splash });
  if (out.length > 200000) out.splice(0, out.length - 200000);
}

type Play = {
  i: number;
  t: PongThrowView;
  path: Path;
  routine: Routine | null;
  /// The play's clock (pong-timeline.ts): seconds into it are `base` plus the time since `t0` at `rate`.
  t0: number;
  base: number;
  rate: number;
  preset: number | null;
  replay: boolean;
  before: Racks;
  after: Racks;
  release: number;
  /// When the throw's result is plain and its callout shows (the splash, the rim, the table or the floor it reached).
  land: number;
  post: number;
  /// The stretch the camera follows a missed ball over, from its release, or null.
  follow: { from: number; to: number } | null;
  end: number;
  cued: Set<string>;
  revealed: boolean;
  /// The owner's own throw: the ball already flying on the pane's guess at the engine's launch when the engine's
  /// answer came (`came`, ms), so the guess hands over to the engine's path over a blink instead of jumping to it.
  guess: { from: [number, number, number]; v: [number, number, number] } | null;
  came: number;
};

type Input = { phase: "idle" | "charge" | "sent"; px: number; py: number; moved: boolean; aim: [number, number]; pressedAt: number; sentAt: number; sentTo: [number, number]; sentPower: number };

/// A callout: it stands clear of where the play happens, under the engram and its rack for the owner's throws (the
/// aiming view), over the table for the engram's (the watching view, the owner's cups at its foot).
type Shout = { text: string; sub?: string; tone: "mine" | "theirs" | "warn" | "plain"; big?: boolean; key: number; at: "top" | "bottom" };

const RESULT_LAND_MS = 1400;

// How far past the top of the arc the trajectory hint draws, as a share of the flight; the rest (the way down onto the
// cups) it leaves out.
const ARC_PAST = 0.12;

// How long the pane's guess at the owner's throw takes to hand over to the engine's path (ms).
const HANDOVER_MS = 140;

const CHIP = "inline-flex items-center gap-1.5 bg-black/65 px-2 py-1 text-[11px] text-white ring-1 ring-white/15";

const FRESH: Input = { phase: "idle", px: 0, py: 0, moved: false, aim: [...I.aim.start], pressedAt: 0, sentAt: 0, sentTo: [0, 0], sentPower: 0.5 };

/// The power meter `held` seconds into the charge: up from 0 to 1 over the engine's cycle and back down, eased, so it is
/// slow at the ends and quickest through the middle, where the sweet bands sit.
export function meterAt(held: number): number {
  return (1 - Math.cos((Math.PI * held) / PONG.meter.cycle)) / 2;
}

/// The sweet band the meter marks for an aim: the engine's for that depth (higher and narrower for the far cups).
export function bandOf(aim: [number, number]): [number, number] {
  const b = sweetOf(aim[0], aim[1]);
  return [b.lo, b.hi];
}

/// The engram's lob: settle, line up, a breath, the hand back and the lob forward to the release.
export function pongRoutine(seed: number): Routine {
  const rnd = seeded(seed);
  const steps: Routine["steps"] = [];
  let t = 0;
  for (const name of ["settle", "aim", "pause", "draw", "push"]) {
    const [lo, hi] = B.routine[name];
    const d = lo + (hi - lo) * rnd();
    steps.push({ name, from: t, to: t + d });
    t += d;
  }
  return { steps, release: t, total: t };
}

const who = (t: PongThrowView): Who => t.by as Who;
const defender = (t: PongThrowView): Who => (t.by === "owner" ? "engram" : "owner");

/// How long what follows a throw's landing plays: the drink or the cup's going, a re-rack's slide, overtime's racks.
export function postOf(t: PongThrowView): number {
  let d = 0;
  if (hit(t)) d += B.wobble + (defender(t) === "engram" ? B.drink : B.remove);
  if (t.rerack) d += B.rerack;
  if (t.then === "overtime") d += B.rack;
  // The engram's shrug at its own miss plays out before the next throw.
  if (!hit(t) && t.by === "engram") d += B.shrug * 0.8;
  return d;
}

/// The cup the engram is drinking `tau` seconds into a play (after the owner sank it and it stopped wobbling), or null.
export function drinkingAt(p: Pick<Play, "t" | "land">, tau: number): number | null {
  const t = p.t;
  if (!hit(t) || t.cup === null || defender(t) !== "engram") return null;
  const post = tau - p.land - B.wobble;
  return post >= 0 && post < B.drink ? t.cup.n : null;
}

/// The launch the engine works a throw out at (rules/pong.rs OWNER_FEEL: the aim solved at the depth's natural speed,
/// physics.rs `natural_speed`), thrown at the release's speed: the pane flies this at once on the release, and the
/// engine's answer differs from it only by the hand's tremor.
export function guessOf(x: number, y: number, power: number): { from: [number, number, number]; v: [number, number, number]; flight: number } {
  const speed = speedOf(power);
  const nat = naturalSpeed(x, y);
  const meant = nat + (speed - nat) * PONG.ownerFeel;
  const l = lobTo(x, y, meant);
  const v = launchLocal("owner", l.pitch, l.yaw, speed);
  const vz = speed * Math.sin(l.pitch);
  const drop = PONG.release.height - (PONG.table.height + PONG.cup.h);
  return { from: releaseLocal("owner"), v, flight: (vz + Math.sqrt(vz * vz + 2 * PONG.gravity * drop)) / PONG.gravity };
}

export function playOf(view: PongView, i: number, now: number, preset: number | null, replay = false, gameId = 0, guess: Play["guess"] = null): Play {
  const t = view.throws[i];
  const before = racksAt(view, i);
  const standing = before[defender(t)].map((c): [number, number, number] => [c.n, c.x, c.y]);
  const path = pathOf(shotOf(t), standing);
  const routine = t.by === "engram" ? pongRoutine(hashOf(gameId, i)) : null;
  const release = routine?.release ?? 0;
  const land = release + verdictOf(t.landing, hit(t), path);
  const post = postOf(t);
  const follow = followOf(hit(t), path);
  // A play is over once the ball is at rest, what follows its landing has played and the camera is back from the
  // follow: only then does the next throw start, or the owner's controls unlock.
  const end = Math.max(release + path.end, land + post, follow ? release + follow.to + B.followBack : 0) + B.after;
  return { i, t, path, routine, t0: preset ?? now, base: 0, rate: 1, preset, replay, before, after: racksAt(view, i + 1), release, land, post, follow, end, cued: new Set(), revealed: false, guess, came: now };
}

/// The words a throw gets as it lands: what it came to and, under it, what follows.
export function shoutOf(t: PongThrowView, w: PongWords, name: string, key: number): Shout {
  const said = saidOf(t);
  const mine = t.by === "owner";
  const n = t.cup?.n ?? 0;
  const text = fillIn(w.said[said], { n });
  let sub = fillIn(w.saidSub[said], { n, rim: t.rim?.n ?? 0 });
  if (hit(t)) sub = mine ? fillIn(w.drinks, { name, n }) : fillIn(w.lose, { n });
  return { text, sub, tone: hit(t) ? (mine ? "mine" : "theirs") : "plain", big: hit(t) && mine, key, at: mine ? "bottom" : "top" };
}

/// The words a throw leaves after what followed it: balls back, a re-rack, the rebuttal, overtime.
export function afterOf(t: PongThrowView, w: PongWords, name: string, key: number): Shout | null {
  const mine = t.by === "owner";
  const at = mine ? "bottom" : "top";
  if (t.then === "back") return { text: w.ballsBackShout, sub: w.ballsBackSub, tone: mine ? "mine" : "theirs", big: true, key, at };
  if (t.then === "rebuttal") return mine ? { text: w.rebuttalThem, sub: fillIn(w.rebuttalThemSub, { name }), tone: "warn", big: true, key, at } : { text: w.rebuttalYou, sub: w.rebuttalYouSub, tone: "warn", big: true, key, at };
  if (t.then === "overtime") return { text: fillIn(w.overtime, { n: t.overtime + 1 }), sub: w.overtimeSub, tone: "warn", big: true, key, at };
  if (t.rerack) return { text: w.reracked, sub: w.rerackSub, tone: "plain", key, at };
  return null;
}

/// The aimed lob toward (x, y) at its depth's natural speed, in profile: metres along the throw from the hand and metres
/// above the floor, from the release to the rim plane. `shown` is how many of its points the hint draws: the launch and
/// the rise to just past the top of the arc, never the way down to the cups (where it lands is the throw's to find).
export function arcOf(x: number, y: number): { pts: [number, number][]; land: number; apex: number; shown: number } {
  const speed = naturalSpeed(x, y);
  const l = lobTo(x, y, speed);
  const vh = speed * Math.cos(l.pitch);
  const vz = speed * Math.sin(l.pitch);
  const pts: [number, number][] = [];
  for (let k = 0; k <= S.arc.steps; k++) {
    const t = (k / S.arc.steps) * l.flight;
    pts.push([vh * t, PONG.release.height + vz * t - 0.5 * PONG.gravity * t * t]);
  }
  const top = vz / PONG.gravity / l.flight;
  const shown = Math.min(S.arc.steps, Math.ceil((top + ARC_PAST) * S.arc.steps)) + 1;
  return { pts, land: vh * l.flight, apex: PONG.release.height + (vz * vz) / (2 * PONG.gravity), shown };
}

/// The trajectory hint: the table in profile, the rows of the engram's cups on it, and the lob the aim throws, from the
/// hand up over its top and fading out: the launch's direction and the arc's rough shape, not where it comes down.
export function PongArc({ aim, cups }: { aim: [number, number]; cups: PongCup[] }) {
  const A = S.arc;
  const T = PONG.table;
  const span = T.length + PONG.release.back + 0.35;
  const px = (d: number) => ((d + 0.2) / span) * A.w;
  const py = (h: number) => A.h - ((h - A.floor) / (A.top - A.floor)) * A.h;
  const { pts, shown } = arcOf(aim[0], aim[1]);
  const drawn = pts.slice(0, shown);
  const fadeFrom = drawn[Math.max(0, drawn.length - Math.ceil(drawn.length / 3))];
  const fadeTo = drawn[drawn.length - 1];
  const near = PONG.release.back;
  const far = near + T.length;
  const rows = [...new Set(cups.map((c) => Math.round(c.y)))];
  const cupW = (PONG.cup.rim * 2 * A.w) / span;
  const cupH = ((PONG.cup.h / (A.top - A.floor)) * A.h);
  return (
    <svg data-pong-arc viewBox={`0 0 ${A.w} ${A.h}`} aria-hidden="true" className="h-[46px] w-[124px] shrink-0 drop-shadow-[0_1px_1.5px_rgba(0,0,0,0.9)] @sm:h-[58px] @sm:w-[156px]">
      <line x1={px(near)} x2={px(far)} y1={py(T.height)} y2={py(T.height)} className="stroke-white/55" strokeWidth="2" />
      {[near + 0.06, far - 0.06].map((d) => (
        <line key={d} x1={px(d)} x2={px(d)} y1={py(T.height)} y2={A.h} className="stroke-white/30" strokeWidth="1.5" />
      ))}
      {rows.map((y) => {
        const d = far - y / 1000;
        return <rect key={y} x={px(d) - cupW / 2} y={py(T.height) - cupH} width={cupW} height={cupH} className="fill-pong-cup" />;
      })}
      <defs>
        <linearGradient id="pong-arc-fade" gradientUnits="userSpaceOnUse" x1={px(fadeFrom[0])} y1={py(fadeFrom[1])} x2={px(fadeTo[0])} y2={py(fadeTo[1])}>
          <stop offset="0" stopColor="currentColor" stopOpacity="1" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polyline data-pong-arc-path points={drawn.map(([d, h]) => `${px(d).toFixed(1)},${py(h).toFixed(1)}`).join(" ")} className="fill-none text-dart-flight" stroke="url(#pong-arc-fade)" strokeWidth="1.6" strokeDasharray="3 3" strokeLinecap="round" />
      <circle cx={px(0)} cy={py(PONG.release.height)} r="2.6" className="fill-white" />
    </svg>
  );
}

function cupsOf(side: Who, list: PongCup[], extra: Partial<CupDraw> = {}): CupDraw[] {
  return list.map((c) => ({ side, x: c.x, y: c.y, ...extra }));
}

/// The cups left after a re-rack, each paired with the cup it slides from (nearest the thrower first, then across).
function slides(from: PongCup[], to: PongCup[]): [PongCup, PongCup][] {
  const order = (l: PongCup[]) => [...l].sort((a, b) => b.y - a.y || a.x - b.x);
  const a = order(from);
  const b = order(to);
  return b.map((c, k) => [a[k] ?? c, c]);
}

function ShoutCard({ shout }: { shout: Shout }) {
  return (
    <div key={shout.key} data-shout={shout.tone} data-shout-at={shout.at} className="flex w-full max-w-full min-w-0 justify-center">
      <Callout text={shout.text} sub={shout.sub} tone={shout.tone} big={shout.big} />
    </div>
  );
}

export function PongPane({ game, view, name }: { game: GameView; view: PongView; name: string }) {
  const w = usePongWords();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const total = view.throws.length;
  const [shown, setShown] = useState(total);
  const [shout, setShout] = useState<Shout | null>(null);
  const [timing, setTiming] = useState<{ text: string; good: boolean; key: number } | null>(null);
  const [watching, setWatching] = useState(false);
  const [active, setActive] = useState(false);
  const [charging, setCharging] = useState(false);
  const [aimCup, setAimCup] = useState<number | null>(null);
  // The cup the engram is drinking while its drink plays (the server may already have passed the turn on), so the pane
  // says so instead of "lining up".
  const [drinking, setDrinking] = useState<number | null>(null);
  const drinkingRef = useRef<number | null>(null);
  const showDrink = (n: number | null) => {
    if (drinkingRef.current === n) return;
    drinkingRef.current = n;
    setDrinking(n);
  };
  const [arcAim, setArcAim] = useState<[number, number]>([...I.aim.start]);
  const arcRef = useRef<[number, number]>([...I.aim.start]);
  const aimRef = useRef<number | null>(null);
  const lastFrame = useRef<number | null>(null);
  const hint = useFirstHint("pong");
  const shownRef = useRef(total);
  // The presentation timeline: the throws waiting, the one playing, how many are taken in.
  const line = useRef<Timeline<Play> | null>(null);
  line.current ??= new Timeline<Play>(total);
  const tl = line.current;
  // Whether the owner's controls are open (every earlier throw played out, the owner's turn): the status chip follows it.
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  const input = useRef<Input>({ ...FRESH, aim: [...FRESH.aim], sentTo: [0, 0] });
  const scene = useRef<PongScene | null>(null);
  const [band, setBand] = useState<[number, number]>(() => bandOf(I.aim.start));
  const meter = usePowerMeter(band);
  const liveText = useRef<HTMLParagraphElement | null>(null);
  const canvasEl = useRef<HTMLCanvasElement | null>(null);
  const rootEl = useRef<HTMLDivElement | null>(null);
  const timers = useRef<number[]>([]);
  const keyRef = useRef(0);
  const live = game.status === "playing" || game.status === "ready";
  const yourTurn = live && game.turn === "owner";
  const sway = useMemo(() => makeSway(game.game_id * 7907 + total, PONG_SWAY.mm, PONG_SWAY.cap, PONG_SWAY), [game.game_id, total]);
  const look = useMemo(() => lookFor(character.get()), []);
  const ndc = useMemo(() => new THREE.Vector2(), []);
  const { canvas, host } = useSkillHost({ name: "pong", budget: AIM_BUDGET.pong, shadows: false }, (h) => {
    scene.current = createPongScene(h, look, { mine: h.tokens.mine, theirs: h.tokens.theirs });
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
  });
  const stepRef = useRef<(now: number) => boolean>(() => false);
  const tick = useMemo(() => (_dt: number, now: number) => stepRef.current(now), []);
  const wake = () => host?.animate(tick);
  const instant = !host || host.reduced;

  const later = (ms: number, f: () => void) => {
    timers.current.push(window.setTimeout(f, ms));
  };

  const say = (s: Shout | null, ms = 1600) => {
    if (!s) return;
    setShout(s);
    later(ms, () => setShout((x) => (x && x.key === s.key ? null : x)));
  };

  const reveal = (p: Play, quiet: boolean) => {
    if (p.replay || p.revealed) return;
    p.revealed = true;
    if (shownRef.current > p.i) return;
    shownRef.current = p.i + 1;
    setShown(shownRef.current);
    if (quiet) return;
    const t = p.t;
    say(shoutOf(t, w, name, ++keyRef.current), 1700);
    const racks = p.after;
    const left = fillIn(w.rack, { who: defender(t) === "owner" ? w.you : name, n: racks[defender(t)].length });
    if (liveText.current) liveText.current.textContent = fillIn(w.live, { who: who(t) === "owner" ? w.you : name, said: fillIn(w.said[saidOf(t)], { n: t.cup?.n ?? 0 }), left });
  };

  const finish = (p: Play, quiet: boolean) => {
    const landedNow = !p.revealed;
    reveal(p, quiet);
    if (p.replay || quiet) return;
    const next = afterOf(p.t, w, name, ++keyRef.current);
    // Shown at once after a play that ran; after one revealed all at once, once the landing's words have been read.
    // A later throw revealed before it is due (a quick answer, or the game's last throw) has its own words; this one's
    // would be stale over it (a rebuttal called over the game's end), so it is dropped.
    if (next) {
      const upTo = shownRef.current;
      if (landedNow) later(RESULT_LAND_MS, () => shownRef.current === upTo && say(next, 1900));
      else say(next, 1900);
    }
  };

  const skip = () => {
    const all = tl.flush().filter((p) => !p.replay);
    for (const p of all) finish(p, p !== all[all.length - 1]);
    setWatching(false);
    setActive(false);
    publishPlaying(null);
    sync(performance.now());
    wake();
  };

  // The throws played out to their end (the scoreboard's turn follows these, as the controls do), next to the throws
  // whose landing has been shown (its cups follow those).
  const [done, setDone] = useState(total);
  useEffect(() => {
    publishShown({ game: game.game_id, shown, done });
  }, [game.game_id, shown, done]);

  // Whether the owner may throw now: the owner's turn, and every throw the game has made played out on the pane.
  const unlocked = () => live && game.turn === "owner" && tl.settled(total) && !busy;

  const sync = (now: number) => {
    const d = tl.taken - tl.queue.filter((p) => !p.replay).length - (tl.playing && !tl.playing.replay ? 1 : 0);
    setDone(d);
    const open = unlocked();
    if (open !== readyRef.current) {
      readyRef.current = open;
      setReady(open);
      beat({ now, i: total, by: "owner", what: open ? "unlock" : "lock" });
    }
  };

  useEffect(() => {
    if (total < tl.taken) {
      tl.reset(total);
      shownRef.current = total;
      setShown(total);
      setWatching(false);
      setActive(false);
      sync(performance.now());
      wake();
      return;
    }
    const now = performance.now();
    const { fresh, dropped } = tl.arrive(total, (i, first) => {
      const t = view.throws[i];
      // The owner's own throw plays on from its release (its ball already flying on the pane's guess), so long as
      // nothing is ahead of it; behind anything it would start in the past, so it starts from the top instead.
      const sent = t.by === "owner" && input.current.phase === "sent";
      const preset = sent && first ? input.current.sentAt : null;
      const g = preset !== null ? guessOf(input.current.sentTo[0], input.current.sentTo[1], input.current.sentPower) : null;
      if (sent) input.current.phase = "idle";
      return playOf(view, i, now, preset, false, game.game_id, g ? { from: g.from, v: g.v } : null);
    });
    if (instant) {
      const all = tl.flush().filter((p) => !p.replay);
      for (const p of all) finish(p, p !== all[all.length - 1]);
      sync(now);
      return;
    }
    for (const q of dropped) finish(q, true);
    if (fresh.length || dropped.length) sync(now);
    wake();
  }, [total, host]);

  useEffect(() => {
    sync(performance.now());
  }, [game.turn, game.status, busy, total]);

  useEffect(() => {
    wake();
  }, [game.status, game.turn, game.thinking, host]);

  useEffect(() => {
    preloadPong();
    const t = timers.current;
    return () => {
      for (const id of t) window.clearTimeout(id);
      publishPlaying(null);
      publishShown(null);
    };
  }, []);

  const start = (next: Play, now: number) => {
    beat({ now, i: next.i, by: who(next.t), what: "start", rate: next.rate, follow: next.follow ? next.follow.to - next.follow.from : 0 });
    setActive(true);
    setWatching(next.t.by === "engram");
    publishPlaying({ kind: "beer_pong", by: who(next.t), totals: [next.before.owner.length, next.before.engram.length] });
  };

  const pointAim = (inp: Input) => {
    const el = canvasEl.current;
    const s = scene.current;
    if (!el || !s || !inp.moved) return;
    inp.moved = false;
    const r = el.getBoundingClientRect();
    ndc.set(((inp.px - r.left) / Math.max(1, r.width)) * 2 - 1, -((inp.py - r.top) / Math.max(1, r.height)) * 2 + 1);
    const at = s.aimAt(ndc);
    if (!at) return;
    inp.aim[0] = THREE.MathUtils.clamp(at[0], I.aim.x[0], I.aim.x[1]);
    inp.aim[1] = THREE.MathUtils.clamp(at[1], I.aim.y[0], I.aim.y[1]);
  };

  const idleRacks = (): Racks => racksAt(view, shownRef.current);

  // What the scene draws at `now` while a play runs: the cups as they stand at its moment, the ball on its path, the
  // engram's body through its lob or its drink, the splash.
  const playFrame = (p: Play, now: number, f: PongFrame) => {
    const tau = tauOf(p, now);
    const flying = tau - p.release;
    const def = defender(p.t);
    const thrower = who(p.t);
    const cup = p.t.cup;
    const landed = tau >= p.land;
    const since = tau - p.land;
    const hitCup = hit(p.t) && cup !== null;
    const wobbleOf = (c: PongCup, side: Who): number => {
      if (side !== def) return 0;
      let a = 0;
      for (const h of p.path.hits) {
        if (h.cup !== c.n || (h.what !== "rim" && h.what !== "splash")) continue;
        const dt = flying - h.t;
        if (dt < 0 || dt > 0.9) continue;
        a += (h.what === "splash" ? 0.14 : 0.06) * Math.exp(-dt * 5) * Math.sin(dt * 30);
      }
      return a;
    };
    const before = p.before;
    const after = p.after;
    const post = since - (hitCup ? B.wobble : 0);
    const take = hitCup ? (def === "engram" ? B.drink : B.remove) : 0;
    const slideAt = take;
    const cupsNow: CupDraw[] = [];
    const other: Who = def === "owner" ? "engram" : "owner";
    // The thrower's own cups stand still (overtime resets them too, below).
    const overtime = p.t.then === "overtime";
    const otAt = slideAt + (p.t.rerack ? B.rerack : 0);
    if (overtime && landed && post >= otAt) {
      const k = ease(Math.min(1, (post - otAt) / B.rack));
      for (const side of ["owner", "engram"] as Who[]) cupsNow.push(...cupsOf(side, after[side], { scale: Math.max(0.02, k) }));
    } else {
      cupsNow.push(...cupsOf(other, before[other]));
      const standing = before[def].filter((c) => !(hitCup && landed && c.n === cup!.n));
      if (p.t.rerack && landed && post >= slideAt) {
        const k = ease(Math.min(1, (post - slideAt) / B.rerack));
        const left = before[def].filter((c) => !(hitCup && c.n === cup!.n));
        for (const [a, b] of slides(left, after[def])) cupsNow.push({ side: def, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, lift: Math.sin(Math.PI * k) * 0.02 });
      } else cupsNow.push(...standing.map((c) => ({ side: def, x: c.x, y: c.y, wobble: wobbleOf(c, def) })));
    }
    f.cups = cupsNow;
    f.active = null;
    f.rig = { do: "idle", holding: false, t: now / 1000, look: null, react: null };
    if (hitCup && landed) {
      if (def === "engram") {
        if (post < 0) {
          f.cups.push({ side: def, x: cup!.x, y: cup!.y, wobble: wobbleOf(cup!, def) });
        } else if (post < B.drink) {
          const u = post / B.drink;
          const drunk = ease(Math.min(1, Math.max(0, (u - S.rig.drink.marks[1]) / (S.rig.drink.marks[2] - S.rig.drink.marks[1]))));
          const fade = u > S.rig.drink.marks[3] ? Math.max(0, 1 - (u - S.rig.drink.marks[3]) / (1 - S.rig.drink.marks[3])) : 1;
          f.rig = { do: "drink", u, cup: [cup!.x, cup!.y] };
          f.active = { side: def, x: cup!.x, y: cup!.y, level: 1 - drunk, lift: 0, tip: 0, fade };
          if (!p.cued.has("sip") && u >= S.rig.drink.marks[1]) {
            p.cued.add("sip");
            cue("sip");
          }
          if (!p.cued.has("set") && u >= S.rig.drink.marks[3] - 0.02) {
            p.cued.add("set");
            cue("cupSet");
          }
        }
      } else if (post < 0) {
        f.cups.push({ side: def, x: cup!.x, y: cup!.y, wobble: wobbleOf(cup!, def) });
      } else if (post < B.remove) {
        const k = post / B.remove;
        f.active = { side: def, x: cup!.x, y: cup!.y, level: 1, lift: ease(k) * 0.32, tip: ease(k) * 0.55, fade: 1 - Math.max(0, (k - 0.45) / 0.55) };
      }
    }
    if (thrower === "engram" && p.routine && tau < p.release) {
      const at = stepAt(p.routine, tau);
      f.rig = { do: "throw", step: at.name === "pause" ? "aim" : (at.name as "settle" | "aim" | "draw" | "push"), k: at.name === "pause" ? 1 : at.k };
    } else if (thrower === "engram" && flying >= 0 && flying < B.follow && f.rig.do === "idle") f.rig = { do: "throw", step: "follow", k: ease(flying / B.follow) };
    // The ball: on its path, then where it came to rest (afloat in the cup until the cup is taken, or on the floor or
    // the table until the play is over), never put away in mid-air.
    const taken = hitCup && landed && post >= 0;
    f.ball = flying >= 0 && !taken ? ballAt(p.path, flying) : null;
    if (f.ball && p.guess && flying < p.path.live) {
      const k = ease(Math.min(1, (now - p.came) / HANDOVER_MS));
      if (k < 1) {
        const g = flightAt(p.guess.from, p.guess.v, flying);
        f.ball = [g[0] + (f.ball[0] - g[0]) * k, g[1] + (f.ball[1] - g[1]) * k, g[2] + (f.ball[2] - g[2]) * k];
      }
    }
    const splash = p.path.splash;
    f.splash = splash !== null && flying >= splash && flying < splash + S.splash.life ? { at: ballAt(p.path, splash), t: flying - splash } : null;
    if (flying >= 0 && !p.cued.has("release")) {
      p.cued.add("release");
      if (thrower === "engram" && !p.replay) cue("throw");
    }
    for (const h of p.path.hits) {
      const k = `${h.what}:${h.t.toFixed(3)}`;
      if (h.what === "release" || flying < h.t || p.cued.has(k)) continue;
      p.cued.add(k);
      cue(h.what === "rim" ? "rim" : h.what === "splash" ? "splash" : h.what === "bounce" ? "bounce" : "floor");
    }
    if (p.t.rerack && landed && post >= slideAt && !p.cued.has("rerack")) {
      p.cued.add("rerack");
      cue("cupSet", { gain: 0.25 });
    }
    if (f.rig.do === "idle") {
      // It watches the ball while it flies and lands; then reacts: a cheer for its own cup, a shrug for its miss, a
      // wince as a cup of its own goes in (until it reaches for it).
      f.rig.look = f.ball && flying >= 0 && flying < p.path.down + 1.2 ? f.ball : thrower === "owner" ? [0, 1.5, -1.6] : [0, 0.9, -1.0];
      const u = tau - p.land;
      const env = (d: number) => (u < 0 || u > d ? 0 : ease(Math.min(1, u / 0.25)) * (1 - ease(Math.max(0, (u - d + 0.35) / 0.35))));
      if (thrower === "engram" && !p.replay) f.rig.react = hitCup ? { kind: "cheer", k: env(B.cheer) } : { kind: "shrug", k: env(B.shrug) };
      else if (hitCup && def === "engram" && landed && post < 0) f.rig.react = { kind: "wince", k: env(B.wobble) };
    }
    f.hand = thrower === "owner" && flying < 0.22 ? { pose: "pushed", k: 1, holding: false } : null;
    // A missed ball: the camera follows it to where it comes to rest, then eases back.
    f.follow = p.follow && flying >= p.follow.from && flying < p.follow.to ? { at: ballAt(p.path, flying), dir: thrower === "owner" ? 1 : -1 } : null;
    if (tau >= p.land) {
      if (!p.revealed && !p.replay) beat({ now, i: p.i, by: thrower, what: "verdict" });
      reveal(p, false);
    }
  };

  stepRef.current = (now: number): boolean => {
    const s = scene.current;
    if (!s) return false;
    const inp = input.current;
    const dt = lastFrame.current === null || host?.reduced ? null : Math.min(0.1, (now - lastFrame.current) / 1000);
    lastFrame.current = now;
    const f: PongFrame = { cups: [], active: null, ball: null, reticle: null, splash: null, rig: { do: "idle", holding: false }, hand: null, look: "owner", dt };
    // The timeline at this frame: a play that has run to its end is over (its words, what followed), and the next
    // waiting starts in its place.
    const { ended, started } = tl.step(now);
    if (ended) {
      if (!ended.replay) beat({ now, i: ended.i, by: who(ended.t), what: "end" });
      finish(ended, false);
    }
    if (started) start(started, now);
    if (ended && !tl.playing) {
      setWatching(false);
      setActive(false);
      publishPlaying(null);
    }
    if (ended || started) sync(now);
    const p = tl.playing;
    // The play's moment, on the pane for whoever needs to find it (the stills, the tests): the throw, the seconds into
    // its play, and the engram's drink's progress.
    const mark = () => rootEl.current?.setAttribute("data-pong-moment", p ? `${p.i}:${tauOf(p, now).toFixed(2)}:${f.rig.do === "drink" ? f.rig.u.toFixed(2) : "-"}` : "idle");
    if (p) {
      playFrame(p, now, f);
      const tau = tauOf(p, now);
      showDrink(p.replay ? null : drinkingAt(p, tau));
      mark();
      // The engram's lob is watched from the owner's end, its whole body in view; once the ball is off, the view pulls
      // back over the table to see it come down on the owner's cups. The owner's own ball: the close aiming view pulls
      // back as it leaves the hand, to follow it down and see the engram take it.
      f.look = p.t.by === "engram" ? (tau >= p.release + B.pull ? "watch" : "react") : tau >= p.release + B.settle ? "react" : "owner";
      traced(f, now, p, p.i);
      s.draw(f);
      return true;
    }
    showDrink(null);
    mark();
    const racks = idleRacks();
    f.cups = [...cupsOf("owner", racks.owner), ...cupsOf("engram", racks.engram)];
    if (inp.phase === "sent") {
      const t = (now - inp.sentAt) / 1000;
      f.hand = { pose: "pushed", k: Math.min(1, t / 0.12), holding: false };
      f.rig = { do: "idle", holding: false, t: now / 1000, look: f.ball ?? null, react: null };
      // Flying at once on the engine's own working of the throw; held short of the cups should the answer be late.
      const g = guessOf(inp.sentTo[0], inp.sentTo[1], inp.sentPower);
      f.ball = flightAt(g.from, g.v, Math.min(t, g.flight * 0.8));
      if (now - inp.sentAt > I.wait) inp.phase = "idle";
      traced(f, now, null, -2);
      s.draw(f);
      return true;
    }
    if (unlocked()) {
      pointAim(inp);
      const held = inp.phase === "charge" ? (now - inp.pressedAt) / 1000 : PONG_SWAY.steady;
      const [sx, sy] = sway(now / 1000, held);
      const amp = amplitude(held, PONG_SWAY);
      const x = inp.aim[0] + sx;
      const y = inp.aim[1] + sy;
      f.reticle = { x, y, scale: Math.min(2, 0.75 + 0.25 * amp) };
      if (Math.hypot(arcRef.current[0] - inp.aim[0], arcRef.current[1] - inp.aim[1]) >= 4) {
        arcRef.current = [inp.aim[0], inp.aim[1]];
        setArcAim(arcRef.current);
        setBand(bandOf(arcRef.current));
      }
      const near = racks.engram.find((c) => Math.hypot(c.x - inp.aim[0], c.y - inp.aim[1]) <= PONG.cup.rim * 1000 + 12)?.n ?? null;
      if (near !== aimRef.current) {
        aimRef.current = near;
        setAimCup(near);
      }
      f.hand = { pose: inp.phase === "charge" ? "cocked" : "aim", k: inp.phase === "charge" ? Math.min(1, held / 0.25) : 0, holding: true };
      f.rig = { do: "idle", holding: false, t: now / 1000, look: [0, 1.5, -1.6], react: null };
      meter.set(inp.phase === "charge" ? meterAt(held) : 0);
      traced(f, now, null, -1);
      s.draw(f);
      return true;
    }
    f.rig = { do: "idle", holding: live && game.turn === "engram", t: now / 1000, look: [0, 1.5, -1.6], react: null };
    f.look = "react";
    s.draw(f);
    // While the game is on the engram stays alive (breathing, shifting its weight) as it thinks; after it, drawing
    // stops once the camera has eased into place.
    return dt !== null && (live || s.settling());
  };

  const canThrow = () => unlocked() && input.current.phase === "idle";

  const startCharge = (now: number) => {
    input.current.phase = "charge";
    input.current.pressedAt = now;
    setCharging(true);
    wake();
  };

  const release = (now: number, held: number) => {
    const inp = input.current;
    if (inp.phase !== "charge") return;
    const power = meterAt(held);
    const [sx, sy] = sway(now / 1000, held);
    const shook = held > PONG_SWAY.steady + I.shaky;
    const [lo, hi] = bandOf([inp.aim[0] + sx, inp.aim[1] + sy]);
    const early = power < lo;
    const late = power > hi;
    setTiming({ text: shook ? w.timingShaky : early ? w.timingEarly : late ? w.timingLate : w.timingSweet, good: !shook && !early && !late, key: now });
    later(1800, () => setTiming((t) => (t && t.key === now ? null : t)));
    const x = Math.round(THREE.MathUtils.clamp(inp.aim[0] + sx, I.aim.x[0], I.aim.x[1]));
    const y = Math.round(THREE.MathUtils.clamp(inp.aim[1] + sy, I.aim.y[0], I.aim.y[1]));
    inp.phase = "sent";
    inp.sentAt = now;
    inp.sentTo = [x, y];
    inp.sentPower = power;
    beat({ now, i: total, by: "owner", what: "release" });
    cue("throw");
    setCharging(false);
    meter.set(0);
    if (hint.open) hint.done();
    wake();
    void store.shoot({ x, y, power: Math.round(power * 1000) / 1000 }).then((ok) => {
      if (!ok && input.current.phase === "sent") input.current.phase = "idle";
    });
  };

  const cancel = () => {
    if (input.current.phase === "charge") input.current.phase = "idle";
    setCharging(false);
    meter.set(0);
    wake();
  };

  const charge = useCharge({ canStart: canThrow, onStart: startCharge, onRelease: release, onCancel: cancel });

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const inp = input.current;
    inp.px = e.clientX;
    inp.py = e.clientY;
    inp.moved = true;
    if (readyRef.current) wake();
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const inp = input.current;
    inp.px = e.clientX;
    inp.py = e.clientY;
    inp.moved = true;
    if (charge.pointerDown(e) && e.button === 0) e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onKey = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (e.key === "Enter" && watching) {
      e.preventDefault();
      skip();
      return;
    }
    if (!unlocked()) return;
    const inp = input.current;
    const step = e.shiftKey ? I.keyStep : I.keyCoarse;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      e.preventDefault();
      inp.aim[0] = THREE.MathUtils.clamp(inp.aim[0] + moves[e.key][0], I.aim.x[0], I.aim.x[1]);
      inp.aim[1] = THREE.MathUtils.clamp(inp.aim[1] + moves[e.key][1], I.aim.y[0], I.aim.y[1]);
      inp.moved = false;
      wake();
      return;
    }
    charge.keyDown(e);
  };

  const replay = () => {
    const last = view.throws.length - 1;
    if (last < 0 || !tl.settled(total) || instant) return;
    tl.add(playOf(view, last, performance.now(), null, true, game.game_id));
    wake();
  };

  const aiming = ready && !active;
  // The status chip, in the timeline's terms: the engram drinking or throwing while that plays (whoever's turn the
  // server has moved on to), and the owner's turn only once the controls are open.
  const status = drinking !== null ? "drinking" : watching ? "throwing" : aiming ? "yours" : null;
  return (
    <div ref={rootEl} data-skill="pong" data-playing={watching ? "yes" : "no"} data-busy={active || shown < total ? "yes" : "no"} data-pong-ready={ready ? "yes" : "no"} data-pong-status={status ?? "none"} className="space-y-3">
      <div className="relative overflow-hidden rounded-xl ring-1 ring-border">
        <canvas
          ref={(el) => {
            canvasEl.current = el;
            canvas(el);
          }}
          tabIndex={0}
          aria-label={w.canvas}
          data-skill-canvas="pong"
          className={cn("block h-[clamp(360px,60vh,620px)] w-full touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring", aiming && "cursor-none")}
          onPointerMove={onMove}
          onPointerDown={onDown}
          onPointerUp={() => charge.release()}
          onPointerCancel={() => charge.cancel()}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={onKey}
          onKeyUp={(e) => charge.keyUp(e)}
        />
        <HudFrame
          topLeft={
            aiming && aimCup !== null ? (
              <span data-aim-cup={aimCup} data-pong-status="yours" className={cn(CHIP, "max-w-full min-w-0 gap-2 px-2.5 py-1.5")}>
                <span className="size-2.5 shrink-0 bg-dart-flight" />
                <span className="min-w-0 truncate">{fillIn(w.aimAt, { n: aimCup })}</span>
              </span>
            ) : status === "yours" ? (
              <span data-pong-status="yours" className={cn(CHIP, "max-w-full min-w-0 gap-2 px-2.5 py-1.5")}>
                <span className="size-2.5 shrink-0 bg-dart-flight" />
                <span className="min-w-0 truncate">{w.turnYou}</span>
              </span>
            ) : drinking !== null ? (
              <span data-pong-drinking={drinking} data-pong-status="drinking" className={cn(CHIP, "max-w-full min-w-0 gap-2 px-2.5 py-1.5")}>
                <span className="size-2.5 shrink-0 bg-pong-cup" />
                <span className="min-w-0 truncate" title={fillIn(w.drinks, { name, n: drinking })}>{fillIn(w.drinks, { name, n: drinking })}</span>
              </span>
            ) : watching ? (
              <span data-pong-thrower data-pong-status="throwing" className={cn(CHIP, "max-w-full min-w-0 gap-2 px-2.5 py-1.5")}>
                <span className="size-2.5 shrink-0 bg-dart-flight-them" />
                <span className="min-w-0 truncate" title={fillIn(w.throwing, { name })}>{fillIn(w.throwing, { name })}</span>
              </span>
            ) : null
          }
          sub={
            <>
              {shout?.at === "top" && <ShoutCard shout={shout} />}
              {!yourTurn && live && game.thinking && !active && drinking === null && (
                <span className={cn(CHIP, "max-w-full min-w-0 text-dart-flight-them")} data-thinking>
                  <span className="min-w-0 truncate" title={fillIn(w.thinking, { name })}>{fillIn(w.thinking, { name })}</span>
                </span>
              )}
              {timing && (
                <span key={timing.key} data-timing={timing.good ? "good" : "off"} className={cn(CHIP, "max-w-full min-w-0 animate-land-in px-2.5 py-1 text-xs font-semibold motion-reduce:animate-none", timing.good ? "text-success ring-success/60" : "text-warning ring-warning/60")}>
                  <span className="min-w-0 truncate">{timing.text}</span>
                </span>
              )}
            </>
          }
          center={aiming && !charging && !shout && hint.open && <HintCard kind="pong" onDone={hint.done} />}
          side={aiming && <PowerMeter kind="pong" sweet={band} meter={meter} live />}
          bottomLeft={shout?.at === "bottom" ? <ShoutCard shout={shout} /> : aiming && <PongArc aim={arcAim} cups={racksAt(view, shown).engram} />}
          bottomRight={watching && <SkipButton onSkip={skip} label={fillIn(w.skip, { name })} />}
        />
        <p ref={liveText} aria-live="polite" className="sr-only" />
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" disabled={!total || watching || instant} onClick={replay} data-action="replay">
          ↺ {w.replay}
        </Button>
      </div>
      <p hidden data-pong-shown={shown} />
    </div>
  );
}
