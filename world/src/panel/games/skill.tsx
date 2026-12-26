import { useState, type ReactNode } from "react";

import type { ArcheryView, ArrowView, BowlingView, DartView, DartsView, GameView, PoolView } from "../../protocol";
import { Button } from "../../ui/button";
import { Disclosure } from "../../ui/disclosure";
import { Level } from "../../ui/level";
import { ArcheryTarget, BowlingLane, DartBoard, PoolTable, usePlayback, type Landed, type Point } from "../../ui/skill-boards";
import { BOWLING, DART, PLAY, POOL } from "../../ui/skill-rules";
import { cn } from "../../ui/utils";
import { useGame, useGameStore } from "./store";
import { fillIn, type GameWords } from "./words";

type Props = { game: GameView; w: GameWords; name: string };

function percent(v: number): string {
  return `${Math.round(v * 100)}%`;
}

function Controls({ game, w, kind, children, onShoot, playing }: { game: GameView; w: GameWords; kind: string; children: ReactNode; onShoot: () => void; playing: boolean }) {
  const busy = useGame((s) => s.busy);
  const mine = game.turn === "owner" && (game.status === "playing" || game.status === "ready");
  if (!mine) return null;
  return (
    <div data-skill-controls className="mt-3 space-y-2.5 rounded-xl bg-background/40 p-3 ring-1 ring-border/70">
      <p className="text-[11px] leading-snug text-muted-foreground">{w.aimHint[kind]}</p>
      {children}
      <Button className="w-full" onClick={onShoot} disabled={busy || playing} data-action="shoot">
        {w.shoot[kind]}
      </Button>
    </div>
  );
}

function Slider({ label, value, shown, onChange }: { label: string; value: number; shown: string; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center gap-3 text-xs text-muted-foreground">
      <span className="w-14 shrink-0">{label}</span>
      <Level label={label} value={value} step={0.01} shown={shown} onChange={onChange} className="w-auto min-w-0 flex-1" />
    </label>
  );
}

function Chips({ items, label }: { items: { key: string; text: string; tone: "mine" | "theirs" | "plain" }[]; label: string }) {
  return (
    <div className="flex min-h-7 flex-wrap items-center gap-1.5" aria-label={label}>
      <span className="mr-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{label}</span>
      {items.length === 0 ? (
        <span className="text-xs text-muted-foreground">–</span>
      ) : (
        items.map((i) => (
          <span key={i.key} className={cn("animate-mark-in rounded-md px-2 py-0.5 font-mono text-xs tabular-nums ring-1 motion-reduce:animate-none", i.tone === "mine" ? "bg-dart-flight/15 text-foreground ring-dart-flight/40" : i.tone === "theirs" ? "bg-dart-flight-them/15 text-foreground ring-dart-flight-them/40" : "bg-accent text-foreground ring-border")}>
            {i.text}
          </span>
        ))
      )}
    </div>
  );
}

export function dartText(h: DartView): string {
  if (h.ring === "bull") return "Bull";
  if (h.ring === "outer_bull") return "25";
  if (h.ring === "miss") return "×";
  const p = h.ring === "triple" ? "T" : h.ring === "double" ? "D" : "";
  return `${p}${h.number}`;
}

function namedPoint(text: string): Point {
  if (text === "bull") return { x: 0, y: 0 };
  const ring = text[0] === "T" ? (DART.triple[0] + DART.triple[1]) / 2 : (DART.double[0] + DART.double[1]) / 2;
  const i = DART.order.indexOf(Number(text.slice(1)));
  const a = (i * 18 * Math.PI) / 180;
  return { x: ring * Math.sin(a), y: ring * Math.cos(a) };
}

