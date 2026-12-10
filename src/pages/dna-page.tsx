import { usePersistentState } from "@/lib/use-persistent-state";
import type { DnaState } from "@/lib/use-dna";
import { t } from "@/i18n";
import { Page } from "@/components/layout/page";
import { Steps } from "@/components/clone/steps";
import { Segmented } from "@/components/ui/segmented";
import { Text } from "@/components/ui/typography";
import { DnaInstallCard } from "@/pages/dna/install-card";
import { FilesSection } from "@/pages/dna/files-section";
import { OverviewTab } from "@/pages/dna/overview-tab";
import { HealthTab } from "@/pages/dna/health-tab";
import { TraitsTab } from "@/pages/dna/traits-tab";
import { DrugsTab } from "@/pages/dna/drugs-tab";

type Tab = "overview" | "health" | "traits" | "drugs";
const TABS: Tab[] = ["overview", "health", "traits", "drugs"];
const isTab = (v: unknown): v is Tab => TABS.includes(v as Tab);

export function DnaPage({ profileId, dna }: { profileId: string; dna: DnaState }) {
  const [tab, setTab] = usePersistentState<Tab>(`blackshard.dna.tab.${profileId}`, "overview", isTab);
  const { status, install, files, progress, best, revision } = dna;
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
      <FilesSection
        files={files}
        best={best}
        progress={progress}
        ready={ready}
        onChanged={dna.refresh}
      />
      <section className="min-w-0 space-y-6 border-t border-border pt-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Text as="h2" variant="h2">
            {t.dna.results}
          </Text>
          {analysed && <Segmented<Tab> label={t.dna.results} value={tab} onChange={setTab} options={TABS.map((k) => ({ value: k, label: t.dna.tabs[k] }))} />}
        </div>
        {!analysed ? (
          <Text variant="small">{t.dna.noResults}</Text>
        ) : tab === "overview" ? (
          <OverviewTab revision={revision} />
        ) : tab === "health" ? (
          <HealthTab revision={revision} />
        ) : tab === "traits" ? (
          <TraitsTab revision={revision} />
        ) : (
          <DrugsTab revision={revision} />
        )}
      </section>
    </Page>
  );
}
