import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { ChessView, GameView } from "../../protocol";
import { BOARD } from "../../ui/board-rules";
import { Button } from "../../ui/button";
import { SquareBoard, squareName, type Mark, type Motion } from "../../ui/game-board";
import { ChessPiece, type ChessKind } from "../../ui/game-pieces";
import { addMark, shadeOf, useFresh, useWords } from "./common";
import { useGame, useGameStore } from "./store";
import { fillIn } from "./words";

function node(code: string): ReactNode {
  return code ? <ChessPiece kind={code[1] as ChessKind} shade={code[0] === "w" ? "light" : "dark"} /> : null;
}

export function chessCells(view: ChessView, review: number | null): string[] {
  if (review === null) return view.cells;
  return review === 0 ? view.start : view.history[review - 1].cells;
}

export function ChessBoardView({ game, view }: { game: GameView; view: ChessView }) {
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
  const own = game.owner_color === "white" ? "w" : "b";
  const [pick, setPick] = useState<number | null>(null);
  const [lift, setLift] = useState<number | null>(null);
  const [promo, setPromo] = useState<{ from: number; to: number } | null>(null);
  const [pending, setPending] = useState<{ from: number; to: number } | null>(null);
  const dropped = useRef<string | null>(null);
  useEffect(() => {
    setPick(null);
    setLift(null);
    setPromo(null);
    setPending(null);
  }, [frames.length, game.game_id, review]);
  const codes = useMemo(() => {
    const base = chessCells(view, review);
    if (!pending) return base;
    const next = [...base];
    next[pending.to] = next[pending.from];
    next[pending.from] = "";
    return next;
  }, [view, review, pending]);
  const cells = useMemo(() => codes.map(node), [codes]);
  const origin = lift ?? pick;
  const targets = useMemo(() => (ownerTurn && origin !== null ? view.legal.filter((m) => m.from === origin) : []), [view.legal, origin, ownerTurn]);
  const fresh = useFresh(frames.length, game.game_id, live, replay);
  const motion = useMemo<Motion | null>(() => {
    if (!fresh) return null;
    const f = frames[fresh.at];
    if (!f) return null;
    const key = `${fresh.tick}`;
    if (!fresh.again && f.by === "owner" && dropped.current === `${fresh.at}:${f.from}-${f.to}`) return null;
    const before = (fresh.at === 0 ? view.start : frames[fresh.at - 1].cells).map(node);
    return { key, before, path: [f.from, f.to], taken: [f.taken], rook: f.rook, ms: f.by === "engram" ? BOARD.theirGlideMs : BOARD.ownGlideMs };
  }, [fresh?.tick]);
  const marks = useMemo(() => {
    const m = new Map<number, Set<Mark>>();
    if (frame) {
      addMark(m, frame.from, "last");
      addMark(m, frame.to, "last");
      if (frame.taken !== null && frame.taken !== frame.to) addMark(m, frame.taken, "taken");
    }
    const check = live ? view.check : (frame?.check ?? null);
    if (check !== null && !pending) addMark(m, check, "check");
    if (origin !== null && ownerTurn) addMark(m, origin, "pick");
    for (const t of targets) addMark(m, t.to, codes[t.to] ? "capture" : "target");
    return m;
  }, [frame, live, view.check, origin, ownerTurn, targets, codes, pending]);
  const movable = (sq: number) => ownerTurn && !busy && !!codes[sq]?.startsWith(own) && view.legal.some((m) => m.from === sq);
  const send = (from: number, to: number, how: "drop" | "click") => {
    const hit = view.legal.filter((t) => t.from === from && t.to === to);
    if (hit.length === 0) return false;
    if (hit.some((t) => t.promo)) {
      if (how === "drop") setPending({ from, to });
      setPromo({ from, to });
      return true;
    }
    dropped.current = how === "drop" ? `${frames.length}:${from}-${to}` : null;
    if (how === "drop") setPending({ from, to });
    setPick(null);
    void store.chess(from, to, null).then((ok) => {
      if (!ok) setPending(null);
    });
    return true;
  };
  const choose = (sq: number) => {
    if (!ownerTurn || busy) return;
    if (pick !== null && targets.some((t) => t.to === sq)) {
      send(pick, sq, "click");
      return;
    }
    setPick(movable(sq) && pick !== sq ? sq : null);
  };
  const label = (sq: number) => {
    const c = codes[sq];
    const name = fillIn(w.square, { sq: squareName(sq) });
    return c ? `${name}, ${c[0] === "w" ? w.white : w.black} ${w.piece[c[1]] ?? c[1]}` : name;
  };
  return (
    <div className="relative">
      <SquareBoard
        cells={cells}
        flipped={game.owner_color === "black"}
        marks={marks}
        motion={live ? motion : null}
        onSquare={ownerTurn ? choose : undefined}
        drag={ownerTurn ? { canStart: movable, onDrop: (from, to) => send(from, to, "drop"), onLift: setLift } : undefined}
        onEscape={() => setPick(null)}
        label={w.board}
        squareLabel={label}
        disabled={!ownerTurn || busy}
        review={!live}
      />
      {promo && (
        <div data-promote className="absolute inset-0 z-10 grid place-items-center bg-background/70 backdrop-blur-sm">
          <div role="dialog" aria-label={w.promote} className="border border-border bg-popover p-4 shadow-2xl">
            <p className="mb-3 text-center text-sm font-medium text-foreground">{w.promote}</p>
            <div className="flex gap-2">
              {(["q", "r", "b", "n"] as const).map((p) => (
                <Button
                  key={p}
                  variant="secondary"
                  className="size-14 p-1.5"
                  aria-label={w.piece[p]}
                  onClick={() => {
                    void store.chess(promo.from, promo.to, p).then((ok) => {
                      if (!ok) setPending(null);
                    });
                    setPromo(null);
                    setPick(null);
                  }}
                >
                  <ChessPiece kind={p} shade={shadeOf(game.owner_color)} />
                </Button>
              ))}
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="mt-3 w-full"
              onClick={() => {
                setPromo(null);
                setPending(null);
              }}
            >
              {w.back}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

const WORTH: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export function chessLead(cells: string[], color: "w" | "b"): number {
  let mine = 0;
  let theirs = 0;
  for (const c of cells) {
    if (!c) continue;
    if (c[0] === color) mine += WORTH[c[1]] ?? 0;
    else theirs += WORTH[c[1]] ?? 0;
  }
  return mine - theirs;
}
