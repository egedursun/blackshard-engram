import { memo, useMemo } from "react";

import { locale, t } from "@/i18n";
import type { MemoryDto } from "@/lib/api";
import { spanContext, whenLabel } from "@/lib/memory-when";
import { cn } from "@/lib/utils";
import { DraftBadge } from "@/components/draft-badge";
import { Mic } from "lucide-react";

import { parseDay } from "./dates";

function previewText(m: MemoryDto): string {
  const text = m.editedText ?? m.rawText;
  if (text) return text;
  return m.status === "recorded" ? t.memories.recordedOnly : "";
}

interface RowProps {
  memory: MemoryDto;
  weekday: Intl.DateTimeFormat;
  birthDate: string | null;
  active: boolean;
  disabled: boolean;
  draft: boolean;
  onSelect: (id: string) => void;
}

const MemoryRow = memo(function MemoryRow({ memory, weekday, birthDate, active, disabled, draft, onSelect }: RowProps) {
  const preview = previewText(memory);
  const exact = memory.precision === "day";
  const detail = exact
    ? weekday.format(parseDay(memory.dateFrom))
    : [t.memories.page.approximate, spanContext(memory.when, { from: memory.dateFrom, to: memory.dateTo }, birthDate)].filter(Boolean).join(" · ");
  const recordedOnly = memory.status === "recorded" && !(memory.editedText ?? memory.rawText);
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(memory.id)}
        disabled={disabled}
        aria-current={active ? "true" : undefined}
        className={cn(
          "group relative flex w-full cursor-pointer flex-col gap-0.5 px-3.5 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
          active ? "bg-accent" : "hover:bg-accent/50",
        )}
      >
        {active && <span className="absolute inset-y-2.5 left-0 w-[3px] rounded-full bg-gradient-to-b from-brand-violet to-brand-cyan" />}
        <span className="flex items-baseline gap-2">
          <span className="shrink-0 text-[13.5px] font-medium text-foreground">{whenLabel(memory.when)}</span>
          <span className={cn("min-w-0 truncate text-[12px]", exact ? "text-muted-foreground" : "text-brand-lavender/90")} title={detail || undefined}>{detail}</span>
          {draft && <DraftBadge className="-my-1 ml-auto shrink-0" />}
        </span>
        {preview && (
          <span className={cn("flex items-start gap-1.5 text-[13px] leading-5", recordedOnly ? "text-warning" : active ? "text-foreground/85" : "text-muted-foreground")}>
            {recordedOnly && <Mic className="mt-[3px] size-3.5 shrink-0" aria-hidden="true" />}
            <span className={cn("min-w-0", !recordedOnly && "truncate")} title={recordedOnly ? undefined : preview || undefined}>{preview}</span>
          </span>
        )}
      </button>
    </li>
  );
});

export function MemoryList({
  memories,
  selectedId,
  birthDate,
  busy,
  drafts,
  onSelect,
}: {
  memories: MemoryDto[];
  selectedId: string;
  birthDate: string | null;
  busy: boolean;
  drafts: ReadonlySet<string>;
  onSelect: (id: string) => void;
}) {
  const weekday = useMemo(() => new Intl.DateTimeFormat(locale(), { weekday: "long" }), []);
  return (
    <ul className="divide-y divide-border/50 overflow-hidden rounded-xl bg-card/30 ring-1 ring-inset ring-border/60">
      {memories.map((m) => {
        const active = m.id === selectedId;
        return (
          <MemoryRow
            key={m.id}
            memory={m}
            weekday={weekday}
            birthDate={birthDate}
            active={active}
            disabled={busy && !active}
            draft={drafts.has(m.id)}
            onSelect={onSelect}
          />
        );
      })}
    </ul>
  );
}
