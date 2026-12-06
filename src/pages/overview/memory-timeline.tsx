import { useMemo } from "react";

import { t } from "@/i18n";
import type { MemoryDto } from "@/lib/api";
import { compareMemories, memoryYears } from "@/lib/memory-when";
import { Text } from "@/components/ui/typography";

interface YearRow {
  year: number;
  count: number;
  latest: MemoryDto | null;
  text: number;
}

export function MemoryTimeline({ memories, birthDate, onOpenMemory }: { memories: MemoryDto[]; birthDate: string | null; onOpenMemory: (id: string) => void }) {
  const data = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const buckets = new Map<number, YearRow>();
    let earliest = currentYear;
    let approximate = 0;
    for (const m of memories) {
      if (m.precision !== "day") approximate += 1;
      for (const y of memoryYears(m)) {
        earliest = Math.min(earliest, y);
        const b = buckets.get(y) ?? { year: y, count: 0, latest: null, text: 0 };
        b.count += 1;
        if (!b.latest || compareMemories(m, b.latest) > 0) b.latest = m;
        if (m.status === "transcribed" || m.status === "edited") b.text += 1;
        buckets.set(y, b);
      }
    }
    const birthYear = birthDate ? Number(birthDate.slice(0, 4)) : NaN;
    const start = Number.isFinite(birthYear) ? Math.min(birthYear, earliest) : earliest;
    const rows: YearRow[] = [];
    for (let y = start; y <= currentYear; y += 1) rows.push(buckets.get(y) ?? { year: y, count: 0, latest: null, text: 0 });
    const max = rows.reduce((m, r) => Math.max(m, r.count), 0);
    const covered = rows.filter((r) => r.count > 0).length;
    return { rows, max, covered, start, end: currentYear, approximate };
  }, [memories, birthDate]);

  if (memories.length === 0) return <Text variant="small">{t.overview.timeline.empty}</Text>;

  const tl = t.overview.timeline;
  return (
    <div className="space-y-3">
      <div className="flex h-28 items-end gap-[3px]" role="list" aria-label={tl.listLabel}>
        {data.rows.map((r) => {
          const h = data.max === 0 ? 0 : Math.max(r.count > 0 ? 10 : 0, (r.count / data.max) * 100);
          const textShare = r.count === 0 ? 0 : (r.text / r.count) * 100;
          return (
            <button
              key={r.year}
              type="button"
              role="listitem"
              disabled={r.count === 0}
              onClick={() => r.latest && onOpenMemory(r.latest.id)}
              title={r.count === 0 ? tl.yearEmpty(r.year) : tl.yearCount(r.year, r.count)}
              aria-label={r.count === 0 ? tl.yearEmptyLabel(r.year) : tl.yearCountLabel(r.year, r.count)}
              className="group relative flex h-full min-w-0 flex-1 cursor-pointer items-end rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
            >
              <span className="absolute inset-x-0 bottom-0 h-px bg-foreground/10" />
              <span className="relative block w-full overflow-hidden rounded-[3px] bg-warning/85 transition-[filter] group-hover:brightness-125" style={{ height: `${h}%` }}>
                <span className="absolute inset-x-0 bottom-0 block bg-success" style={{ height: `${textShare}%` }} />
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex justify-between font-mono text-[11px] text-muted-foreground tabular-nums">
        <span>{data.start}</span>
        {data.end - data.start > 1 && <span>{Math.round((data.start + data.end) / 2)}</span>}
        <span>{data.end}</span>
      </div>
      <Text variant="caption">
        {tl.caption(data.covered, data.end - data.start + 1)}
        {data.approximate > 0 && ` ${tl.approximate(data.approximate)}`}
      </Text>
    </div>
  );
}
