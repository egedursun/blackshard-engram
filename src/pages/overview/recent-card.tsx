import { useMemo } from "react";

import { t } from "@/i18n";
import type { AnswerDto, AnswerStatus, MemoryDto, WritingDto } from "@/lib/api";
import { formatClock } from "@/lib/format";
import { memoryLabel } from "@/lib/memory-when";
import { QUESTION_BY_ID, questionNumber } from "@/lib/questions";
import { CATEGORY_BY_KEY, writingHeadline } from "@/lib/writings";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { STATUS_STYLE } from "@/components/question-sidebar";

const LIMIT = 7;

interface RecentItem {
  key: string;
  kind: "answer" | "memory" | "writing";
  target: string;
  label: string;
  text: string;
  status: AnswerStatus | null;
  meta: string;
  updatedAt: number;
}

interface Props {
  answers: Record<string, AnswerDto>;
  memories: MemoryDto[];
  writings: WritingDto[];
  onOpenQuestion: (id: string) => void;
  onOpenMemory: (id: string) => void;
  onOpenWriting: (id: string) => void;
}

function newest<T extends { updatedAt: number }>(items: Iterable<T>): T[] {
  const out: T[] = [];
  for (const item of items) {
    if (out.length === LIMIT && item.updatedAt <= out[LIMIT - 1].updatedAt) continue;
    out.push(item);
    out.sort((a, b) => b.updatedAt - a.updatedAt);
    if (out.length > LIMIT) out.pop();
  }
  return out;
}

export function RecentCard({ answers, memories, writings, onOpenQuestion, onOpenMemory, onOpenWriting }: Props) {
  const r = t.overview.recent;
  const items = useMemo<RecentItem[]>(() => {
    const fromAnswers = newest(Object.values(answers)).map<RecentItem>((a) => ({
      key: `a-${a.questionId}`,
      kind: "answer",
      target: a.questionId,
      label: questionNumber(a.questionId),
      text: QUESTION_BY_ID.get(a.questionId)?.text ?? "",
      status: a.status,
      meta: a.hasAudio ? formatClock(a.durationMs) : r.textOnly,
      updatedAt: a.updatedAt,
    }));
    const fromMemories = newest(memories).map<RecentItem>((m) => ({
      key: `m-${m.id}`,
      kind: "memory",
      target: m.id,
      label: memoryLabel(m),
      text: m.editedText ?? m.rawText ?? r.noText,
      status: m.status,
      meta: m.hasAudio ? formatClock(m.durationMs) : r.textOnly,
      updatedAt: m.updatedAt,
    }));
    const fromWritings = newest(writings).map<RecentItem>((w) => ({
      key: `w-${w.id}`,
      kind: "writing",
      target: w.id,
      label: CATEGORY_BY_KEY.get(w.category)?.label ?? t.overview.photoKinds.writing,
      text: writingHeadline(w) || t.overview.writings.untitled,
      status: null,
      meta: t.overview.writings.words(w.wordCount),
      updatedAt: w.updatedAt,
    }));
    return [...fromAnswers, ...fromMemories, ...fromWritings].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, LIMIT);
  }, [answers, memories, writings, r]);

  function open(item: RecentItem) {
    if (item.kind === "answer") onOpenQuestion(item.target);
    else if (item.kind === "memory") onOpenMemory(item.target);
    else onOpenWriting(item.target);
  }

  return (
    <Section title={r.title} description={r.description}>
      {items.length === 0 ? (
        <Text variant="small" className="py-4 text-center">
          {r.empty}
        </Text>
      ) : (
        <ul className="-mx-1 space-y-0.5">
          {items.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                onClick={() => open(item)}
                className="flex w-full cursor-pointer flex-col gap-1.5 rounded-lg px-3 py-2.5 text-left transition-colors outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2 text-[11.5px] text-muted-foreground tabular-nums">
                    <span className="truncate">{item.label}</span>
                    {item.kind === "memory" && <span className="shrink-0 text-brand-lavender">{r.memory}</span>}
                    {item.kind === "writing" && <span className="shrink-0 text-brand-cyan">{r.writing}</span>}
                  </span>
                  {item.status && (
                    <Badge variant="outline" className="shrink-0 gap-1.5 px-2 py-0 text-[11px]">
                      <span className={cn("size-1.5 rounded-full", STATUS_STYLE[item.status].dot)} />
                      {STATUS_STYLE[item.status].label}
                    </Badge>
                  )}
                </span>
                <span className="line-clamp-2 text-[13px] leading-snug break-words text-foreground/85">{item.text}</span>
                <span className="text-[11px] text-muted-foreground tabular-nums">{item.meta}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
