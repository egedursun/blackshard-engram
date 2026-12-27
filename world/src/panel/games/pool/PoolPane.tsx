import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";
import { Eye, RotateCcw, Square } from "lucide-react";
import type { GameView } from "../../../protocol";
import type { PoolView } from "../../../protocol/PoolView";
import type { PoolShotView } from "../../../protocol/PoolShotView";
import { Button } from "../../../ui/button";
import { Disclosure } from "../../../ui/disclosure";
import { cn } from "../../../ui/utils";
import { POOL_TONES, TONES } from "../../../scene/theme";
import { ballTone } from "../../../scene/pool-canvas";
import { octagon } from "../skill3d/outline";
import { Chip, type Tone } from "../skill3d/hud";
import { Callout, HintCard, PowerMeter, SkipButton, useFirstHint, usePowerMeter } from "../skill3d/controls";
import { useCharge } from "../skill3d/charge";
import { HudFrame } from "../skill3d/hud-frame";
import { publishPlaying } from "../skill3d/playing";
import { usePanel } from "../../hooks";
import { useSkillHost } from "../skill3d/use-host";
import { useGame, useGameStore } from "../store";
import { PoolScene, type Phase, type Replay } from "./scene";
import { AIM, CAMERA, DRAWS, PACE, POWER, TABLE } from "./rules";
import { CueDrag, keyDraw, powerOf } from "./stroke";
import { POOL_WORDS, named, type PoolWords } from "./words";

type Props = { game: GameView; view: PoolView; name: string };

type Toast = { text: string; sub?: string; tone: Tone };

const SOLIDS = [1, 2, 3, 4, 5, 6, 7];
const STRIPES = [9, 10, 11, 12, 13, 14, 15];

function replayOf(s: PoolShotView, by: "owner" | "engram"): Replay {
  return { frames: s.frames, fps: s.fps, events: s.events, angle: s.angle + s.off_deg, by };
}

function groupIds(g: string | null | undefined): number[] {
  return g === "solids" ? SOLIDS : g === "stripes" ? STRIPES : [];
}

export function legalFor(view: PoolView, who: 0 | 1): (id: number) => boolean {
  const on = new Set(view.balls.map((b) => b.id));
  const mine = groupIds(view.groups[who]);
  const left = mine.filter((i) => on.has(i));
  if (mine.length === 0) return (id) => id !== 8 && id !== 0;
  if (left.length === 0) return (id) => id === 8;
  return (id) => left.includes(id);
}

export function aimAt(view: PoolView): number {
  const cue = view.balls.find((b) => b.id === 0);
  if (!cue) return 0;
  const legal = legalFor(view, 0);
  let best: { d: number; a: number } | null = null;
  for (const pass of [true, false])
    for (const b of view.balls) {
      if (b.id === 0 || (pass && !legal(b.id))) continue;
      const d = Math.hypot(b.x - cue.x, b.y - cue.y);
      if (!best || d < best.d) best = { d, a: (Math.atan2(b.y - cue.y, b.x - cue.x) * 180) / Math.PI };
      if (pass && best) break;
    }
  return best?.a ?? 0;
}

export function toastFor(shot: PoolShotView, before: PoolView, after: PoolView, next: "owner" | "engram" | null, w: PoolWords, name: string): Toast {
  const n = (t: string) => named(t, { name });
  const mine = shot.by === "owner";
  const potted = shot.potted.map((p) => p[0]).filter((id) => id !== 0);
  const turn = next === null ? undefined : next === "owner" ? (mine ? w.againYou : w.nowYou) : mine ? n(w.nowThem) : n(w.againThem);
  if (shot.foul) {
    const reason = w.foul[shot.foul] ?? shot.foul;
    return { text: mine ? w.foulYou(reason) : n(w.foulThem(reason)), sub: turn, tone: "warn" };
  }
  if (potted.includes(8)) return { text: w.eight, sub: turn, tone: mine ? "mine" : "theirs" };
  if (potted.length) {
    const set = !before.groups[0] && after.groups[0];
    const own = after.groups[0] === "solids" ? w.solidsShort : w.stripesShort;
    return { text: w.inBalls(potted.join(" · ")), sub: [set ? w.yours(own) : null, turn].filter(Boolean).join(" · "), tone: mine ? "mine" : "theirs" };
  }
  return { text: mine ? w.missYou : n(w.missThem), sub: turn, tone: "plain" };
}

