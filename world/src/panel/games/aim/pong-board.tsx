import { useState } from "react";
import { Play, RotateCw, Sparkles, Trophy } from "lucide-react";
import type { GameView, PongCup, PongView } from "../../../protocol";
import { PONG } from "../../../items/pong/dims";
import { Button } from "../../../ui/button";
import { IconTile } from "../../../ui/icon-tile";
import { cn } from "../../../ui/utils";
import { usePanel } from "../../hooks";
import { useName } from "../common";
import { usePongWords, type PongWords } from "../pong-words";
import { useGame, useGameStore } from "../store";
import { fillIn } from "../words";
import { racksAt, smallAt, talliesAt, turnAt, useDone, useShown } from "./pong-state";

// Beer pong's scoreboard, pinned over the pane's scroller as Never have I ever's is: both sides side by side,
// each with its rack as a small triangle of the cups left (a cup that goes swells and drops to its outline), its
// cups-left count, the side throwing lit with the throw in its turn, and the flags the turn carries (balls back,
// rebuttal, overtime, re-racked). It follows the throws as they land in the pane's scene, not as the server answers.
// Under it, the summary once the game is over.

type Who = "owner" | "engram";

const TONE: Record<Who, { dot: string; text: string; soft: string; ring: string }> = {
  owner: { dot: "bg-dart-flight", text: "text-dart-flight", soft: "bg-dart-flight/[0.1]", ring: "ring-dart-flight/40" },
  engram: { dot: "bg-dart-flight-them", text: "text-dart-flight-them", soft: "bg-dart-flight-them/[0.1]", ring: "ring-dart-flight-them/40" },
};

const R = PONG.cup.rim * 1000;

function useGone(cups: PongCup[], game: number, small: boolean): Set<number> {
  const key = `${game}:${small ? "s" : "f"}`;
  const labels = cups.map((c) => c.n).join(",");
  const [m, setM] = useState({ key, labels, gone: new Set<number>() });
  if (m.key !== key || m.labels !== labels) {
    const before = new Set(m.labels.split(",").filter(Boolean).map(Number));
    const now = new Set(cups.map((c) => c.n));
    const gone = m.key === key ? new Set([...before].filter((n) => !now.has(n))) : new Set<number>();
    setM({ key, labels, gone });
    return gone;
  }
  return m.gone;
}

/// A rack as a small triangle, the back row on top: every slot of the full (or, re-racked, the small) triangle, the
/// cups left filled, the others an outline.
export function MiniRack({ cups, small, label, game, className }: { cups: PongCup[]; small: boolean; label: string; game: number; className?: string }) {
  const slots = small ? PONG.small : PONG.rack;
  const xs = PONG.rack.map((c) => c[1]);
  const ys = PONG.rack.map((c) => c[2]);
  const pad = R + 6;
  const box = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + pad * 2, Math.max(...ys) - Math.min(...ys) + pad * 2];
  const left = new Set(cups.map((c) => c.n));
  const gone = useGone(cups, game, small);
  return (
    <svg role="img" aria-label={label} data-rack={small ? "small" : "full"} viewBox={box.join(" ")} className={cn("h-[34px] w-[38px] shrink-0 overflow-visible", className)}>
      {slots.map(([n, x, y]) => {
        const on = left.has(n);
        return (
          <g key={`${small ? "s" : "f"}${n}`} data-cup={n} data-left={on ? "yes" : "no"} className={cn("origin-center [transform-box:fill-box]", !on && gone.has(n) && "animate-cup-gone motion-reduce:animate-none")}>
            <circle cx={x} cy={y} r={R - 5} className={on ? "fill-pong-cup stroke-pong-cup-rim" : "fill-transparent stroke-muted-foreground/40"} strokeWidth={on ? 7 : 6} strokeDasharray={on ? undefined : "9 9"} />
          </g>
        );
      })}
    </svg>
  );
}

