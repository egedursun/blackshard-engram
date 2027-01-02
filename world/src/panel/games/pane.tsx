import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Beer, BowArrow, ChevronUp, CircleDot, Crown, Dices, Disc3, Flag, GlassWater, Grid3x3, Handshake, History, Pause, Play, RotateCw, Sparkles, Swords, Target, Trophy, X } from "lucide-react";

import type { GameKind, GameView, PongView } from "../../protocol";
import { MoreBelow } from "../../ui/board-controls";
import { Button } from "../../ui/button";
import { ConfirmAction, type ConfirmCopy } from "../../ui/confirm-action";
import { ChessPiece, type ChessKind } from "../../ui/game-pieces";
import { IconTile } from "../../ui/icon-tile";
import { announceInset } from "../../ui/scene-inset";
import { Segmented } from "../../ui/segmented";
import { cn } from "../../ui/utils";
import { useController, usePanel } from "../hooks";
import { ChessBoardView, chessCells, chessLead } from "./chess";
import { shadeOf, Thinking, useLang, useName, useWords } from "./common";
import { DamaBoardView, mustCapture } from "./dama";
import { GO_SIZES, GoBoardView, GoControls, GoSizeChoice, goNumber } from "./go";
import { hasHistory, HistoryNav, MoveList, ReviewBanner } from "./history";
import { chessLine, damaLine, goLine, tavlaLine } from "./line";
import { NeverBoard, NeverComposer, NeverResult, NeverScores, neverStatus, useNeverWords } from "./never";
import { shotsOf } from "./never-words";
import { SkillPane } from "./skill";
import { PongResult, PongScores, pongEnd } from "./aim/pong-board";
import { racksAt } from "./aim/pong-state";
import { usePongWords, type PongWords } from "./pong-words";
import { DART_STARTS, DartStartChoice } from "./aim/darts-setup";
import { usePlaying } from "./skill3d/playing";
import { useGame, useGameStore } from "./store";
import { TavlaBoardView } from "./tavla";
import { fillIn } from "./words";

const KIND_ICON: Record<GameKind, typeof Crown> = { chess: Crown, dama: Swords, tavla: Dices, go: Grid3x3, darts: Target, pool: CircleDot, bowling: Disc3, archery: BowArrow, never_have_i_ever: GlassWater, beer_pong: Beer };
const BOARD_KINDS = ["chess", "dama", "tavla", "go"] as const;
const SKILL_KINDS = ["darts", "pool", "bowling", "archery"] as const;
const BAR_KINDS = ["never_have_i_ever", "beer_pong"] as const;

// The games played with the skill controls in a 3D pane: the skill games, and beer pong from the bar games.
function isSkill(kind: GameKind): boolean {
  return (SKILL_KINDS as readonly string[]).includes(kind) || kind === "beer_pong";
}

function isLive(game: GameView | null): boolean {
  return !!game && (game.status === "playing" || game.status === "paused" || game.status === "ready");
}

