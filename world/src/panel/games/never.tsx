import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Flag, PenLine, Play, RotateCw, SendHorizontal } from "lucide-react";

import type { GameView, NeverRound, NeverView } from "../../protocol";
import { Button } from "../../ui/button";
import { Disclosure } from "../../ui/disclosure";
import { Input } from "../../ui/input";
import { cn } from "../../ui/utils";
import { usePanel } from "../hooks";
import { Thinking, useLang, useName } from "./common";
import { NEVER_WORDS, shotsOf, type NeverWords } from "./never-words";
import { useGame, useGameStore } from "./store";
import { fillIn } from "./words";

// Never have I ever's pane, laid out as a party game: the scoreboard on top (both players side by side, their shots as
// glasses, the one writing next lit), the current round in the spotlight (the statement large, both answers, the
// owner's two buttons, the shot being drunk), the earlier rounds as a compact list under it, and the statement box as
// the pane's footer, chat-like, only while it is the owner's turn to write. The one flourish is the shot: the glass
// fills, is knocked back, a +1 rises and the scoreboard's glass lands. Everything else stays quiet.

export const NEVER_MAX = 200;

export function useNeverWords(): NeverWords {
  return NEVER_WORDS[useLang()];
}

type Who = "owner" | "engram";

// Each side's colour, as the skill games draw it: the owner cyan, the engram pink.
const TONE: Record<Who, { dot: string; text: string; soft: string; ring: string; wash: string; quote: string }> = {
  owner: { dot: "bg-dart-flight", text: "text-dart-flight", soft: "bg-dart-flight/[0.1]", ring: "ring-dart-flight/40", wash: "from-dart-flight/[0.11]", quote: "text-dart-flight/35" },
  engram: { dot: "bg-dart-flight-them", text: "text-dart-flight-them", soft: "bg-dart-flight-them/[0.1]", ring: "ring-dart-flight-them/40", wash: "from-dart-flight-them/[0.11]", quote: "text-dart-flight-them/35" },
};

function isLive(game: GameView): boolean {
  return !game.outcome && game.status !== "over";
}

function isOpen(r: NeverRound | null | undefined): boolean {
  return !!r && (r.owner === null || r.engram === null);
}

// True from the render where `value` turns from unanswered to answered, for as long as this component stays mounted on
// the same `key`; an answer that was already there when it mounted never counts as fresh.
function useArrived(value: boolean | null, key: string): boolean {
  const [m, setM] = useState({ key, value, arrived: false });
  if (m.key !== key || m.value !== value) {
    const arrived = m.key === key && m.value === null && value !== null;
    setM({ key, value, arrived });
    return arrived;
  }
  return m.arrived;
}

// A counter that grows by one each time `n` grows within the same game, so the animation keyed on it plays once per
// new shot and never on a reload.
function useBump(n: number, id: number): number {
  const [m, setM] = useState({ id, n, tick: 0 });
  if (m.id !== id || m.n !== n) {
    const tick = m.id === id && n > m.n ? m.tick + 1 : m.tick;
    setM({ id, n, tick });
    return tick;
  }
  return m.tick;
}

