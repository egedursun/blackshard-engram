import { memo, useMemo } from "react";

import { locale, t } from "@/i18n";
import type { MemoryDto } from "@/lib/api";
import { formatMemoryDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DraftBadge } from "@/components/draft-badge";
import { STATUS_STYLE } from "@/components/question-sidebar";

import { parseDay } from "./dates";

function previewText(m: MemoryDto): string {
  const text = m.editedText ?? m.rawText;
  if (text) return text;
  return m.status === "recorded" ? t.memories.recordedOnly : "";
}

interface RowProps {
  memory: MemoryDto;
  weekday: Intl.DateTimeFormat;
  active: boolean;
  disabled: boolean;
  draft: boolean;
  onSelect: (date: string) => void;
}

const MemoryRow = memo(function MemoryRow({ memory, weekday, active, disabled, draft, onSelect }: RowProps) {
  const style = STATUS_STYLE[memory.status];
  const preview = previewText(memory);
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(memory.memoryDate)}
        disabled={disabled}
        aria-current={active ? "true" : undefined}
        className={cn(
          "group relative flex w-full cursor-pointer flex-col gap-1.5 rounded-xl px-3.5 py-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
          active ? "bg-accent" : "hover:bg-accent/50",
        )}
      >
        {active && <span className="absolute inset-y-3 left-0 w-[3px] rounded-full bg-gradient-to-b from-brand-violet to-brand-cyan" />}
        <span className="flex items-center justify-between gap-2">
          <span className="text-[14px] font-medium text-foreground tabular-nums">{formatMemoryDate(memory.memoryDate)}</span>
          <span className="flex shrink-0 items-center gap-2">
            {draft && <DraftBadge className="-my-1" />}
            <span className={cn("block size-2 rounded-full", style.dot)} aria-label={style.label} />
          </span>
        </span>
        <span className="text-[12px] text-muted-foreground">{weekday.format(parseDay(memory.memoryDate))}</span>
        {preview && (
          <span className={cn("line-clamp-2 text-[13px] leading-5 break-words", active ? "text-foreground/85" : "text-muted-foreground")}>{preview}</span>
        )}
      </button>
    </li>
  );
});

export function MemoryList({
  memories,
  selectedDate,
  busy,
  drafts,
  onSelect,
}: {
  memories: MemoryDto[];
  selectedDate: string;
  busy: boolean;
  drafts: ReadonlySet<string>;
  onSelect: (date: string) => void;
}) {
  const weekday = useMemo(() => new Intl.DateTimeFormat(locale(), { weekday: "long" }), []);
  return (
    <ul className="flex flex-col gap-0.5">
      {memories.map((m) => {
        const active = m.memoryDate === selectedDate;
        return (
          <MemoryRow
            key={m.memoryDate}
            memory={m}
            weekday={weekday}
            active={active}
            disabled={busy && !active}
            draft={drafts.has(m.memoryDate)}
            onSelect={onSelect}
          />
        );
      })}
    </ul>
  );
}
