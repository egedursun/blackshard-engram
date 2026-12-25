import { Flower2, Leaf, Moon, Snowflake, Sun, Sunrise, Sunset, TreeDeciduous, type LucideIcon } from "lucide-react";

import type { Lang } from "./i18n";
import { Tip } from "./tip";
import { cn } from "./utils";

export type ChipSeason = "winter" | "spring" | "summer" | "autumn";
export type ChipPart = "morning" | "noon" | "evening" | "night";

export const SEASON_ICON: Record<ChipSeason, LucideIcon> = { winter: Snowflake, spring: Flower2, summer: TreeDeciduous, autumn: Leaf };
export const PART_ICON: Record<ChipPart, LucideIcon> = { morning: Sunrise, noon: Sun, evening: Sunset, night: Moon };

export const SEASON_TONE: Record<ChipSeason, string> = {
  winter: "bg-brand-cyan/12 text-brand-cyan ring-brand-cyan/25",
  spring: "bg-brand-pink/12 text-brand-pink ring-brand-pink/25",
  summer: "bg-success/12 text-success ring-success/25",
  autumn: "bg-warning/12 text-warning ring-warning/25",
};

export function localeOf(lang: Lang): string {
  return lang === "tr" ? "tr-TR" : "en-GB";
}

export function dayOf(date: string, lang: Lang, year = false): string {
  const [y, m, d] = date.split("-").map(Number);
  const at = new Date(Date.UTC(y, m - 1, d, 12));
  return at.toLocaleDateString(localeOf(lang), { weekday: "long", day: "numeric", month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
}

export function SeasonChip({ date, time, season, part, lang, seasonName, partName, full, className }: { date: string; time: string; season: ChipSeason; part: ChipPart; lang: Lang; seasonName: string; partName: string; full: string; className?: string }) {
  const SeasonIcon = SEASON_ICON[season];
  const PartIcon = PART_ICON[part];
  return (
    <Tip content={full} align="end" className="max-w-full min-w-0">
      <section data-season-chip={season} data-part={part} tabIndex={0} aria-label={full} className={cn("pointer-events-auto inline-flex items-center gap-2.5 rounded-2xl bg-card/85 py-2 pr-3.5 pl-2 shadow-[0_24px_48px_-24px_rgb(0_0_0/0.9)] ring-1 ring-inset ring-border/80 backdrop-blur-xl outline-none [background-image:linear-gradient(180deg,rgb(255_255_255/0.05),transparent_60%)] focus-visible:ring-2 focus-visible:ring-ring", "animate-result-in motion-reduce:animate-none", className)}>
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-xl ring-1 ring-inset", SEASON_TONE[season])}>
          <SeasonIcon className="size-4" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="flex items-baseline gap-1.5">
            <time dateTime={`${date}T${time}`} className="text-[14px] leading-5 font-semibold text-foreground tabular-nums">
              {time}
            </time>
            <span className="truncate text-[12px] leading-5 text-muted-foreground">{dayOf(date, lang)}</span>
          </span>
          <span className="flex items-center gap-1.5 text-[11.5px] leading-4 text-foreground/80">
            <span className="font-medium">{seasonName}</span>
            <span aria-hidden="true" className="text-muted-foreground">·</span>
            <PartIcon className="size-3 text-muted-foreground" aria-hidden="true" />
            <span className="text-muted-foreground">{partName}</span>
          </span>
        </span>
      </section>
    </Tip>
  );
}
