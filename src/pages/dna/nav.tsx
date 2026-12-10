import { useMemo } from "react";
import { Dna, FolderOpen, Globe2, HeartPulse, LayoutGrid, Network, Pill, ShieldAlert, Sparkles, Target, type LucideIcon } from "lucide-react";

import { formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { percent } from "./shared";
import { alteredGenes, clinvarGroups, notableHighlights, scoreGroups } from "./insights";
import { diseaseScores, readMarkers, type Results } from "./use-results";

export const TOPICS = ["summary", "ancestry", "lineages", "findings", "risks", "variants", "traits", "drugs", "files"] as const;
export type TopicKey = (typeof TOPICS)[number];
export const isTopic = (v: unknown): v is TopicKey => TOPICS.includes(v as TopicKey);

const ICONS: Record<TopicKey, LucideIcon> = { summary: LayoutGrid, ancestry: Globe2, lineages: Network, findings: ShieldAlert, risks: HeartPulse, variants: Target, traits: Sparkles, drugs: Pill, files: FolderOpen };

interface Line {
  sub: string;
  attention: number;
}

function lines(r: Results, files: number): Record<TopicKey, Line> {
  const regional = r.regional.value;
  const top = regional ? Object.entries(regional.shares).sort((a, b) => b[1] - a[1])[0] : null;
  const groups = clinvarGroups(r.clinvar.value ?? []);
  const risks = scoreGroups(diseaseScores(r));
  const altered = alteredGenes(r.drugs.value?.genes ?? []);
  const variants = notableHighlights(r.notable.value ?? []);
  const mt = r.mtdna.value?.haplogroup;
  const y = r.y.value?.haplogroup;
  const N = t.dna.navSub;
  return {
    summary: { sub: N.summary, attention: 0 },
    ancestry: { sub: top ? `${t.dna.regional.names[top[0]] ?? top[0]} ${t.dna.percent(percent(top[1], 0))}` : "—", attention: 0 },
    lineages: { sub: [mt, y].filter(Boolean).join(" · ") || "—", attention: 0 },
    findings: { sub: groups.doctor.length + groups.carrier.length > 0 ? N.findings(groups.doctor.length, groups.carrier.length) : N.findingsNone, attention: groups.doctor.length },
    risks: { sub: N.risks(risks.raised.length), attention: risks.alarming.length },
    variants: { sub: N.variants(variants.length), attention: 0 },
    traits: { sub: N.traits(readMarkers(r).filter((m) => m.category === "trait").length), attention: 0 },
    drugs: { sub: altered.length > 0 ? N.drugs(altered.length) : N.drugsNone, attention: altered.length },
    files: { sub: t.dna.strip.files(files), attention: 0 },
  };
}

export function TopicNav({ topic, onChange, results, files, analyzing }: { topic: TopicKey; onChange: (topic: TopicKey) => void; results: Results; files: number; analyzing: boolean }) {
  const info = useMemo(() => lines(results, files), [results, files]);
  return (
    <nav aria-label={t.dna.nav.label} className="min-h-0 overflow-y-auto pr-1 scrollbar-thin">
      <ul className="space-y-0.5">
        {TOPICS.map((key) => {
          const active = key === topic;
          const Icon = key === "files" && analyzing ? Dna : ICONS[key];
          const line = info[key];
          return (
            <li key={key} className={cn(key === "files" && "mt-3 border-t border-border/60 pt-3")}>
              <button
                type="button"
                onClick={() => onChange(key)}
                aria-current={active ? "page" : undefined}
                className={cn("relative flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", active ? "bg-accent" : "hover:bg-accent/50")}
              >
                {active && <span className="absolute inset-y-2.5 left-0 w-[3px] rounded-full bg-gradient-to-b from-brand-violet to-brand-cyan" />}
                <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg ring-1 ring-inset", active ? "bg-brand-violet/15 text-brand-lavender ring-brand-violet/35" : "bg-background/50 text-muted-foreground ring-border/70")}>
                  <Icon className={cn("size-[17px]", key === "files" && analyzing && "animate-pulse text-brand-cyan")} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-foreground">{t.dna.nav[key]}</span>
                  <span className="block truncate text-[12px] text-muted-foreground">{key === "files" && analyzing ? t.dna.files.statuses.running : line.sub}</span>
                </span>
                {line.attention > 0 && (
                  <span className="shrink-0 rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-medium tabular-nums text-warning ring-1 ring-inset ring-warning/30" title={t.dna.navSub.attentionHint}>
                    {formatInteger(line.attention)}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