function Seat({ who, game, top }: { who: "owner" | "engram"; game: GameView; top: boolean }) {
  const w = useWords();
  const lang = useLang();
  const name = useName();
  const review = useGame((s) => s.review);
  const color = who === "owner" ? game.owner_color : game.owner_color === "white" ? "black" : "white";
  const playing = usePlaying(game.kind);
  const turn = playing ? playing.by === who : game.turn === who;
  const shade = shadeOf(color);
  let extra: ReactNode = null;
  if (game.chess) {
    const all = who === "owner" ? game.chess.taken_by_owner : game.chess.taken_by_engram;
    const plies = review ?? game.chess.history.length;
    const mine = game.chess.history.slice(0, plies).filter((f) => f.by === who && f.captured).map((f) => f.captured!);
    const taken = review === null ? all : mine;
    const lead = chessLead(chessCells(game.chess, review), color === "white" ? "w" : "b");
    extra = (
      <span role="group" className="flex h-5 items-center gap-1.5" aria-label={w.taken}>
        <span className="flex items-center">
          {taken.map((p, i) => (
            <span key={i} className="-ml-1.5 size-5 first:ml-0">
              <ChessPiece kind={p as ChessKind} shade={shade === "light" ? "dark" : "light"} />
            </span>
          ))}
        </span>
        {lead > 0 && <span data-lead className="text-xs font-semibold text-muted-foreground tabular-nums">+{lead}</span>}
      </span>
    );
  } else if (game.dama) {
    const [men, kings] = who === "owner" ? game.dama.owner : game.dama.engram;
    extra = <span className="text-xs text-muted-foreground tabular-nums">{fillIn(w.men, { n: men })}{kings > 0 ? ` · ${fillIn(w.kings, { n: kings })}` : ""}</span>;
  } else if (game.tavla) {
    const i = who === "owner" ? 0 : 1;
    extra = <span className="text-xs text-muted-foreground tabular-nums">{w.pips} {game.tavla.pips[i]} · {w.off} {game.tavla.off[i]}</span>;
  } else if (game.go) {
    const i = who === "owner" ? 0 : 1;
    extra = (
      <span data-go-seat={who} className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
        <span>{fillIn(w.prisoners, { n: game.go.captures[i] })}</span>
        {color === "white" && <span className="bg-accent px-1.5 py-0.5 text-[11px]">{fillIn(w.komiChip, { komi: goNumber(game.go.komi, lang) })}</span>}
      </span>
    );
  } else {
    const i = who === "owner" ? 0 : 1;
    const big = (label: string, n: number) => (
      <span className="flex items-baseline gap-1.5 text-xs text-muted-foreground">
        {label} <span data-seat-score className="text-base font-semibold text-foreground tabular-nums">{n}</span>
      </span>
    );
    if (game.darts) extra = big(w.left, playing?.totals ? playing.totals[i] : game.darts.left[i]);
    else if (game.archery) extra = big(w.total, playing?.totals ? playing.totals[i] : game.archery.totals[i]);
    else if (game.bowling) extra = big(w.total, playing?.totals ? playing.totals[i] : (who === "owner" ? game.bowling.owner : game.bowling.engram).total);
    else if (game.pool) {
      const g = game.pool.groups[i];
      extra = <span className="text-xs text-muted-foreground">{g === "solids" ? w.solids : g === "stripes" ? w.stripes : ""}</span>;
    }
  }
  return (
    <div data-seat={who} data-turn={turn || undefined} className={cn("flex min-h-10 items-center gap-3 px-3 py-2 transition-colors duration-300", turn ? "bg-brand-violet/[0.12] shadow-[inset_3px_0_0_var(--brand-violet)]" : "bg-transparent", top ? "mb-2" : "mt-2")}>
      {isSkill(game.kind) ? (
        <span className={cn("size-3 shrink-0", who === "owner" ? "bg-dart-flight" : "bg-dart-flight-them")} />
      ) : (
        <span className={cn("size-3 shrink-0 rotate-45 ring-1", shade === "light" ? "bg-piece-light ring-piece-light-edge" : "bg-piece-dark ring-piece-dark-edge")} />
      )}
      <span className="min-w-0 truncate text-sm font-medium text-foreground">{who === "owner" ? w.you : name}</span>
      {who === "engram" && game.level && (
        <span data-level-chip={game.level} title={fillIn(w.levelLabel, { level: w.level[game.level] })} className="shrink-0 bg-brand-violet/[0.18] px-1.5 py-0.5 text-[11px] font-semibold text-brand-lavender ring-1 ring-brand-violet/35">
          <span className="sr-only">{fillIn(w.levelLabel, { level: w.level[game.level] })}</span>
          <span aria-hidden="true">{w.level[game.level]}</span>
        </span>
      )}
      {turn && game.thinking && who === "engram" && (
        <span className="flex items-center gap-1.5 text-[11px] text-brand-lavender">
          <Thinking />
          <span className="sr-only">{fillIn(w.thinking, { name })}</span>
        </span>
      )}
      <span className="ml-auto flex min-w-0 items-center">{extra}</span>
    </div>
  );
}

