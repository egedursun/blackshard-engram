import { lazy, Suspense, useState, type ReactNode } from "react";

import type { ArcheryView, ArrowView, DartView, DartsView, GameView } from "../../protocol";
import { Button } from "../../ui/button";
import { Disclosure } from "../../ui/disclosure";
import { Level } from "../../ui/level";
import { ArcheryTarget, DartBoard, type Landed, type Point } from "../../ui/skill-boards";
import { DART } from "../../ui/skill-rules";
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

const PoolPane = lazy(() => import("./pool/PoolPane"));
const BowlingPane = lazy(() => import("./bowling/BowlingPane"));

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
    <Suspense fallback={null}>
      <BowlingPane game={game} name={name} view={game.bowling} />
    </Suspense>
  ) : game.pool ? (
    <Suspense fallback={null}>
      <PoolPane game={game} name={name} view={game.pool} />
    </Suspense>
  ) : null;
  if (!body) return null;
  return (
    <>
      {body}
      <Rules kind={game.kind} w={w} />
    </>
  );
}
