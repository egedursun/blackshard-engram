import { memo, useDeferredValue, useMemo, useState, type Ref } from "react";

import { locale, t } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatInteger } from "@/lib/format";
import { ALL_QUESTIONS, TOTAL_QUESTIONS, type Question, type QuestionPart } from "@/lib/questions";
import type { AnswerDto, AnswerStatus } from "@/lib/api";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Text } from "@/components/ui/typography";
import { CoverageMosaic, type MosaicStatus } from "@/components/icons";
import { Select } from "@/components/ui/select";
import { ListToolbar } from "@/components/list-toolbar";
import { DraftBadge } from "@/components/draft-badge";
import { NoResults } from "@/components/ui/no-results";

const RESULT_PAGE = 120;

export const STATUS_STYLE: Record<AnswerStatus, { readonly dot: string; readonly label: string }> = {
  recorded: {
    dot: "bg-warning shadow-[0_0_8px_var(--warning)]",
    get label() {
      return t.questions.status.recorded;
    },
  },
  transcribed: {
    dot: "bg-success shadow-[0_0_8px_var(--success)]",
    get label() {
      return t.questions.status.saved;
    },
  },
  edited: {
    dot: "bg-success shadow-[0_0_8px_var(--success)]",
    get label() {
      return t.questions.status.saved;
    },
  },
};

function StatusDot({ status }: { status: AnswerStatus | undefined }) {
  if (!status) {
    return <span className="block size-2 shrink-0 rounded-full ring-1 ring-inset ring-border" aria-label={t.questions.status.none} />;
  }
  return (
    <span
      className={cn("block size-2 shrink-0 rounded-full", STATUS_STYLE[status].dot)}
      aria-label={STATUS_STYLE[status].label}
      title={STATUS_STYLE[status].label}
    />
  );
}

interface QuestionRowProps {
  question: Question;
  status: AnswerStatus | undefined;
  selected: boolean;
  disabled: boolean;
  draft: boolean;
  onSelect: (id: string) => void;
}

const QuestionRow = memo(function QuestionRow({ question, status, selected, disabled, draft, onSelect }: QuestionRowProps) {
  return (
    <button
      type="button"
      disabled={disabled && !selected}
      onClick={() => onSelect(question.id)}
      aria-current={selected ? "true" : undefined}
      className={cn(
        "group relative flex w-full cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-50",
        selected ? "bg-accent" : "hover:bg-accent/50",
      )}
    >
      {selected && <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-gradient-to-b from-brand-violet to-brand-cyan" />}
      <span className="mt-[7px]">
        <StatusDot status={status} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] leading-none text-muted-foreground">{question.id}</span>
          {draft && <DraftBadge className="-my-1" />}
        </span>
        <span
          className={cn(
            "mt-1.5 line-clamp-2 block text-[13.5px] leading-[1.45]",
            selected ? "text-foreground" : "text-foreground/80 group-hover:text-foreground",
          )}
        >
          {question.text}
        </span>
      </span>
    </button>
  );
});