function StatusLine({ game }: { game: GameView }) {
  const w = useWords();
  const nw = useNeverWords();
  const name = useName();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const playing = usePlaying(game.kind);
  let text = "";
  let tone: "calm" | "turn" | "wait" | "over" = "calm";
  if (game.outcome) return null;
  if (playing) {
    text = playing.by === "owner" ? w.playingYou : fillIn(w.playingThem, { name });
    tone = "calm";
  } else if (game.status === "paused" && game.pause) {
    const p = game.pause;
    text = p.by === "owner" ? w.pausedOwner : p.by === "engram" ? fillIn(w.pausedEngram, { name }) : fillIn(w.pausedNeed, { name, need: w.need[p.need ?? ""] ?? "" });
    tone = "wait";
  } else if (game.never) {
    ({ text, tone } = neverStatus(game, game.never, nw, name));
  } else if (game.status === "ready") {
    text = game.turn === "engram" ? fillIn(isSkill(game.kind) ? w.readyThemShot : w.readyThem, { name }) : isSkill(game.kind) ? w.readyYouShot : w.readyYou;
    tone = game.turn === "engram" ? "calm" : "turn";
  } else if (game.draw?.by === "owner") {
    text = fillIn(w.drawOffered, { name });
    tone = "wait";
  } else if (game.go?.scoring && game.status === "playing" && !game.stalled) {
    text = game.turn === "owner" ? w.scoringYou : game.thinking ? fillIn(w.thinking, { name }) : fillIn(w.scoringThem, { name });
    tone = game.turn === "owner" ? "turn" : "calm";
  } else if (game.turn === "owner" && game.go && game.go.passes === 1 && game.go.history[game.go.history.length - 1]?.by === "engram") {
    text = `${w.yourTurn} · ${fillIn(w.passedThem, { name })}`;
    tone = "turn";
  } else if (game.turn === "owner") {
    const check = game.chess?.check !== null && game.chess?.check !== undefined;
    const yours = isSkill(game.kind) ? w.yourShot : w.yourTurn;
    const must = game.dama && mustCapture(game.dama) ? ` · ${w.mustCapture}` : "";
    text = check ? `${yours} · ${w.check}` : `${yours}${must}`;
    tone = "turn";
  } else if (game.stalled) {
    text = fillIn(w.stalled, { name });
    tone = "wait";
  } else {
    text = game.thinking ? fillIn(w.thinking, { name }) : fillIn(w.theirTurn, { name });
  }
  const declined = game.declined === "engram" ? fillIn(w.drawDeclinedThem, { name }) : game.declined === "owner" ? w.drawDeclinedYou : null;
  // Never have I ever shows whose turn it is on its scoreboard, spotlight and footer; its line is read out, and shown
  // only for a pause or a stalled engram.
  const quiet = (!!game.never || !!game.pong) && game.status !== "paused" && !game.stalled;
  return (
    <div className={cn("space-y-1.5", quiet && "sr-only")}>
      <div
        data-game-status={tone}
        role="status"
        aria-live="polite"
        className={cn(
          "flex min-h-10 items-center gap-2 px-3 py-2 text-sm",
          tone === "turn" && "bg-board-mark/[0.08] text-foreground shadow-[inset_3px_0_0_var(--board-mark)]",
          tone === "wait" && "bg-warning-soft text-foreground shadow-[inset_3px_0_0_var(--warning)]",
          tone === "calm" && "text-muted-foreground",
        )}
      >
        {game.thinking && game.turn === "engram" && <Thinking />}
        <span className="min-w-0 flex-1">{text}</span>
        {game.stalled && game.status === "playing" && !playing && (
          <Button size="sm" variant="tinted" onClick={() => void store.act("ask")} disabled={busy}>
            {w.askAgain}
          </Button>
        )}
      </div>
      {declined && <p data-draw-declined className="px-3 text-xs text-muted-foreground">{declined}</p>}
    </div>
  );
}

function MoveLine({ game }: { game: GameView }) {
  const w = useWords();
  const lang = useLang();
  const name = useName();
  const store = useGameStore();
  const review = useGame((s) => s.review);
  if (review !== null) return null;
  let text: string | null = null;
  let last = false;
  if (game.chess) {
    const all = game.chess.history;
    const i = all.map((f) => f.by).lastIndexOf("engram");
    if (i >= 0) text = chessLine(lang, w, name, all[i]);
    last = i >= 0 && i === all.length - 1;
  } else if (game.dama) {
    const all = game.dama.history;
    const i = all.map((f) => f.by).lastIndexOf("engram");
    if (i >= 0) {
      const f = all[i];
      const before = i === 0 ? game.dama.start : all[i - 1].cells;
      const piece = before[f.path[0]] ?? "";
      text = damaLine(lang, w, name, f, piece !== "" && piece === piece.toUpperCase());
    }
    last = i >= 0 && i === all.length - 1;
  } else if (game.tavla) {
    const all = game.tavla.history;
    const i = all.map((f) => f.by).lastIndexOf("engram");
    if (i >= 0) text = tavlaLine(w, name, all[i]);
    last = i >= 0 && i === all.length - 1;
  } else if (game.go) {
    const all = game.go.history;
    const i = all.map((f) => f.by).lastIndexOf("engram");
    if (i >= 0) text = goLine(w, name, all[i]);
    last = i >= 0 && i === all.length - 1 && all[i].at !== null;
  }
  if (!text) return null;
  return (
    <div data-move-line className="flex items-start gap-2 px-3 py-1 text-sm text-foreground">
      <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rotate-45 bg-board-mark" />
      <p className="min-w-0 flex-1 leading-relaxed">{text}</p>
      {last && (
        <Button variant="ghost" size="sm" className="shrink-0" onClick={() => store.replayLast()} aria-label={fillIn(w.replayLabel, { name })} data-action="replay">
          <RotateCw aria-hidden="true" />
          {w.replay}
        </Button>
      )}
    </div>
  );
}

