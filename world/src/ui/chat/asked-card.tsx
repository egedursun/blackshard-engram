import { CornerDownRight, MessageCircleQuestion } from "lucide-react";

import { useUi } from "../i18n";
import { cn } from "../utils";
import { parseJson } from "./tool-results";

export type AskedStep = { name: string; status: string; input: string; result: string | null };

export function askedOf(step: AskedStep): { question: string; answer: string | null }[] {
  const input = (parseJson(step.input) ?? {}) as { questions?: { question?: unknown }[]; question?: unknown };
  const asked: string[] = Array.isArray(input.questions) ? input.questions.map((q) => (typeof q?.question === "string" ? q.question : "")).filter(Boolean) : typeof input.question === "string" ? [input.question] : [];
  const result = step.status === "done" ? ((parseJson(step.result) as { answers?: { answer?: unknown }[] } | null) ?? null) : null;
  const answers = Array.isArray(result?.answers) ? result.answers : [];
  return asked.map((question, i) => ({ question, answer: typeof answers[i]?.answer === "string" && answers[i].answer ? (answers[i].answer as string) : null }));
}

export function AskedCard({ step }: { step: AskedStep }) {
  const L = useUi().questions;
  const asked = askedOf(step);
  if (asked.length === 0) return null;
  return (
    <div data-asked-card className="space-y-2.5 rounded-xl bg-background/40 px-3.5 py-2.5 ring-1 ring-inset ring-border/60">
      {asked.map(({ question, answer }, i) => (
        <div key={i} data-asked={answer ? "answered" : "unanswered"}>
          <p className="flex items-start gap-2 text-[13px] leading-5 text-foreground/85">
            <MessageCircleQuestion className="mt-0.5 size-4 shrink-0 text-brand-lavender" aria-hidden="true" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{question}</span>
          </p>
          <p className={cn("mt-1 flex items-start gap-2 pl-0.5 text-[12.5px] leading-5", answer ? "text-foreground" : "text-muted-foreground italic")}>
            <CornerDownRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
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
      ))}
    </div>
  );
}
