import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, BowArrow, CircleDot, Crown, Dices, Disc3, Flag, Pause, Play, RotateCcw, Sparkles, Swords, Target, X } from "lucide-react";

import type { ChessView, DamaView, GameKind, GameView, TavlaView } from "../../protocol";
import { Button } from "../../ui/button";
import { ConfirmAction } from "../../ui/confirm-action";
import { ChessPiece, DamaPiece, type ChessKind, type PieceShade } from "../../ui/game-pieces";
import { SquareBoard, squareName, type Mark } from "../../ui/game-board";
import { BAR, Die, OFF, TavlaBoard, type PointMark } from "../../ui/tavla-board";
import { IconTile } from "../../ui/icon-tile";
import { announceInset } from "../../ui/scene-inset";
import { Segmented } from "../../ui/segmented";
import { cn } from "../../ui/utils";
import { useController, usePanel } from "../hooks";
import { agentOf } from "../engram";
import { useGame, useGameStore } from "./store";
import { SkillPane } from "./skill";
import { DART_STARTS, DartStartChoice } from "./aim/darts-setup";
import { useShown } from "./aim/shown";
import { GAME_WORDS, fillIn, type GameWords } from "./words";

const KIND_ICON: Record<GameKind, typeof Crown> = { chess: Crown, dama: Swords, tavla: Dices, darts: Target, pool: CircleDot, bowling: Disc3, archery: BowArrow };
const BOARD_KINDS = ["chess", "dama", "tavla"] as const;
const SKILL_KINDS = ["darts", "pool", "bowling", "archery"] as const;

function isSkill(kind: GameKind): boolean {
  return (SKILL_KINDS as readonly string[]).includes(kind);
}

function useWords(): GameWords {
  const lang = usePanel((c) => c.ui.lang);
  return GAME_WORDS[lang] ?? GAME_WORDS.en;
}

function useName(): string {
  return usePanel(agentOf);
}

function shadeOf(color: "white" | "black"): PieceShade {
  return color === "white" ? "light" : "dark";
}