function Score({ game }: { game: GameView }) {
  const w = useWords();
  const name = useName();
  const s = game.score;
  if (game.never) return null;
  const series = game.kind === "tavla" ? w.seriesPoints : w.seriesGames;
  return (
    <div data-score className="flex items-center justify-center gap-3 bg-background/40 px-3 py-2 ring-1 ring-border/70" aria-label={`${w.score}: ${series}`}>
      <span data-score-label className="mr-1 text-xs font-medium text-muted-foreground">{series}</span>
      <span className="text-xs text-muted-foreground">{w.you}</span>
      <span className="text-lg font-semibold tabular-nums text-foreground">{s.owner}</span>
      <span className="text-muted-foreground">–</span>
      <span className="text-lg font-semibold tabular-nums text-foreground">{s.engram}</span>
      <span className="max-w-[40%] truncate text-xs text-muted-foreground">{name}</span>
      {s.draws > 0 && <span className="ml-1 bg-accent px-1.5 py-0.5 text-[11px] text-muted-foreground">{w.draws} {s.draws}</span>}
    </div>
  );
}

function resultText(game: GameView, w: ReturnType<typeof useWords>, name: string, lang: "tr" | "en"): { head: string; end: string } {
  const o = game.outcome!;
  const head = o.winner === "owner" ? w.wonYou : o.winner === "engram" ? fillIn(w.wonThem, { name }) : w.drawn;
  const margin = o.end === "score" && game.go?.count ? ` · ${fillIn(w.goBy, { points: goNumber(game.go.count.margin, lang) })}` : "";
  const end = `${w.end[o.end] ?? o.end}${game.kind === "tavla" && o.winner ? ` · ${o.points} ${w.points}` : ""}${margin}`;
  return { head, end };
}

function Result({ game }: { game: GameView }) {
  const w = useWords();
  const name = useName();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const conversation = usePanel((c) => c.state.selected);
  const lang = useLang();
  if (!game.outcome) return null;
  if (game.never) return <NeverResult game={game} view={game.never} />;
  if (game.pong) return <PongResult game={game} view={game.pong} />;
  const { head, end } = resultText(game, w, name, lang);
  const tone = game.outcome.winner === "owner" ? "win" : game.outcome.winner === "engram" ? "loss" : "draw";
  return (
    <section data-result={tone} aria-label={head} className="mb-4 animate-result-in bg-gradient-to-br from-brand-violet/[0.2] to-brand-cyan/[0.08] p-4 ring-1 ring-brand-violet/40 motion-reduce:animate-none">
      <div className="flex items-start gap-3">
        <IconTile icon={tone === "win" ? Trophy : tone === "draw" ? Handshake : Sparkles} tone="cyan" className="size-10" />
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold text-foreground" role="status">{head}</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">{end}</p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button onClick={() => store.show("picker")} data-action="new-game">
          <Play aria-hidden="true" />
          {w.newGame}
        </Button>
        <Button variant="secondary" onClick={() => void store.start(game.kind, null, conversation, Object.keys(game.options).length > 0 ? game.options : undefined)} disabled={busy} data-action="rematch">
          <RotateCw aria-hidden="true" />
          {w.rematch}
        </Button>
      </div>
    </section>
  );
}

function pongLast(game: GameView, view: PongView, pw: PongWords, name: string): { head: string; end: string } {
  const o = game.outcome!;
  const left = racksAt(view, view.throws.length)[o.winner === "engram" ? "engram" : "owner"].length;
  const head = o.winner === "owner" ? pw.won : fillIn(pw.lost, { name });
  return { head, end: o.end === "cups" ? `${pongEnd(pw, view)} · ${left === 1 ? pw.cupsOne : fillIn(pw.cupsLeft, { n: left })}` : pw.resign };
}

function LastGame({ game }: { game: GameView }) {
  const w = useWords();
  const nw = useNeverWords();
  const pw = usePongWords();
  const name = useName();
  const store = useGameStore();
  const lang = useLang();
  if (!game.outcome) return null;
  const { head, end } = game.never
    ? { head: game.never.enough === "owner" ? nw.endedYou : fillIn(nw.endedThem, { name }), end: `${fillIn(shotsOf(nw, game.never.owner_shots).label, { who: nw.you, n: game.never.owner_shots })} · ${fillIn(shotsOf(nw, game.never.engram_shots).label, { who: name, n: game.never.engram_shots })}` }
    : game.pong
      ? pongLast(game, game.pong, pw, name)
      : resultText(game, w, name, lang);
  const Icon = KIND_ICON[game.kind];
  return (
    <section data-last-game className="mt-5 flex items-center gap-3 bg-background/40 px-3 py-2.5 ring-1 ring-border/70">
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-muted-foreground">{w.lastGame} · {w.kind[game.kind]}</p>
        <p className="truncate text-sm text-foreground">{head} · {end}</p>
      </div>
      <Button variant="ghost" size="sm" onClick={() => store.show("game")} data-action="review-last">
        <History aria-hidden="true" />
        {w.reviewGame}
      </Button>
    </section>
  );
}