function Side({ who, game, view, shown, done }: { who: Who; game: GameView; view: PongView; shown: number; done: number }) {
  const w = usePongWords();
  const name = useName();
  const racks = racksAt(view, shown);
  const cups = racks[who];
  const small = smallAt(view, shown, who);
  const first: Who = game.owner_color === "white" ? "owner" : "engram";
  // The turn moves on once the throw before it has played out, when the owner's controls do.
  const turn = turnAt(view, done, first);
  const live = !game.outcome && (game.status === "playing" || game.status === "ready" || game.status === "paused");
  const lit = live && turn.by === who;
  const label = who === "owner" ? w.you : name;
  const t = TONE[who];
  const drank = who === "engram" ? talliesAt(view, shown).owner.hits : 0;
  const count = cups.length === 1 ? w.cupsOne : fillIn(w.cupsLeft, { n: cups.length });
  return (
    <div data-side={who} data-lit={lit || undefined} className={cn("@container relative min-w-0 px-3.5 pt-2.5 pb-2.5 transition-colors duration-500 motion-reduce:transition-none", who === "engram" && "border-l border-border/60", lit && t.soft)}>
      <div className="flex min-w-0 items-center gap-2">
        <span className={cn("size-2.5 shrink-0", t.dot)} aria-hidden="true" />
        <span className="min-w-0 truncate text-sm font-semibold text-foreground">{label}</span>
        <span data-cups={who} className="ml-auto flex shrink-0 items-baseline gap-1">
          <span key={cups.length} className={cn("inline-block text-xl leading-none font-semibold text-foreground tabular-nums", shown > 0 && "animate-count-bump motion-reduce:animate-none")}>
            {cups.length}
          </span>
          <span className="text-[11px] text-muted-foreground">{count.replace(/^\d+\s*/, "")}</span>
        </span>
      </div>
      <div className="mt-1.5 flex min-h-[34px] items-center gap-2">
        <MiniRack cups={cups} small={small} game={game.game_id} label={fillIn(w.rack, { who: label, n: cups.length })} />
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1">
          {lit && (
            <span data-turn-chip className={cn("flex shrink-0 items-center gap-1 text-[11px] font-semibold", t.text)}>
              {who === "owner" ? w.turnYou : w.turnThem}
              {!turn.rebuttal && <span data-throw className="text-muted-foreground tabular-nums">{fillIn(w.throwOf, { n: turn.thrown + 1 })}</span>}
            </span>
          )}
          {lit && turn.back && <Badge data="back" text={w.ballsBack} tone={who} />}
          {lit && turn.rebuttal && <Badge data="rebuttal" text={w.rebuttal} tone={who} warn />}
          {small && !turn.overtime && <Badge data="reracked" text={w.reracked} />}
          {who === "engram" && drank > 0 && (
            <span data-drank className="shrink-0 text-[11px] text-muted-foreground">
              {drank === 1 ? w.drankOne : fillIn(w.drank, { n: drank })}
            </span>
          )}
        </div>
      </div>
      {lit && <span aria-hidden="true" className={cn("absolute inset-x-0 bottom-0 h-0.5", t.dot)} />}
    </div>
  );
}

function Badge({ text, tone, warn, data }: { text: string; tone?: Who; warn?: boolean; data: string }) {
  return (
    <span data-badge={data} className={cn("shrink-0 px-1.5 py-0.5 text-[10.5px] font-semibold ring-1", warn ? "bg-warning-soft text-warning ring-warning/40" : tone ? cn(TONE[tone].soft, TONE[tone].text, TONE[tone].ring) : "bg-background/40 text-muted-foreground ring-border/70")}>
      {text}
    </span>
  );
}

export function PongScores({ game, view }: { game: GameView; view: PongView }) {
  const w = usePongWords();
  const shown = useShown(game.game_id, view.throws.length);
  const done = useDone(game.game_id, view.throws.length);
  const first: Who = game.owner_color === "white" ? "owner" : "engram";
  const ot = turnAt(view, shown, first).overtime;
  return (
    <div data-pong-scores aria-label={w.scoreLabel} role="group" className="relative shrink-0 border-b border-border/60 bg-background/25">
      <div className="grid grid-cols-2">
        <Side who="owner" game={game} view={view} shown={shown} done={done} />
        <Side who="engram" game={game} view={view} shown={shown} done={done} />
      </div>
      {ot > 0 && (
        <div data-overtime className="flex justify-center border-t border-border/50 py-1">
          <span className="bg-brand-violet/[0.18] px-2 py-0.5 text-[11px] font-semibold text-brand-lavender ring-1 ring-brand-violet/35">{fillIn(w.overtime, { n: ot })}</span>
        </div>
      )}
    </div>
  );
}

function pct(n: number, of: number, lang: "tr" | "en"): string {
  if (of === 0) return "–";
  const v = Math.round((n / of) * 100);
  return lang === "tr" ? `%${v}` : `${v}%`;
}

export function pongEnd(w: PongWords, view: PongView): string {
  return view.overtime > 0 ? `${w.end} · ${w.inOvertime}` : w.end;
}

