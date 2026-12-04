import { useMemo } from "react";

import { t } from "@/i18n";
import type { AnswerDto } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import { QUESTION_TREE } from "@/lib/questions";
import { Section } from "@/components/ui/section";

export function PartsCard({ answers, onOpenQuestion }: { answers: Record<string, AnswerDto>; onOpenQuestion: (id: string) => void }) {
  const parts = useMemo(
    () =>
      QUESTION_TREE.map((part) => {
        let answered = 0;
        for (const g of part.groups) for (const q of g.questions) if (answers[q.id]) answered += 1;
        return { id: part.id, title: part.title, total: part.questionCount, answered, firstId: part.groups[0]?.questions[0]?.id };
      }),
    [answers],
  );

  return (
    <Section title={t.overview.parts.title} description={t.overview.parts.description}>
      <ul className="space-y-1">
        {parts.map((p) => {
          const pct = p.total === 0 ? 0 : (p.answered / p.total) * 100;
          return (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => p.firstId && onOpenQuestion(p.firstId)}
                className="group grid w-full cursor-pointer grid-cols-[44px_minmax(0,1fr)_3.5rem] items-center gap-4 rounded-lg px-3 py-2.5 text-left transition-colors outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="font-mono text-[12px] text-muted-foreground">{p.id}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[14.5px] font-medium text-foreground" title={p.title}>
                    {p.title}
                  </span>
                  <span className="mt-2 block h-1 overflow-hidden rounded-full bg-foreground/[0.07]">
                    <span
                      className="block h-full rounded-full bg-gradient-to-r from-brand-violet via-brand-cyan to-brand-pink transition-[width] duration-700 ease-out"
                      style={{ width: `${pct}%` }}
                    />
                  </span>
                </span>
                <span className="text-right font-mono text-[12px] tabular-nums text-muted-foreground group-hover:text-foreground">
                  {formatInteger(p.answered)}/{formatInteger(p.total)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
