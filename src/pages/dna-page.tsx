import { FolderOpen, Loader2 } from "lucide-react";

import { formatInteger } from "@/lib/format";
import { usePersistentState } from "@/lib/use-persistent-state";
import type { DnaState } from "@/lib/use-dna";
import { t } from "@/i18n";
import { Page, SplitPage } from "@/components/layout/page";
import { Steps } from "@/components/clone/steps";
import { Button } from "@/components/ui/button";
import { DnaInstallCard } from "@/pages/dna/install-card";
import { FilesSection } from "@/pages/dna/files-section";
import { isTopic, TopicNav, type TopicKey } from "@/pages/dna/nav";
import { AncestryTopic, LineagesTopic, SummaryTopic } from "@/pages/dna/topics-identity";
import { FindingsTopic, RisksTopic, VariantsTopic } from "@/pages/dna/topics-health";
import { DrugsTopic, TraitsTopic } from "@/pages/dna/topics-more";
import { useResults } from "@/pages/dna/use-results";

function Strip({ dna, onFiles }: { dna: DnaState; onFiles: () => void }) {
  const best = dna.files.find((f) => f.id === dna.best);
  const running = dna.files.find((f) => f.status === "running" || dna.progress[f.id]?.status === "running");
  const event = running ? dna.progress[running.id] : undefined;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-background/40 px-4 py-2.5 ring-1 ring-inset ring-border/70">
      {running ? (
        <span className="flex min-w-0 flex-1 items-center gap-2.5 text-[13px] text-foreground">
          <Loader2 className="size-4 shrink-0 animate-spin text-brand-cyan" />
          <span className="truncate">{t.dna.strip.analysing(running.name)}</span>
          {event?.part && event.parts ? <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground">{t.dna.files.steps.chromosome(formatInteger(event.part), formatInteger(event.parts))}</span> : null}
          <span className="h-1.5 w-28 shrink-0 overflow-hidden rounded-full bg-foreground/[0.08]">
            <span className="block h-full rounded-full bg-gradient-to-r from-brand-violet to-brand-cyan transition-[width] duration-700" style={{ width: `${Math.round((event?.progress ?? 0) * 100)}%` }} />
          </span>
        </span>
      ) : (
        <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">
          {best ? t.dna.strip.source(best.name, best.kind ? t.dna.files.kinds[best.kind] : "") : null} · {t.dna.strip.files(dna.files.length)}
        </span>
      )}
      <Button variant="outline" size="sm" onClick={onFiles}>
        <FolderOpen /> {t.dna.strip.manage}
      </Button>
    </div>
  );
}

export function DnaPage({ profileId, dna }: { profileId: string; dna: DnaState }) {
  const [topic, setTopic] = usePersistentState<TopicKey>(`blackshard.dna.topic.${profileId}`, "summary", isTopic);
  const { status, install, files, progress, best, revision } = dna;
  const results = useResults(revision);
  const ready = status?.ready ?? false;
  const filesSection = <FilesSection files={files} best={best} progress={progress} started={dna.started} ready={ready} onChanged={dna.refresh} />;
  const installCard = status && <DnaInstallCard status={status} install={install} />;

  if (best === null) {
    return (
      <Page title={t.dna.title} description={t.dna.description}>
        <Steps
          label={t.dna.steps.label}
          items={[
            { label: t.dna.steps.install, done: status?.dataReady === true && status.runtimeReady },
            { label: t.dna.steps.add, done: files.length > 0 },
            { label: t.dna.steps.analyse, done: false },
          ]}
        />
        {installCard}
        {filesSection}
      </Page>
    );
  }

  return (
    <SplitPage
      title={t.dna.title}
      description={t.dna.description}
      mainKey={topic}
      banner={
        <div className="space-y-3">
          {installCard}
          <Strip dna={dna} onFiles={() => setTopic("files")} />
        </div>
      }
      aside={<TopicNav topic={topic} onChange={setTopic} results={results} files={files.length} analyzing={dna.analyzing} />}
    >
      {topic === "summary" && <SummaryTopic results={results} onOpen={setTopic} />}
      {topic === "ancestry" && <AncestryTopic results={results} />}
      {topic === "lineages" && <LineagesTopic results={results} />}
      {topic === "findings" && <FindingsTopic results={results} />}
      {topic === "risks" && <RisksTopic results={results} />}
      {topic === "variants" && <VariantsTopic results={results} />}
      {topic === "traits" && <TraitsTopic results={results} />}
      {topic === "drugs" && <DrugsTopic results={results} />}
      {topic === "files" && <FilesSection files={files} best={best} progress={progress} started={dna.started} ready={ready} bare onChanged={dna.refresh} />}
    </SplitPage>
  );
}