function DrawOffer({ game }: { game: GameView }) {
  const w = useWords();
  const name = useName();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  if (game.draw?.by !== "engram" || game.status !== "playing") return null;
  return (
    <div data-draw-offer role="alert" className="mb-3 flex flex-wrap items-center gap-2 bg-brand-cyan/[0.1] px-3 py-2.5 ring-1 ring-brand-cyan/35">
      <Handshake className="size-4 shrink-0 text-brand-cyan" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm text-foreground">{fillIn(w.drawFromThem, { name })}</p>
      <div className="flex gap-2">
        <Button variant="ghost" size="sm" onClick={() => void store.act("draw-decline")} disabled={busy} data-action="draw-decline">
          {w.declineDraw}
        </Button>
        <Button size="sm" onClick={() => void store.act("draw-accept")} disabled={busy} data-action="draw-accept">
          {w.acceptDraw}
        </Button>
      </div>
    </div>
  );
}

// The games to pick from. Only the cards scroll: the picked game, its options and the start button are the bar under
// them (PickerBar), so they stay in sight whatever card is picked and however short the pane is.
function Picker({ again }: { again: boolean }) {
  const w = useWords();
  const name = useName();
  const store = useGameStore();
  const picking = useGame((s) => s.picking);
  const kind = picking ?? "chess";
  const card = (k: GameKind) => {
    const Icon = KIND_ICON[k];
    const on = kind === k;
    return (
      <Button
        key={k}
        variant={on ? "tinted" : "secondary"}
        role="radio"
        aria-checked={on}
        data-kind={k}
        onClick={(e) => {
          store.pick(k);
          const el = e.currentTarget;
          const still = el.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? true;
          el.scrollIntoView?.({ block: "nearest", behavior: still ? "auto" : "smooth" });
        }}
        className="h-auto flex-col items-start justify-start gap-1.5 self-stretch whitespace-normal p-3 text-left"
      >
        <Icon className={cn("size-5", on ? "text-brand-lavender" : "text-muted-foreground")} aria-hidden="true" />
        <span className="text-sm font-semibold text-foreground">{w.kind[k]}</span>
        <span className="text-[11px] leading-snug font-normal text-muted-foreground">{w.kindLine[k]}</span>
      </Button>
    );
  };
  return (
    <section data-game-picker className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-foreground">{again ? w.newGame : w.pick}</h3>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{fillIn(w.pickHint, { name })}</p>
      </div>
      <div role="radiogroup" aria-label={w.pick} className="space-y-3">
        <div>
          <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">{w.boardGames}</h4>
          <div className="grid grid-cols-2 gap-2">{BOARD_KINDS.map(card)}</div>
        </div>
        <div>
          <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">{w.skillGames}</h4>
          <div className="grid grid-cols-2 gap-2">{SKILL_KINDS.map(card)}</div>
        </div>
        <div>
          <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">{w.barGames}</h4>
          <div className="grid grid-cols-2 gap-2">{BAR_KINDS.map(card)}</div>
        </div>
      </div>
    </section>
  );
}

// Whether the picker bar opens with its options showing: on a pane tall enough to spare them; a short one starts with
// the one-line summary and the options a click away.
function roomForOptions(): boolean {
  return typeof window === "undefined" || window.innerHeight >= 760;
}