function ChessBoardView({ game, view }: { game: GameView; view: ChessView }) {
  const store = useGameStore();
  const w = useWords();
  const busy = useGame((s) => s.busy);
  const [pick, setPick] = useState<number | null>(null);
  const [promo, setPromo] = useState<{ from: number; to: number } | null>(null);
  const ownerTurn = game.turn === "owner";
  const own = game.owner_color === "white" ? "w" : "b";
  useEffect(() => {
    setPick(null);
    setPromo(null);
  }, [view.moves.length, game.game_id]);
  const targets = useMemo(() => view.legal.filter((m) => m.from === pick), [view.legal, pick]);
  const marks = useMemo(() => {
    const m = new Map<number, Set<Mark>>();
    const add = (sq: number, mark: Mark) => m.set(sq, new Set([...(m.get(sq) ?? []), mark]));
    for (const sq of view.last ?? []) add(sq, "last");
    if (view.check !== null) add(view.check, "check");
    if (pick !== null) add(pick, "pick");
    for (const t of targets) add(t.to, view.cells[t.to] ? "capture" : "target");
    return m;
  }, [view, pick, targets]);
  const cells = view.cells.map((c) => (c ? <ChessPiece kind={c[1] as ChessKind} shade={c[0] === "w" ? "light" : "dark"} /> : null));
  const choose = (sq: number) => {
    if (!ownerTurn || busy) return;
    const hit = targets.filter((t) => t.to === sq);
    if (pick !== null && hit.length > 0) {
      if (hit.some((t) => t.promo)) {
        setPromo({ from: pick, to: sq });
        return;
      }
      void store.chess(pick, sq, null);
      setPick(null);
      return;
    }
    const mine = view.cells[sq]?.startsWith(own) && view.legal.some((m) => m.from === sq);
    setPick(mine && pick !== sq ? sq : null);
  };
  const label = (sq: number) => {
    const c = view.cells[sq];
    const name = fillIn(w.square, { sq: squareName(sq) });
    return c ? `${name}, ${c[0] === "w" ? w.white : w.black} ${w.piece[c[1]] ?? c[1]}` : name;
  };
  const last = view.last;
  return (
    <div className="relative">
      <SquareBoard cells={cells} flipped={game.owner_color === "black"} marks={marks} slide={last ? { from: last[0], to: last[1], key: String(view.moves.length) } : null} onSquare={ownerTurn ? choose : undefined} label={w.board} squareLabel={label} disabled={!ownerTurn || busy} />
      {promo && (
        <div data-promote className="absolute inset-0 z-10 grid place-items-center rounded-xl bg-background/70 backdrop-blur-sm">
          <div className="rounded-2xl border border-border bg-popover p-4 shadow-2xl">
            <p className="mb-3 text-center text-sm font-medium text-foreground">{w.promote}</p>
            <div className="flex gap-2">
              {(["q", "r", "b", "n"] as const).map((p) => (
                <Button
                  key={p}
                  variant="secondary"
                  className="size-14 p-1.5"
                  aria-label={w.piece[p]}
                  onClick={() => {
                    void store.chess(promo.from, promo.to, p);
                    setPromo(null);
                    setPick(null);
                  }}
                >
                  <ChessPiece kind={p} shade={shadeOf(game.owner_color)} />
                </Button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DamaBoardView({ game, view }: { game: GameView; view: DamaView }) {
  const store = useGameStore();
  const w = useWords();
  const busy = useGame((s) => s.busy);
  const [pick, setPick] = useState<number | null>(null);
  const ownerTurn = game.turn === "owner";
  const own = game.owner_color === "white" ? "w" : "b";
  useEffect(() => setPick(null), [view.moves.length, game.game_id]);
  const routes = useMemo(() => view.legal.filter((m) => m.path[0] === pick), [view.legal, pick]);
  const marks = useMemo(() => {
    const m = new Map<number, Set<Mark>>();
    const add = (sq: number, mark: Mark) => m.set(sq, new Set([...(m.get(sq) ?? []), mark]));
    for (const sq of view.last) add(sq, "last");
    if (pick !== null) add(pick, "pick");
    for (const r of routes) {
      for (const sq of r.path.slice(1, -1)) add(sq, "path");
      add(r.path[r.path.length - 1], "target");
      for (const t of r.taken) add(t, "capture");
    }
    return m;
  }, [view, pick, routes]);
  const cells = view.cells.map((c) => (c ? <DamaPiece shade={c.toLowerCase() === "w" ? "light" : "dark"} king={c === c.toUpperCase()} /> : null));
  const choose = (sq: number) => {
    if (!ownerTurn || busy) return;
    const route = routes.find((r) => r.path[r.path.length - 1] === sq);
    if (pick !== null && route) {
      void store.dama(route.path);
      setPick(null);
      return;
    }
    const mine = view.cells[sq]?.toLowerCase() === own && view.legal.some((m) => m.path[0] === sq);
    setPick(mine && pick !== sq ? sq : null);
  };
  const label = (sq: number) => {
    const c = view.cells[sq];
    const name = fillIn(w.square, { sq: squareName(sq) });
    return c ? `${name}, ${c.toLowerCase() === "w" ? w.white : w.black}` : name;
  };
  const last = view.last.length > 1 ? { from: view.last[0], to: view.last[view.last.length - 1], key: String(view.moves.length) } : null;
  return <SquareBoard cells={cells} flipped={game.owner_color === "black"} marks={marks} slide={last} onSquare={ownerTurn ? choose : undefined} label={w.board} squareLabel={label} disabled={!ownerTurn || busy} />;
}

function flip(p: number): number {
  return p === BAR || p === OFF ? p : 25 - p;
}

function TavlaBoardView({ game, view }: { game: GameView; view: TavlaView }) {
  const store = useGameStore();
  const w = useWords();
  const name = useName();
  const busy = useGame((s) => s.busy);
  const [pick, setPick] = useState<number | null>(null);
  const ownerTurn = game.turn === "owner";
  const over = game.status === "over";
  useEffect(() => setPick(null), [view.pending.length, view.dice?.join(), game.game_id]);
  const marks = useMemo(() => {
    const m = new Map<number, Set<PointMark>>();
    const add = (p: number, mark: PointMark) => m.set(p, new Set([...(m.get(p) ?? []), mark]));
    if (view.last && view.last.by === "engram") for (const h of view.last.hops) {
      add(flip(h.from), "last");
      add(flip(h.to), "last");
    }
    for (const h of view.pending) add(h.to, "last");
    for (const h of view.hops) add(h.from, "from");
    if (pick !== null) {
      add(pick, "pick");
      for (const h of view.hops.filter((x) => x.from === pick)) add(h.to, "target");
    }
    return m;
  }, [view, pick]);
  const choose = (p: number) => {
    if (!ownerTurn || busy) return;
    if (pick !== null && view.hops.some((h) => h.from === pick && h.to === p)) {
      void store.hop(pick, p);
      setPick(null);
      return;
    }
    setPick(view.hops.some((h) => h.from === p) && pick !== p ? p : null);
  };
  const shade = shadeOf(game.owner_color);
  const left = [...view.left];
  const shown = view.dice && !over ? (view.dice[0] === view.dice[1] ? [view.dice[0], view.dice[0], view.dice[0], view.dice[0]] : view.dice) : [];
  const used = shown.map((d) => {
    const i = left.indexOf(d);
    if (i < 0) return true;
    left.splice(i, 1);
    return false;
  });
  return (
    <div className="space-y-3">
      <TavlaBoard
        owner={view.owner}
        engram={view.engram}
        ownerShade={shade}
        marks={marks}
        onPoint={ownerTurn ? choose : undefined}
        pointLabel={(n, mine, theirs) => `${fillIn(w.point, { n })}${mine ? `, ${w.you}: ${fillIn(w.checkers, { n: mine })}` : ""}${theirs ? `, ${name}: ${fillIn(w.checkers, { n: theirs })}` : ""}`}
        barLabel={w.bar}
        offLabel={w.off}
        label={w.board}
      />
      <div className="flex min-h-12 items-center gap-3">
        <div data-dice className="flex items-center gap-2" aria-label={w.dice}>
          {shown.map((d, i) => (
            <Die key={`${view.dice?.join("-")}-${game.created_at}-${i}-${view.last?.dice.join("") ?? ""}`} value={d} used={used[i]} rolling className={shown.length > 2 ? "size-8" : undefined} />
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {view.pending.length > 0 && ownerTurn && (
            <Button variant="ghost" size="sm" onClick={() => void store.act("undo")} disabled={busy}>
              <RotateCcw aria-hidden="true" />
              {w.undo}
            </Button>
          )}
          {view.can_roll && (
            <Button size="sm" onClick={() => void store.act("roll")} disabled={busy} data-action="roll">
              <Dices aria-hidden="true" />
              {w.roll}
            </Button>
          )}
        </div>
      </div>
      {view.opening && view.last === null && !over && <p className="text-xs text-muted-foreground">{w.opening}</p>}
    </div>
  );
}

function Seat({ who, game, top }: { who: "owner" | "engram"; game: GameView; top: boolean }) {
  const w = useWords();
  const name = useName();
  const color = who === "owner" ? game.owner_color : game.owner_color === "white" ? "black" : "white";
  const turn = game.turn === who;
  const shade = shadeOf(color);
  const shownScore = useShown(game.kind, who === "owner" ? 0 : 1, -1);
  let extra: ReactNode = null;
  if (game.chess) {
    const taken = who === "owner" ? game.chess.taken_by_owner : game.chess.taken_by_engram;
    extra = (
      <span className="flex h-5 items-center" aria-label={w.taken}>
        {taken.map((p, i) => (
          <span key={i} className="-ml-1.5 size-5 first:ml-0">
            <ChessPiece kind={p as ChessKind} shade={shade === "light" ? "dark" : "light"} />
          </span>
        ))}
      </span>
    );
  } else if (game.dama) {
    const [men, kings] = who === "owner" ? game.dama.owner : game.dama.engram;
    extra = <span className="text-xs text-muted-foreground tabular-nums">{fillIn(w.men, { n: men })}{kings > 0 ? ` · ${fillIn(w.kings, { n: kings })}` : ""}</span>;
  } else if (game.tavla) {
    const i = who === "owner" ? 0 : 1;
    extra = <span className="text-xs text-muted-foreground tabular-nums">{w.pips} {game.tavla.pips[i]} · {w.off} {game.tavla.off[i]}</span>;
  } else {
    const i = who === "owner" ? 0 : 1;
    const big = (label: string, n: number) => (
      <span className="flex items-baseline gap-1.5 text-xs text-muted-foreground">
        {label} <span data-seat-score className="text-base font-semibold text-foreground tabular-nums">{n}</span>
      </span>
    );
    if (game.darts) extra = big(w.left, shownScore >= 0 ? shownScore : game.darts.left[i]);
    else if (game.archery) extra = big(w.total, shownScore >= 0 ? shownScore : game.archery.totals[i]);
    else if (game.bowling) extra = big(w.total, (who === "owner" ? game.bowling.owner : game.bowling.engram).total);
    else if (game.pool) {
      const g = game.pool.groups[i];
      extra = <span className="text-xs text-muted-foreground">{g === "solids" ? w.solids : g === "stripes" ? w.stripes : ""}</span>;
    }
  }
  return (
    <div data-seat={who} className={cn("flex items-center gap-3 rounded-xl px-3 py-2 transition-colors duration-300", turn ? "bg-brand-violet/[0.1] ring-1 ring-brand-violet/30" : "bg-transparent", top ? "mb-2" : "mt-2")}>
      {isSkill(game.kind) ? (
        <span className={cn("size-3 shrink-0 rounded-full", who === "owner" ? "bg-dart-flight" : "bg-dart-flight-them")} />
      ) : (
        <span className={cn("size-3 shrink-0 rounded-full ring-1", shade === "light" ? "bg-piece-light ring-piece-light-edge" : "bg-piece-dark ring-piece-dark-edge")} />
      )}
      <span className="min-w-0 truncate text-sm font-medium text-foreground">{who === "owner" ? w.you : name}</span>
      {turn && game.thinking && who === "engram" && <span aria-hidden="true" className="flex gap-0.5">{[0, 1, 2].map((d) => <span key={d} className="size-1 animate-think rounded-full bg-brand-violet motion-reduce:animate-none" style={{ animationDelay: `${d * 0.18}s` }} />)}</span>}
      <span className="ml-auto flex min-w-0 items-center">{extra}</span>
    </div>
  );
}

function StatusLine({ game }: { game: GameView }) {
  const w = useWords();
  const name = useName();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  let text = "";
  let tone: "calm" | "turn" | "wait" | "over" = "calm";
  if (game.outcome) {
    const o = game.outcome;
    text = o.winner === "owner" ? w.wonYou : o.winner === "engram" ? fillIn(w.wonThem, { name }) : w.drawn;
    const end = w.end[o.end] ?? o.end;
    text = `${text} · ${end}${game.kind === "tavla" && o.winner ? ` · ${o.points} ${w.points}` : ""}`;
    tone = "over";
  } else if (game.status === "ready") {
    text = game.turn === "engram" ? fillIn(isSkill(game.kind) ? w.readyThemShot : w.readyThem, { name }) : isSkill(game.kind) ? w.readyYouShot : w.readyYou;
    tone = game.turn === "engram" ? "calm" : "turn";
  } else if (game.status === "paused" && game.pause) {
    const p = game.pause;
    text = p.by === "owner" ? w.pausedOwner : p.by === "engram" ? fillIn(w.pausedEngram, { name }) : fillIn(w.pausedNeed, { name, need: w.need[p.need ?? ""] ?? "" });
    tone = "wait";
  } else if (game.turn === "owner") {
    const check = game.chess?.check !== null && game.chess?.check !== undefined;
    const yours = isSkill(game.kind) ? w.yourShot : w.yourTurn;
    text = check ? `${yours} · ${w.check}` : yours;
    tone = "turn";
  } else if (game.stalled) {
    text = fillIn(w.stalled, { name });
    tone = "wait";
  } else {
    text = game.thinking ? fillIn(w.thinking, { name }) : fillIn(w.theirTurn, { name });
  }
  return (
    <div data-game-status={tone} role="status" aria-live="polite" className={cn("flex min-h-10 items-center gap-2 rounded-xl px-3 py-2 text-sm", tone === "turn" && "bg-board-mark/[0.08] text-foreground ring-1 ring-board-mark/25", tone === "wait" && "bg-warning-soft text-foreground ring-1 ring-warning/25", tone === "over" && "bg-brand-violet/[0.12] font-medium text-foreground ring-1 ring-brand-violet/30", tone === "calm" && "text-muted-foreground")}>
      {tone === "over" && <Sparkles className="size-4 shrink-0 text-brand-lavender" aria-hidden="true" />}
      <span className="min-w-0 flex-1">{text}</span>
      {game.stalled && game.status === "playing" && !game.outcome && (
        <Button size="sm" variant="tinted" onClick={() => void store.act("ask")} disabled={busy}>
          {w.askAgain}
        </Button>
      )}
    </div>
  );
}

function Moves({ game }: { game: GameView }) {
  const w = useWords();
  const list = game.chess?.moves ?? game.dama?.moves ?? [];
  if (game.tavla || isSkill(game.kind)) return null;
  const rows: string[][] = [];
  for (let i = 0; i < list.length; i += 2) rows.push(list.slice(i, i + 2));
  return (
    <section aria-label={w.moves} className="mt-3">
      <h3 className="mb-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{w.moves}</h3>
      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">{w.noMoves}</p>
      ) : (
        <ol data-moves className="flex max-h-24 flex-wrap gap-x-3 gap-y-1 overflow-y-auto font-mono text-xs text-foreground/85">
          {rows.map((r, i) => (
            <li key={i} className={cn("flex gap-1.5", i === rows.length - 1 && "text-foreground")}>
              <span className="text-muted-foreground tabular-nums">{i + 1}.</span>
              {r.map((m, j) => <span key={j}>{m}</span>)}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Score({ game }: { game: GameView }) {
  const w = useWords();
  const name = useName();
  const s = game.score;
  const series = game.kind === "tavla" ? w.seriesPoints : w.seriesGames;
  return (
    <div data-score className="flex items-center justify-center gap-3 rounded-xl bg-background/40 px-3 py-2 ring-1 ring-border/70" aria-label={`${w.score}: ${series}`}>
      <span data-score-label className="mr-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{series}</span>
      <span className="text-xs text-muted-foreground">{w.you}</span>
      <span className="text-lg font-semibold tabular-nums text-foreground">{s.owner}</span>
      <span className="text-muted-foreground">–</span>
      <span className="text-lg font-semibold tabular-nums text-foreground">{s.engram}</span>
      <span className="max-w-[40%] truncate text-xs text-muted-foreground">{name}</span>
      {s.draws > 0 && <span className="ml-1 rounded-md bg-accent px-1.5 py-0.5 text-[11px] text-muted-foreground">{w.draws} {s.draws}</span>}
    </div>
  );
}

function Picker({ again }: { again: boolean }) {
  const w = useWords();
  const name = useName();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const picking = useGame((s) => s.picking);
  const conversation = usePanel((c) => c.state.selected);
  const [side, setSide] = useState<"white" | "black" | "auto">("auto");
  const [dartStart, setDartStart] = useState<number>(DART_STARTS[0]);
  const kind = picking ?? "chess";
  const skill = isSkill(kind);
  const card = (k: GameKind) => {
    const Icon = KIND_ICON[k];
    const on = kind === k;
    return (
      <Button key={k} variant={on ? "tinted" : "secondary"} role="radio" aria-checked={on} data-kind={k} onClick={() => store.pick(k)} className="h-auto flex-col items-start justify-start gap-1.5 self-stretch whitespace-normal rounded-xl p-3 text-left">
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
          <h4 className="mb-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{w.boardGames}</h4>
          <div className="grid grid-cols-3 gap-2">{BOARD_KINDS.map(card)}</div>
        </div>
        <div>
          <h4 className="mb-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{w.skillGames}</h4>
          <div className="grid grid-cols-2 gap-2">{SKILL_KINDS.map(card)}</div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs text-muted-foreground">{skill ? w.first : w.side}</span>
        <Segmented
          value={side}
          onChange={setSide}
          label={skill ? w.first : w.side}
          options={skill ? [{ value: "white", label: w.you }, { value: "black", label: name }, { value: "auto", label: w.alternate }] : [{ value: "white", label: w.white }, { value: "black", label: w.black }, { value: "auto", label: w.alternate }]}
        />
      </div>
      {kind === "darts" && <DartStartChoice value={dartStart} onChange={setDartStart} />}
      <Button className="w-full" onClick={() => void store.start(kind, side === "auto" ? null : side, conversation, kind === "darts" ? { start: dartStart } : undefined)} disabled={busy} data-action="start-game">
        <Play aria-hidden="true" />
        {w.start}
      </Button>
    </section>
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
    <div data-offer className="mb-4 animate-result-in rounded-2xl bg-gradient-to-br from-brand-violet/[0.18] to-brand-cyan/[0.08] p-4 ring-1 ring-brand-violet/35 motion-reduce:animate-none">
      <div className="flex items-start gap-3">
        <IconTile icon={Icon} tone="cyan" className="size-9" />
        <p className="self-center text-sm leading-relaxed text-foreground">{fillIn(w.offer, { name, game: w.kind[offer.kind].toLocaleLowerCase(lang === "tr" ? "tr-TR" : "en-GB") })}</p>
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

export function GamePane() {
  const c = useController();
  const w = useWords();
  const name = useName();
  const store = useGameStore();
  const open = useGame((s) => s.open);
  const game = useGame((s) => s.pane.game);
  const busy = useGame((s) => s.busy);
  const error = useGame((s) => s.error);
  const lang = usePanel((p) => p.ui.lang);
  const phase = usePanel((p) => p.state.phase);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [resigning, setResigning] = useState(false);
  if (!open || phase !== "open") return null;
  const ready = game?.status === "ready";
  const live = game !== null && (game.status === "playing" || game.status === "paused" || ready);
  const Icon = game ? KIND_ICON[game.kind] : Dices;
  const title = game && live ? w.kind[game.kind] : w.open;
  const needPause = game?.pause?.by === "need";
  return createPortal(
    <>
      <Inset layer={layer} />
      <aside ref={setLayer} data-game-pane aria-label={title} className="fixed top-4 right-[calc(var(--panel-w)+12px)] bottom-4 z-30 flex w-[min(500px,calc(100%-var(--panel-w)-200px))] min-w-[300px] animate-panel-in flex-col overflow-hidden rounded-2xl border border-border bg-popover/95 shadow-2xl backdrop-blur-xl motion-reduce:animate-none">
        <header className="flex shrink-0 items-center gap-3 border-b border-border/60 px-4 py-3">
          {ready ? (
            <Button variant="ghost" size="icon-sm" aria-label={w.backToGames} title={w.backToGames} onClick={() => void store.discard()} disabled={busy} data-action="back-to-games">
              <ArrowLeft aria-hidden="true" />
            </Button>
          ) : (
            <IconTile icon={Icon} className="size-9 rounded-xl" />
          )}
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold text-foreground">{title}</h2>
            {game && live && <p className="truncate text-xs text-muted-foreground">{w.you} · {name}</p>}
          </div>
          {game && live && !ready && !game.outcome && (
            <>
              {game.status === "paused" ? (
                !needPause && (
                  <Button variant="ghost" size="icon-sm" aria-label={w.resume} onClick={() => void store.act("resume")} disabled={busy} data-action="resume">
                    <Play aria-hidden="true" />
                  </Button>
                )
              ) : (
                <Button variant="ghost" size="icon-sm" aria-label={w.pause} onClick={() => void store.act("pause")} disabled={busy} data-action="pause">
                  <Pause aria-hidden="true" />
                </Button>
              )}
              <Button variant="ghost" size="icon-sm" aria-label={w.resign} onClick={() => setResigning(true)} disabled={busy} data-action="resign">
                <Flag aria-hidden="true" />
              </Button>
            </>
          )}
          <Button variant="ghost" size="icon-sm" aria-label={w.close} onClick={() => store.setOpen(false)} data-action="close-game">
            <X aria-hidden="true" />
          </Button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <Offer />
          {game && (live || game.status === "over") && (
            <div data-game={game.kind} data-status={game.status}>
              <Score game={game} />
              <div className="mt-3">
                <Seat who="engram" game={game} top />
                {game.chess && <ChessBoardView game={game} view={game.chess} />}
                {game.dama && <DamaBoardView game={game} view={game.dama} />}
                {game.tavla && <TavlaBoardView game={game} view={game.tavla} />}
                {isSkill(game.kind) && <SkillPane game={game} w={w} name={name} />}
                <Seat who="owner" game={game} top={false} />
              </div>
              <div className="mt-2">
                <StatusLine game={game} />
              </div>
              <Moves game={game} />
            </div>
          )}
          {error && <p role="alert" className="mt-3 text-sm text-destructive">{lang === "tr" ? error.tr : error.en}</p>}
          {(!game || !live) && <div className={cn(game ? "mt-6 border-t border-border/60 pt-5" : "")}><Picker again={!!game} /></div>}
        </div>
      </aside>
      <ConfirmAction
        open={resigning}
        copy={{ title: w.resign, body: fillIn(w.resignConfirm, { name }), action: w.resignYes, cancel: w.keepPlaying, tone: "destructive" }}
        run={() => store.act("resign")}
        failure={() => w.failed}
        onClose={() => setResigning(false)}
      />
    </>,
    c.doc.body,
  );
}
