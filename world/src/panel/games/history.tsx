import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Radio } from "lucide-react";
import { useEffect, useRef } from "react";

import type { GameView } from "../../protocol";
import { Button } from "../../ui/button";
import { cn } from "../../ui/utils";
import { useName, useWords } from "./common";
import { hopsText } from "./line";
import { plies, useGame, useGameStore } from "./store";
import { fillIn } from "./words";

type Entry = { ply: number; text: string; by: "owner" | "engram" };

export function entries(game: GameView): Entry[] {
  if (game.chess) return game.chess.history.map((f, i) => ({ ply: i + 1, text: f.san, by: f.by }));
  if (game.dama) return game.dama.history.map((f, i) => ({ ply: i + 1, text: f.text, by: f.by }));
  if (game.tavla) return game.tavla.history.map((f, i) => ({ ply: i + 1, text: `${f.dice[0]}-${f.dice[1]}: ${f.hops.length ? hopsText(f.hops) : "–"}`, by: f.by }));
  return [];
}

export function hasHistory(game: GameView): boolean {
  return !!(game.chess || game.dama || game.tavla);
}

function Ply({ e, on, label }: { e: Entry; on: boolean; label: string }) {
  const store = useGameStore();
  const ref = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    const box = el?.closest("[data-move-scroll]") as HTMLElement | null;
    if (!on || !el || !box) return;
    const top = el.offsetTop;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (top + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top + el.offsetHeight - box.clientHeight;
  }, [on]);
  return (
    <button
      ref={ref}
      type="button"
      data-ply={e.ply}
      aria-current={on ? "step" : undefined}
      aria-label={label}
      onClick={() => store.see(e.ply)}
      className={cn("min-w-0 px-1.5 py-0.5 text-left font-mono text-xs break-words whitespace-normal tabular-nums outline-none hover:bg-accent focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]", on ? "bg-brand-violet/25 text-foreground" : "text-foreground/85")}
    >
      {e.text}
    </button>
  );
}

export function MoveList({ game }: { game: GameView }) {
  const w = useWords();
  const name = useName();
  const review = useGame((s) => s.review);
  const list = entries(game);
  const at = review ?? list.length;
  const label = (e: Entry) => fillIn(w.goTo, { n: e.ply, move: e.text });
  if (!hasHistory(game)) return null;
  let body;
  if (list.length === 0) {
    body = <p className="px-1 text-xs text-muted-foreground">{w.noMoves}</p>;
  } else if (game.tavla) {
    body = (
      <ol data-moves className="grid gap-0.5">
        {list.map((e) => (
          <li key={e.ply} className="flex items-start gap-2">
            <span className="w-6 shrink-0 text-right text-[11px] text-muted-foreground tabular-nums">{e.ply}.</span>
            <span className="w-14 shrink-0 text-[11px] break-words text-muted-foreground">{e.by === "owner" ? w.you : name}</span>
            <Ply e={e} on={at === e.ply} label={label(e)} />
          </li>
        ))}
      </ol>
    );
  } else {
    const rows: Entry[][] = [];
    for (let i = 0; i < list.length; i += 2) rows.push(list.slice(i, i + 2));
    body = (
      <ol data-moves className="grid grid-cols-[auto_1fr_1fr] gap-x-1 gap-y-0.5">
        {rows.map((r, i) => (
          <li key={i} className="contents">
            <span className="pr-1 text-right text-[11px] leading-6 text-muted-foreground tabular-nums">{i + 1}.</span>
            {r.map((e) => (
              <Ply key={e.ply} e={e} on={at === e.ply} label={label(e)} />
            ))}
            {r.length === 1 && <span />}
          </li>
        ))}
      </ol>
    );
  }
  return (
    <section aria-label={w.moveList} data-move-list className="mt-3">
      <h3 className="mb-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{w.moves}</h3>
      <div data-move-scroll className="relative max-h-40 overflow-y-auto pr-1 scrollbar-thin">{body}</div>
    </section>
  );
}

export function HistoryNav({ game }: { game: GameView }) {
  const w = useWords();
  const store = useGameStore();
  const review = useGame((s) => s.review);
  const from = useGame((s) => s.reviewFrom);
  const most = plies({ game, offer: null });
  const at = review ?? most;
  const fresh = review !== null && most > from;
  if (!hasHistory(game)) return null;
  return (
    <div data-history-nav className="flex items-center gap-1">
      <Button variant="ghost" size="icon-sm" aria-label={w.firstPos} disabled={at === 0} onClick={() => store.see(0)} data-action="first">
        <ChevronFirst aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={w.prev} disabled={at === 0} onClick={() => store.step(-1)} data-action="prev">
        <ChevronLeft aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={w.next} disabled={review === null} onClick={() => store.step(1)} data-action="next">
        <ChevronRight aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={w.latest} disabled={review === null} onClick={() => store.see(null)} data-action="latest">
        <ChevronLast aria-hidden="true" />
      </Button>
      <span className="ml-1 min-w-0 flex-1 truncate text-xs text-muted-foreground tabular-nums" aria-live="polite">
        {review === null ? "" : review === 0 ? w.reviewStart : fillIn(w.reviewing, { n: review })}
      </span>
      {review !== null && (
        <Button size="sm" variant="tinted" onClick={() => store.see(null)} data-action="live" className="shrink-0">
          <Radio aria-hidden="true" className={cn(fresh && "text-brand-cyan")} />
          {fresh ? w.liveNew : w.live}
        </Button>
      )}
    </div>
  );
}

export function ReviewBanner() {
  const w = useWords();
  const store = useGameStore();
  const review = useGame((s) => s.review);
  if (review === null) return null;
  return (
    <div data-review-banner role="status" className="pointer-events-auto absolute inset-x-0 top-0 z-10 flex items-center gap-2 bg-popover/90 px-3 py-1.5 text-xs font-medium text-foreground shadow-lg ring-1 ring-brand-violet/60 backdrop-blur-sm">
      <span className="min-w-0 flex-1 leading-snug">
        {review === 0 ? w.reviewStart : fillIn(w.reviewing, { n: review })} · {w.reviewNote}
      </span>
      <button type="button" onClick={() => store.see(null)} className="shrink-0 text-brand-lavender underline underline-offset-2 outline-none focus-visible:shadow-[0_0_0_2px_var(--ring)]" data-action="banner-live">
        {w.live}
      </button>
    </div>
  );
}
