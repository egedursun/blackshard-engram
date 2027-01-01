import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Play, RotateCw, SendHorizontal } from "lucide-react";

import type { GameView, NeverRound, NeverView } from "../../protocol";
import { Button } from "../../ui/button";
import { Disclosure } from "../../ui/disclosure";
import { cn } from "../../ui/utils";
import { usePanel } from "../hooks";
import { Thinking, useLang, useName } from "./common";
import { NEVER_WORDS, type NeverWords } from "./never-words";
import { useGame, useGameStore } from "./store";
import { fillIn } from "./words";

// Never have I ever's pane: the open statement with both answers (the owner's two buttons), the box to write one in
// when it is the owner's turn, the statements so far and, once either says enough, the shots each drank.

export const NEVER_MAX = 200;

export function useNeverWords(): NeverWords {
  return NEVER_WORDS[useLang()];
}

type Who = "owner" | "engram";

// A shot glass drawn as the house draws it: an open tapered glass, full (its drink up to the fill line) or empty and
// turned over on the counter.
export function ShotGlass({ full, over = false, className }: { full: boolean; over?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 14 18" aria-hidden="true" data-shot={over ? "over" : full ? "full" : "empty"} className={cn("h-[18px] w-[14px] shrink-0", className)}>
      <g transform={over ? "rotate(180 7 9.5)" : undefined}>
        {full && <path d="M3.55 7.2 L10.45 7.2 L10.05 15.4 L3.95 15.4 Z" className="fill-shot-drink" />}
        <path d="M2.2 2.5 L11.8 2.5 L10.9 16.4 L3.1 16.4 Z" className="fill-shot-glass stroke-shot-rim" strokeWidth="1" strokeLinejoin="round" />
        <path d="M3.1 16.4 L10.9 16.4" className="stroke-shot-rim" strokeWidth="2" />
        <path d="M4.2 4.2 L4.7 13.8" className="stroke-shot-shine" strokeWidth="0.9" strokeLinecap="round" />
      </g>
    </svg>
  );
}

// A side's shots as glasses: the ones drunk turned over, with the count beside them.
export function ShotCount({ who, n, label, unit }: { who: Who; n: number; label: string; unit: string }) {
  const shown = Math.min(n, 6);
  return (
    <span data-shots={who} aria-label={label} className="flex items-center gap-1.5">
      <span aria-hidden="true" className="flex items-center gap-0.5">
        {Array.from({ length: shown }, (_, i) => (
          <ShotGlass key={i} full={false} over />
        ))}
      </span>
      <span aria-hidden="true" className="flex items-baseline gap-1">
        <span className="text-base font-semibold text-foreground tabular-nums">{n}</span>
        <span className="text-xs text-muted-foreground">{unit}</span>
      </span>
    </span>
  );
}

function Answer({ who, did, w, name }: { who: Who; did: boolean | null; w: NeverWords; name: string }) {
  const label = who === "owner" ? w.you : name;
  const text = did === null ? w.waiting : who === "owner" ? (did ? w.answerYouDid : w.answerYouDidnt) : did ? w.answerDid : w.answerDidnt;
  return (
    <span
      data-answer={who}
      data-did={did === null ? "waiting" : did ? "yes" : "no"}
      className={cn(
        "inline-flex min-w-0 items-center gap-1.5 px-2 py-1 text-xs ring-1 ring-inset transition-colors duration-300",
        did === true ? (who === "owner" ? "bg-dart-flight/[0.12] text-foreground ring-dart-flight/35" : "bg-dart-flight-them/[0.12] text-foreground ring-dart-flight-them/35") : "bg-background/40 text-muted-foreground ring-border/70",
      )}
    >
      <span className={cn("size-2 shrink-0", who === "owner" ? "bg-dart-flight" : "bg-dart-flight-them")} aria-hidden="true" />
      <span className="truncate font-medium">{label}</span>
      <span aria-hidden="true">·</span>
      <span className={cn(did === null && "animate-pulse motion-reduce:animate-none")}>{text}</span>
      {did === true && <ShotGlass full={false} over className="ml-0.5 h-[14px] w-[11px]" />}
    </span>
  );
}

function Quote({ round, w, name, open }: { round: NeverRound; w: NeverWords; name: string; open: boolean }) {
  const mine = round.by === "owner";
  return (
    <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div
        data-statement={round.by}
        className={cn(
          "relative max-w-[88%] px-3.5 py-2.5 ring-1 ring-inset",
          mine ? "bg-dart-flight/[0.08] ring-dart-flight/25" : "bg-dart-flight-them/[0.08] ring-dart-flight-them/25",
          open && "shadow-[0_10px_30px_-18px_var(--brand-violet)]",
        )}
      >
        <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{mine ? w.youWrote : fillIn(w.theyWrote, { name })}</p>
        <p className={cn("mt-1 leading-relaxed text-foreground [overflow-wrap:anywhere]", open ? "text-[15px]" : "text-sm")}>“{round.text}”</p>
      </div>
    </div>
  );
}

