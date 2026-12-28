import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { ArrowLeft, ArrowRight, Check, Loader2, MessageCircleQuestion } from "lucide-react";

import { Button } from "../button";
import { useUi } from "../i18n";
import { InlineError } from "../inline-error";
import { cn } from "../utils";
import { Markdown } from "./markdown";

export type AskChoice = { label: string; description: string | null; preview: string | null };
export type AskItem = { question: string; header: string | null; options: AskChoice[]; multi_select: boolean };
export type AskReply = { choices: string[]; other: string | null };
export type AskAnswer = { answers: AskReply[] };
export type AskedQuestion = { id: string; questions: AskItem[] };

const STEP: Record<string, number | "first" | "last"> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: "first", End: "last" };

function tabKeyTarget(key: string, at: number, enabled: boolean[]): number | null {
  const step = STEP[key];
  const n = enabled.length;
  if (step === undefined || n === 0) return null;
  if (step === "first") return enabled.findIndex(Boolean) >= 0 ? enabled.findIndex(Boolean) : null;
  if (step === "last") {
    for (let i = n - 1; i >= 0; i--) if (enabled[i]) return i;
    return null;
  }
  for (let k = 1; k <= n; k++) {
    const i = (((at + step * k) % n) + n) % n;
    if (enabled[i]) return i;
  }
  return null;
}

function onTabKeys(e: KeyboardEvent<HTMLElement>, at: number, enabled: boolean[], select: (index: number) => void) {
  const next = tabKeyTarget(e.key, at, enabled);
  if (next === null) return;
  e.preventDefault();
  select(next);
  e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
}

const EMPTY: AskReply = { choices: [], other: null };

function answered(reply: AskReply | undefined): boolean {
  return Boolean(reply && (reply.choices.length > 0 || (reply.other ?? "").trim().length > 0));
}

function OptionRow({ item, label, description, on, onPick, onFocus, disabled }: { item: AskItem; label: string; description: string | null; on: boolean; onPick: () => void; onFocus: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      role={item.multi_select ? "checkbox" : "radio"}
      aria-checked={on}
      disabled={disabled}
      onClick={onPick}
      data-question-option={label}
      onMouseEnter={onFocus}
      onFocus={onFocus}
      className={cn(
        "flex w-full cursor-pointer items-start gap-2.5 rounded-lg bg-background/60 px-3 py-2 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60",
        on ? "bg-brand-violet/10 ring-brand-violet/60" : "ring-border/60 hover:bg-accent/60",
      )}
    >
      <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center ring-1 ring-inset", item.multi_select ? "rounded" : "rounded-full", on ? "bg-primary-from text-primary-foreground ring-primary-from" : "ring-border")}>{on && <Check className="size-3" />}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-medium text-foreground">{label}</span>
        {description && <span className="block text-[12px] leading-5 text-muted-foreground">{description}</span>}
      </span>
    </button>
  );
}

