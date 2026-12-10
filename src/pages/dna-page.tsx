import { usePersistentState } from "@/lib/use-persistent-state";
import type { DnaState } from "@/lib/use-dna";
import { t } from "@/i18n";
import { Page, SplitPage } from "@/components/layout/page";
import { Steps } from "@/components/clone/steps";
import { DnaInstallCard } from "@/pages/dna/install-card";
import { FilesSection } from "@/pages/dna/files-section";
import { isTopic, TopicNav, type TopicKey } from "@/pages/dna/nav";
import { AncestryTopic, LineagesTopic, SummaryTopic } from "@/pages/dna/topics-identity";
import { FindingsTopic, RisksTopic, VariantsTopic } from "@/pages/dna/topics-health";
import { DrugsTopic, TraitsTopic } from "@/pages/dna/topics-more";
import { useResults } from "@/pages/dna/use-results";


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
      banner={status && !(status.dataReady && status.runtimeReady && status.javaReady) ? installCard : undefined}
      aside={<TopicNav topic={topic} onChange={setTopic} results={results} dna={dna} />}
    >
      {topic === "summary" && <SummaryTopic results={results} onOpen={setTopic} />}
      {topic === "ancestry" && <AncestryTopic results={results} />}
      {topic === "lineages" && <LineagesTopic results={results} />}
      {topic === "findings" && <FindingsTopic results={results} />}
      {topic === "risks" && <RisksTopic results={results} />}
      {topic === "variants" && <VariantsTopic results={results} />}
      {topic === "traits" && <TraitsTopic results={results} />}
      {topic === "drugs" && <DrugsTopic results={results} />}
      {topic === "files" && <FilesSection files={files} best={best} progress={progress} started={dna.started} ready={ready} status={status} onStatus={() => dna.refresh()} bare onChanged={dna.refresh} />}
    </SplitPage>
  );
}