function DartsPane({ game, w, view }: Props & { view: DartsView }) {
  const store = useGameStore();
  const [aim, setAim] = useState<Point>(() => namedPoint("T20"));
  const [power, setPower] = useState(DART.idealPower);
  const thrower = game.turn ?? view.last?.by ?? "owner";
  const showing = view.visit.length > 0 ? { by: thrower, hits: view.visit } : view.last ? { by: view.last.by, hits: view.last.hits } : null;
  const landed: Landed[] = (showing?.hits ?? []).map((h, i) => ({ x: h.x, y: h.y, mine: showing?.by === "owner", key: `${i}:${h.x.toFixed(2)}:${h.y.toFixed(2)}` }));
  const chips = (hits: DartView[], by: string) => hits.map((h, i) => ({ key: `${i}:${h.x}:${h.y}`, text: h.ring === "single" || h.ring === "miss" || h.ring === "outer_bull" ? dartText(h) : `${dartText(h)} · ${h.points}`, tone: (by === "owner" ? "mine" : "theirs") as "mine" | "theirs" }));
  return (
    <div data-skill="darts">
      <div className="mx-auto max-w-[340px]">
        <DartBoard aim={aim} landed={landed} onAim={game.turn === "owner" ? setAim : undefined} label={w.dartboard} />
      </div>
      <div className="mt-3 space-y-1.5">
        <Chips label={w.visit} items={chips(view.visit, thrower)} />
        {view.last && (
          <Chips label={w.lastVisit} items={[...chips(view.last.hits, view.last.by), ...(view.last.bust ? [{ key: "bust", text: w.bust, tone: "plain" as const }] : [])]} />
        )}
      </div>
      <Controls game={game} w={w} kind="darts" playing={false} onShoot={() => void store.shoot({ x: aim.x, y: aim.y, power })}>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] text-muted-foreground">{w.quick}</span>
          {["T20", "T19", "bull", "D16"].map((t) => (
            <Button key={t} size="sm" variant="secondary" className="h-7 px-2.5 font-mono text-xs" onClick={() => setAim(namedPoint(t))}>
              {t === "bull" ? "Bull" : t}
            </Button>
          ))}
        </div>
        <Slider label={w.power} value={power} shown={percent(power)} onChange={setPower} />
      </Controls>
    </div>
  );
}

function arrowChips(arrows: ArrowView[], by: string) {
  return arrows.map((a, i) => ({ key: `${i}:${a.x}:${a.y}`, text: `${a.points}${a.inner ? "X" : ""}`, tone: (by === "owner" ? "mine" : "theirs") as "mine" | "theirs" }));
}

function ArcheryPane({ game, w, view }: Props & { view: ArcheryView }) {
  const store = useGameStore();
  const [aim, setAim] = useState<Point>({ x: 0, y: 0 });
  const [power, setPower] = useState(0.8);
  const shooter = game.turn ?? view.last?.by ?? "owner";
  const showing = view.end.length > 0 ? { by: shooter, arrows: view.end } : view.last;
  const landed: Landed[] = (showing?.arrows ?? []).map((a, i) => ({ x: a.x, y: a.y, mine: showing?.by === "owner", key: `${i}:${a.x.toFixed(2)}:${a.y.toFixed(2)}` }));
  return (
    <div data-skill="archery">
      <div className="mx-auto max-w-[320px]">
        <ArcheryTarget aim={aim} landed={landed} onAim={game.turn === "owner" ? setAim : undefined} label={w.targetFace} />
      </div>
      <div className="mt-3 space-y-1.5">
        <p className="text-xs text-muted-foreground tabular-nums">{fillIn(w.endOf, { n: Math.min(view.of, view.ends + 1), of: view.of })}</p>
        <Chips label={w.thisEnd} items={arrowChips(view.end, shooter)} />
        {view.last && <Chips label={w.lastEnd} items={arrowChips(view.last.arrows, view.last.by)} />}
      </div>
      <Controls game={game} w={w} kind="archery" playing={false} onShoot={() => void store.shoot({ x: aim.x, y: aim.y, power })}>
        <Slider label={w.draw} value={power} shown={percent(power)} onChange={setPower} />
      </Controls>
    </div>
  );
}

function frameMarks(f: number[], tenth: boolean): string[] {
  const out: string[] = [];
  let rack = 0;
  f.forEach((n, i) => {
    const fresh = i === 0 || (tenth && rack === 0);
    if (fresh && n === 10) {
      out.push("X");
      rack = 0;
    } else if (!fresh && rack + n === 10) {
      out.push("/");
      rack = 0;
    } else {
      out.push(n === 0 ? "–" : String(n));
      rack = fresh ? n : 0;
    }
    if (!tenth && out.length >= 2) rack = 0;
  });
  return out;
}