export function QuestionBar({ question, waiting, name, onAnswer }: { question: AskedQuestion; waiting: number; name: string; onAnswer: (id: string, answer: AskAnswer) => Promise<string | null> }) {
  const L = useUi().questions;
  const items = question.questions;
  const single = items.length === 1;
  const [step, setStep] = useState(0);
  const [replies, setReplies] = useState<AskReply[]>(() => items.map(() => EMPTY));
  const [focused, setFocused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const count = items.length;
  useEffect(() => {
    setStep(0);
    setReplies(Array.from({ length: count }, () => EMPTY));
    setFocused(null);
    setBusy(false);
    setError(null);
  }, [question.id, count]);

  const item = items[step];
  const reply = replies[step] ?? EMPTY;
  const done = replies.every(answered);
  const reviewing = !single && step >= items.length;
  const previewOf = useMemo(() => {
    if (!item || item.multi_select) return null;
    const label = focused ?? reply.choices[0] ?? null;
    const shown = item.options.find((o) => o.label === label && o.preview) ?? item.options.find((o) => o.preview);
    return item.options.some((o) => o.preview) ? (shown ?? null) : null;
  }, [item, focused, reply.choices]);

  const send = async (value: AskReply[]) => {
    setBusy(true);
    setError(null);
    const failed = await onAnswer(question.id, { answers: value });
    if (failed) {
      setError(failed);
      setBusy(false);
    }
  };

  const update = (change: (current: AskReply) => AskReply) => {
    let all: AskReply[] = [];
    setReplies((list) => {
      all = list.map((r, i) => (i === step ? change(r) : r));
      return all;
    });
    return all;
  };

  const advance = (all: AskReply[]) => {
    if (single) {
      void send(all);
      return;
    }
    setFocused(null);
    const nextOpen = all.findIndex((r, i) => i > step && !answered(r));
    setStep(nextOpen >= 0 ? nextOpen : items.length);
  };

  const pick = (label: string) => {
    if (busy || !item) return;
    if (item.multi_select) {
      update((r) => ({ ...r, choices: r.choices.includes(label) ? r.choices.filter((x) => x !== label) : [...r.choices, label] }));
      return;
    }
    const all = replies.map((r, i) => (i === step ? { choices: [label], other: null } : r));
    setReplies(all);
    advance(all);
  };

  const typed = (reply.other ?? "").trim();
  const canNext = item ? (item.multi_select ? reply.choices.length > 0 || typed.length > 0 : typed.length > 0) : false;

  return (
    <div role="dialog" aria-labelledby={reviewing ? `question-title-${question.id}` : `question-${question.id}`} data-question-bar className="animate-panel-in overflow-hidden rounded-xl bg-brand-violet/[0.07] ring-1 ring-inset ring-brand-violet/35 motion-reduce:animate-none">
      <div className="flex items-center gap-3 px-3.5 pt-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <MessageCircleQuestion className="size-4" />
        </span>
        <p id={`question-title-${question.id}`} data-question-title className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">
          {L.title(name)}
          {waiting > 1 && ` · ${L.waiting(waiting)}`}
        </p>
      </div>
      {!single && (
        <div
          role="tablist"
          aria-label={L.title(name)}
          className="mt-2.5 flex flex-wrap gap-1.5 px-3.5"
          onKeyDown={(e) =>
            onTabKeys(e, step, [...items.map(() => !busy), !busy && done], (i) => {
              if (i < items.length) setFocused(null);
              setStep(i);
            })
          }
        >
          {items.map((q, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={step === i}
              tabIndex={step === i ? 0 : -1}
              disabled={busy}
              data-question-tab={i}
              onClick={() => {
                setFocused(null);
                setStep(i);
              }}
              className={cn(
                "flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                step === i ? "bg-brand-violet/20 text-foreground ring-brand-violet/50" : "bg-background/50 text-muted-foreground ring-border/60 hover:text-foreground",
              )}
            >
              {answered(replies[i]) ? <Check className="size-3.5 text-success" /> : <span className="text-[11px] tabular-nums">{i + 1}</span>}
              <span className="max-w-[9rem] truncate">{q.header ?? L.numbered(i + 1)}</span>
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={reviewing}
            tabIndex={reviewing ? 0 : -1}
            disabled={busy || !done}
            data-question-review
            onClick={() => setStep(items.length)}
            className={cn(
              "flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
              reviewing ? "bg-brand-violet/20 text-foreground ring-brand-violet/50" : "bg-background/50 text-muted-foreground ring-border/60 hover:text-foreground",
            )}
          >
            {L.review}
          </button>
        </div>
      )}

      {reviewing ? (
        <div className="space-y-2 px-3.5 pt-3">
          {items.map((q, i) => (
            <button key={i} type="button" onClick={() => setStep(i)} disabled={busy} data-question-summary={i} className="block w-full cursor-pointer rounded-lg bg-background/60 px-3 py-2 text-left ring-1 ring-inset ring-border/60 outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring">
              <span className="block text-[12px] text-muted-foreground">{q.question}</span>
              <span className="mt-0.5 block text-[13.5px] font-medium text-foreground">{[...replies[i].choices, ...(replies[i].other?.trim() ? [replies[i].other!.trim()] : [])].join(", ")}</span>
            </button>
          ))}
        </div>
      ) : (
        item && (
          <div className="px-3.5 pt-2.5">
            <p id={`question-${question.id}`} data-question-text className="text-[14px] leading-6 font-semibold text-foreground [overflow-wrap:anywhere]">
              {item.question}
            </p>
            <p className="mb-2 text-[11.5px] text-muted-foreground">{item.multi_select ? L.pickMany : L.pickOne}</p>
            <div className={cn(previewOf && "grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]")}>
              <div role={item.multi_select ? "group" : "radiogroup"} aria-labelledby={`question-${question.id}`} className="space-y-1.5">
                {item.options.map((option) => (
                  <OptionRow key={option.label} item={item} label={option.label} description={option.description} on={reply.choices.includes(option.label)} onPick={() => pick(option.label)} onFocus={() => setFocused(option.label)} disabled={busy} />
                ))}
              </div>
              {previewOf?.preview && (
                <div className="max-h-64 overflow-y-auto rounded-lg bg-background/70 px-3 py-2.5 ring-1 ring-inset ring-border/60 scrollbar-thin" aria-label={L.preview(previewOf.label)}>
                  <Markdown text={previewOf.preview} className="text-[13px] leading-6" />
                </div>
              )}
            </div>
          </div>
        )
      )}

      <InlineError message={error} className="px-3.5 pt-2.5" />
      <form
        className="flex flex-wrap items-center gap-2 px-3.5 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          if (reviewing) {
            if (done) void send(replies);
            return;
          }
          if (!canNext) return;
          const all = replies.map((r, i) => (i === step ? { choices: item?.multi_select ? r.choices : [], other: typed || null } : r));
          setReplies(all);
          advance(all);
        }}
      >
        {!single && (
          <Button type="button" size="sm" variant="ghost" disabled={busy || step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))} aria-label={L.back} data-question-back>
            <ArrowLeft />
          </Button>
        )}
        {!reviewing && (
          <input
            value={reply.other ?? ""}
            disabled={busy}
            onChange={(e) => {
              const other = e.target.value;
              update((r) => ({ choices: item?.multi_select ? r.choices : [], other }));
            }}
            placeholder={L.otherPlaceholder}
            aria-label={L.other}
            data-question-other
            className="h-8 min-w-0 flex-1 rounded-lg bg-background/70 px-3 text-[13px] text-foreground ring-1 ring-inset ring-border/60 outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
          />
        )}
        {reviewing && <span className="min-w-0 flex-1" />}
        <Button size="sm" type="submit" disabled={busy || (reviewing ? !done : !canNext)} data-question-send>
          {busy && <Loader2 className="animate-spin" />}
          {reviewing || single ? L.send : <>{L.next} <ArrowRight /></>}
        </Button>
      </form>
    </div>
  );
}
