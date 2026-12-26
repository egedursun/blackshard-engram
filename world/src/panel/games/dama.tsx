import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { DamaView, GameView } from "../../protocol";
import { BOARD } from "../../ui/board-rules";
import { SquareBoard, squareName, type Mark, type Motion } from "../../ui/game-board";
import { DamaPiece } from "../../ui/game-pieces";
import { addMark, useFresh, useWords } from "./common";
import { useGame, useGameStore } from "./store";
import { fillIn } from "./words";

function node(code: string): ReactNode {
  return code ? <DamaPiece shade={code.toLowerCase() === "w" ? "light" : "dark"} king={code === code.toUpperCase()} /> : null;
}

export function damaCells(view: DamaView, review: number | null): string[] {
  if (review === null) return view.cells;
  return review === 0 ? view.start : view.history[review - 1].cells;
}

export function mustCapture(view: DamaView): boolean {
  return view.legal.length > 0 && view.legal.every((m) => m.taken.length > 0);
}

export function DamaBoardView({ game, view }: { game: GameView; view: DamaView }) {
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
  const [hover, setHover] = useState<number | null>(null);
  const [pending, setPending] = useState<{ path: number[]; taken: number[] } | null>(null);
  const dropped = useRef<string | null>(null);
  useEffect(() => {
    setPick(null);
    setLift(null);
    setPending(null);
  }, [frames.length, game.game_id, review]);
  const codes = useMemo(() => {
    const base = damaCells(view, review);
    if (!pending) return base;
    const next = [...base];
    const a = pending.path[0];
    const b = pending.path[pending.path.length - 1];
    next[b] = next[a];
    if (a !== b) next[a] = "";
    for (const t of pending.taken) next[t] = "";
    return next;
  }, [view, review, pending]);
  const cells = useMemo(() => codes.map(node), [codes]);
  const origin = lift ?? pick;
  const routes = useMemo(() => (ownerTurn && origin !== null ? view.legal.filter((m) => m.path[0] === origin) : []), [view.legal, origin, ownerTurn]);
  const must = ownerTurn && mustCapture(view);
  const fresh = useFresh(frames.length, game.game_id, live, replay);
  const motion = useMemo<Motion | null>(() => {
    if (!fresh) return null;
    const f = frames[fresh.at];
    if (!f) return null;
    if (!fresh.again && f.by === "owner" && dropped.current === `${fresh.at}:${f.path.join("-")}`) return null;
    const before = (fresh.at === 0 ? view.start : frames[fresh.at - 1].cells).map(node);
    const hops = f.path.length - 1;
    const ms = f.by === "engram" ? (hops > 1 ? BOARD.hopMs : BOARD.theirGlideMs) : BOARD.ownGlideMs;
    return { key: fresh.tick, before, path: f.path, taken: f.taken, rook: null, ms };
  }, [fresh?.tick]);
  const marks = useMemo(() => {
    const m = new Map<number, Set<Mark>>();
    if (frame) {
      addMark(m, frame.path[0], "last");
      addMark(m, frame.path[frame.path.length - 1], "last");
      for (const sq of frame.path.slice(1, -1)) addMark(m, sq, "path");
      for (const t of frame.taken) addMark(m, t, "taken");
    }
    if (must && origin === null) for (const r of view.legal) addMark(m, r.path[0], "must");
    if (origin !== null && ownerTurn) addMark(m, origin, "pick");
    const shownRoutes = hover !== null ? routes.filter((r) => r.path[r.path.length - 1] === hover) : routes;
    for (const r of shownRoutes) {
      for (const sq of r.path.slice(1, -1)) addMark(m, sq, "path");
      for (const t of r.taken) addMark(m, t, "capture");
    }
    for (const r of routes) addMark(m, r.path[r.path.length - 1], "target");
    return m;
  }, [frame, must, origin, ownerTurn, routes, hover, view.legal]);
  const movable = (sq: number) => ownerTurn && !busy && codes[sq]?.toLowerCase() === own && view.legal.some((m) => m.path[0] === sq);
  const send = (from: number, to: number, how: "drop" | "click") => {
    const route = view.legal.find((r) => r.path[0] === from && r.path[r.path.length - 1] === to);
    if (!route) return false;
    dropped.current = how === "drop" ? `${frames.length}:${route.path.join("-")}` : null;
    if (how === "drop") setPending({ path: route.path, taken: route.taken });
    setPick(null);
    void store.dama(route.path).then((ok) => {
      if (!ok) setPending(null);
    });
    return true;
  };
  const choose = (sq: number) => {
    if (!ownerTurn || busy) return;
    if (pick !== null && routes.some((r) => r.path[r.path.length - 1] === sq)) {
      send(pick, sq, "click");
      return;
    }
    setPick(movable(sq) && pick !== sq ? sq : null);
  };
  const label = (sq: number) => {
    const c = codes[sq];
    const name = fillIn(w.square, { sq: squareName(sq) });
    if (!c) return name;
    const side = c.toLowerCase() === "w" ? w.white : w.black;
    return `${name}, ${side}${c === c.toUpperCase() ? ` · ${fillIn(w.kings, { n: 1 })}` : ""}`;
  };
  return (
    <div className="relative">
      <SquareBoard
        cells={cells}
        flipped={game.owner_color === "black"}
        marks={marks}
        motion={live ? motion : null}
        onSquare={ownerTurn ? choose : undefined}
        drag={ownerTurn ? { canStart: movable, onDrop: (from, to) => send(from, to, "drop"), onLift: setLift, onOver: setHover } : undefined}
        onEscape={() => setPick(null)}
        label={w.board}
        squareLabel={label}
        disabled={!ownerTurn || busy}
        review={!live}
      />
    </div>
  );
}