function Card({ label, card, tone }: { label: string; card: { frames: number[][]; running: (number | null)[]; total: number }; tone: "mine" | "theirs" }) {
  const frames = card.frames;
  const settled = card.running.some((r) => r !== null);
  return (
    <tr>
      <th scope="row" className="max-w-16 truncate pr-2 text-left text-xs font-medium text-foreground">
        {label}
      </th>
      {Array.from({ length: 10 }, (_, i) => (
        <td key={i} data-frame={i + 1} className="h-10 min-w-6 border border-border/70 px-0.5 text-center align-top font-mono tabular-nums">
          <span className="block text-[11px] leading-4 text-foreground">{frames[i] ? frameMarks(frames[i], i === 9).join(" ") : ""}</span>
          <span data-running className="block text-[11px] leading-4 font-semibold text-muted-foreground">{card.running[i] ?? ""}</span>
        </td>
      ))}
      <td data-card-total className={cn("pl-2 text-right text-sm font-semibold tabular-nums", tone === "mine" ? "text-dart-flight" : "text-dart-flight-them")}>{settled ? card.total : ""}</td>
    </tr>
  );
}

function BowlingPane({ game, w, name, view }: Props & { view: BowlingView }) {
  const store = useGameStore();
  const reach = view.width / 2 - BOWLING.ball;
  const [release, setRelease] = useState(0.15);
  const [target, setTarget] = useState(0.06);
  const [spin, setSpin] = useState(0);
  const [power, setPower] = useState(BOWLING.idealPower);
  const count = view.owner.frames.flat().length + view.engram.frames.flat().length;
  const progress = usePlayback(view.last ? `${game.game_id}:${count}` : null, PLAY.rollMs + PLAY.fallMs);
  const playing = progress < 1;
  const mine = game.turn === "owner" && (game.status === "playing" || game.status === "ready") && !playing;
  const side = (v: number) => (Math.abs(v) < 0.005 ? "0" : `${Math.abs(v).toFixed(2)} m ${v < 0 ? w.left_ : w.right_}`);
  const before = view.last && playing ? view.standing.map((s, i) => s || view.last!.down.includes(i)) : view.standing;
  return (
    <div data-skill="bowling" data-playing={playing ? "yes" : "no"}>
      <BowlingLane
        width={view.width}
        lane={view.lane}
        pins={view.pins}
        standing={playing ? before : view.standing}
        path={view.last?.path ?? null}
        down={view.last?.down ?? []}
        gutter={view.last?.gutter ?? false}
        progress={progress}
        mine={view.last?.by === "owner"}
        release={mine ? release * reach : null}
        target={mine ? target * reach : null}
        label={w.lane}
      />
      {view.last && !playing && (
        <p className="mt-2 text-center text-xs text-muted-foreground">
          {view.last.gutter ? w.gutter : fillIn(w.pinsDown, { n: view.last.down.length })}
        </p>
      )}
      <div className="mt-3 overflow-x-auto">
        <table data-scorecard className="w-full border-collapse">
          <thead>
            <tr>
              <th />
              {Array.from({ length: 10 }, (_, i) => (
                <th key={i} scope="col" className="pb-1 text-center text-[10px] font-normal text-muted-foreground tabular-nums">
                  {i + 1}
                </th>
              ))}
              <th scope="col" className="pb-1 pl-2 text-right text-[10px] font-normal text-muted-foreground">
                {w.total}
              </th>
            </tr>
          </thead>
          <tbody>
            <Card label={w.you} card={view.owner} tone="mine" />
            <Card label={name} card={view.engram} tone="theirs" />
          </tbody>
        </table>
      </div>
      <Controls game={game} w={w} kind="bowling" playing={playing} onShoot={() => void store.shoot({ x: release * reach, y: target * reach, power, spin })}>
        <Slider label={w.release} value={(release + 1) / 2} shown={side(release * reach)} onChange={(v) => setRelease(v * 2 - 1)} />
        <Slider label={w.aimAt} value={(target + 1) / 2} shown={side(target * reach)} onChange={(v) => setTarget(v * 2 - 1)} />
        <Slider label={w.spin} value={(spin + 1) / 2} shown={spin === 0 ? "0" : `${spin > 0 ? "→" : "←"} ${Math.round(Math.abs(spin) * 100)}%`} onChange={(v) => setSpin(Math.round((v * 2 - 1) * 100) / 100)} />
        <Slider label={w.power} value={power} shown={percent(power)} onChange={setPower} />
      </Controls>
    </div>
  );
}

