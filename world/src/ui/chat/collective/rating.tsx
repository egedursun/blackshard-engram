import { useEffect, useState } from "react";
import { Clock3, Loader2, Lock, Star } from "lucide-react";

import { useLang, useUi } from "../../i18n";
import { cn } from "../../utils";
import { Tip } from "../../tip";
import { errorOf, useCollectiveApi, type TalkMessage } from "./api";
import { useWords } from "./shared";
import { RULES } from "./words";

const SCORES = Array.from({ length: RULES.ratingMax - RULES.ratingMin + 1 }, (_, i) => RULES.ratingMin + i);

export function rateable(message: TalkMessage | null | undefined): message is TalkMessage {
  return Boolean(message) && message!.state === "answered" && message!.reason !== "silent";
}

function useRating(chat: string, message: TalkMessage, onRated?: (m: TalkMessage) => void) {
  const api = useCollectiveApi();
  const lang = useLang();
  const [value, setValue] = useState<number | null>(message.rating);
  const [by, setBy] = useState(message.ratingBy);
  const [state, setState] = useState(message.ratingState);
  const [hover, setHover] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setValue(message.rating);
    setBy(message.ratingBy);
    setState(message.ratingState);
  }, [message.rating, message.ratingBy, message.ratingState]);
  const closed = state === "closed" || (message.ratingUntil !== null && Date.now() > message.ratingUntil);
  const rate = async (score: number) => {
    if (busy || closed || score === value) return;
    setBusy(true);
    setError(null);
    try {
      const rated = await api.rate(chat, message.id, score);
      setValue(rated.rating);
      setBy(rated.ratingBy);
      setState(rated.ratingState);
      onRated?.(rated);
    } catch (err) {
      setError(errorOf(err, lang));
    } finally {
      setBusy(false);
    }
  };
  return { value, by, state, hover, setHover, busy, error, closed, rate };
}

function Stars({ rating, size, gap }: { rating: ReturnType<typeof useRating>; size: string; gap: string }) {
  const R = useWords().talk.rating;
  const shown = rating.hover ?? rating.value ?? 0;
  return (
    <div role="group" className={cn("flex items-center max-md:gap-0", gap)} onMouseLeave={() => rating.setHover(null)}>
      {SCORES.map((score) => (
        <button
          key={score}
          type="button"
          data-star={score}
          aria-pressed={rating.value === score}
          aria-label={R.star(score)}
          disabled={rating.busy || rating.closed}
          onMouseEnter={() => rating.setHover(score)}
          onFocus={() => rating.setHover(score)}
          onBlur={() => rating.setHover(null)}
          onClick={() => void rating.rate(score)}
          className="grid cursor-pointer place-items-center rounded-md p-0.5 outline-none transition-transform focus-visible:ring-2 focus-visible:ring-ring enabled:hover:scale-110 disabled:cursor-default motion-reduce:transition-none max-md:size-11 max-md:p-0"
        >
          <Star className={cn(size, "transition-colors motion-reduce:transition-none", score <= shown ? "fill-warning text-warning" : "text-muted-foreground/45", rating.hover !== null && score <= shown && "opacity-85")} />
        </button>
      ))}
    </div>
  );
}

function RatingState({ rating }: { rating: ReturnType<typeof useRating> }) {
  const w = useWords();
  const ui = useUi();
  const R = w.talk.rating;
  return (
    <>
      {rating.busy && <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-label={ui.common.loading} />}
      {!rating.busy && rating.state === "pending" && (
        <Tip content={R.pending}>
          <Clock3 className="size-3.5" aria-label={R.pending} />
        </Tip>
      )}
      {!rating.busy && !rating.error && rating.state === "refused" && <span className="text-warning">{R.refused}</span>}
      {rating.closed && (
        <Tip content={R.closed}>
          <Lock className="size-3.5" aria-label={R.closed} />
        </Tip>
      )}
      {rating.error && (
        <span role="alert" className="text-destructive">
          {rating.error}
        </span>
      )}
    </>
  );
}

export function RatingPicker({ chat, message, side = "caller", className, onRated }: { chat: string; message: TalkMessage; side?: "caller" | "provider"; className?: string; onRated?: (m: TalkMessage) => void }) {
  const R = useWords().talk.rating;
  const rating = useRating(chat, message, onRated);
  const label = rating.value === null ? R.group : rating.by === "agent" ? R.agent : rating.by === "clone" ? R.clone : side === "provider" ? R.ownerProvider : R.mine;
  return (
    <div data-rating-picker className={cn("inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-full bg-card/60 py-1 pr-2 pl-3 text-[11.5px] text-muted-foreground ring-1 ring-inset ring-border/60 max-md:rounded-2xl max-md:py-0.5 max-md:pr-1", className)}>
      <Tip content={side === "caller" ? R.hintCaller : R.hintProvider} align="start">
        <span className="cursor-default">{label}</span>
      </Tip>
      <Stars rating={rating} size="size-3.5" gap="gap-0" />
      <RatingState rating={rating} />
    </div>
  );
}

export function RatingStrip({ chat, message, className, onRated }: { chat: string; message: TalkMessage; className?: string; onRated?: (m: TalkMessage) => void }) {
  const R = useWords().talk.rating;
  const rating = useRating(chat, message, onRated);
  const sub = rating.value === null ? R.stripAsk : rating.by === "agent" ? R.stripAgent(rating.value) : R.stripMine(rating.value);
  return (
    <div data-rating-strip className={cn("relative flex flex-wrap items-center gap-x-4 gap-y-2.5 overflow-hidden border-b border-warning/15 bg-gradient-to-r from-warning/[0.09] via-brand-violet/[0.05] to-transparent px-6 py-3", className)}>
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-warning/12 ring-1 ring-inset ring-warning/30">
        <Star className="size-4 fill-warning text-warning" />
      </span>
      <div className="min-w-[12rem] flex-1">
        <p className="text-[13px] font-semibold text-foreground">{R.stripTitle}</p>
        <p className="mt-0.5 text-[11.5px] leading-4 text-muted-foreground">
          {sub}
          <span className="text-muted-foreground/70"> · {R.stripNote}</span>
        </p>
      </div>
      <div className="flex items-center gap-2 text-[11.5px] text-muted-foreground">
        <Stars rating={rating} size="size-6" gap="gap-0.5" />
        <RatingState rating={rating} />
      </div>
    </div>
  );
}
