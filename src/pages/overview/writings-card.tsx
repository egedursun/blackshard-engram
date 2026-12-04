import { ScrollText } from "lucide-react";

import { t } from "@/i18n";
import type { WritingCategory } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import { formatWrittenOn, writingHeadline } from "@/lib/writings";
import { Section } from "@/components/ui/section";

import { EmptyLine, SectionLink } from "./section-link";
import type { WritingStats } from "./use-overview-stats";

const CATEGORY_COLOR: Record<WritingCategory, string> = {
  eser: "#8b6cff",
  mesaj: "#22d3ee",
  mektup: "#f472b6",
  sosyal: "#60a5fa",
  belge: "#fbbf24",
  gorus: "#34d399",
  not: "#c4b5fd",
  diger: "#94a3b8",
};

export function WritingsCard({ total, stats, onOpenAll, onOpenWriting }: { total: number; stats: WritingStats; onOpenAll: () => void; onOpenWriting: (id: string) => void }) {
  const w = t.overview.writings;
  return (
    <Section title={w.title} description={w.description} actions={<SectionLink label={w.all} onClick={onOpenAll} />}>
      {total === 0 ? (
        <EmptyLine icon={<ScrollText className="size-5 shrink-0 text-muted-foreground" />}>{w.empty}</EmptyLine>
      ) : (
        <div className="space-y-5">
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-foreground/[0.07]" role="img" aria-label={w.distribution}>
            {stats.categories.map((c) => (
              <span key={c.key} className="h-full" style={{ width: `${(c.count / total) * 100}%`, background: CATEGORY_COLOR[c.key] }} />
            ))}
          </div>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-2">
            {stats.categories.map((c) => (
              <li key={c.key} className="flex items-center justify-between gap-3 text-[13px]">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="size-2 shrink-0 rounded-full" style={{ background: CATEGORY_COLOR[c.key] }} />
                  <span className="truncate text-foreground/90">{c.label}</span>
                </span>
                <span className="font-mono text-[12px] tabular-nums text-muted-foreground">{formatInteger(c.count)}</span>
              </li>
            ))}
          </ul>
          <ul className="-mx-3 space-y-0.5 border-t border-border/60 pt-3">
            {stats.latest.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onOpenWriting(item.id)}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="size-2 shrink-0 rounded-full" style={{ background: CATEGORY_COLOR[item.category] }} />
                  <span className="min-w-0 flex-1 truncate text-[13.5px] text-foreground">{writingHeadline(item) || w.untitled}</span>
                  <span className="shrink-0 text-[12px] text-muted-foreground tabular-nums">
                    {[formatWrittenOn(item.writtenOn), w.words(item.wordCount)].filter(Boolean).join(" · ")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}
