import { useMemo } from "react";

import { t } from "@/i18n";
import type { MemoryOwners } from "@/lib/memory-when";
import type { AnecdoteDto, AnswerDto, BodyClone, BodyStatus, FaceClone, FaceStatus, MemoryDto, ModelStatus, Photo, PersonRecord, VisionStatus, VoiceClone, VoiceModelStatus, VoiceSample, WritingDto } from "@/lib/api";
import type { PageKey } from "@/shell/app-shell";
import { ALL_QUESTIONS } from "@/lib/questions";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import { prefs } from "@/lib/utils";
import { archiveOpenKey } from "@/pages/archive/archive-view";
import { useSearchStatus } from "@/lib/use-search-status";
import type { ModelDownload } from "@/lib/use-model-download";
import type { VisionDownload } from "@/lib/use-vision-download";
import type { VoiceModelInstall } from "@/lib/use-voice-model";
import type { FaceInstall } from "@/lib/use-face-install";
import type { BodyInstall } from "@/lib/use-body-install";
import type { DnaState } from "@/lib/use-dna";
import { useGeneration } from "@/lib/use-generation";
import { usePerception } from "@/lib/use-perception";
import { requestSettings } from "@/lib/settings-request";
import { BrainOverviewCard } from "@/brain/brain-overview-card";
import { ChatOverviewCard } from "@/components/chat-overview-card";
import { ExperienceOverviewCard } from "@/components/experience/experience-overview-card";
import { CoverageMosaic, type MosaicStatus } from "@/components/icons";
import { MemoryIndexCard } from "@/components/memory-index-card";
import { ModelBanner } from "@/components/model-banner";
import { Page } from "@/components/layout/page";
import { Section } from "@/components/ui/section";

import { BodyCard, FaceCard, SpeedCard, VoiceCard } from "./overview/clone-cards";
import { DnaCard } from "./overview/dna-card";
import { AgentMemoryCard } from "./overview/agent-memory-card";
import { AutomationCard } from "./overview/automation-card";
import { CollectiveCard } from "./overview/collective-card";
import { ArchiveCard } from "./overview/archive-card";
import { EngraveOverviewCard } from "./overview/engrave-card";
import { GalleryCard } from "./overview/gallery-card";
import { PeopleCard } from "./overview/people-card";
import { ModelsCard } from "./overview/models-card";
import { MemoryTimeline } from "./overview/memory-timeline";
import { OverviewHero } from "./overview/overview-hero";
import { PartsCard } from "./overview/parts-card";
import { RecentCard } from "./overview/recent-card";
import { SectionLink } from "./overview/section-link";
import { StyleCard } from "./overview/style-card";
import { usePhotoStats, useTotals, useWritingStats } from "./overview/use-overview-stats";
import { WritingsCard } from "./overview/writings-card";
import { showInGallery, type MediaTab } from "@/pages/gallery/gallery-view";

interface Props {
  profileId: string;
  answers: Record<string, AnswerDto>;
  memories: MemoryDto[];
  people: PersonRecord[];
  anecdotes: AnecdoteDto[];
  peopleTitles: Record<string, string>;
  anecdoteTitles: Record<string, string>;
  onOpenPerson: (id: string) => void;
  onOpenAnecdote: (id: string) => void;
  birthDate: string | null;
  writings: WritingDto[];
  photos: Photo[];
  writingTitles: Record<string, string>;
  memoryOwners: MemoryOwners;
  experienceTitles: Record<string, string>;
  voiceModel: VoiceModelStatus | null;
  voiceClone: VoiceClone | null;
  voiceSamples: VoiceSample[];
  faceStatus: FaceStatus | null;
  faceClone: FaceClone | null;
  bodyStatus: BodyStatus | null;
  bodyClone: BodyClone | null;
  bodyInstall: BodyInstall;
  dna: DnaState;
  model: ModelStatus | null;
  vision: VisionStatus | null;
  visionDownload: VisionDownload;
  voiceInstall: VoiceModelInstall;
  faceInstall: FaceInstall;
  onOpenQuestion: (id: string) => void;
  onOpenMemory: (id: string) => void;
  onOpenWriting: (id: string) => void;
  onOpenExperience: (id: string) => void;
  onNavigate: (page: PageKey) => void;
  modelDownload: ModelDownload;
}