// The bar under the picker: the picked game, its few options (or their summary with an expander) and Start. It is
// the pane's footer, never scrolled away.
function PickerBar() {
  const w = useWords();
  const nw = useNeverWords();
  const name = useName();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const picking = useGame((s) => s.picking);
  const conversation = usePanel((c) => c.state.selected);
  const [side, setSide] = useState<"white" | "black" | "auto">("auto");
  const [dartStart, setDartStart] = useState<number>(DART_STARTS[0]);
  const [goSize, setGoSize] = useState<number>(GO_SIZES[GO_SIZES.length - 1]);
  const [more, setMore] = useState(roomForOptions);
  const kind = picking ?? "chess";
  const Icon = KIND_ICON[kind];
  const bar = (BAR_KINDS as readonly string[]).includes(kind);
  const skill = isSkill(kind) || bar;
  const first = kind === "never_have_i_ever" ? nw.first : w.first;
  const sideLabel = skill ? first : w.side;
  const sides = skill ? [{ value: "white" as const, label: w.you }, { value: "black" as const, label: name }, { value: "auto" as const, label: w.alternate }] : [{ value: "white" as const, label: w.white }, { value: "black" as const, label: w.black }, { value: "auto" as const, label: w.alternate }];
  const summary = [`${sideLabel}: ${sides.find((o) => o.value === side)?.label ?? ""}`, kind === "darts" ? String(dartStart) : kind === "go" ? fillIn(w.sizeLabel, { n: goSize }) : null].filter(Boolean).join(" · ");
  const start = () => void store.start(kind, side === "auto" ? null : side, conversation, kind === "darts" ? { start: dartStart } : kind === "go" ? { size: goSize } : undefined);
  return (
    <footer data-picker-bar={kind} className="shrink-0 border-t border-border/60 bg-popover/80 px-4 pt-3 pb-3.5 shadow-[0_-16px_28px_-20px_rgb(0_0_0/0.9)]">
      {more && (
        <div id="picker-options" data-picker-options className="mb-3 animate-accordion-down space-y-2.5 motion-reduce:animate-none">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="text-xs text-muted-foreground">{sideLabel}</span>
            <Segmented value={side} onChange={setSide} label={sideLabel} options={sides} />
          </div>
          {kind === "darts" && <DartStartChoice value={dartStart} onChange={setDartStart} />}
          {kind === "go" && <GoSizeChoice value={goSize} onChange={setGoSize} />}
        </div>
      )}
      <div className="flex items-center gap-3">
        <IconTile icon={Icon} tone="cyan" className="size-10" />
        <div className="min-w-0 flex-1">
          <p key={kind} data-picked className="animate-result-in truncate text-[15px] font-semibold text-foreground motion-reduce:animate-none">
            {w.kind[kind]}
          </p>
          <Button
            variant="ghost"
            size="sm"
            data-action="picker-options"
            aria-expanded={more}
            aria-controls="picker-options"
            aria-label={more ? w.optionsHide : w.optionsShow}
            onClick={() => setMore((v) => !v)}
            className="-mx-1.5 h-auto max-w-[calc(100%+0.75rem)] justify-start gap-1 px-1.5 py-0.5 text-left text-xs font-normal max-md:h-auto max-md:px-1.5 max-md:text-xs"
          >
            <span className="min-w-0 truncate">{more ? w.options : summary}</span>
            <ChevronUp className={cn("size-3.5 shrink-0 transition-transform duration-200 motion-reduce:transition-none", !more && "rotate-180")} aria-hidden="true" />
          </Button>
        </div>
        <Button size="lg" className="shrink-0 px-5" onClick={start} disabled={busy} data-action="start-game" aria-label={`${w.start} · ${w.kind[kind]}`}>
          <Play aria-hidden="true" />
          {w.startNow}
        </Button>
      </div>
    </footer>
  );
}

function Offer() {
  const w = useWords();
  const name = useName();
  const store = useGameStore();
  const offer = useGame((s) => s.pane.offer);
  const busy = useGame((s) => s.busy);
  const conversation = usePanel((c) => c.state.selected);
  const lang = usePanel((c) => c.ui.lang);
  if (!offer) return null;
  const Icon = KIND_ICON[offer.kind];
  return (
    <div data-offer className="mb-4 animate-result-in bg-gradient-to-br from-brand-violet/[0.18] to-brand-cyan/[0.08] p-4 ring-1 ring-brand-violet/35 motion-reduce:animate-none">
      <div className="flex items-start gap-3">
        <IconTile icon={Icon} tone="cyan" className="size-9" />
        <p className="self-center text-sm leading-relaxed text-foreground">{fillIn(w.offer, { name, game: w.kind[offer.kind].toLocaleLowerCase(lang === "tr" ? "tr-TR" : "en-GB") })}
          {offer.options.size !== undefined && <span data-offer-size className="ml-1.5 text-muted-foreground">({fillIn(w.sizeLabel, { n: offer.options.size })})</span>}</p>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={() => void store.answer(false, conversation)} disabled={busy} data-action="decline">
          {w.decline}
        </Button>
        <Button size="sm" onClick={() => void store.answer(true, conversation)} disabled={busy} data-action="accept">
          {w.accept}
        </Button>
      </div>
    </div>
  );
}

function Inset({ layer }: { layer: HTMLElement | null }) {
  useEffect(() => {
    if (!layer) return;
    const doc = layer.ownerDocument;
    const tell = () => {
      const canvas = doc.getElementById("world");
      const right = canvas ? canvas.getBoundingClientRect().right - layer.getBoundingClientRect().left : layer.getBoundingClientRect().width;
      announceInset(doc, right);
    };
    tell();
    const seen = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(tell);
    seen?.observe(layer);
    doc.defaultView?.addEventListener("resize", tell);
    return () => {
      seen?.disconnect();
      doc.defaultView?.removeEventListener("resize", tell);
      announceInset(doc, 0);
    };
  }, [layer]);
  return null;
}

