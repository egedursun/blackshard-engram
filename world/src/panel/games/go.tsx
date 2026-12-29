import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Hand, Play } from "lucide-react";

import type { GameView, GoView } from "../../protocol";
import { BOARD } from "../../ui/board-rules";
import { Button } from "../../ui/button";
import { Segmented } from "../../ui/segmented";
import { GoBoard, pointName, type GoMark, type GoMotion } from "../../ui/go-board";
import { cn } from "../../ui/utils";
import { addMark, useFresh, useLang, useName, useWords } from "./common";
import { useGame, useGameStore } from "./store";
import { fillIn, type GameLang } from "./words";

export function stoneOf(game: GameView, by: "owner" | "engram"): "b" | "w" {
  const owner = game.owner_color === "white" ? "w" : "b";
  if (by === "owner") return owner;
  return owner === "w" ? "b" : "w";
}

export function goCells(game: GameView, view: GoView, ply: number | null): string[] {
  if (ply === null) return view.cells;
  const cells: string[] = Array(view.size * view.size).fill("");
  for (const f of view.history.slice(0, ply)) {
    if (f.at !== null) cells[f.at] = stoneOf(game, f.by);
    for (const t of f.taken) cells[t] = "";
  }
  return cells;
}

export function goNumber(n: number, lang: GameLang): string {
  return n.toLocaleString(lang === "tr" ? "tr-TR" : "en-GB");
}

export function GoBoardView({ game, view }: { game: GameView; view: GoView }) {
  const store = useGameStore();
  const w = useWords();
  const busy = useGame((s) => s.busy);
  const review = useGame((s) => s.review);
  const replay = useGame((s) => s.replay);
  const live = review === null;
  const frames = view.history;
  const shown = review ?? frames.length;
  const frame = shown > 0 ? frames[shown - 1] : null;
  const ownerTurn = live && game.turn === "owner" && (game.status === "playing" || game.status === "ready");
  const placing = ownerTurn && !view.scoring;
  const marking = ownerTurn && !!view.scoring;
  const own = stoneOf(game, "owner");
  const [pending, setPending] = useState<number | null>(null);
  const dropped = useRef<string | null>(null);
  useEffect(() => setPending(null), [frames.length, game.game_id, review]);
  const codes = useMemo(() => {
    const base = goCells(game, view, review);
    if (pending === null) return base;
    const next = [...base];
    next[pending] = own;
    return next;
  }, [game, view, review, pending, own]);
  const legal = useMemo(() => new Set(view.legal), [view.legal]);
  const fresh = useFresh(frames.length, game.game_id, live, replay);
  const motion = useMemo<GoMotion | null>(() => {
    if (!fresh) return null;
    const f = frames[fresh.at];
    if (!f || f.at === null) return null;
    if (!fresh.again && f.by === "owner" && dropped.current === `${fresh.at}:${f.at}`) return null;
    return { key: fresh.tick, before: goCells(game, view, fresh.at), path: [-1, f.at], taken: f.taken, from: f.by === "engram" ? "top" : "bottom", ms: f.by === "engram" ? BOARD.theirGlideMs : BOARD.ownGlideMs };
  }, [fresh?.tick]);
  const count = live ? view.count : null;
  const dead = useMemo(() => new Set(live ? (view.scoring?.dead ?? view.count?.dead ?? []) : []), [live, view.scoring, view.count]);
  const marks = useMemo(() => {
    const m = new Map<number, Set<GoMark>>();
    if (frame?.at !== null && frame?.at !== undefined && !count) addMark(m, frame.at, "last");
    if (live && view.ko !== null && placing) addMark(m, view.ko, "ko");
    for (const d of dead) addMark(m, d, "dead");
    return m;
  }, [frame, count, live, view.ko, placing, dead]);
  const canPlace = (p: number) => placing && !busy && legal.has(p) && !codes[p];
  const send = (p: number, how: "drop" | "click") => {
    if (busy) return;
    if (marking) {
      if (!codes[p]) return;
      void store.go(`${dead.has(p) ? "alive" : "dead"} ${pointName(p, view.size)}`);
      return;
    }
    if (!canPlace(p)) return;
    dropped.current = how === "drop" ? `${frames.length}:${p}` : null;
    if (how === "drop") setPending(p);
    void store.go(pointName(p, view.size)).then((ok) => {
      if (!ok) setPending(null);
    });
  };
  const label = (p: number) => {
    const name = fillIn(w.goPoint, { pt: pointName(p, view.size) });
    const c = codes[p];
    const area = count?.territory[p];
    const parts = [name];
    if (c) parts.push(c === "b" ? w.blackStone : w.whiteStone);
    if (dead.has(p)) parts.push(w.deadStone);
    if (area && (!c || dead.has(p))) parts.push(area === own ? w.yourArea : w.theirArea);
    return parts.join(", ");
  };
  return (
    <GoBoard
      size={view.size}
      cells={codes}
      marks={marks}
      territory={count?.territory ?? null}
      motion={live ? motion : null}
      own={live && game.status !== "over" ? own : null}
      canPlace={canPlace}
      onPoint={placing || marking ? send : undefined}
      drag={placing}
      label={w.goBoard}
      pointLabel={label}
      bowlLabel={placing ? w.bowl : undefined}
      disabled={!(placing || marking) || busy}
      review={!live}
    />
  );
}

