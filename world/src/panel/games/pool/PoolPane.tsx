import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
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
import { usePanel } from "../../hooks";
import { useSkillHost } from "../skill3d/use-host";
import { useGame, useGameStore } from "../store";
import { PoolScene, type Phase, type Replay } from "./scene";
import { AIM, DRAWS, STROKE, TABLE } from "./rules";
import { StrokeMeter, keyStroke, type StrokeResult } from "./stroke";
import { POOL_WORDS, named, type PoolWords } from "./words";

type Props = { game: GameView; view: PoolView; name: string };


function replayOf(s: PoolShotView, by: "owner" | "engram"): Replay {
  return { frames: s.frames, fps: s.fps, events: s.events, angle: s.angle + s.off_deg, by };
}

function Chip({ children, tone, data }: { children: ReactNode; tone?: "mine" | "theirs" | "warn"; data?: string }) {
  return (
    <span data-chip={data} className={cn("inline-flex items-center gap-1.5 rounded-lg bg-black/55 px-2 py-1 text-[11px] font-medium text-foreground ring-1 ring-white/10 backdrop-blur", tone === "warn" && "text-warning ring-warning/40")}>
      {tone && tone !== "warn" && <span className={cn("size-2 rounded-full", tone === "mine" ? "bg-dart-flight" : "bg-dart-flight-them")} />}
      {children}
    </span>
  );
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
    <div data-spin className={cn("absolute bottom-2 left-2 flex items-center gap-2 rounded-xl bg-black/55 p-1.5 pr-2.5 ring-1 ring-white/10 backdrop-blur", !live && "opacity-70")}>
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

function Trace({ speeds, label }: { speeds: number[]; label: string }) {
  const max = Math.max(STROKE.fullSpeed * 0.6, ...speeds);
  const d = speeds.map((v, i) => `${i === 0 ? "M" : "L"}${(i / Math.max(1, speeds.length - 1)) * 120},${34 - (v / max) * 30}`).join(" ");
  return (
    <div data-trace className="absolute right-2 bottom-2 rounded-xl bg-black/55 px-2.5 py-1.5 ring-1 ring-white/10 backdrop-blur">
      <svg width="120" height="36" className="block" aria-hidden="true">
        {speeds.length > 1 && <path d={d} fill="none" stroke="var(--dart-flight)" strokeWidth="2" strokeLinejoin="round" />}
        <line x1="0" x2="120" y1="34" y2="34" stroke="white" strokeOpacity="0.15" />
      </svg>
      <div className="mt-0.5 text-[10px] text-muted-foreground">{label}</div>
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

function Groups({ view, w, name }: { view: PoolView; w: PoolWords; name: string }) {
  const on = new Set(view.balls.map((b) => b.id));
  const card = (who: "owner" | "engram", g: string | null | undefined) => {
    const ids = g === "solids" ? [1, 2, 3, 4, 5, 6, 7] : g === "stripes" ? [9, 10, 11, 12, 13, 14, 15] : [];
    return (
      <div data-group={who} className={cn("rounded-xl bg-background/40 p-2 ring-1", who === "owner" ? "ring-dart-flight/40" : "ring-dart-flight-them/40")}>
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className={cn("size-2 rounded-full", who === "owner" ? "bg-dart-flight" : "bg-dart-flight-them")} /> {who === "owner" ? w.you : name} · <span className="font-medium text-foreground">{g === "solids" ? w.solids : g === "stripes" ? w.stripes : "–"}</span>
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
  const meter = useRef(new StrokeMeter());
  const queue = useRef<{ key: string; shot: PoolShotView }[]>([]);
  const played = useRef<string | null>(view.last ? `${view.shots}` : null);
  const [phase, setPhase] = useState<Phase["kind"]>("idle");
  const [step, setStep] = useState(0);
  const [aim, setAim] = useState(0);
  const [spin, setSpin] = useState({ x: 0, y: 0 });
  const [mode, setMode] = useState<"behind" | "top">("behind");
  const [speeds, setSpeeds] = useState<number[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [report, setReport] = useState<string | null>(null);
  const [called, setCalled] = useState<number | null>(null);
  const [place, setPlace] = useState<{ x: number; y: number } | null>(null);
  const [board, setBoard] = useState<PoolView>(view);
  const rolling = useRef(false);
  const keyDraw = useRef<number | null>(null);
  const aimDrag = useRef<{ x: number; aim: number } | null>(null);
  const ready = game.status === "playing" || (game.status as string) === "ready";
  const mine = game.turn === "owner" && ready && phase === "idle" && !game.outcome;
  const hand = mine && !!view.hand;
  const calling = mine && view.call;
  const { canvas, host } = useSkillHost({ name: "pool", budget: DRAWS }, (h) => {
    const s = new PoolScene(h, h.tokens.mine, h.tokens.theirs);
    s.setBalls(view.balls);
    s.onPhase = (p) => {
      setPhase(p.kind);
      if (p.kind === "routine") {
        const P = p.plan;
        const marks = [P.orbit, P.orbit + P.settle, P.orbit + P.settle + P.sweep, P.orbit + P.settle + P.sweep + P.feathers * P.featherS];
        setStep(marks.filter((m) => p.t >= m).length);
      }
    };
    scene.current = s;
    s.snap();
    return () => {
      s.dispose();
      scene.current = null;
    };
  });

  const nearest = useMemo(() => {
    const cue = view.balls.find((b) => b.id === 0);
    if (!cue) return 0;
    let best: { d: number; a: number } | null = null;
    for (const b of view.balls) {
      if (b.id === 0) continue;
      const d = Math.hypot(b.x - cue.x, b.y - cue.y);
      if (!best || d < best.d) best = { d, a: (Math.atan2(b.y - cue.y, b.x - cue.x) * 180) / Math.PI };
    }
    return best?.a ?? 0;
  }, [view.balls]);

  useEffect(() => {
    setAim(nearest);
  }, [view.shots, nearest]);

  useEffect(() => {
    const s = scene.current;
    if (!s) return;
    s.aim = aim;
    s.view = mode;
    s.showPockets(calling, called);
    s.showHand(hand);
    s.guideOn = mine;
    s.showCue = mine || phase !== "idle";
    s.refresh();
  }, [aim, mode, calling, called, hand, mine, phase, host]);

  useEffect(() => {
    if (!view.last) return;
    const key = `${view.shots}`;
    if (played.current === key) return;
    played.current = key;
    queue.current.push({ key, shot: view.last });
    pump();
  });

  function pump(): void {
    const s = scene.current;
    if (!s || s.phase.kind !== "idle") return;
    const next = queue.current.shift();
    if (!next) {
      s.setBalls(view.balls);
      s.refresh();
      return;
    }
    const by = next.shot.by === "owner" ? "owner" : "engram";
    const settled = view;
    rolling.current = true;
    const done = () => {
      rolling.current = false;
      setBoard(settled);
      setPlace(null);
      setCalled(null);
      pump();
    };
    if (by === "engram") s.startRoutine(replayOf(next.shot, by), next.shot.routine_ms, view.shots * 7919 + game.game_id, done);
    else s.roll(replayOf(next.shot, by), done);
  }

  const shoot = (r: StrokeResult) => {
    if (!mine || busy) return;
    const cue = place ?? (view.hand ? view.balls.find((b) => b.id === 0) ?? null : null);
    const q = r.keys ? w.smooth : r.over > 0.3 ? w.hard : r.jerk > 0.35 ? w.jerky : Math.abs(r.steer) > 0.6 ? w.crooked : w.smooth;
    setReport(w.report(q, r.power, Math.abs(r.steer)));
    void store.shoot({
      x: aim,
      y: 0,
      power: r.power,
      spin: spin.x,
      top: spin.y,
      ...(view.hand && cue ? { cue: [cue.x, cue.y] as [number, number] } : {}),
      ...(view.call && called ? { pocket: called } : {}),
      stroke: { steer: r.steer, jerk: r.jerk, over: r.over, timing: 0, keys: r.keys },
    });
  };

  const norm = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { nx: ((e.clientX - r.left) / r.width) * 2 - 1, ny: -(((e.clientY - r.top) / r.height) * 2 - 1) };
  };

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!mine || (e.target as HTMLElement).closest("[data-spin],button")) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const s = scene.current;
    const { nx, ny } = norm(e);
    if (calling && s) {
      const p = s.pocketAt(nx, ny);
      if (p) {
        setCalled(p);
        return;
      }
    }
    if (hand && s && mode === "top") {
      const t = s.tableFromScreen(nx, ny);
      if (t) setPlace(clampPlace(t, view));
      return;
    }
    if (mode === "top" && s) {
      const t = s.tableFromScreen(nx, ny);
      const cue = view.balls.find((b) => b.id === 0);
      if (t && cue) setAim((Math.atan2(t.y - cue.y, t.x - cue.x) * 180) / Math.PI);
      return;
    }
    aimDrag.current = { x: e.clientX, aim };
    meter.current.start({ t: e.timeStamp, x: e.clientX, y: e.clientY });
  };

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!mine) return;
    const s = scene.current;
    if (hand && mode === "top" && e.buttons && s) {
      const t = s.tableFromScreen(norm(e).nx, norm(e).ny);
      if (t) setPlace(clampPlace(t, view));
      return;
    }
    const m = meter.current;
    if (!m.active) return;
    const res = m.move({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    if (m.state.phase === "back" || m.state.phase === "forward") {
      setDrawing(true);
      setSpeeds([...m.state.speeds]);
      if (s) {
        s.draw = m.state.draw;
        s.refresh();
      }
    } else if (!m.active && aimDrag.current) {
      const d = aimDrag.current;
      setAim(d.aim - (e.clientX - d.x) * (e.shiftKey ? AIM.fine : AIM.drag));
    }
    if (res) {
      setDrawing(false);
      if (s) s.draw = 0;
      shoot(res);
    }
  };

  const onUp = () => {
    meter.current.cancel();
    aimDrag.current = null;
    setDrawing(false);
    if (scene.current) {
      scene.current.draw = 0;
      scene.current.refresh();
    }
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!mine) return;
    const k = e.key;
    if (hand && place && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(k) && e.altKey) {
      e.preventDefault();
      const step = 0.02;
      const p = { x: place.x + (k === "ArrowRight" ? step : k === "ArrowLeft" ? -step : 0), y: place.y + (k === "ArrowDown" ? step : k === "ArrowUp" ? -step : 0) };
      setPlace(clampPlace(p, view));
      return;
    }
    if (k === "ArrowLeft" || k === "ArrowRight") {
      e.preventDefault();
      setAim((a) => a + (k === "ArrowLeft" ? 1 : -1) * (e.shiftKey ? AIM.keyFine : AIM.key));
    } else if (k === "t" || k === "T") setMode((m) => (m === "top" ? "behind" : "top"));
    else if ("wasdWASD".includes(k) && k.length === 1) {
      const c = k.toLowerCase();
      setSpin((s) => clampSpin({ x: s.x + (c === "d" ? AIM.spinStep : c === "a" ? -AIM.spinStep : 0), y: s.y + (c === "w" ? AIM.spinStep : c === "s" ? -AIM.spinStep : 0) }));
    } else if (/^[1-6]$/.test(k) && calling) setCalled(Number(k));
    else if (k === " " && keyDraw.current === null) {
      e.preventDefault();
      keyDraw.current = performance.now();
      setDrawing(true);
    }
  };

  const onKeyUp = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== " " || keyDraw.current === null) return;
    const held = (performance.now() - keyDraw.current) / 1000;
    keyDraw.current = null;
    setDrawing(false);
    shoot(keyStroke(Math.min(STROKE.maxDraw, held * STROKE.keyRate)));
  };

  const replay = () => {
    const s = scene.current;
    if (!s || !view.last || s.phase.kind !== "idle") return;
    s.roll(replayOf(view.last, view.last.by === "owner" ? "owner" : "engram"), () => {
      s.setBalls(view.balls);
      s.refresh();
    });
  };

  useEffect(() => {
    const s = scene.current;
    if (!s || !place) return;
    s.setBalls(view.balls.map((b) => (b.id === 0 ? { ...b, x: place.x, y: place.y } : b)));
    s.refresh();
  }, [place, view.balls]);

  useEffect(() => {
    if (!rolling.current && phase === "idle" && queue.current.length === 0 && (!view.last || played.current === `${view.shots}`)) setBoard(view);
  }, [view, phase]);

  const engramTurn = phase !== "idle" ? (view.last?.by === "engram" ? "engram" : "owner") : null;
  const chip =
    phase === "routine" ? (
      <Chip tone="theirs" data="routine">{named(w.lining, { name })}</Chip>
    ) : phase === "roll" ? (
      <Chip tone={engramTurn === "engram" ? "theirs" : "mine"} data="rolling">{w.rolling}</Chip>
    ) : hand ? (
      <Chip tone="warn" data="hand">{view.hand === "kitchen" ? w.handKitchen : w.hand}</Chip>
    ) : mine ? (
      <Chip tone="mine" data="mine">{drawing ? w.drawing : mode === "top" ? w.yourTop : w.yourShot}</Chip>
    ) : game.turn === "engram" ? (
      <Chip tone="theirs" data="waiting">{named(w.waiting, { name })}</Chip>
    ) : null;

  return (
    <div data-skill="pool" data-phase={phase}>
      <div
        className="relative mt-1 h-[340px] w-full overflow-hidden rounded-xl bg-black/30 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        tabIndex={0}
        role="application"
        aria-label={`${w.table}. ${w.keys}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
        onKeyUp={onKeyUp}
        style={{ touchAction: "none" }}
      >
        <canvas ref={canvas} className="block h-full w-full" />
        <div className="absolute top-2 left-2 flex flex-col items-start gap-1">{chip}</div>
        <div className="absolute top-2 right-2 flex gap-1">
          <span className="inline-flex overflow-hidden rounded-lg bg-black/55 ring-1 ring-white/10 backdrop-blur">
            <Button variant="ghost" size="icon-sm" aria-label={w.view3d} aria-pressed={mode === "behind"} onClick={() => setMode("behind")} className={cn("h-7 w-8 rounded-none text-foreground", mode === "behind" && "bg-white/15")}>
              <Eye className="size-3.5" />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label={w.viewTop} aria-pressed={mode === "top"} onClick={() => setMode("top")} className={cn("h-7 w-8 rounded-none text-foreground", mode === "top" && "bg-white/15")}>
              <Square className="size-3.5" />
            </Button>
          </span>
          <Button variant="secondary" size="icon-sm" aria-label={w.replay} title={w.replay} onClick={replay} disabled={!view.last || phase !== "idle"} className="h-7 w-8 bg-black/55 ring-white/10 backdrop-blur disabled:opacity-40">
            <RotateCcw className="size-3.5" />
          </Button>
        </div>
        {phase === "routine" && (
          <div data-routine className="absolute right-2 bottom-2 left-2 flex items-center gap-2 rounded-xl bg-black/55 px-2.5 py-2 ring-1 ring-white/10 backdrop-blur">
            <span className="text-[11px] text-muted-foreground">{w.routine}</span>
            <div className="flex flex-1 gap-1">
              {w.steps.map((s, i) => (
                <span key={s} className={cn("flex-1 rounded-md px-1 py-0.5 text-center text-[10px]", i < step ? "bg-dart-flight-them/25 text-foreground" : i === step ? "bg-dart-flight-them/50 text-foreground" : "bg-white/5 text-muted-foreground")}>
                  {s}
                </span>
              ))}
            </div>
          </div>
        )}
        {phase === "idle" && mine && <SpinPicker x={spin.x} y={spin.y} live={!drawing} w={w} onSet={(x, y) => setSpin(clampSpin({ x, y }))} />}
        {phase === "idle" && mine && (drawing || speeds.length > 1) && <Trace speeds={speeds} label={drawing ? w.strokeNow : (report ?? w.strokeSpeed)} />}
        {phase === "roll" && report && engramTurn === "owner" && <Trace speeds={speeds} label={report} />}
      </div>
      <Groups view={board} w={w} name={name} />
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