// The statement waiting for answers: the owner answers with the two buttons whenever they like.
function Open({ game, view, round }: { game: GameView; view: NeverView; round: NeverRound }) {
  const w = useNeverWords();
  const name = useName();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const first = useRef<HTMLButtonElement | null>(null);
  const can = view.can_answer && game.status !== "paused";
  useEffect(() => {
    const pane = first.current?.closest("[data-game-pane]");
    if (can && pane?.contains(pane.ownerDocument.activeElement)) first.current?.focus();
  }, [can, view.rounds.length]);
  return (
    <section data-never-open aria-label={w.answerHint} className="animate-result-in space-y-2.5 motion-reduce:animate-none">
      <Quote round={round} w={w} name={name} open />
      <div className={cn("flex flex-wrap gap-1.5", round.by === "owner" ? "justify-end" : "justify-start")}>
        <Answer who="owner" did={round.owner} w={w} name={name} />
        <Answer who="engram" did={round.engram} w={w} name={name} />
      </div>
      {can && (
        <div className="bg-background/40 p-3 ring-1 ring-border/70">
          <p className="mb-2 text-xs text-muted-foreground">{w.answerHint}</p>
          <div role="group" aria-label={w.answerHint} className="grid grid-cols-2 gap-2">
            <Button ref={first} onClick={() => void store.never({ did: true })} disabled={busy} aria-label={w.didLabel} data-action="never-did" className="h-11 text-[15px]">
              <ShotGlass full className="h-[20px] w-[15px]" />
              {w.did}
            </Button>
            <Button variant="secondary" onClick={() => void store.never({ did: false })} disabled={busy} aria-label={w.didntLabel} data-action="never-didnt" className="h-11 text-[15px]">
              {w.didnt}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

// The owner's statement, prefilled with its opening words.
function Write() {
  const w = useNeverWords();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const [text, setText] = useState(w.prefix);
  const ref = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    const pane = el?.closest("[data-game-pane]");
    if (el && pane?.contains(pane.ownerDocument.activeElement)) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, []);
  const clean = text.trim();
  const ready = clean.length > 0 && clean !== w.prefix.trim() && /\p{L}/u.test(clean) && text.length <= NEVER_MAX;
  const send = async () => {
    if (!ready || busy) return;
    if (await store.never({ text: clean })) setText(w.prefix);
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    } else if (e.key === "Escape" && text !== w.prefix) {
      e.preventDefault();
      e.stopPropagation();
      setText(w.prefix);
    }
  };
  return (
    <section data-never-write className="animate-result-in bg-gradient-to-br from-brand-violet/[0.14] to-brand-cyan/[0.05] p-3.5 ring-1 ring-brand-violet/30 motion-reduce:animate-none">
      <label htmlFor="never-statement" className="text-sm font-semibold text-foreground">
        {w.write}
      </label>
      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{w.writeHint}</p>
      <div className="mt-2.5 flex items-center gap-2">
        <input
          id="never-statement"
          ref={ref}
          data-never-input
          value={text}
          maxLength={NEVER_MAX}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={keys}
          placeholder={w.placeholder}
          autoComplete="off"
          spellCheck
          className="h-10 min-w-0 flex-1 rounded-lg bg-input px-3.5 text-sm text-foreground ring-1 ring-border outline-none ring-inset placeholder:text-muted-foreground/70 hover:ring-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button size="icon" onClick={() => void send()} disabled={!ready || busy} aria-label={w.sendLabel} title={w.sendLabel} data-action="never-send">
          <SendHorizontal aria-hidden="true" />
        </Button>
      </div>
      <p aria-live="off" className={cn("mt-1 text-right text-[11px] tabular-nums", text.length > NEVER_MAX - 20 ? "text-warning" : "text-muted-foreground/70")}>
        {fillIn(w.chars, { n: text.length, max: NEVER_MAX })}
      </p>
    </section>
  );
}

function Writing({ name, w }: { name: string; w: NeverWords }) {
  return (
    <section data-never-waiting className="flex items-center gap-2.5 bg-background/40 px-3.5 py-3 ring-1 ring-border/70">
      <Thinking />
      <p className="text-sm text-muted-foreground">{fillIn(w.sayThem, { name })}</p>
    </section>
  );
}

function History({ view, skip }: { view: NeverView; skip: number | null }) {
  const w = useNeverWords();
  const name = useName();
  const past = view.rounds.map((r, i) => ({ r, i })).filter(({ i }) => i !== skip).reverse();
  if (past.length === 0) return null;
  return (
    <section data-never-history aria-label={w.history} className="mt-4">
      <h4 className="mb-2 text-xs font-medium text-muted-foreground">
        {w.history} <span className="tabular-nums">· {view.rounds.length}</span>
      </h4>
      <ol className="space-y-3">
        {past.map(({ r, i }) => (
          <li key={i} data-round={i} className="space-y-1.5">
            <Quote round={r} w={w} name={name} open={false} />
            <div className={cn("flex flex-wrap gap-1.5", r.by === "owner" ? "justify-end" : "justify-start")}>
              <Answer who="owner" did={r.owner} w={w} name={name} />
              <Answer who="engram" did={r.engram} w={w} name={name} />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

// The pane's body while the game goes on, and its statements after it ended.
export function NeverBoard({ game, view }: { game: GameView; view: NeverView }) {
  const w = useNeverWords();
  const name = useName();
  const last = view.rounds.length ? view.rounds[view.rounds.length - 1] : null;
  const open = last && (last.owner === null || last.engram === null) && !game.outcome ? view.rounds.length - 1 : null;
  const live = !game.outcome && game.status !== "over";
  return (
    <div data-never className="space-y-3 py-1">
      {open !== null && last && <Open game={game} view={view} round={last} />}
      {live && open === null && view.can_say && game.status !== "paused" && <Write key={view.rounds.length} />}
      {live && open === null && !view.can_say && game.turn === "engram" && <Writing name={name} w={w} />}
      {view.rounds.length === 0 && !view.can_say && <p className="px-1 text-xs text-muted-foreground">{w.none}</p>}
      <History view={view} skip={open} />
      <Disclosure label={w.rulesLabel} tone="muted" className="mt-3">
        <p data-rules="never_have_i_ever" className="text-xs leading-relaxed text-muted-foreground">
          {fillIn(w.rules, { name })}
        </p>
      </Disclosure>
    </div>
  );
}

// The status line's words for the game: whose statement it is, and whose answer is awaited.
export function neverStatus(game: GameView, view: NeverView, w: NeverWords, name: string): { text: string; tone: "calm" | "turn" | "wait" } {
  if (game.status === "ready") return game.turn === "owner" ? { text: w.readyYou, tone: "turn" } : { text: fillIn(w.readyThem, { name }), tone: "calm" };
  const last = view.rounds[view.rounds.length - 1];
  const open = !!last && (last.owner === null || last.engram === null);
  if (open && last.owner === null && last.engram === null) return { text: w.answerBoth, tone: "turn" };
  if (open && last.owner === null) return { text: w.answerYou, tone: "turn" };
  if (open) return { text: fillIn(game.thinking ? w.searching : w.answerThem, { name }), tone: "calm" };
  if (view.can_say) return { text: w.sayYou, tone: "turn" };
  return { text: fillIn(w.sayThem, { name }), tone: "calm" };
}

// The final screen: the shots each drank, who said enough, and a new game or another round of the same.
export function NeverResult({ game, view }: { game: GameView; view: NeverView }) {
  const w = useNeverWords();
  const name = useName();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const conversation = usePanel((c) => c.state.selected);
  const ended = view.enough === "owner" ? w.endedYou : view.enough === "engram" ? fillIn(w.endedThem, { name }) : w.overTitle;
  const more = view.owner_shots === view.engram_shots ? w.overTie : view.owner_shots > view.engram_shots ? w.overMoreYou : fillIn(w.overMoreThem, { name });
  const tile = (who: Who, n: number) => (
    <div data-never-tally={who} className={cn("flex flex-col gap-2 p-3 ring-1 ring-inset", who === "owner" ? "bg-dart-flight/[0.08] ring-dart-flight/25" : "bg-dart-flight-them/[0.08] ring-dart-flight-them/25")}>
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <span className={cn("size-2", who === "owner" ? "bg-dart-flight" : "bg-dart-flight-them")} aria-hidden="true" />
        <span className="truncate">{who === "owner" ? w.you : name}</span>
      </span>
      <span className="flex items-baseline gap-1.5">
        <span className="text-3xl leading-none font-semibold text-foreground tabular-nums">{n}</span>
        <span className="text-sm text-muted-foreground">{w.shots}</span>
      </span>
      <span aria-hidden="true" className="flex min-h-[18px] flex-wrap gap-0.5">
        {Array.from({ length: Math.min(n, 12) }, (_, i) => (
          <ShotGlass key={i} full={false} over />
        ))}
      </span>
    </div>
  );
  return (
    <section data-result="never" aria-label={w.overTitle} className="mb-4 animate-result-in bg-gradient-to-br from-brand-violet/[0.2] to-brand-cyan/[0.08] p-4 ring-1 ring-brand-violet/40 motion-reduce:animate-none">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-cyan/25 to-brand-cyan/5 ring-1 ring-brand-cyan/30 ring-inset" aria-hidden="true">
          <ShotGlass full className="h-[22px] w-[17px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold text-foreground" role="status">
            {w.overTitle}
          </h3>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {ended} · {fillIn(w.overStatements, { n: view.rounds.length })}
          </p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {tile("owner", view.owner_shots)}
        {tile("engram", view.engram_shots)}
      </div>
      <p data-never-more className="mt-2.5 text-center text-xs text-muted-foreground">
        {more}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button onClick={() => store.show("picker")} data-action="new-game">
          <Play aria-hidden="true" />
          {w.newGame}
        </Button>
        <Button variant="secondary" onClick={() => void store.start(game.kind, null, conversation)} disabled={busy} data-action="rematch">
          <RotateCw aria-hidden="true" />
          {w.again}
        </Button>
      </div>
    </section>
  );
}
