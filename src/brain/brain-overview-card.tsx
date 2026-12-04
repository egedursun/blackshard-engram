import { ArrowRight, FileArchive, Maximize2 } from "lucide-react";

import { t } from "@/i18n";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";

import { useBrain } from "./brain-provider";
import { percentLabel, regionTitle, type RegionState } from "./fill";

function Bar({ state, onOpen }: { state: RegionState; onOpen: () => void }) {
  const { region, name, fraction, detail } = state;
  return (
    <li>
      <button type="button" onClick={onOpen} title={`${name} · ${detail}`} className="group grid w-full cursor-pointer grid-cols-[10px_minmax(0,1fr)_44px] items-center gap-x-2.5 gap-y-1 rounded-lg px-2 py-1.5 text-left outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring">
        <span className={cn("size-2 rounded-full", state.preparing && "animate-pulse")} style={{ background: region.color }} />
        <span className="truncate text-[12.5px] text-foreground/90">{regionTitle(state)}</span>
        <span className="text-right font-mono text-[11.5px] tabular-nums text-muted-foreground group-hover:text-foreground">{percentLabel(fraction)}</span>
        <span className="col-start-2 col-end-4 block h-[3px] overflow-hidden rounded-full bg-foreground/[0.07]">
          <span className="block h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: `${Math.max(fraction > 0 ? 2 : 0, fraction * 100)}%`, background: region.color }} />
        </span>
      </button>
    </li>
  );
}

export function BrainOverviewCard({ onOpenAccount }: { onOpenAccount: () => void }) {
  const { fill, openBrain, goTo, lastExport } = useBrain();
  const life = fill.regions.filter((r) => r.region.group === "life");
  const questions = fill.regions.filter((r) => r.region.group === "questions");
  const next = [...fill.regions].filter((r) => r.fraction < 1 && !r.preparing).sort((a, b) => a.fraction - b.fraction).slice(0, 3);

  return (
    <Section
      title={t.brain.title}
      description={t.brain.card.description}
      actions={
        <Button variant="ghost" size="sm" onClick={() => openBrain()} className="text-muted-foreground hover:text-foreground">
          <Maximize2 /> {t.brain.card.open}
        </Button>
      }
    >
      <div className="grid gap-10 lg:grid-cols-[220px_minmax(0,1fr)]">
        <div className="space-y-6">
          <div className="space-y-2">
            <span className="block text-[56px] leading-none font-semibold tracking-[-0.03em] tabular-nums text-foreground">{percentLabel(fill.overall)}</span>
            <Text variant="small">{t.brain.card.filled}</Text>
          </div>
          <button type="button" onClick={onOpenAccount} className="group flex w-full cursor-pointer items-center gap-2.5 rounded-lg py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <FileArchive className="size-4 shrink-0 text-brand-cyan" />
            <span className="min-w-0 flex-1">
              <span className="block text-[12.5px] text-foreground/90">{lastExport ? t.brain.card.lastExport(formatRelative(lastExport)) : t.brain.card.noExport}</span>
              <span className="block text-[11.5px] text-muted-foreground">{t.brain.card.exportHint}</span>
            </span>
            <ArrowRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
          </button>
          {next.length > 0 && (
            <div className="space-y-2">
              <p className="text-[12px] font-medium text-muted-foreground">{t.brain.card.emptiest}</p>
              <ul className="space-y-1">
                {next.map((r) => (
                  <li key={r.region.key}>
                    <button type="button" onClick={() => goTo(r.region.key)} className="group flex w-full cursor-pointer items-center gap-2 rounded-lg py-1 text-left text-[12.5px] text-foreground/85 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                      <span className="size-1.5 shrink-0 rounded-full" style={{ background: r.region.color }} />
                      <span className="min-w-0 flex-1">{r.step}</span>
                      <ArrowRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="grid gap-x-8 gap-y-2 md:grid-cols-2">
          <div>
            <p className="px-2 pb-1 text-[11.5px] font-medium text-muted-foreground">{t.brain.groups.life}</p>
            <ul>
              {life.map((r) => (
                <Bar key={r.region.key} state={r} onOpen={() => openBrain(r.region.key)} />
              ))}
            </ul>
          </div>
          <div>
            <p className="px-2 pb-1 text-[11.5px] font-medium text-muted-foreground">{t.brain.groups.questions}</p>
            <ul>
              {questions.map((r) => (
                <Bar key={r.region.key} state={r} onOpen={() => openBrain(r.region.key)} />
              ))}
            </ul>
          </div>
        </div>
      </div>
    </Section>
  );
}