function SpinPicker({ x, y, live, w, onSet }: { x: number; y: number; live: boolean; w: PoolWords; onSet: (x: number, y: number) => void }) {
  const set = (e: PointerEvent<SVGSVGElement>) => {
    if (!live) return;
    const r = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = -(((e.clientY - r.top) / r.height) * 2 - 1);
    const len = Math.hypot(nx, ny);
    const k = len > 1 ? 1 / len : 1;
    onSet(Math.round(nx * k * 2 * 10) / 10, Math.round(ny * k * 2 * 10) / 10);
  };
  const label = x === 0 && y === 0 ? w.spinCentre : [y > 0 ? w.spinTop : y < 0 ? w.spinDraw : "", x > 0 ? w.spinRight : x < 0 ? w.spinLeft : ""].filter(Boolean).join(" · ");
  return (
    <div data-spin className={cn("pointer-events-auto flex shrink-0 items-center gap-2 rounded-xl bg-black/60 p-1.5 pr-2.5 ring-1 ring-white/10", !live && "opacity-70")}>
      <svg width="46" height="46" viewBox="-1 -1 2 2" role="img" aria-label={w.spinPicker} onPointerDown={set} onPointerMove={(e) => e.buttons && set(e)} className={live ? "cursor-pointer" : ""}>
        <polygon points={octagon(0, 0, 0.98)} fill={TONES.gear.pearl} />
        <polygon points={octagon(0, 0, 0.52)} fill="none" stroke={POOL_TONES.ink} strokeOpacity="0.25" strokeWidth="0.03" strokeDasharray="0.08 0.06" />
        <line x1="-0.96" x2="0.96" y1="0" y2="0" stroke={POOL_TONES.ink} strokeOpacity="0.18" strokeWidth="0.02" />
        <line y1="-0.96" y2="0.96" x1="0" x2="0" stroke={POOL_TONES.ink} strokeOpacity="0.18" strokeWidth="0.02" />
        <polygon points={octagon(x * 0.5, -y * 0.5, 0.14)} fill={POOL_TONES.spinDot} />
      </svg>
      <div className="leading-tight">
        <div className="text-[11px] font-semibold text-foreground">{w.spin}</div>
        <div className="text-[10px] text-muted-foreground">{label}</div>
      </div>
    </div>
  );
}

function Mini({ id, gone }: { id: number; gone: boolean }) {
  const pearl = TONES.gear.pearl;
  const stripe = id >= 9;
  return (
    <svg viewBox="-10 -10 20 20" className={cn("size-5", gone && "opacity-25")} role="img" aria-label={String(id)}>
      <clipPath id={`mini-${id}`}>
        <polygon points={octagon(0, 0, 9.8)} />
      </clipPath>
      <polygon points={octagon(0, 0, 9.8)} fill={stripe ? pearl : ballTone(id)} />
      {stripe && <rect x="-10" y="-4.5" width="20" height="9" fill={ballTone(id)} clipPath={`url(#mini-${id})`} />}
      <polygon points={octagon(0, 0, 9.8)} fill="none" stroke={POOL_TONES.ink} strokeOpacity="0.4" strokeWidth="1" />
      <text y="3.4" textAnchor="middle" fontSize="9" fontWeight="700" fill={stripe ? POOL_TONES.ink : pearl}>
        {id}
      </text>
    </svg>
  );
}

function Groups({ view, w, name, turn }: { view: PoolView; w: PoolWords; name: string; turn: "owner" | "engram" | null }) {
  const on = new Set(view.balls.map((b) => b.id));
  const card = (who: "owner" | "engram", g: string | null | undefined) => {
    const ids = groupIds(g);
    const left = ids.filter((i) => on.has(i)).length;
    return (
      <div data-group={who} className={cn("rounded-xl bg-background/40 p-2 ring-1", who === "owner" ? "ring-dart-flight/40" : "ring-dart-flight-them/40", turn === who && (who === "owner" ? "ring-2 ring-dart-flight/80" : "ring-2 ring-dart-flight-them/80"))}>
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className={cn("size-2 rounded-full", who === "owner" ? "bg-dart-flight" : "bg-dart-flight-them")} /> {who === "owner" ? w.you : name} · <span className="font-medium text-foreground">{g === "solids" ? w.solids : g === "stripes" ? w.stripes : "–"}</span>
          {ids.length > 0 && <span className="ml-auto tabular-nums">{left === 0 ? "8" : w.left(left)}</span>}
        </div>
        <div className="flex gap-1">{ids.map((i) => <Mini key={i} id={i} gone={!on.has(i)} />)}</div>
      </div>
    );
  };
  if (!view.groups[0]) return <p className="mt-3 text-xs text-muted-foreground">{w.open}</p>;
  return (
    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
      {card("owner", view.groups[0])}
      {card("engram", view.groups[1])}
    </div>
  );
}

