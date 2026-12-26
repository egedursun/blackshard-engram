import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Check, CornerDownRight, Loader2, MessageCircleQuestion } from "lucide-react";

import { t } from "@/i18n";
import { api, type ChatQuestion, type ChatToolBlock, type QuestionAnswer, type QuestionItem, type QuestionReply } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Markdown } from "@/components/chat/markdown";
import { parseJson } from "@/components/chat/trace/tool-results";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/ui/inline-error";
import { useAction } from "@/lib/use-action";
import { onTabKeys } from "@/components/ui/tab-keys";

export function useQuestions(sessionId: string | null) {
  const [all, setAll] = useState<ChatQuestion[]>([]);
  const load = useAction();
  const { run } = load;

  const reload = useCallback(() => {
    void run(() => api.chatQuestions().then(setAll));
  }, [run]);

  useEffect(() => {
    let cancelled = false;
    reload();
    let unlisten: (() => void) | undefined;
    api
      .onChatQuestion((q) => setAll((list) => (q.status === "pending" ? [...list.filter((x) => x.id !== q.id), q] : list.filter((x) => x.id !== q.id))))
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [reload]);

  const answer = useCallback(async (id: string, value: QuestionAnswer) => {
    const sent = await api.chatQuestionAnswer(id, value);
    if (sent) setAll((list) => list.filter((x) => x.id !== id));
    return sent;
  }, []);

  return { pending: all.filter((q) => q.sessionId === sessionId), others: all.filter((q) => q.sessionId !== sessionId), answer, error: load.error, reload };
}

const EMPTY: QuestionReply = { choices: [], other: null };

function answered(reply: QuestionReply | undefined): boolean {
  return Boolean(reply && (reply.choices.length > 0 || (reply.other ?? "").trim().length > 0));
}

function OptionRow({ item, label, description, on, onPick, onFocus, disabled }: { item: QuestionItem; label: string; description: string | null; on: boolean; onPick: () => void; onFocus: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      role={item.multiSelect ? "checkbox" : "radio"}
      aria-checked={on}
      disabled={disabled}
      onClick={onPick}
      onMouseEnter={onFocus}
      onFocus={onFocus}
      className={cn(
        "flex w-full cursor-pointer items-start gap-2.5 rounded-lg bg-background/60 px-3 py-2 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60",
        on ? "bg-brand-violet/10 ring-brand-violet/60" : "ring-border/60 hover:bg-accent/60",
      )}
    >
      <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center ring-1 ring-inset", item.multiSelect ? "rounded" : "rounded-full", on ? "bg-primary-from text-primary-foreground ring-primary-from" : "ring-border")}>{on && <Check className="size-3" />}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-medium text-foreground">{label}</span>
        {description && <span className="block text-[12px] leading-5 text-muted-foreground">{description}</span>}
      </span>
    </button>
  );
}

export function QuestionBar({ question, waiting, name, onAnswer }: { question: ChatQuestion; waiting: number; name: string; onAnswer: (id: string, answer: QuestionAnswer) => Promise<boolean> }) {
  const L = t.chat.questions;
  const items = question.questions;
  const single = items.length === 1;
  const [step, setStep] = useState(0);
  const [replies, setReplies] = useState<QuestionReply[]>(() => items.map(() => EMPTY));
  const [focused, setFocused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const action = useAction();
  const { clear } = action;

  const count = items.length;
  useEffect(() => {
    setStep(0);
    setReplies(Array.from({ length: count }, () => EMPTY));
    setFocused(null);
    setBusy(false);
    clear();
  }, [question.id, count, clear]);

  const item = items[step];
  const reply = replies[step] ?? EMPTY;
  const done = replies.every(answered);
  const reviewing = !single && step >= items.length;
  const previewOf = useMemo(() => {
    if (!item || item.multiSelect) return null;
    const label = focused ?? reply.choices[0] ?? null;
    const shown = item.options.find((o) => o.label === label && o.preview) ?? item.options.find((o) => o.preview);
    return item.options.some((o) => o.preview) ? (shown ?? null) : null;
  }, [item, focused, reply.choices]);

  const send = async (value: QuestionReply[]) => {
    setBusy(true);
    let sent = false;
    await action.run(async () => {
      sent = await onAnswer(question.id, { answers: value });
    });
    if (!sent) setBusy(false);
  };

  const update = (change: (current: QuestionReply) => QuestionReply) => {
    let all: QuestionReply[] = [];
    setReplies((list) => {
      all = list.map((r, i) => (i === step ? change(r) : r));
      return all;
    });
    return all;
  };

  const advance = (all: QuestionReply[]) => {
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
    if (item.multiSelect) {
      update((r) => ({ ...r, choices: r.choices.includes(label) ? r.choices.filter((x) => x !== label) : [...r.choices, label] }));
      return;
    }
    const all = replies.map((r, i) => (i === step ? { choices: [label], other: null } : r));
    setReplies(all);
    advance(all);
  };

  const typed = (reply.other ?? "").trim();
  const canNext = item ? (item.multiSelect ? reply.choices.length > 0 || typed.length > 0 : typed.length > 0) : false;

  return (
    <div role="dialog" aria-labelledby={`question-${question.id}`} className="animate-panel-in overflow-hidden rounded-xl bg-brand-violet/[0.07] ring-1 ring-inset ring-brand-violet/35 motion-reduce:animate-none">
      <div className="flex items-center gap-3 px-3.5 pt-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <MessageCircleQuestion className="size-4" />
        </span>
        <p className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">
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
            <button key={i} type="button" onClick={() => setStep(i)} disabled={busy} className="block w-full cursor-pointer rounded-lg bg-background/60 px-3 py-2 text-left ring-1 ring-inset ring-border/60 outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring">
              <span className="block text-[12px] text-muted-foreground">{q.question}</span>
              <span className="mt-0.5 block text-[13.5px] font-medium text-foreground">{[...replies[i].choices, ...(replies[i].other?.trim() ? [replies[i].other!.trim()] : [])].join(", ")}</span>
            </button>
          ))}
        </div>
      ) : (
        item && (
          <div className="px-3.5 pt-2.5">
            <p id={`question-${question.id}`} className="text-[14px] leading-6 font-semibold text-foreground [overflow-wrap:anywhere]">
              {item.question}
            </p>
            <p className="mb-2 text-[11.5px] text-muted-foreground">{item.multiSelect ? L.pickMany : L.pickOne}</p>
            <div className={cn(previewOf && "grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]")}>
              <div role={item.multiSelect ? "group" : "radiogroup"} aria-labelledby={`question-${question.id}`} className="space-y-1.5">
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

      <InlineError message={action.error} className="px-3.5 pt-2.5" />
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
          const all = replies.map((r, i) => (i === step ? { choices: item?.multiSelect ? r.choices : [], other: typed || null } : r));
          setReplies(all);
          advance(all);
        }}
      >
        {!single && (
          <Button type="button" size="sm" variant="ghost" disabled={busy || step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))} aria-label={t.common.back}>
            <ArrowLeft />
          </Button>
        )}
        {!reviewing && (
          <input
            value={reply.other ?? ""}
            disabled={busy}
            onChange={(e) => {
              const other = e.target.value;
              update((r) => ({ choices: item?.multiSelect ? r.choices : [], other }));
            }}
            placeholder={L.otherPlaceholder}
            aria-label={L.other}
            className="h-8 min-w-0 flex-1 rounded-lg bg-background/70 px-3 text-[13px] text-foreground ring-1 ring-inset ring-border/60 outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
          />
        )}
        {reviewing && <span className="min-w-0 flex-1" />}
        <Button size="sm" type="submit" disabled={busy || (reviewing ? !done : !canNext)}>
          {busy && <Loader2 className="animate-spin" />}
          {reviewing || single ? L.send : <>{L.next} <ArrowRight /></>}
        </Button>
      </form>
    </div>
  );
}

