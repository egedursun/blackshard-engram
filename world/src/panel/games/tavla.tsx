import { Check, Dices, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { GameView, HopView, TavlaView } from "../../protocol";
import { BOARD } from "../../ui/board-rules";
import { Button } from "../../ui/button";
import { applyHop, BAR, Die, flip, OFF, TavlaBoard, type PointMark, type Sides, type TavlaMotion, type TavlaStep } from "../../ui/tavla-board";
import { cn } from "../../ui/utils";
import { shadeOf, useFresh, useName, useWords } from "./common";
import { useGame, useGameStore } from "./store";
import { fillIn } from "./words";

export function tavlaSides(view: TavlaView, review: number | null): Sides {
  if (review === null) return { owner: view.owner, engram: view.engram };
  return review === 0 ? view.start : view.history[review - 1].after;
}

function steps(before: Sides, who: "owner" | "engram", hops: HopView[]): TavlaStep[] {
  let now = before;
  return hops.map((h) => {
    now = applyHop(now, who, h.from, h.to, h.hit);
    return { who, from: h.from, to: h.to, hit: h.hit, after: now };
  });
}

function add(m: Map<number, Set<PointMark>>, p: number, mark: PointMark) {
  m.set(p, new Set([...(m.get(p) ?? []), mark]));
}

export function TavlaBoardView({ game, view }: { game: GameView; view: TavlaView }) {
  const store = useGameStore();
  const w = useWords();
  const name = useName();
  const busy = useGame((s) => s.busy);
  const review = useGame((s) => s.review);
  const replay = useGame((s) => s.replay);
  const live = review === null;
  const frames = view.history;
  const shown = review ?? frames.length;
  const frame = shown > 0 ? frames[shown - 1] : null;
  const ownerTurn = live && game.turn === "owner" && (game.status === "playing" || game.status === "ready");
  const over = game.status === "over";
  const [pick, setPick] = useState<number | null>(null);
  const [lift, setLift] = useState<number | null>(null);
  const dropped = useRef<string | null>(null);
  const previous = useRef<{ sides: Sides; pending: number; id: number }>({ sides: { owner: view.owner, engram: view.engram }, pending: view.pending.length, id: game.game_id });
  useEffect(() => {
    setPick(null);
    setLift(null);
  }, [view.pending.length, view.dice?.join(), game.game_id, review]);
  const sides = tavlaSides(view, review);
  const fresh = useFresh(frames.length, game.game_id, live, replay);
  const [own, setOwn] = useState<TavlaMotion | null>(null);
  useEffect(() => {
    const was = previous.current;
    const grew = was.id === game.game_id && view.pending.length === was.pending + 1;
    if (live && grew) {
      const h = view.pending[view.pending.length - 1];
      const key = `${game.game_id}-p${frames.length}-${view.pending.length}`;
      if (dropped.current !== `${h.from}-${h.to}`) setOwn({ key, before: was.sides, steps: steps(was.sides, "owner", [h]), ms: BOARD.ownGlideMs });
    }
    dropped.current = null;
    previous.current = { sides: { owner: view.owner, engram: view.engram }, pending: view.pending.length, id: game.game_id };
  }, [view.pending.length, view.owner.join(), game.game_id]);
  const motion = useMemo<TavlaMotion | null>(() => {
    if (!fresh) return null;
    const f = frames[fresh.at];
    if (!f || (f.by === "owner" && !fresh.again)) return null;
    const before = fresh.at === 0 ? view.start : frames[fresh.at - 1].after;
    return { key: fresh.tick, before, steps: steps(before, f.by, f.hops), ms: f.by === "engram" ? BOARD.checkerMs : BOARD.ownGlideMs };
  }, [fresh?.tick]);
  const origin = lift ?? pick;
  const targets = useMemo(() => {
    if (!ownerTurn || origin === null) return [] as number[];
    const out = new Set<number>();
    for (const h of view.hops) if (h.from === origin) out.add(h.to);
    for (const c of view.chains) if (c.from === origin) out.add(c.to);
    return [...out];
  }, [ownerTurn, origin, view.hops, view.chains]);
  const marks = useMemo(() => {
    const m = new Map<number, Set<PointMark>>();
    const lastFrame = live ? (view.pending.length === 0 ? frame : null) : frame;
    if (lastFrame) {
      for (const h of lastFrame.hops) {
        const f = lastFrame.by === "engram" ? flip(h.from) : h.from;
        const t = lastFrame.by === "engram" ? flip(h.to) : h.to;
        add(m, f, "last");
        add(m, t, "last");
        if (h.hit) add(m, BAR, "hit");
      }
    }
    if (live) for (const h of view.pending) add(m, h.to, "last");
    if (ownerTurn) for (const h of view.hops) add(m, h.from, "from");
    if (origin !== null && ownerTurn) add(m, origin, "pick");
    for (const t of targets) add(m, t, "target");
    return m;
  }, [frame, live, view.pending, view.hops, ownerTurn, origin, targets]);
  const send = (from: number, to: number, how: "drop" | "click") => {
    const one = view.hops.find((h) => h.from === from && h.to === to);
    if (one) {
      dropped.current = how === "drop" ? `${from}-${to}` : null;
      setPick(null);
      void store.hop(from, to);
      return true;
    }
    const chain = view.chains.find((c) => c.from === from && c.to === to);
    if (!chain) return false;
    setPick(null);
    void store.path([from, ...chain.hops.map((h) => h.to)]);
    return true;
  };
  const choose = (p: number) => {
    if (!ownerTurn || busy) return;
    if (pick !== null && targets.includes(p)) {
      send(pick, p, "click");
      return;
    }
    setPick(view.hops.some((h) => h.from === p) && pick !== p ? p : null);
  };
  const shade = shadeOf(game.owner_color);
  const left = [...view.left];
  const liveDice = live && view.dice && !over ? (view.dice[0] === view.dice[1] ? [view.dice[0], view.dice[0], view.dice[0], view.dice[0]] : view.dice) : [];
  const lastDice = liveDice.length === 0 && frame ? frame.dice : [];
  const used = liveDice.map((d) => {
    const i = left.indexOf(d);
    if (i < 0) return true;
    left.splice(i, 1);
    return false;
  });
  const confirmable = ownerTurn && view.can_confirm && !busy;
  return (
    <div className="space-y-3">
      <TavlaBoard
        owner={sides.owner}
        engram={sides.engram}
        ownerShade={shade}
        marks={marks}
        onPoint={ownerTurn ? choose : undefined}
        drag={ownerTurn ? { canStart: (p) => !busy && view.hops.some((h) => h.from === p), onDrop: (a, b) => send(a, b, "drop"), onLift: setLift } : undefined}
        motion={live ? (own && own.key.includes(`-p${frames.length}-`) ? own : motion) : null}
        pointLabel={(n, mine, theirs) => `${fillIn(w.point, { n })}${mine ? `, ${w.you}: ${fillIn(w.checkers, { n: mine })}` : ""}${theirs ? `, ${name}: ${fillIn(w.checkers, { n: theirs })}` : ""}`}
        barLabel={w.bar}
        offLabel={w.off}
        label={w.board}
        live={live}
      />
      <div className="flex min-h-12 flex-wrap items-center gap-3">
        {liveDice.length > 0 ? (
          <button
            type="button"
            data-dice
            aria-label={confirmable ? `${w.dice}: ${w.confirmMove}` : w.dice}
            aria-disabled={!confirmable || undefined}
            onClick={() => confirmable && void store.act("confirm")}
            className={cn("flex items-center gap-2 outline-none focus-visible:shadow-[0_0_0_2px_var(--ring)]", confirmable ? "cursor-pointer" : "cursor-default")}
          >
            {liveDice.map((d, i) => (
              <Die key={`${view.dice?.join("-")}-${game.created_at}-${i}-${frames.length}`} value={d} used={used[i]} rolling className={liveDice.length > 2 ? "size-8" : undefined} />
            ))}
          </button>
        ) : (
          lastDice.length > 0 && (
            <span data-dice-last className="flex items-center gap-1.5" aria-label={`${w.dice}: ${lastDice.join("-")}`}>
              {lastDice.map((d, i) => (
                <Die key={i} value={d} used className="size-7" />
              ))}
            </span>
          )
        )}
        <div className="ml-auto flex items-center gap-2">
          {view.pending.length > 0 && ownerTurn && (
            <Button variant="ghost" size="sm" onClick={() => void store.act("undo")} disabled={busy} data-action="undo">
              <RotateCcw aria-hidden="true" />
              {w.undo}
            </Button>
          )}
          {ownerTurn && view.can_confirm && (
            <Button size="sm" onClick={() => void store.act("confirm")} disabled={busy} data-action="confirm">
              <Check aria-hidden="true" />
              {w.confirmMove}
            </Button>
          )}
          {view.can_roll && live && (
            <Button size="sm" onClick={() => void store.act("roll")} disabled={busy} data-action="roll">
              <Dices aria-hidden="true" />
              {w.roll}
            </Button>
          )}
        </div>
      </div>
      {ownerTurn && view.can_confirm && <p className="text-xs text-muted-foreground">{w.confirmHint}</p>}
      {view.opening && frames.length === 0 && !over && <p className="text-xs text-muted-foreground">{w.opening}</p>}
    </div>
  );
}

export { BAR, OFF };