function Scroller({ children, label, moreLabel, top, fill = false }: { children: ReactNode; label: string; moreLabel: string; top: string; fill?: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState({ top: false, bottom: false });
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
  }, [top]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const top = el.scrollTop > 2;
      const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
      setEdges((e) => (e.top === top && e.bottom === bottom ? e : { top, bottom }));
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const seen = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    seen?.observe(el);
    if (el.firstElementChild) seen?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", measure);
      seen?.disconnect();
    };
  }, []);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1">
        <div ref={ref} data-game-scroll data-label={label} className="h-full overflow-y-auto px-4 py-4 outline-none scrollbar-thin">
          <div className={cn(fill && "flex min-h-full flex-col")}>{children}</div>
        </div>
        <div aria-hidden="true" data-fade="top" className={cn("pointer-events-none absolute inset-x-0 top-0 h-4 bg-gradient-to-b from-popover to-transparent transition-opacity duration-200", edges.top ? "opacity-100" : "opacity-0")} />
        <div aria-hidden="true" data-fade="bottom" className={cn("pointer-events-none absolute inset-x-0 bottom-0 h-4 bg-gradient-to-t from-popover to-transparent transition-opacity duration-200", edges.bottom ? "opacity-100" : "opacity-0")} />
      </div>
      {edges.bottom && (
        <MoreBelow onClick={() => ref.current?.scrollBy?.({ top: ref.current.clientHeight * 0.8, behavior: "smooth" })}>{moreLabel}</MoreBelow>
      )}
    </div>
  );
}