const SidebarMap = memo(function SidebarMap({
  answers,
  selectedId,
  onSelect,
}: {
  answers: Record<string, AnswerDto>;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const cells = useMemo(
    () => ALL_QUESTIONS.map((q) => ({ id: q.id, label: `${q.id} · ${q.text}`, status: (answers[q.id]?.status ?? "none") as MosaicStatus })),
    [answers],
  );
  const answered = Object.keys(answers).length;
  return (
    <div className="space-y-3 px-1 pt-1">
      <div className="flex items-center justify-between">
        <Text variant="label">{t.questions.sidebar.map}</Text>
        <Text variant="caption" className="tabular-nums">
          {formatInteger(answered)} / {formatInteger(TOTAL_QUESTIONS)}
        </Text>
      </div>
      <CoverageMosaic cells={cells} selectedId={selectedId} onSelect={onSelect} />
      <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-[2px] ring-1 ring-inset ring-foreground/30" />
          {t.questions.status.unanswered}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-[2px] bg-warning" />
          {t.questions.status.recorded}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-[2px] bg-success" />
          {t.questions.status.saved}
        </span>
      </div>
    </div>
  );
});

interface RowContext {
  answers: Record<string, AnswerDto>;
  drafts: ReadonlySet<string>;
  selectedId: string;
  navLocked: boolean;
  onSelect: (id: string) => void;
}

function rowProps(q: Question, ctx: RowContext): QuestionRowProps {
  return {
    question: q,
    status: ctx.answers[q.id]?.status,
    selected: q.id === ctx.selectedId,
    disabled: ctx.navLocked,
    draft: ctx.drafts.has(q.id),
    onSelect: ctx.onSelect,
  };
}

export type StatusFilter = "" | "unanswered" | "recorded" | "saved" | "draft";
export const STATUS_FILTERS: StatusFilter[] = ["", "unanswered", "recorded", "saved", "draft"];

function Results({ matches, ctx, filtered, onClear }: { matches: Question[]; ctx: RowContext; filtered: boolean; onClear: () => void }) {
  const [limit, setLimit] = useState(RESULT_PAGE);
  const rest = matches.length - limit;
  if (matches.length === 0) return <NoResults compact noun={t.common.nouns.question} total={TOTAL_QUESTIONS} filtered={filtered} onClear={onClear} />;
  return (
    <div className="space-y-0.5">
      {matches.slice(0, limit).map((q) => (
        <QuestionRow key={q.id} {...rowProps(q, ctx)} />
      ))}
      {rest > 0 && (
        <div className="px-3 pt-2">
          <Button variant="ghost" size="sm" className="w-full" onClick={() => setLimit((n) => n + RESULT_PAGE)}>
            {t.questions.sidebar.more(Math.min(rest, RESULT_PAGE))}
          </Button>
        </div>
      )}
    </div>
  );
}

function PartTree({ tree, openPart, onOpenPartChange, ctx }: { tree: QuestionPart[]; openPart: string | null; onOpenPartChange: (partId: string | null) => void; ctx: RowContext }) {
  const { answers } = ctx;
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const part of tree) {
      let partTotal = 0;
      for (const group of part.groups) {
        let n = 0;
        for (const q of group.questions) if (answers[q.id]) n += 1;
        map.set(group.key, n);
        partTotal += n;
      }
      map.set(part.id, partTotal);
    }
    return map;
  }, [tree, answers]);

  return (
    <Accordion type="single" collapsible value={openPart ?? ""} onValueChange={(v) => onOpenPartChange(v || null)} className="space-y-1">
      {tree.map((part) => {
        const answered = counts.get(part.id) ?? 0;
        const pct = part.questionCount === 0 ? 0 : (answered / part.questionCount) * 100;
        return (
          <AccordionItem key={part.id} value={part.id} className="rounded-xl border-b-0 bg-background/25">
            <AccordionTrigger className="px-3 py-3">
              <span className="flex min-w-0 flex-1 flex-col gap-2.5">
                <span className="flex items-baseline gap-2">
                  <span className="rounded bg-accent px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground">{part.id}</span>
                  <span className="text-[15px] leading-snug font-semibold tracking-[-0.01em] text-foreground">{part.title}</span>
                </span>
                <span className="flex items-center gap-3 text-[12px] font-normal text-muted-foreground">
                  <Progress value={pct} className="h-1 flex-1" />
                  <span className="shrink-0 tabular-nums">
                    {answered}/{part.questionCount}
                  </span>
                </span>
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <div className="space-y-4 px-1.5 pt-1 pb-3">
                {part.groups.map((group) => (
                  <div key={group.key}>
                    <div className="mt-1 flex items-center justify-between gap-3 border-l-2 border-brand-violet/60 py-1.5 pr-2.5 pl-3">
                      <span className="text-[13px] leading-snug font-semibold text-foreground">{group.name}</span>
                      <span className="shrink-0 text-[11px] font-medium text-muted-foreground tabular-nums">
                        {counts.get(group.key) ?? 0}/{group.questions.length}
                      </span>
                    </div>
                    <div className="space-y-0.5">
                      {group.questions.map((q) => (
                        <QuestionRow key={q.id} {...rowProps(q, ctx)} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </AccordionContent>
          </AccordionItem>
        );
      })}
    </Accordion>
  );
}

interface SidebarProps {
  tree: QuestionPart[];
  answers: Record<string, AnswerDto>;
  drafts: ReadonlySet<string>;
  selectedId: string;
  onSelect: (id: string) => void;
  query: string;
  onQueryChange: (q: string) => void;
  status: StatusFilter;
  onStatusChange: (status: StatusFilter) => void;
  part: string;
  onPartChange: (part: string) => void;
  openPart: string | null;
  onOpenPartChange: (partId: string | null) => void;
  navLocked: boolean;
  listViewportRef?: Ref<HTMLDivElement>;
}

function statusOf(q: Question, answers: Record<string, AnswerDto>): "recorded" | "saved" | null {
  const status = answers[q.id]?.status;
  if (!status) return null;
  return status === "recorded" ? "recorded" : "saved";
}

export function QuestionSidebar({ tree, answers, drafts, selectedId, onSelect, query, onQueryChange, status, onStatusChange, part, onPartChange, openPart, onOpenPartChange, navLocked, listViewportRef }: SidebarProps) {
  const deferredQuery = useDeferredValue(query);
  const normalizedQuery = deferredQuery.trim().toLocaleLowerCase(locale());
  const ctx: RowContext = { answers, drafts, selectedId, navLocked, onSelect };
  const filterCount = (status ? 1 : 0) + (part ? 1 : 0);
  const active = normalizedQuery !== "" || filterCount > 0;

  const matches = useMemo(() => {
    if (!active) return [];
    const lang = locale();
    return ALL_QUESTIONS.filter((q) => {
      if (part && q.partId !== part) return false;
      if (status === "unanswered" && answers[q.id]) return false;
      if (status === "draft" && !drafts.has(q.id)) return false;
      if ((status === "recorded" || status === "saved") && statusOf(q, answers) !== status) return false;
      if (!normalizedQuery) return true;
      return q.id.toLocaleLowerCase(lang).includes(normalizedQuery) || q.text.toLocaleLowerCase(lang).includes(normalizedQuery) || q.group.toLocaleLowerCase(lang).includes(normalizedQuery);
    });
  }, [active, part, status, normalizedQuery, answers, drafts]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="shrink-0">
        <ListToolbar
          query={query}
          onQueryChange={onQueryChange}
          placeholder={t.questions.sidebar.searchPlaceholder}
          searchLabel={t.questions.sidebar.searchLabel}
          filters={{
            active: filterCount,
            children: (
              <div className="grid grid-cols-2 gap-2">
                <Select aria-label={t.questions.sidebar.filterByStatus} value={status} onChange={(e) => onStatusChange(e.target.value as StatusFilter)} className="h-9 text-[13px]">
                  {STATUS_FILTERS.map((s) => (
                    <option key={s || "all"} value={s}>
                      {t.questions.sidebar.statuses[s || "all"]}
                    </option>
                  ))}
                </Select>
                <Select aria-label={t.questions.sidebar.filterByPart} value={part} onChange={(e) => onPartChange(e.target.value)} className="h-9 text-[13px]">
                  <option value="">{t.questions.sidebar.allParts}</option>
                  {tree.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id} · {p.title}
                    </option>
                  ))}
                </Select>
              </div>
            ),
          }}
          status={active ? t.questions.sidebar.countFiltered(matches.length, TOTAL_QUESTIONS) : t.questions.sidebar.count(TOTAL_QUESTIONS)}
          onClear={
            filterCount > 0
              ? () => {
                  onStatusChange("");
                  onPartChange("");
                }
              : null
          }
        />
      </div>

      <div ref={listViewportRef} className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 scrollbar-thin">
        <SidebarMap answers={answers} selectedId={selectedId} onSelect={onSelect} />
        <div className="py-3">{active ? <Results
              key={`${normalizedQuery}|${status}|${part}`}
              matches={matches}
              ctx={ctx}
              filtered={filterCount > 0}
              onClear={() => {
                onQueryChange("");
                onStatusChange("");
                onPartChange("");
              }}
            /> : <PartTree tree={tree} openPart={openPart} onOpenPartChange={onOpenPartChange} ctx={ctx} />}</div>
      </div>
    </div>
  );
}
