import { useMemo } from "react";

import { t } from "@/i18n";
import type { MemoryOwners } from "@/lib/memory-when";
import type { AnswerDto, FaceClone, FaceStatus, MemoryDto, ModelStatus, Photo, VoiceClone, VoiceModelStatus, VoiceSample, WritingDto } from "@/lib/api";
import type { PageKey } from "@/shell/app-shell";
import { ALL_QUESTIONS } from "@/lib/questions";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import { useSearchStatus } from "@/lib/use-search-status";
import type { ModelDownload } from "@/lib/use-model-download";
import { BrainOverviewCard } from "@/brain/brain-overview-card";
import { ChatOverviewCard } from "@/components/chat-overview-card";
import { ExperienceOverviewCard } from "@/components/experience/experience-overview-card";
import { CoverageMosaic, type MosaicStatus } from "@/components/icons";
import { MemoryIndexCard } from "@/components/memory-index-card";
import { ModelBanner } from "@/components/model-banner";
import { Page } from "@/components/layout/page";
import { Section } from "@/components/ui/section";

import { FaceCard, SpeedCard, VoiceCard } from "./overview/clone-cards";
import { AgentMemoryCard } from "./overview/agent-memory-card";
import { AutomationCard } from "./overview/automation-card";
import { EngraveOverviewCard } from "./overview/engrave-card";
import { GalleryCard } from "./overview/gallery-card";
import { MemoryTimeline } from "./overview/memory-timeline";
import { OverviewHero } from "./overview/overview-hero";
import { PartsCard } from "./overview/parts-card";
import { RecentCard } from "./overview/recent-card";
import { SectionLink } from "./overview/section-link";
import { usePhotoStats, useTotals, useWritingStats } from "./overview/use-overview-stats";
import { WritingsCard } from "./overview/writings-card";

interface Props {
  profileId: string;
  answers: Record<string, AnswerDto>;
  memories: MemoryDto[];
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
  model: ModelStatus | null;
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
  model,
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
  const writingStats = useWritingStats(writings);
  const photoStats = usePhotoStats(photos);
  const voiceState = !voiceModel?.ready ? "model" : !voiceClone ? "sample" : "ready";
  const mosaic = useMemo(
    () => ALL_QUESTIONS.map((q) => ({ id: q.id, label: `${q.id} · ${q.text}`, status: (answers[q.id]?.status ?? "none") as MosaicStatus })),
    [answers],
  );

  function openPhoto(photo: Photo) {
    if (photo.ownerKind === "answer") onOpenQuestion(photo.ownerKey);
    else if (photo.ownerKind === "memory") onOpenMemory(photo.ownerKey);
    else if (photo.ownerKind === "standalone") onNavigate("gallery");
    else if (photo.ownerKind === "experience") onOpenExperience(photo.ownerKey);
    else onOpenWriting(photo.ownerKey);
  }

  return (
    <Page scrollRef={scrollRef} title={t.overview.page.title} description={t.overview.page.description}>
      {model && !model.ready && <ModelBanner status={model} download={modelDownload} />}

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

      <GalleryCard
        total={photos.length}
        stats={photoStats}
        writingTitles={writingTitles}
        memoryOwners={memoryOwners}
        experienceTitles={experienceTitles}
        onOpenGallery={() => onNavigate("gallery")}
        onOpenPhoto={openPhoto}
      />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <PartsCard answers={answers} onOpenQuestion={onOpenQuestion} />
        <RecentCard answers={answers} memories={memories} writings={writings} onOpenQuestion={onOpenQuestion} onOpenMemory={onOpenMemory} onOpenWriting={onOpenWriting} />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <MemoryIndexCard status={search.status} onRetry={search.retry} />
        <ChatOverviewCard onOpen={() => onNavigate("chat")} />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <EngraveOverviewCard onOpen={() => onNavigate("chat")} />
        <AutomationCard onOpen={() => onNavigate("automation")} />
      </div>

      <AgentMemoryCard onOpen={() => onNavigate("account")} />

      <div className="grid items-start gap-6 md:grid-cols-2 lg:grid-cols-3">
        <VoiceCard state={voiceState} samples={voiceSamples} onOpen={() => onNavigate("voice")} />
        <FaceCard status={faceStatus} clone={faceClone} onOpen={() => onNavigate("face")} />
        <SpeedCard ratio={totals.speedRatio} text={totals.speedText} />
      </div>
    </Page>
  );
}
