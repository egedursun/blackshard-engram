import { useRef, type KeyboardEvent } from "react";
import { Globe2, HeartPulse, Pill, Sparkles } from "lucide-react";

import { formatInteger } from "@/lib/format";
import { usePersistentState } from "@/lib/use-persistent-state";
import type { DnaState } from "@/lib/use-dna";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Page } from "@/components/layout/page";
import { Steps } from "@/components/clone/steps";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { DnaInstallCard } from "@/pages/dna/install-card";
import { FilesSection } from "@/pages/dna/files-section";
import { OverviewTab } from "@/pages/dna/overview-tab";
import { HealthTab } from "@/pages/dna/health-tab";
import { TraitsTab } from "@/pages/dna/traits-tab";
import { DrugsTab } from "@/pages/dna/drugs-tab";
import { diseaseScores, readMarkers, traitScores, useResults, type Results } from "@/pages/dna/use-results";

type Tab = "overview" | "health" | "traits" | "drugs";
const TABS: Tab[] = ["overview", "health", "traits", "drugs"];
const ICONS = { overview: Globe2, health: HeartPulse, traits: Sparkles, drugs: Pill } as const;
const isTab = (v: unknown): v is Tab => TABS.includes(v as Tab);

function counts(r: Results): Record<Tab, number | null> {
  const d = r.drugs.value;
  return {
    overview: null,
    health: (r.clinvar.value?.length ?? 0) + diseaseScores(r).length + (r.notable.value?.length ?? 0),
    traits: traitScores(r).length + readMarkers(r).length,
    drugs: d ? d.genes.length + d.guidance.filter((g) => g.recommendation).length + d.annotations.length : 0,
  };
}

function TabBar({ tab, onChange, results }: { tab: Tab; onChange: (tab: Tab) => void; results: Results }) {
  const refs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const n = counts(results);
  function onKey(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = e.key === "ArrowRight" ? (index + 1) % TABS.length : e.key === "ArrowLeft" ? (index + TABS.length - 1) % TABS.length : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    onChange(TABS[next]);
    refs.current[TABS[next]]?.focus();
  }
  return (
    <div role="tablist" aria-label={t.dna.results} className="flex min-w-0 gap-x-7 overflow-x-auto border-b border-border/60 scrollbar-none">
      {TABS.map((key, i) => {
        const active = key === tab;
        const Icon = ICONS[key];
        return (
          <button
            key={key}
            ref={(el) => {
              refs.current[key] = el;
            }}
            role="tab"
            id={`dna-tab-${key}`}
            aria-selected={active}
            aria-controls="dna-panel"
            tabIndex={active ? 0 : -1}
            type="button"
            onClick={() => onChange(key)}
            onKeyDown={(e) => onKey(e, i)}
            className={cn(
              "-mb-px flex shrink-0 cursor-pointer items-center gap-2.5 rounded-t-md border-b-2 pb-3.5 text-[15px] whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              active ? "border-brand-violet font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className={cn("size-4", active ? "text-brand-lavender" : "text-muted-foreground")} />
            {t.dna.tabs[key]}
            {n[key] !== null && (
              <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] tabular-nums", active ? "bg-brand-violet/15 text-brand-lavender" : "bg-accent text-muted-foreground")}>{formatInteger(n[key] ?? 0)}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function DnaPage({ profileId, dna }: { profileId: string; dna: DnaState }) {
  const [tab, setTab] = usePersistentState<Tab>(`blackshard.dna.tab.${profileId}`, "overview", isTab);
  const { status, install, files, progress, best, revision } = dna;
  const results = useResults(revision);
  const ready = status?.ready ?? false;
  const analysed = best !== null;

  return (
    <Page title={t.dna.title} description={t.dna.description}>
      <Steps
        label={t.dna.steps.label}
        items={[
          { label: t.dna.steps.install, done: status?.dataReady === true && status.runtimeReady },
          { label: t.dna.steps.add, done: files.length > 0 },
          { label: t.dna.steps.analyse, done: analysed },
        ]}
      />
      {status && <DnaInstallCard status={status} install={install} />}
      <FilesSection files={files} best={best} progress={progress} started={dna.started} ready={ready} onChanged={dna.refresh} />
      <Section title={t.dna.results} description={analysed ? t.dna.resultsDescription : undefined}>
        {!analysed ? (
          <Text variant="small">{t.dna.noResults}</Text>
        ) : (
          <div className="space-y-8">
            <TabBar tab={tab} onChange={setTab} results={results} />
            <div id="dna-panel" role="tabpanel" aria-labelledby={`dna-tab-${tab}`}>
              {tab === "overview" ? <OverviewTab results={results} /> : tab === "health" ? <HealthTab results={results} /> : tab === "traits" ? <TraitsTab results={results} /> : <DrugsTab results={results} />}
            </div>
          </div>
        )}
      </Section>
    </Page>
  );
}