function framesOf(view: PoolView): { id: number; x: number; y: number }[][] {
  return (view.last?.frames ?? []).map((f) => {
    const out: { id: number; x: number; y: number }[] = [];
    for (let i = 0; i + 2 < f.length; i += 3) out.push({ id: f[i], x: f[i + 1], y: f[i + 2] });
    return out;
  });
}

function openingAngle(view: PoolView): number {
  const cue = view.balls.find((b) => b.id === 0);
  if (!cue) return 0;
  let best: { d: number; a: number } | null = null;
  for (const b of view.balls) {
    if (b.id === 0) continue;
    const d = Math.hypot(b.x - cue.x, b.y - cue.y);
    if (!best || d < best.d) best = { d, a: ((Math.atan2(b.y - cue.y, b.x - cue.x) * 180) / Math.PI + 360) % 360 };
  }
  return best?.a ?? 0;
}

function PoolPane({ game, w, name, view }: Props & { view: PoolView }) {
  const store = useGameStore();
  const key = `${game.game_id}:${view.shots}`;
  const [aim, setAim] = useState<{ key: string; angle: number } | null>(null);
  const angle = aim && aim.key === key ? aim.angle : openingAngle(view);
  const setAngle = (a: number) => setAim({ key, angle: a });
  const [power, setPower] = useState(0.5);
  const frames = framesOf(view);
  const ms = (frames.length / POOL.fps) * 1000;
  const progress = usePlayback(view.last ? key : null, ms);
  const playing = progress < 1 && frames.length > 1;
  const balls = playing ? frames[Math.min(frames.length - 1, Math.floor(progress * (frames.length - 1)))] : view.balls;
  const mine = game.turn === "owner" && (game.status === "playing" || game.status === "ready") && !playing;
  const group = (g: string | null | undefined) => (g === "solids" ? w.solids : g === "stripes" ? w.stripes : null);
  const [own, theirs] = [group(view.groups[0]), group(view.groups[1])];
  return (
    <div data-skill="pool" data-playing={playing ? "yes" : "no"}>
      <PoolTable width={view.width} height={view.height} ball={view.ball} balls={balls} angle={mine ? angle : null} power={power} onAngle={mine ? setAngle : undefined} label={w.table} />
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {own ? (
          <span>
            {w.you}: <span className="font-medium text-foreground">{own}</span> · {name}: <span className="font-medium text-foreground">{theirs}</span>
          </span>
        ) : (
          <span>{w.groupsOpen}</span>
        )}
        {view.last && !playing && view.last.potted.length > 0 && (
          <span className="ml-auto">
            {w.potted}: <span className="font-mono text-foreground">{view.last.potted.join(", ")}</span>
          </span>
        )}
      </div>
      {view.last?.foul && !playing && <p className="mt-1.5 text-xs text-warning">{w.foul[view.last.foul] ?? view.last.foul}</p>}
      <Controls game={game} w={w} kind="pool" playing={playing} onShoot={() => void store.shoot({ x: angle, y: 0, power })}>
        <Slider label={w.power} value={power} shown={percent(power)} onChange={setPower} />
      </Controls>
    </div>
  );
}

function Rules({ kind, w }: { kind: string; w: GameWords }) {
  return (
    <Disclosure label={w.rulesLabel} tone="muted" className="mt-3">
      <p data-rules={kind} className="text-xs leading-relaxed text-muted-foreground">
        {w.rules[kind]}
      </p>
    </Disclosure>
  );
}

export function SkillPane({ game, w, name }: Props) {
  const body = game.darts ? (
    <DartsPane game={game} w={w} name={name} view={game.darts} />
  ) : game.archery ? (
    <ArcheryPane game={game} w={w} name={name} view={game.archery} />
  ) : game.bowling ? (
    <BowlingPane game={game} w={w} name={name} view={game.bowling} />
  ) : game.pool ? (
    <PoolPane game={game} w={w} name={name} view={game.pool} />
  ) : null;
  if (!body) return null;
  return (
    <>
      {body}
      <Rules kind={game.kind} w={w} />
    </>
  );
}