export function OverviewPage({
  answers,
  memories,
  people,
  anecdotes,
  peopleTitles,
  anecdoteTitles,
  onOpenPerson,
  onOpenAnecdote,
  birthDate,
  writings,
  photos,
  writingTitles,
  memoryOwners,
  experienceTitles,
  voiceModel,
  voiceClone,
  voiceSamples,
  faceStatus,
  faceClone,
  bodyStatus,
  bodyClone,
  bodyInstall,
  dna,
  model,
  vision,
  visionDownload,
  voiceInstall,
  faceInstall,
  onOpenQuestion,
  onOpenMemory,
  onOpenWriting,
  onOpenExperience,
  onNavigate,
  modelDownload,
  profileId,
}: Props) {
  const scrollRef = useScrollMemory<HTMLDivElement>(`blackshard.scroll.${profileId}.overview`);
  const search = useSearchStatus();
  const totals = useTotals(answers, memories, writings);
  const generation = useGeneration();
  const perception = usePerception();
  const writingStats = useWritingStats(writings);
  const photoStats = usePhotoStats(photos);
  const voiceState = !voiceModel?.ready ? "model" : !voiceClone ? "sample" : "ready";
  const mosaic = useMemo(
    () => ALL_QUESTIONS.map((q) => ({ id: q.id, label: `${t.questions.number(q.index + 1)} · ${q.text}`, status: (answers[q.id]?.status ?? "none") as MosaicStatus })),
    [answers],
  );

  function openPhoto(photo: Photo, media: MediaTab = "photos") {
    if (photo.ownerKind === "answer") onOpenQuestion(photo.ownerKey);
    else if (photo.ownerKind === "memory") onOpenMemory(photo.ownerKey);
    else if (photo.ownerKind === "standalone") {
      showInGallery(profileId, media);
      onNavigate("gallery");
    }
    else if (photo.ownerKind === "experience") onOpenExperience(photo.ownerKey);
    else if (photo.ownerKind === "writing") onOpenWriting(photo.ownerKey);
    else if (photo.ownerKind === "person") onOpenPerson(photo.ownerKey);
    else if (photo.ownerKind === "anecdote") onOpenAnecdote(photo.ownerKey);
  }

  return (
    <Page scrollRef={scrollRef} title={t.overview.page.title} description={t.overview.page.description}>
      {model && (!model.complete || !model.taggingReady) && <ModelBanner status={model} download={modelDownload} />}

      <OverviewHero
        totals={totals}
        memoryCount={memories.length}
        writingCount={writings.length}
        writingCategories={writingStats.categories.length}
        photoCount={photos.length}
        photoMemories={photoStats.byKind.standalone}
        voiceState={voiceState}
        voiceClips={voiceSamples.length}
      />

      <BrainOverviewCard onOpenAccount={() => onNavigate("account")} />

      <Section title={t.overview.map.title} description={t.overview.map.description}>
        <CoverageMosaic cells={mosaic} selectedId="" onSelect={onOpenQuestion} cell={7} gap={2} />
      </Section>

      <Section
        title={t.overview.timeline.title}
        description={t.overview.timeline.description}
        actions={<SectionLink label={t.overview.timeline.link} onClick={() => onNavigate("memories")} />}
      >
        <MemoryTimeline memories={memories} birthDate={birthDate} onOpenMemory={onOpenMemory} />
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <WritingsCard total={writings.length} stats={writingStats} onOpenAll={() => onNavigate("writings")} onOpenWriting={onOpenWriting} />
        <ExperienceOverviewCard onOpen={() => onNavigate("experiences")} onOpenExperience={onOpenExperience} />
      </div>

      <PeopleCard people={people} anecdotes={anecdotes} photos={photos} onOpen={() => onNavigate("people")} onOpenPerson={onOpenPerson} onOpenAnecdote={onOpenAnecdote} />

      <GalleryCard
        total={photos.length}
        stats={photoStats}
        writingTitles={writingTitles}
        memoryOwners={memoryOwners}
        experienceTitles={experienceTitles}
        peopleTitles={peopleTitles}
        anecdoteTitles={anecdoteTitles}
        onOpenGallery={() => onNavigate("gallery")}
        onOpenPhoto={openPhoto}
      />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <PartsCard answers={answers} onOpenQuestion={onOpenQuestion} />
        <RecentCard answers={answers} memories={memories} writings={writings} onOpenQuestion={onOpenQuestion} onOpenMemory={onOpenMemory} onOpenWriting={onOpenWriting} />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <MemoryIndexCard status={search.status} onRetry={search.retry} retryError={search.retryError} loadError={search.loadError} onReload={search.reload} />
        <ChatOverviewCard onOpen={() => onNavigate("chat")} />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <EngraveOverviewCard onOpen={() => onNavigate("chat")} />
        <StyleCard />
      </div>

      <AutomationCard onOpen={() => onNavigate("automation")} />

      <CollectiveCard onOpen={() => onNavigate("collective")} />

      <AgentMemoryCard
        onOpen={() => {
          prefs.set(`blackshard.kesit.memories.${profileId}`, JSON.stringify("after"));
          onNavigate("memories");
        }}
      />

      <ArchiveCard
        onOpen={() => onNavigate("archive")}
        onOpenItem={(id) => {
          prefs.set(archiveOpenKey(profileId), id);
          onNavigate("archive");
        }}
      />

      <div className="grid items-start gap-6 md:grid-cols-2">
        <VoiceCard state={voiceState} samples={voiceSamples} onOpen={() => onNavigate("voice")} />
        <FaceCard status={faceStatus} clone={faceClone} onOpen={() => onNavigate("face")} />
        <BodyCard status={bodyStatus} clone={bodyClone} onOpen={() => onNavigate("body")} />
        <SpeedCard ratio={totals.speedRatio} text={totals.speedText} />
      </div>

      <DnaCard dna={dna} onOpen={() => onNavigate("dna")} />

      <ModelsCard
        speech={model}
        speechTask={modelDownload}
        vision={vision}
        visionTask={visionDownload}
        voice={voiceModel}
        voiceTask={voiceInstall}
        face={faceStatus}
        faceTask={faceInstall}
        body={bodyStatus}
        bodyTask={bodyInstall}
        dna={dna.status}
        dnaTask={dna.install}
        image={generation.status?.image ?? null}
        imageTask={generation.imageTask}
        music={generation.status?.music ?? null}
        musicTask={generation.musicTask}
        perception={perception.status?.engine ?? null}
        perceptionTask={perception.task}
        imageError={generation.error}
        onRetryImage={generation.reload}
        onOpenGeneration={() => {
          requestSettings("generation");
          onNavigate("chat");
        }}
        onOpenMedia={() => {
          requestSettings("media");
          onNavigate("chat");
        }}
        onNavigate={onNavigate}
      />
    </Page>
  );
}