export function AskedCard({ block }: { block: ChatToolBlock }) {
  const L = t.chat.questions;
  const input = (block.input ?? {}) as { questions?: { question?: unknown }[]; question?: unknown };
  const asked: string[] = Array.isArray(input.questions) ? input.questions.map((q) => (typeof q?.question === "string" ? q.question : "")).filter(Boolean) : typeof input.question === "string" ? [input.question] : [];
  const result = block.status === "done" ? ((parseJson(block.result) as { answers?: { question?: unknown; answer?: unknown }[] } | null) ?? null) : null;
  const answers = Array.isArray(result?.answers) ? result.answers : [];
  if (asked.length === 0) return null;
  return (
    <div className="space-y-2.5 rounded-xl bg-background/40 px-3.5 py-2.5 ring-1 ring-inset ring-border/60">
      {asked.map((question, i) => {
        const answer = typeof answers[i]?.answer === "string" ? (answers[i].answer as string) : null;
        return (
          <div key={i}>
            <p className="flex items-start gap-2 text-[13px] leading-5 text-foreground/85">
              <MessageCircleQuestion className="mt-0.5 size-4 shrink-0 text-brand-lavender" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{question}</span>
            </p>
            <p className={cn("mt-1 flex items-start gap-2 pl-0.5 text-[12.5px] leading-5", answer ? "text-foreground" : "text-muted-foreground italic")}>
              <CornerDownRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {answer ? (
                  <>
                    <span className="text-muted-foreground">{L.answer}: </span>
                    {answer}
                  </>
                ) : (
                  L.unanswered
                )}
              </span>
            </p>
          </div>
        );
      })}
    </div>
  );
}