function historyKeys(e: KeyboardEvent<HTMLElement>, store: ReturnType<typeof useGameStore>, enabled: boolean) {
  if (!enabled || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  const t = e.target as HTMLElement;
  if (t.closest("input, textarea, select, [role=dialog], [contenteditable=true], [role=slider]")) return;
  const moves: Record<string, () => void> = {
    ArrowLeft: () => store.step(-1),
    ArrowRight: () => store.step(1),
    Home: () => store.see(0),
    ArrowUp: () => store.see(0),
    End: () => store.see(null),
    ArrowDown: () => store.see(null),
  };
  const go = moves[e.key];
  if (!go) return;
  e.preventDefault();
  go();
}

export function GamePane() {
  const c = useController();
  const w = useWords();
  const nw = useNeverWords();
  const name = useName();
  const store = useGameStore();
  const open = useGame((s) => s.open);
  const game = useGame((s) => s.pane.game);
  const screen = useGame((s) => s.screen);
  const reviewing = useGame((s) => s.review !== null);
  const busy = useGame((s) => s.busy);
  const error = useGame((s) => s.error);
  const lang = usePanel((p) => p.ui.lang);
  const phase = usePanel((p) => p.state.phase);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [asking, setAsking] = useState<"resign" | "draw" | null>(null);
  if (!open || phase !== "open") return null;
  const live = isLive(game);
  const ready = game?.status === "ready";
  const showing = !!game && (live || (game.status === "over" && screen === "game"));
  const Icon = game && showing ? KIND_ICON[game.kind] : Dices;
  const title = game && showing ? w.kind[game.kind] : w.open;
  const needPause = game?.pause?.by === "need";
  const board = showing && game && hasHistory(game) && !ready;
  const never = showing && game?.never ? game : null;
  const copy: ConfirmCopy | null =
    asking === "resign" && game?.never
      ? { title: nw.end, body: fillIn(nw.endConfirm, { name }), action: nw.endYes, cancel: nw.keepPlaying }
      : asking === "resign"
      ? { title: w.resign, body: fillIn(w.resignConfirm, { name }), action: w.resignYes, cancel: w.keepPlaying, tone: "destructive" }
      : asking === "draw"
        ? { title: w.offerDraw, body: fillIn(w.drawConfirm, { name }), action: w.drawYes, cancel: w.keepPlaying }
        : null;
  return createPortal(
    <>
      <Inset layer={layer} />
      <aside
        ref={setLayer}
        data-game-pane
        data-game-kind={game && showing ? game.kind : undefined}
        aria-label={title}
        onKeyDown={(e) => historyKeys(e, store, !!board)}
        className="fixed top-4 right-[calc(var(--panel-w)+12px)] bottom-4 z-30 flex w-[min(500px,calc(100%-var(--panel-w)-200px))] min-w-[300px] animate-panel-in flex-col overflow-hidden rounded-2xl border border-border bg-popover/95 shadow-2xl backdrop-blur-xl motion-reduce:animate-none"
      >
        <header className="flex shrink-0 items-center gap-2 border-b border-border/60 px-4 py-3">
          {ready ? (
            <Button variant="ghost" size="icon-sm" aria-label={w.backToGames} title={w.backToGames} onClick={() => void store.discard()} disabled={busy} data-action="back-to-games">
              <ArrowLeft aria-hidden="true" />
            </Button>
          ) : game && showing && !live ? (
            <Button variant="ghost" size="icon-sm" aria-label={w.back} title={w.back} onClick={() => store.show("picker")} data-action="back">
              <ArrowLeft aria-hidden="true" />
            </Button>
          ) : (
            <IconTile icon={Icon} className="size-9" />
          )}
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold text-foreground">{title}</h2>
            {game && showing && <p className="truncate text-xs text-muted-foreground">{live ? `${w.you} · ${name}` : game.never ? nw.seen : w.finalPosition}</p>}
          </div>
          {game && live && !ready && !game.outcome && (
            <>
              {game.can_offer_draw && (
                <Button variant="ghost" size="icon-sm" aria-label={w.offerDraw} title={w.offerDraw} onClick={() => setAsking("draw")} disabled={busy} data-action="offer-draw">
                  <Handshake aria-hidden="true" />
                </Button>
              )}
              {game.status === "paused" ? (
                !needPause && (
                  <Button variant="ghost" size="icon-sm" aria-label={w.resume} title={w.resume} onClick={() => void store.act("resume")} disabled={busy} data-action="resume">
                    <Play aria-hidden="true" />
                  </Button>
                )
              ) : (
                <Button variant="ghost" size="icon-sm" aria-label={w.pause} title={w.pause} onClick={() => void store.act("pause")} disabled={busy} data-action="pause">
                  <Pause aria-hidden="true" />
                </Button>
              )}
              <Button variant="ghost" size="icon-sm" aria-label={game.never ? nw.end : w.resign} title={game.never ? nw.end : w.resign} onClick={() => setAsking("resign")} disabled={busy} data-action="resign">
                <Flag aria-hidden="true" />
              </Button>
            </>
          )}
          <Button variant="ghost" size="icon-sm" aria-label={w.close} title={w.close} onClick={() => store.setOpen(false)} data-action="close-game">
            <X aria-hidden="true" />
          </Button>
        </header>
        {never?.never && !never.outcome && <NeverScores game={never} view={never.never} />}
        {showing && game?.pong && !game.outcome && <PongScores game={game} view={game.pong} />}
        <Scroller label={title} fill={!!never} moreLabel={w.moreBelow} top={`${screen}-${game?.game_id ?? 0}-${game?.status ?? ""}-${game?.draw?.by ?? ""}-${reviewing ? "review" : "live"}`}>
          <Offer />
          {game && showing && game.never ? (
            <div data-game={game.kind} data-status={game.status} className="flex flex-1 flex-col">
              <Result game={game} />
              <div className={cn((game.status === "paused" || game.stalled) && "mb-3")}>
                <StatusLine game={game} />
              </div>
              <NeverBoard game={game} view={game.never} onEnd={() => setAsking("resign")} />
            </div>
          ) : game && showing && game.pong ? (
            <div data-game={game.kind} data-status={game.status}>
              <Result game={game} />
              <div className="relative">
                <SkillPane game={game} w={w} name={name} />
              </div>
              <div className="mt-2 space-y-2">
                <StatusLine game={game} />
                <Score game={game} />
              </div>
            </div>
          ) : game && showing ? (
            <div data-game={game.kind} data-status={game.status}>
              <Result game={game} />
              <DrawOffer game={game} />
              <Score game={game} />
              <div className="mt-3">
                <Seat who="engram" game={game} top />
                <div className="relative">
                  <ReviewBanner />
                  {game.chess && <ChessBoardView game={game} view={game.chess} />}
                  {game.dama && <DamaBoardView game={game} view={game.dama} />}
                  {game.tavla && <TavlaBoardView game={game} view={game.tavla} />}
                  {game.go && <GoBoardView game={game} view={game.go} />}
                  {isSkill(game.kind) && <SkillPane game={game} w={w} name={name} />}
                </div>
                <Seat who="owner" game={game} top={false} />
                {game.go && <GoControls game={game} view={game.go} />}
              </div>
              <div className="mt-2 space-y-1">
                <StatusLine game={game} />
                <MoveLine game={game} />
                {game.level && (
                  <p data-level-line className="px-3 text-xs text-muted-foreground">
                    {fillIn(w.levelLine, { name, level: w.level[game.level] })}
                    {game.level_from === "earlier" ? w.levelEarlier : ""}
                  </p>
                )}
              </div>
              <MoveList game={game} />
            </div>
          ) : (
            <>
              <Picker again={!!game} />
              {game && game.status === "over" && <LastGame game={game} />}
            </>
          )}
          {error && <p role="alert" className="mt-3 text-sm text-destructive">{lang === "tr" ? error.tr : error.en}</p>}
        </Scroller>
        {board && game && !game.never && (
          <footer data-game-footer className="shrink-0 border-t border-border/60 px-3 py-2">
            <HistoryNav game={game} />
          </footer>
        )}
        {never?.never && <NeverComposer game={never} view={never.never} />}
        {!showing && <PickerBar />}
      </aside>
      <ConfirmAction
        open={asking !== null}
        copy={copy}
        run={() => store.act(asking === "draw" ? "draw" : "resign")}
        failure={() => w.failed}
        onClose={() => setAsking(null)}
      />
    </>,
    c.doc.body,
  );
}