/// The summary once the game is over: who won and how, each side's cups left, throws and hit rate, what the engram
/// drank, overtime; Rematch first.
export function PongResult({ game, view }: { game: GameView; view: PongView }) {
  const w = usePongWords();
  const name = useName();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const conversation = usePanel((c) => c.state.selected);
  const lang = usePanel((c) => c.ui.lang) === "tr" ? "tr" : "en";
  const o = game.outcome!;
  const won = o.winner === "owner";
  const head = won ? w.won : fillIn(w.lost, { name });
  const end = o.end === "cups" ? pongEnd(w, view) : null;
  const t = talliesAt(view, view.throws.length);
  const racks = racksAt(view, view.throws.length);
  const row = (label: string, a: string, b: string, data: string) => (
    <tr key={data} data-stat={data}>
      <th scope="row" className="py-1 pr-2 text-left text-xs font-normal text-muted-foreground">
        {label}
      </th>
      <td className="py-1 text-center text-sm font-semibold text-foreground tabular-nums">{a}</td>
      <td className="py-1 text-center text-sm font-semibold text-foreground tabular-nums">{b}</td>
    </tr>
  );
  return (
    <section data-result={won ? "win" : "loss"} data-pong-result aria-label={head} className="mb-4 animate-result-in bg-gradient-to-br from-brand-violet/[0.2] to-brand-cyan/[0.08] p-4 ring-1 ring-brand-violet/40 motion-reduce:animate-none">
      <div className="flex items-start gap-3">
        <IconTile icon={won ? Trophy : Sparkles} tone="cyan" className="size-10" />
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold text-foreground" role="status">
            {head}
          </h3>
          <p data-result-end className="mt-0.5 text-sm text-muted-foreground">
            {end ?? w.resign}
          </p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {(["owner", "engram"] as const).map((who) => (
          <div key={who} data-final={who} className={cn("flex items-center gap-2 bg-background/35 px-2.5 py-2 ring-1", TONE[who].ring)}>
            <MiniRack cups={racks[who]} small={smallAt(view, view.throws.length, who)} game={game.game_id} label={fillIn(w.rack, { who: who === "owner" ? w.you : name, n: racks[who].length })} />
            <span className={cn("min-w-0 truncate text-xs font-semibold", TONE[who].text)}>{who === "owner" ? w.you : name}</span>
            <span data-final-cups={who} className="ml-auto flex shrink-0 items-baseline gap-1">
              <span className="text-lg leading-none font-semibold text-foreground tabular-nums">{racks[who].length}</span>
              <span className="text-[11px] text-muted-foreground">{(racks[who].length === 1 ? w.cupsOne : fillIn(w.cupsLeft, { n: racks[who].length })).replace(/^\d+\s*/, "")}</span>
            </span>
          </div>
        ))}
      </div>
      <table data-pong-stats className="mt-3 w-full border-collapse">
        <thead>
          <tr>
            <th />
            <th scope="col" className="pb-1 text-center text-[11px] font-medium text-dart-flight">
              {w.you}
            </th>
            <th scope="col" className="max-w-24 truncate pb-1 text-center text-[11px] font-medium text-dart-flight-them">
              {name}
            </th>
          </tr>
        </thead>
        <tbody>
          {row(w.statCups, String(racks.owner.length), String(racks.engram.length), "cups")}
          {row(w.statThrows, String(t.owner.throws), String(t.engram.throws), "throws")}
          {row(w.statHits, String(t.owner.hits), String(t.engram.hits), "hits")}
          {row(w.statRate, pct(t.owner.hits, t.owner.throws, lang), pct(t.engram.hits, t.engram.throws, lang), "rate")}
        </tbody>
      </table>
      <p data-drank-total className="mt-2 text-xs text-muted-foreground">
        {fillIn(w.statDrank, { name })}: <b className="font-semibold text-foreground tabular-nums">{t.owner.hits}</b>
        {view.overtime > 0 && (
          <>
            {" · "}
            {w.statOvertime}: <b className="font-semibold text-foreground tabular-nums">{view.overtime}</b>
          </>
        )}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button onClick={() => void store.start(game.kind, null, conversation)} disabled={busy} data-action="rematch">
          <RotateCw aria-hidden="true" />
          {w.rematch}
        </Button>
        <Button variant="secondary" onClick={() => store.show("picker")} data-action="new-game">
          <Play aria-hidden="true" />
          {w.newGame}
        </Button>
      </div>
    </section>
  );
}