export function GoControls({ game, view }: { game: GameView; view: GoView }) {
  const w = useWords();
  const lang = useLang();
  const name = useName();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const review = useGame((s) => s.review);
  if (review !== null) return null;
  const n = (x: number) => goNumber(x, lang);
  const ownerTurn = game.turn === "owner" && (game.status === "playing" || game.status === "ready");
  const count = view.count;
  const scoring = view.scoring && game.status === "playing" ? view.scoring : null;
  if (scoring && count) {
    const lead = count.winner === "owner" ? fillIn(w.goLeadYou, { points: n(count.margin) }) : fillIn(w.goLeadThem, { name, points: n(count.margin) });
    return (
      <section data-go-scoring aria-label={w.goScoring} className="mt-3 space-y-2.5 bg-brand-violet/[0.1] p-3 ring-1 ring-brand-violet/35">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-sm font-semibold text-foreground">{w.goScoring}</h3>
          <span data-go-lead className="text-xs font-semibold text-brand-lavender tabular-nums">
            {lead}
          </span>
        </div>
        <p data-go-count className="text-sm text-foreground tabular-nums">
          {fillIn(w.goCount, { you: n(count.owner), name, them: n(count.engram), komi: n(count.komi) })}
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">{w.goScoringHow}</p>
        <ul className="space-y-1 text-xs">
          <li data-go-accepted="owner" className={cn("flex items-center gap-1.5", scoring.owner_accepted ? "text-foreground" : "text-muted-foreground")}>
            <Check aria-hidden="true" className={cn("size-3.5", scoring.owner_accepted ? "text-success" : "opacity-30")} />
            {scoring.owner_accepted ? w.goYouAccepted : w.goYouNotYet}
          </li>
          <li data-go-accepted="engram" className={cn("flex items-center gap-1.5", scoring.engram_accepted ? "text-foreground" : "text-muted-foreground")}>
            <Check aria-hidden="true" className={cn("size-3.5", scoring.engram_accepted ? "text-success" : "opacity-30")} />
            {fillIn(scoring.engram_accepted ? w.goThemAccepted : w.goThemNotYet, { name })}
          </li>
        </ul>
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={() => void store.go("accept")} disabled={busy || !ownerTurn || scoring.owner_accepted} data-action="go-accept">
            <Check aria-hidden="true" />
            {w.goAccept}
          </Button>
          <Button variant="secondary" onClick={() => void store.go("resume")} disabled={busy || !ownerTurn} data-action="go-resume">
            <Play aria-hidden="true" />
            {w.goResume}
          </Button>
        </div>
      </section>
    );
  }
  if (game.status === "over" && count) {
    return (
      <section data-go-final className="mt-3 bg-background/40 px-3 py-2.5 ring-1 ring-border/70">
        <p data-go-count className="text-sm text-foreground tabular-nums">
          {fillIn(w.goCount, { you: n(count.owner), name, them: n(count.engram), komi: n(count.komi) })}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">{w.goAreaNote}</p>
      </section>
    );
  }
  if (game.status === "over") return null;
  return (
    <div className="mt-2 flex items-center justify-between gap-3 px-1">
      <p className="text-xs text-muted-foreground tabular-nums">{fillIn(w.goRules, { size: view.size, komi: n(view.komi) })}</p>
      <Button variant="secondary" size="sm" onClick={() => void store.go("pass")} disabled={busy || !ownerTurn || game.status !== "playing" && game.status !== "ready"} data-action="go-pass">
        <Hand aria-hidden="true" />
        {w.goPass}
      </Button>
    </div>
  );
}

export const GO_SIZES = [9, 13, 19] as const;

export function GoSizeChoice({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const w = useWords();
  return (
    <div className="flex flex-wrap items-center gap-3" data-go-size>
      <span className="text-xs text-muted-foreground">{w.goSize}</span>
      <Segmented value={String(value)} onChange={(v) => onChange(Number(v))} label={w.goSize} options={GO_SIZES.map((s) => ({ value: String(s), label: fillIn(w.sizeLabel, { n: s }) }))} />
    </div>
  );
}