// A shot glass drawn as the house draws it: an open tapered glass, full (its drink up to the fill line) or empty.
// `pour` plays the drink rising in it.
export function ShotGlass({ full, pour = false, className }: { full: boolean; pour?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 14 18" aria-hidden="true" data-shot={full ? "full" : "empty"} className={cn("h-[18px] w-[14px] shrink-0", className)}>
      {full && <path d="M3.55 7.2 L10.45 7.2 L10.05 15.4 L3.95 15.4 Z" className={cn("fill-shot-drink", pour && "origin-bottom animate-shot-pour [transform-box:fill-box] motion-reduce:animate-none")} />}
      <path d="M2.2 2.5 L11.8 2.5 L10.9 16.4 L3.1 16.4 Z" className="fill-shot-glass stroke-shot-rim" strokeWidth="1" strokeLinejoin="round" />
      <path d="M3.1 16.4 L10.9 16.4" className="stroke-shot-rim" strokeWidth="2" />
      <path d="M4.2 4.2 L4.7 13.8" className="stroke-shot-shine" strokeWidth="0.9" strokeLinecap="round" />
    </svg>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// The scoreboard: both players side by side, always in sight above the rounds.

function Side({ who, game, view }: { who: Who; game: GameView; view: NeverView }) {
  const w = useNeverWords();
  const name = useName();
  const n = who === "owner" ? view.owner_shots : view.engram_shots;
  const tick = useBump(n, game.game_id);
  const live = isLive(game);
  const open = isOpen(view.rounds[view.rounds.length - 1]);
  const writer = live && view.writer === who;
  // Lit while this side writes; while a statement is open it only carries a quiet "next" chip.
  const lit = writer && !open;
  const label = who === "owner" ? w.you : name;
  const chip = open ? w.turnNext : who === "owner" ? w.turnYou : w.turnThem;
  const shown = Math.min(n, 8);
  const slots = Math.max(0, 5 - n);
  const t = TONE[who];
  return (
    <div
      data-side={who}
      data-writer={writer || undefined}
      data-lit={lit || undefined}
      className={cn("@container relative min-w-0 px-4 pt-2.5 pb-3 transition-colors duration-500 motion-reduce:transition-none", who === "engram" && "border-l border-border/60", lit && t.soft)}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className={cn("size-2.5 shrink-0", t.dot)} aria-hidden="true" />
        <span className="min-w-0 truncate text-sm font-semibold text-foreground">{label}</span>
        <span data-shots={who} aria-label={fillIn(shotsOf(w, n).label, { who: label, n })} className="ml-auto flex shrink-0 items-baseline gap-1">
          <span key={tick} aria-hidden="true" className={cn("inline-block origin-bottom text-xl leading-none font-semibold text-foreground tabular-nums", tick > 0 && "animate-count-bump motion-reduce:animate-none")}>
            {n}
          </span>
          <span aria-hidden="true" className="text-[11px] text-muted-foreground">
            {shotsOf(w, n).unit}
          </span>
        </span>
      </div>
      <div className="mt-2 flex min-h-[18px] items-end justify-between gap-2">
        <span aria-hidden="true" className="flex items-end gap-[3px]">
          {Array.from({ length: shown }, (_, i) => (
            <span key={i === shown - 1 ? `last-${tick}` : i} className={cn("inline-flex", i === shown - 1 && tick > 0 && "animate-shot-pop motion-reduce:animate-none")}>
              <ShotGlass full className="h-[16px] w-[12px]" />
            </span>
          ))}
          {Array.from({ length: slots }, (_, i) => (
            <ShotGlass key={`e${i}`} full={false} className="h-[16px] w-[12px] opacity-45" />
          ))}
          {n > shown && <span className="ml-0.5 self-center text-[11px] font-medium text-muted-foreground tabular-nums">+{n - shown}</span>}
        </span>
        {writer && (
          <span data-turn-chip title={fillIn(w.turnLabel, { who: label })} className={cn("flex shrink-0 items-center gap-1 text-[11px] font-semibold", lit ? t.text : "text-muted-foreground")}>
            <PenLine className="size-3.5" aria-hidden="true" />
            <span className="sr-only">{fillIn(w.turnLabel, { who: label })}</span>
            <span aria-hidden="true" className="hidden @[190px]:inline">
              {chip}
            </span>
          </span>
        )}
      </div>
      {lit && <span aria-hidden="true" className={cn("absolute inset-x-0 bottom-0 h-0.5", t.dot)} />}
    </div>
  );
}

export function NeverScores({ game, view }: { game: GameView; view: NeverView }) {
  return (
    <div data-never-scores className="grid shrink-0 grid-cols-2 border-b border-border/60 bg-background/25">
      <Side who="owner" game={game} view={view} />
      <Side who="engram" game={game} view={view} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// The spotlight: the current round.

// One side's answer in the spotlight, turned face up when it comes in; a shot is drunk on the spot.
function Verdict({ who, round, fresh, game }: { who: Who; round: NeverRound; fresh: boolean; game: GameView }) {
  const w = useNeverWords();
  const name = useName();
  const did = who === "owner" ? round.owner : round.engram;
  const t = TONE[who];
  const label = who === "owner" ? w.you : name;
  const line = did === null ? null : who === "owner" ? (did ? w.lineYouDid : w.lineYouDidnt) : fillIn(did ? w.lineDid : w.lineDidnt, { name });
  const verdict = did === null ? null : who === "owner" ? (did ? w.verdictYouDid : w.verdictYouDidnt) : did ? w.verdictDid : w.verdictDidnt;
  return (
    <div
      data-answer={who}
      data-did={did === null ? "waiting" : did ? "yes" : "no"}
      role="group"
      aria-label={line ?? label}
      className={cn(
        "relative flex min-h-[68px] min-w-0 flex-col justify-between gap-1.5 px-3 py-2.5 ring-1 ring-inset transition-colors duration-500 motion-reduce:transition-none",
        did === true ? cn(t.soft, t.ring) : did === false ? "bg-background/45 ring-border/80" : "bg-background/20 ring-border/50",
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
        <span className={cn("size-2 shrink-0", t.dot)} aria-hidden="true" />
        <span className="min-w-0 truncate">{label}</span>
      </span>
      {did === null ? (
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          {who === "engram" && <Thinking />}
          <span className="min-w-0 truncate">{who === "owner" ? w.waitingYou : game.thinking ? `${w.searchingShort}…` : `${w.thinkingShort}…`}</span>
        </span>
      ) : (
        <span key="face" className={cn("flex items-center justify-between gap-2", fresh && "animate-verdict-in motion-reduce:animate-none")}>
          <span aria-hidden="true" className={cn("min-w-0 truncate text-base font-semibold", did ? "text-foreground" : "text-muted-foreground")}>
            {verdict}
          </span>
          {did ? (
            <span className={cn("inline-flex origin-bottom", fresh && "animate-shot-tip motion-reduce:animate-none")}>
              <ShotGlass full pour={fresh} className="h-[26px] w-[20px]" />
            </span>
          ) : (
            <Check className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
        </span>
      )}
      {did === true && fresh && (
        <span aria-hidden="true" data-drinks className={cn("pointer-events-none absolute top-2.5 right-11 text-xs font-bold tabular-nums animate-shot-plus motion-reduce:hidden", t.text)}>
          {w.drinks}
        </span>
      )}
    </div>
  );
}

// The owner's two answers, the big buttons of the round.
function AnswerButtons({ view, count }: { view: NeverView; count: number }) {
  const w = useNeverWords();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const first = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const pane = first.current?.closest("[data-game-pane]");
    if (pane?.contains(pane.ownerDocument.activeElement)) first.current?.focus();
  }, [count, view.can_answer]);
  return (
    <div className="animate-result-in motion-reduce:animate-none">
      <p className="mb-2 text-sm font-medium text-foreground">{w.answerAsk}</p>
      <div role="group" aria-label={w.answerAsk} className="grid grid-cols-2 gap-2">
        <Button ref={first} size="lg" onClick={() => void store.never({ did: true })} disabled={busy} aria-label={w.didLabel} data-action="never-did" className="h-12 min-w-0 px-3 text-[15px] font-semibold">
          <ShotGlass full className="h-[20px] w-[15px]" />
          {w.did}
        </Button>
        <Button size="lg" variant="secondary" onClick={() => void store.never({ did: false })} disabled={busy} aria-label={w.didntLabel} data-action="never-didnt" className="h-12 min-w-0 px-3 text-[15px] font-semibold">
          {w.didnt}
        </Button>
      </div>
    </div>
  );
}

function Spotlight({ game, view, round, at }: { game: GameView; view: NeverView; round: NeverRound; at: number }) {
  const w = useNeverWords();
  const name = useName();
  const open = isOpen(round);
  const ask = open && round.owner === null && view.can_answer && game.status !== "paused";
  const t = TONE[round.by];
  const long = round.text.length > 110;
  // Tracked here, not in each answer: the owner's answer replaces the buttons, so it mounts already answered.
  const fresh = { owner: useArrived(round.owner, `${game.game_id}-${at}-owner`), engram: useArrived(round.engram, `${game.game_id}-${at}-engram`) };
  return (
    <section
      data-never-spot
      data-never-open={open || undefined}
      aria-label={fillIn(w.round, { n: at + 1 })}
      className={cn("relative animate-result-in overflow-hidden bg-gradient-to-b via-background/30 to-background/30 px-4 pt-3.5 pb-4 ring-1 ring-border/70 ring-inset motion-reduce:animate-none", t.wash)}
    >
      <span aria-hidden="true" className={cn("pointer-events-none absolute top-2.5 right-4 font-serif text-[80px] leading-[0.75] select-none", t.quote)}>
        ”
      </span>
      <p className="relative flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground">
        <span className={cn("size-2 shrink-0", t.dot)} aria-hidden="true" />
        <span className="tabular-nums">{fillIn(w.round, { n: at + 1 })}</span>
        <span aria-hidden="true">·</span>
        <span className="min-w-0 truncate">{round.by === "owner" ? w.youWrote : fillIn(w.theyWrote, { name })}</span>
      </p>
      <blockquote data-statement={round.by} className={cn("relative mt-2 font-semibold tracking-[-0.01em] text-pretty break-words text-foreground", long ? "text-[17px] leading-snug" : "text-[21px] leading-[1.28]")}>
        “{round.text}”
      </blockquote>
      <div className="relative mt-4 space-y-2">
        {ask ? (
          <>
            <AnswerButtons view={view} count={view.rounds.length} />
            <Verdict who="engram" round={round} fresh={fresh.engram} game={game} />
          </>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Verdict who="owner" round={round} fresh={fresh.owner} game={game} />
            <Verdict who="engram" round={round} fresh={fresh.engram} game={game} />
          </div>
        )}
      </div>
    </section>
  );
}

// Before the first statement: whose it is.
function FirstCard({ game, view }: { game: GameView; view: NeverView }) {
  const w = useNeverWords();
  const name = useName();
  const mine = view.writer === "owner";
  const t = TONE[view.writer];
  return (
    <section data-never-first={view.writer} className={cn("relative animate-result-in overflow-hidden bg-gradient-to-b via-background/30 to-background/30 px-4 py-5 ring-1 ring-border/70 ring-inset motion-reduce:animate-none", t.wash)}>
      <span aria-hidden="true" className={cn("pointer-events-none absolute top-2.5 right-4 font-serif text-[80px] leading-[0.75] select-none", t.quote)}>
        ”
      </span>
      <div className="relative flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center bg-background/50 ring-1 ring-border/70 ring-inset" aria-hidden="true">
          <ShotGlass full className="h-[24px] w-[18px]" />
        </span>
        <div className="min-w-0">
          {mine ? (
            <>
              <p className="text-base font-semibold text-foreground">{w.firstYou}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{w.firstYouHint}</p>
            </>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              {game.status === "playing" && <Thinking />}
              <span>{fillIn(w.firstThem, { name })}</span>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// The earlier rounds: compact rows, newest first.

function Mark({ who, did }: { who: Who; did: boolean | null }) {
  const w = useNeverWords();
  const name = useName();
  const t = TONE[who];
  const line = did === null ? `${who === "owner" ? w.you : name}: …` : who === "owner" ? (did ? w.lineYouDid : w.lineYouDidnt) : fillIn(did ? w.lineDid : w.lineDidnt, { name });
  return (
    <span data-answer={who} data-did={did === null ? "waiting" : did ? "yes" : "no"} title={line} className={cn("grid size-6 shrink-0 place-items-center ring-1 ring-inset", did ? cn(t.soft, t.ring) : "ring-border/60")}>
      <span className="sr-only">{line}</span>
      {did === true ? <ShotGlass full className="h-[15px] w-[11px]" /> : did === false ? <Check className={cn("size-3.5", t.text, "opacity-70")} aria-hidden="true" /> : <span className="size-1 bg-muted-foreground/60" aria-hidden="true" />}
    </span>
  );
}

function History({ view, skip, all }: { view: NeverView; skip: number | null; all: boolean }) {
  const w = useNeverWords();
  const [open, setOpen] = useState(true);
  const id = useId();
  const past = view.rounds.map((r, i) => ({ r, i })).filter(({ i }) => i !== skip).reverse();
  if (past.length === 0) return null;
  return (
    <section data-never-history aria-label={all ? w.rounds : w.history} className="mt-5">
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="-mx-2 h-auto w-[calc(100%+1rem)] justify-start gap-1.5 px-2 py-1 text-left text-xs font-medium max-md:h-auto max-md:px-2 max-md:text-xs"
      >
        <span>{all ? w.rounds : w.history}</span>
        <span className="tabular-nums">· {past.length}</span>
        <ChevronDown className={cn("ml-auto size-3.5 transition-transform duration-200 motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
      </Button>
      <ol id={id} hidden={!open} className="mt-1 divide-y divide-border/50">
        {open &&
          past.map(({ r, i }) => (
            <li key={i} data-round={i} className="flex items-center gap-3 py-2.5 animate-result-in motion-reduce:animate-none">
              <span className={cn("w-0.5 self-stretch shrink-0", TONE[r.by].dot)} aria-hidden="true" />
              <p className="line-clamp-2 min-w-0 flex-1 text-[13px] leading-snug text-pretty break-words text-foreground/90">{r.text}</p>
              <span className="flex shrink-0 gap-1">
                <Mark who="owner" did={r.owner} />
                <Mark who="engram" did={r.engram} />
              </span>
            </li>
          ))}
      </ol>
    </section>
  );
}

// The pane's body: the spotlight and the earlier rounds while the game goes on, all the rounds once it is over.
export function NeverBoard({ game, view, onEnd }: { game: GameView; view: NeverView; onEnd?: () => void }) {
  const w = useNeverWords();
  const name = useName();
  const live = isLive(game);
  const at = view.rounds.length - 1;
  const spot = live && at >= 0 ? at : null;
  return (
    <div data-never className="flex flex-1 flex-col py-1">
      {spot !== null && <Spotlight key={`${game.game_id}-${spot}`} game={game} view={view} round={view.rounds[spot]} at={spot} />}
      {live && spot === null && <FirstCard game={game} view={view} />}
      <History view={view} skip={spot} all={!live} />
      <div className="mt-auto flex items-start justify-between gap-3 pt-5">
        <Disclosure label={w.rulesLabel} tone="muted" className="min-w-0 flex-1">
          <p data-rules="never_have_i_ever" className="text-xs leading-relaxed text-muted-foreground">
            {fillIn(w.rules, { name })}
          </p>
        </Disclosure>
        {live && onEnd && game.status !== "ready" && (
          <Button variant="ghost" size="sm" onClick={onEnd} data-action="never-end" className="shrink-0">
            <Flag aria-hidden="true" />
            {w.end}
          </Button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// The footer: the owner's statement box on their turn, the engram writing on its own.

function Composer() {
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
    <footer data-never-write className="shrink-0 animate-result-in border-t border-border/60 bg-popover/80 px-4 pt-2.5 pb-3.5 shadow-[0_-16px_28px_-20px_rgb(0_0_0/0.9)] motion-reduce:animate-none">
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[11px]">
        <label htmlFor="never-statement" className="flex min-w-0 items-center gap-1.5 font-medium text-dart-flight">
          <PenLine className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{w.composeHint}</span>
        </label>
        <span aria-live="off" className={cn("shrink-0 tabular-nums", text.length > NEVER_MAX - 20 ? "text-warning" : "text-muted-foreground/70")}>
          {fillIn(w.chars, { n: text.length, max: NEVER_MAX })}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Input
          id="never-statement"
          ref={ref}
          data-never-input
          value={text}
          maxLength={NEVER_MAX}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={keys}
          placeholder={w.placeholder}
          aria-label={w.composeLabel}
          autoComplete="off"
          spellCheck
          className="h-11 flex-1 text-[15px] max-md:rounded-lg"
        />
        <Button size="icon" onClick={() => void send()} disabled={!ready || busy} aria-label={w.sendLabel} title={w.sendLabel} data-action="never-send" className="size-11">
          <SendHorizontal aria-hidden="true" />
        </Button>
      </div>
    </footer>
  );
}

export function NeverComposer({ game, view }: { game: GameView; view: NeverView }) {
  const w = useNeverWords();
  const name = useName();
  if (!isLive(game) || game.status === "paused" || isOpen(view.rounds[view.rounds.length - 1])) return null;
  if (view.can_say) return <Composer key={view.rounds.length} />;
  if (view.writer !== "engram") return null;
  return (
    <footer data-never-waiting className="flex shrink-0 items-center justify-center gap-2.5 border-t border-border/60 bg-popover/80 px-4 py-4">
      <Thinking />
      <p className="text-sm text-muted-foreground">{fillIn(w.writing, { name })}</p>
    </footer>
  );
}

// The status line's words for the game: whose statement it is, and whose answer is awaited.
export function neverStatus(game: GameView, view: NeverView, w: NeverWords, name: string): { text: string; tone: "calm" | "turn" | "wait" } {
  if (game.status === "ready") return game.turn === "owner" ? { text: w.readyYou, tone: "turn" } : { text: fillIn(w.readyThem, { name }), tone: "calm" };
  const last = view.rounds[view.rounds.length - 1];
  const open = isOpen(last);
  if (open && last.owner === null && last.engram === null) return { text: w.answerBoth, tone: "turn" };
  if (open && last.owner === null) return { text: w.answerYou, tone: "turn" };
  if (open) return { text: fillIn(game.thinking ? w.searching : w.answerThem, { name }), tone: "calm" };
  if (view.can_say) return { text: w.sayYou, tone: "turn" };
  return { text: fillIn(w.sayThem, { name }), tone: "calm" };
}

// The statement that made the most shots go down (the latest of a tie); none if nobody drank.
export function mostDaring(view: NeverView): { round: NeverRound; shots: number } | null {
  let best: { round: NeverRound; shots: number } | null = null;
  for (const round of view.rounds) {
    const shots = (round.owner ? 1 : 0) + (round.engram ? 1 : 0);
    if (shots > 0 && (!best || shots >= best.shots)) best = { round, shots };
  }
  return best;
}

// The final screen: the shots each drank, who said enough, the most daring statement, and a new game or a rematch.
export function NeverResult({ game, view }: { game: GameView; view: NeverView }) {
  const w = useNeverWords();
  const name = useName();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const conversation = usePanel((c) => c.state.selected);
  const ended = view.enough === "owner" ? w.endedYou : view.enough === "engram" ? fillIn(w.endedThem, { name }) : w.overTitle;
  const none = view.owner_shots === 0 && view.engram_shots === 0;
  const more = none ? w.overNone : view.owner_shots === view.engram_shots ? w.overTie : view.owner_shots > view.engram_shots ? w.overMoreYou : fillIn(w.overMoreThem, { name });
  const lead: Who | null = view.owner_shots > view.engram_shots ? "owner" : view.engram_shots > view.owner_shots ? "engram" : null;
  const daring = mostDaring(view);
  const tile = (who: Who, n: number) => {
    const t = TONE[who];
    return (
      <div data-never-tally={who} className={cn("relative flex min-w-0 flex-col gap-2.5 overflow-hidden px-3.5 pt-3 pb-3.5 ring-1 ring-inset", lead === who ? cn(t.soft, t.ring) : "bg-background/40 ring-border/70")}>
        <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <span className={cn("size-2 shrink-0", t.dot)} aria-hidden="true" />
          <span className="truncate">{who === "owner" ? w.you : name}</span>
        </span>
        <span className="flex items-baseline gap-1.5">
          <span className="text-4xl leading-none font-semibold text-foreground tabular-nums">{n}</span>
          <span className="text-sm text-muted-foreground">{shotsOf(w, n).unit}</span>
        </span>
        <span aria-hidden="true" className="flex min-h-[18px] flex-wrap gap-[3px]">
          {Array.from({ length: Math.min(n, 12) }, (_, i) => (
            <span key={i} className="inline-flex animate-land-in motion-reduce:animate-none" style={{ animationDelay: `${0.25 + i * 0.07}s` }}>
              <ShotGlass full className="h-[16px] w-[12px]" />
            </span>
          ))}
          {n > 12 && <span className="self-center text-[11px] text-muted-foreground tabular-nums">+{n - 12}</span>}
        </span>
      </div>
    );
  };
  return (
    <section data-result="never" aria-label={w.overTitle} className="mb-5 animate-result-in bg-gradient-to-br from-brand-violet/[0.2] to-brand-cyan/[0.06] p-4 ring-1 ring-brand-violet/40 motion-reduce:animate-none">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center bg-gradient-to-br from-brand-cyan/25 to-brand-cyan/5 ring-1 ring-brand-cyan/30 ring-inset" aria-hidden="true">
          <ShotGlass full className="h-[24px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg leading-tight font-semibold text-foreground" role="status">
            {w.overTitle}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {ended} · {fillIn(w.overStatements, { n: view.rounds.length })}
          </p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {tile("owner", view.owner_shots)}
        {tile("engram", view.engram_shots)}
      </div>
      <p data-never-more className="mt-3 text-center text-sm font-medium text-foreground">
        {more}
      </p>
      {daring && (
        <figure data-never-daring className="mt-4 border-l-2 border-brand-lavender/70 bg-background/35 py-2.5 pr-3 pl-3.5">
          <figcaption className="text-[11px] font-medium tracking-wide text-brand-lavender">{w.daring}</figcaption>
          <blockquote className="mt-1 text-[15px] leading-snug font-semibold text-pretty break-words text-foreground">“{daring.round.text}”</blockquote>
          <p className="mt-1 text-xs text-muted-foreground">
            {daring.round.by === "owner" ? w.youWrote : fillIn(w.theyWrote, { name })} · {fillIn(shotsOf(w, daring.shots).daring, { n: daring.shots })}
          </p>
        </figure>
      )}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button onClick={() => void store.start(game.kind, null, conversation)} disabled={busy} data-action="rematch">
          <RotateCw aria-hidden="true" />
          {w.again}
        </Button>
        <Button variant="secondary" onClick={() => store.show("picker")} data-action="new-game">
          <Play aria-hidden="true" />
          {w.newGame}
        </Button>
      </div>
    </section>
  );
}