function lastLine(s: PoolShotView, w: PoolWords, name: string): string {
  const who = s.by === "owner" ? w.lastYou : named(w.lastThem, { name });
  const first = s.first === null ? w.firstNone : named(w.hit, { ball: s.first });
  const potted = s.potted.length ? `${w.potted}: ${s.potted.map((p) => p[0]).join(", ")}` : w.nothing;
  return `${who}: ${first}, ${potted}.`;
}

export default function PoolPane({ game, view, name }: Props) {
  const lang = usePanel((c) => c.ui.lang);
  const w = POOL_WORDS[lang] ?? POOL_WORDS.en;
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const scene = useRef<PoolScene | null>(null);
  const queue = useRef<{ key: string; shot: PoolShotView; before: PoolView; after: PoolView }[]>([]);
  const played = useRef<string | null>(view.last ? `${view.shots}` : null);
  const latest = useRef({ view, game });
  latest.current = { view, game };
  const aim = useRef(aimAt(view));
  const drag = useRef(new CueDrag());
  const from = useRef(0);
  const grab = useRef<{ x: number; y: number } | null | false>(false);
  const topAim = useRef(false);
  const holding = useRef<number | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [phase, setPhase] = useState<Phase["kind"]>("idle");
  const [spin, setSpin] = useState({ x: 0, y: 0 });
  const [mode, setMode] = useState<"behind" | "top">("behind");
  const [drawing, setDrawing] = useState(false);
  const [called, setCalled] = useState<number | null>(null);
  const [place, setPlace] = useState<{ x: number; y: number } | null>(null);
  const [board, setBoard] = useState<PoolView>(view);
  const [toast, setToast] = useState<Toast | null>(null);
  const [waiting, setWaiting] = useState(false);
  const hint = useFirstHint("pool");
  const meter = usePowerMeter(POWER.sweet);
  const rolling = useRef(false);
  const pad = useRef<HTMLDivElement>(null);
  useEffect(() => pad.current?.focus({ preventScroll: true }), []);
  const ready = game.status === "playing" || (game.status as string) === "ready";
  const mine = game.turn === "owner" && ready && phase === "idle" && !game.outcome && !waiting;
  const hand = mine && !!view.hand;
  const calling = mine && view.call;
  const legal = useMemo(() => legalFor(view, 0), [view]);
  const { canvas, host } = useSkillHost({ name: "pool", budget: DRAWS }, (h) => {
    const s = new PoolScene(h, h.tokens.mine, h.tokens.theirs);
    s.setBalls(view.balls);
    s.aim = aim.current;
    let kind: Phase["kind"] = "idle";
    s.onPhase = (p) => {
      if (p.kind === kind) return;
      kind = p.kind;
      setPhase(p.kind);
    };
    scene.current = s;
    s.snap();
    return () => {
      s.dispose();
      scene.current = null;
    };
  });

  const setRail = (draw: number) => meter.set(powerOf(draw));

  const cursor = (c: string) => pad.current?.setAttribute("data-cursor", c);

  const aimTo = (a: number) => {
    aim.current = a;
    const s = scene.current;
    if (!s) return;
    s.aim = a;
    s.refresh();
  };

  useEffect(() => {
    setWaiting(false);
    if (game.turn !== "owner") return;
    aimTo(aimAt(view));
  }, [view.shots, game.turn]);

  useEffect(() => {
    const s = scene.current;
    if (!s) return;
    s.view = mode;
    s.legal = legal;
    s.showPockets(calling, called);
    s.guideOn = mine;
    s.showCue = mine || phase !== "idle" || waiting;
    s.showHand(hand);
    s.refresh();
  }, [mode, calling, called, hand, mine, phase, host, legal, waiting]);

  useEffect(() => {
    if (!view.last) return;
    const key = `${view.shots}`;
    if (played.current === key) return;
    played.current = key;
    queue.current.push({ key, shot: view.last, before: queue.current.at(-1)?.after ?? board, after: view });
    pump();
  });

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      if (holding.current !== null) cancelAnimationFrame(holding.current);
      publishPlaying(null);
    },
    [],
  );

  const flashToast = (t: Toast | null) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(t);
    if (t) toastTimer.current = setTimeout(() => setToast(null), PACE.toast);
  };

  function pump(): void {
    const s = scene.current;
    if (!s || s.phase.kind !== "idle") return;
    const next = queue.current.shift();
    if (!next) {
      publishPlaying(null);
      s.setBalls(latest.current.view.balls);
      s.refresh();
      return;
    }
    const by = next.shot.by === "owner" ? "owner" : "engram";
    const settled = next.after;
    rolling.current = true;
    setWaiting(false);
    flashToast(null);
    publishPlaying({ kind: "pool", by, totals: null });
    const done = () => {
      rolling.current = false;
      const now = latest.current;
      setBoard(settled);
      setPlace(null);
      setCalled(null);
      if (now.game.turn === "owner" && queue.current.length === 0) aimTo(aimAt(now.view));
      if (!now.game.outcome) flashToast(toastFor(next.shot, next.before, settled, now.game.turn === "owner" ? "owner" : now.game.turn === "engram" ? "engram" : null, w, name));
      pump();
    };
    if (by === "engram") s.startRoutine(replayOf(next.shot, by), next.shot.routine_ms, view.shots * 7919 + game.game_id, done);
    else s.roll(replayOf(next.shot, by), done);
  }

  const shoot = (power: number) => {
    if (!mine || busy) return;
    const cue = place ?? (view.hand ? view.balls.find((b) => b.id === 0) ?? null : null);
    scene.current?.strike();
    setRail(0);
    setDrawing(false);
    setWaiting(true);
    hint.done();
    void store
      .shoot({
        x: aim.current,
        y: 0,
        power: Math.max(POWER.min, power),
        spin: spin.x,
        top: spin.y,
        ...(view.hand && cue ? { cue: [cue.x, cue.y] as [number, number] } : {}),
        ...(view.call && called ? { pocket: called } : {}),
        stroke: { steer: 0, jerk: 0, over: 0, timing: 0, keys: true },
      })
      .then((ok) => {
        if (ok) return;
        setWaiting(false);
        scene.current?.unstrike();
      });
  };

  const norm = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { nx: ((e.clientX - r.left) / r.width) * 2 - 1, ny: -(((e.clientY - r.top) / r.height) * 2 - 1) };
  };

  const stopHold = () => {
    if (holding.current !== null) cancelAnimationFrame(holding.current);
    holding.current = null;
  };

  const charge = useCharge({
    canStart: () => mine && !busy,
    onStart: (at) => {
      setDrawing(true);
      const run = () => {
        const s = scene.current;
        if (!s || !charge.active()) return;
        const d = keyDraw(charge.held(performance.now()));
        s.draw = d;
        setRail(d);
        s.refresh();
        holding.current = requestAnimationFrame(run);
      };
      void at;
      holding.current = requestAnimationFrame(run);
    },
    onRelease: (_now, held) => {
      stopHold();
      const p = powerOf(keyDraw(held));
      if (p >= POWER.min && held >= POWER.hold) shoot(p);
      else cancelStroke();
    },
    onCancel: () => {
      stopHold();
      const s = scene.current;
      if (s) {
        s.draw = 0;
        s.refresh();
      }
      setRail(0);
      setDrawing(false);
    },
  });

  const cancelStroke = () => {
    drag.current.end();
    charge.cancel();
    stopHold();
    const s = scene.current;
    if (s) {
      s.draw = 0;
      s.refresh();
    }
    setRail(0);
    setDrawing(false);
  };

  const pointTo = (nx: number, ny: number) => {
    const s = scene.current;
    const t = s?.tableFromScreen(nx, ny);
    const cue = s?.cueBall();
    if (t && cue && Math.hypot(t.x - cue.x, t.y - cue.y) > TABLE.ball) aimTo((Math.atan2(t.y - cue.y, t.x - cue.x) * 180) / Math.PI);
  };

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!mine || e.button !== 0 || (e.target as HTMLElement).closest("[data-spin],[data-meter],button")) return;
    cancelAll();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const s = scene.current;
    if (!s) return;
    const { nx, ny } = norm(e);
    if (calling) {
      const p = s.pocketAt(nx, ny);
      if (p) {
        setCalled(p);
        return;
      }
    }
    if (mode === "top" && !(hand && s.nearCue(nx, ny))) {
      topAim.current = true;
      from.current = aim.current;
      pointTo(nx, ny);
      drag.current.start(e.clientX, e.clientY, "hold");
      charge.start();
      return;
    }
    const region = s.regionAt(nx, ny, hand);
    if (region === "ball") {
      grab.current = null;
      cursor("moving");
      return;
    }
    from.current = aim.current;
    drag.current.start(e.clientX, e.clientY, region === "pull" ? "pick" : "hold");
    charge.start();
    cursor(region === "pull" ? "pull" : "aiming");
  };

  const onRail = (e: PointerEvent<HTMLDivElement>) => {
    if (!mine || e.button !== 0) return;
    e.stopPropagation();
    cancelAll();
    const pane = (e.currentTarget as HTMLElement).closest<HTMLElement>("[role=application]");
    pane?.setPointerCapture?.(e.pointerId);
    pane?.focus();
    drag.current.start(e.clientX, e.clientY, "power");
    setDrawing(true);
    setRail(0);
    cursor("pulling");
  };

  const cancelAll = () => {
    topAim.current = false;
    if (grab.current !== false) {
      const p = grab.current;
      grab.current = false;
      if (p) setPlace(p);
    }
    if (drag.current.active || charge.active()) cancelStroke();
  };

  const hover = (e: PointerEvent<HTMLDivElement>) => {
    const s = scene.current;
    if (!s || !mine) {
      cursor("none");
      return;
    }
    const { nx, ny } = norm(e);
    cursor(calling && s.pocketAt(nx, ny) ? "pick" : mode === "top" && !(hand && s.nearCue(nx, ny)) ? "point" : s.regionAt(nx, ny, hand));
  };

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const s = scene.current;
    if (!s) return;
    const held = drag.current.active || grab.current !== false || topAim.current;
    if (held && e.buttons === 0) {
      cancelAll();
      hover(e);
      return;
    }
    if (!held) {
      hover(e);
      return;
    }
    if (!mine) {
      cancelAll();
      return;
    }
    if (grab.current !== false) {
      const t = s.tableFromScreen(norm(e).nx, norm(e).ny);
      if (t) {
        const p = clampPlace(t, view);
        grab.current = p;
        s.placeCue(p.x, p.y);
        s.showHand(true);
        s.refresh();
      }
      return;
    }
    const st = drag.current.move(e.clientX, e.clientY);
    const settled = st && st.mode !== "pick" && st.mode !== "hold";
    if (settled && charge.active()) charge.cancel();
    if (topAim.current) {
      if (settled) pointTo(norm(e).nx, norm(e).ny);
      return;
    }
    if (!st || !settled) return;
    if (st.mode === "aim") {
      cursor("aiming");
      aimTo(from.current - st.dx * (e.shiftKey ? AIM.fine : AIM.drag));
    } else if (st.mode === "power") {
      if (!drawing) {
        setDrawing(true);
        cursor("pulling");
      }
      s.draw = st.draw;
      setRail(st.draw);
      s.refresh();
    }
  };

  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    topAim.current = false;
    if (charge.active()) {
      drag.current.end();
      charge.release();
      hover(e);
      return;
    }
    if (grab.current !== false) {
      const p = grab.current;
      grab.current = false;
      if (p) setPlace(p);
      hover(e);
      return;
    }
    const st = drag.current.end();
    if (st?.mode === "power") {
      if (powerOf(st.draw) >= POWER.min) shoot(powerOf(st.draw));
      else cancelStroke();
    }
    hover(e);
  };

  useEffect(() => {
    const off = () => cancelAll();
    window.addEventListener("blur", off);
    return () => window.removeEventListener("blur", off);
  });

  const skip = () => scene.current?.skip();

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const k = e.key;
    if (!mine) {
      if ((k === " " || k === "Enter") && phase !== "idle") {
        e.preventDefault();
        skip();
      }
      return;
    }
    if (hand && e.altKey && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(k)) {
      e.preventDefault();
      const cur = place ?? view.balls.find((b) => b.id === 0);
      if (!cur) return;
      const step = 0.02;
      const p = clampPlace({ x: cur.x + (k === "ArrowRight" ? step : k === "ArrowLeft" ? -step : 0), y: cur.y + (k === "ArrowDown" ? step : k === "ArrowUp" ? -step : 0) }, view);
      setPlace(p);
      return;
    }
    if (k === "ArrowLeft" || k === "ArrowRight") {
      e.preventDefault();
      aimTo(aim.current + (k === "ArrowLeft" ? 1 : -1) * (e.shiftKey ? AIM.keyFine : AIM.key));
    } else if (k === "t" || k === "T") setMode((m) => (m === "top" ? "behind" : "top"));
    else if ("wasdWASD".includes(k) && k.length === 1) {
      const c = k.toLowerCase();
      setSpin((s) => clampSpin({ x: s.x + (c === "d" ? AIM.spinStep : c === "a" ? -AIM.spinStep : 0), y: s.y + (c === "w" ? AIM.spinStep : c === "s" ? -AIM.spinStep : 0) }));
    } else if (/^[1-6]$/.test(k) && calling) setCalled(Number(k));
    else if (k === "Escape" && !charge.active()) cancelStroke();
    else charge.keyDown(e);
  };

  const onKeyUp = (e: KeyboardEvent<HTMLDivElement>) => {
    charge.keyUp(e);
  };

  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    const s = scene.current;
    if (!s || mode === "top") return;
    s.zoom = Math.max(CAMERA.behind.min / CAMERA.behind.dist, Math.min(CAMERA.behind.max / CAMERA.behind.dist, s.zoom * (1 + e.deltaY * AIM.zoom)));
    s.refresh();
  };

  const replay = () => {
    const s = scene.current;
    if (!s || !view.last || s.phase.kind !== "idle") return;
    s.roll(replayOf(view.last, view.last.by === "owner" ? "owner" : "engram"), () => {
      s.setBalls(latest.current.view.balls);
      s.refresh();
    });
  };

  useEffect(() => {
    const s = scene.current;
    if (!s || !place) return;
    s.setBalls(view.balls.map((b) => (b.id === 0 ? { ...b, x: place.x, y: place.y } : b)));
    s.showHand(hand);
    s.refresh();
  }, [place, view.balls]);

  useEffect(() => {
    if (!rolling.current && phase === "idle" && queue.current.length === 0 && (!view.last || played.current === `${view.shots}`)) setBoard(view);
  }, [view, phase]);

  const engramShot = phase !== "idle" && view.last?.by === "engram";
  const turn = phase !== "idle" ? (engramShot ? "engram" : "owner") : game.outcome ? null : game.turn === "owner" ? "owner" : game.turn === "engram" ? "engram" : null;
  const chip =
    phase === "routine" ? (
      <Chip tone="theirs" data="routine">{named(w.lining, { name })}</Chip>
    ) : phase === "roll" ? (
      <Chip tone={engramShot ? "theirs" : "mine"} data="rolling">{w.rolling}</Chip>
    ) : hand && !drawing ? (
      <Chip tone="warn" data="hand">{view.hand === "kitchen" ? w.handKitchen : w.hand}</Chip>
    ) : mine ? (
      <Chip tone="mine" data="mine">{drawing ? w.drawing : mode === "top" ? w.yourTop : w.yourShot}</Chip>
    ) : game.turn === "engram" && !game.outcome ? (
      <Chip tone="theirs" data="waiting" pulse>{named(w.waiting, { name })}</Chip>
    ) : null;

  return (
    <div data-skill="pool" data-phase={phase}>
      <div
        className="relative mt-1 h-[420px] w-full touch-none overflow-hidden rounded-xl bg-black/30 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring data-[cursor=aim]:cursor-ew-resize data-[cursor=aiming]:cursor-ew-resize data-[cursor=pull]:cursor-ns-resize data-[cursor=pulling]:cursor-ns-resize data-[cursor=ball]:cursor-grab data-[cursor=moving]:cursor-grabbing data-[cursor=point]:cursor-crosshair data-[cursor=pick]:cursor-pointer"
        ref={pad}
        tabIndex={0}
        role="application"
        aria-label={`${w.table}. ${w.keys}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={cancelAll}
        onLostPointerCapture={() => {
          if (drag.current.active || grab.current !== false || topAim.current) cancelAll();
        }}
        onPointerLeave={(e) => {
          if (!e.buttons) cursor("none");
        }}
        onKeyDown={onKey}
        onKeyUp={onKeyUp}
        onWheel={onWheel}
      >
        <canvas ref={canvas} className="block h-full w-full" />
        <HudFrame
          topLeft={chip}
          topRight={
            <>
              <span className="pointer-events-auto inline-flex shrink-0 overflow-hidden rounded-lg bg-black/60 ring-1 ring-white/10">
                <Button variant="ghost" size="icon-sm" aria-label={w.view3d} title={`${w.view3d} (T)`} aria-pressed={mode === "behind"} onClick={() => setMode("behind")} className={cn("h-7 w-8 rounded-none text-foreground", mode === "behind" && "bg-white/15")}>
                  <Eye className="size-3.5" />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={w.viewTop} title={`${w.viewTop} (T)`} aria-pressed={mode === "top"} onClick={() => setMode("top")} className={cn("h-7 w-8 rounded-none text-foreground", mode === "top" && "bg-white/15")}>
                  <Square className="size-3.5" />
                </Button>
              </span>
              <Button variant="secondary" size="icon-sm" aria-label={w.replay} title={w.replay} onClick={replay} disabled={!view.last || phase !== "idle"} className="pointer-events-auto h-7 w-8 shrink-0 bg-black/60 ring-white/10 disabled:opacity-40">
                <RotateCcw className="size-3.5" />
              </Button>
            </>
          }
          center={
            <>
              {toast && <Callout text={toast.text} sub={toast.sub} tone={toast.tone} />}
              {mine && hint.open && !drawing && <HintCard kind="pool" onDone={hint.done} />}
            </>
          }
          side={(mine || waiting) && phase === "idle" && <PowerMeter kind="pool" sweet={POWER.sweet} meter={meter} live={mine} onDown={onRail} />}
          bottomLeft={phase === "idle" && mine && <SpinPicker x={spin.x} y={spin.y} live={!drawing} w={w} onSet={(x, y) => setSpin(clampSpin({ x, y }))} />}
          bottomRight={phase !== "idle" && <SkipButton onSkip={skip} label={w.skip} />}
        />
      </div>
      <Groups view={board} w={w} name={name} turn={turn} />
      {board.last && phase === "idle" && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span data-last>{lastLine(board.last, w, name)}</span>
          {board.last.foul && <span data-foul className="rounded-md bg-warning/12 px-2 py-0.5 text-warning ring-1 ring-warning/30">{w.foulChip}: {w.foul[board.last.foul] ?? board.last.foul}</span>}
        </div>
      )}
      {hand && <p className="mt-2 text-[11px] text-muted-foreground">{w.handHelp}</p>}
      {calling && (
        <p data-call className="mt-2 text-[11px] text-warning">
          {called ? w.called(called) : w.callHelp}
        </p>
      )}
      {mine && !hand && <p className="mt-2 text-[11px] leading-snug text-muted-foreground">{w.help}</p>}
      {board.log.length > 0 && (
        <Disclosure label={w.log} tone="muted" className="mt-2">
          <ol data-log className="space-y-0.5 text-[11px] text-muted-foreground">
            {[...board.log].reverse().map((l, i) => (
              <li key={i}>
                {l.by === "owner" ? w.you : name}: {l.first === null ? w.firstNone : named(w.hit, { ball: l.first })}
                {l.potted.length ? ` · ${w.potted} ${l.potted.join(", ")}` : ""}
                {l.foul ? ` · ${w.foulChip}: ${w.foul[l.foul]}` : ""}
              </li>
            ))}
          </ol>
        </Disclosure>
      )}
    </div>
  );
}

function clampSpin(s: { x: number; y: number }): { x: number; y: number } {
  const len = Math.hypot(s.x, s.y);
  const k = len > 1 ? 1 / len : 1;
  return { x: Math.round(s.x * k * 10) / 10, y: Math.round(s.y * k * 10) / 10 };
}

function clampPlace(p: { x: number; y: number }, view: PoolView): { x: number; y: number } {
  const r = TABLE.ball;
  const maxX = view.hand === "kitchen" ? view.head_x : TABLE.w - r;
  return { x: Math.max(r, Math.min(maxX, p.x)), y: Math.max(r, Math.min(TABLE.h - r, p.y)) };
}
