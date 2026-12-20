import { lazy, useEffect, useState } from "react";
import { BrandLoader } from "@/components/brand-loader";
import { PageHeader } from "@/components/page-header";
import { PAGE_CONTAINER } from "@/components/layout/page";
import { BlockSkeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import { t } from "@/i18n";

const loaders = {
  overview: () => import("@/pages/overview-page").then((m) => ({ default: m.OverviewPage })),
  chat: () => import("@/pages/chat-page").then((m) => ({ default: m.ChatPage })),
  automation: () => import("@/pages/automation-page").then((m) => ({ default: m.AutomationPage })),
  archive: () => import("@/pages/archive-page").then((m) => ({ default: m.ArchivePage })),
  collective: () => import("@/pages/collective-page").then((m) => ({ default: m.CollectivePage })),
  questions: () => import("@/pages/questions-page").then((m) => ({ default: m.QuestionsPage })),
  memories: () => import("@/pages/memories-page").then((m) => ({ default: m.MemoriesPage })),
  experiences: () => import("@/pages/experiences-page").then((m) => ({ default: m.ExperiencesPage })),
  writings: () => import("@/pages/writings-page").then((m) => ({ default: m.WritingsPage })),
  gallery: () => import("@/pages/gallery-page").then((m) => ({ default: m.GalleryPage })),
  voice: () => import("@/pages/voice-page").then((m) => ({ default: m.VoicePage })),
  face: () => import("@/pages/face-page").then((m) => ({ default: m.FacePage })),
  body: () => import("@/pages/body-page").then((m) => ({ default: m.BodyPage })),
  dna: () => import("@/pages/dna-page").then((m) => ({ default: m.DnaPage })),
  people: () => import("@/pages/people-page").then((m) => ({ default: m.PeoplePage })),
};

export const OverviewPage = lazy(loaders.overview);
export const ChatPage = lazy(loaders.chat);
export const AutomationPage = lazy(loaders.automation);
export const ArchivePage = lazy(loaders.archive);
export const CollectivePage = lazy(loaders.collective);
export const QuestionsPage = lazy(loaders.questions);
export const MemoriesPage = lazy(loaders.memories);
export const ExperiencesPage = lazy(loaders.experiences);
export const WritingsPage = lazy(loaders.writings);
export const GalleryPage = lazy(loaders.gallery);
export const VoicePage = lazy(loaders.voice);
export const FacePage = lazy(loaders.face);
export const BodyPage = lazy(loaders.body);
export const DnaPage = lazy(loaders.dna);
export const PeoplePage = lazy(loaders.people);

export function preloadPages() {
  for (const load of Object.values(loaders)) void load().catch(() => undefined);
}

export function pageHeading(page: string, name: string): { title: string; description: string } | null {
  switch (page) {
    case "overview":
      return { title: t.overview.page.title, description: t.overview.page.description };
    case "chat":
      return { title: t.chat.page.title, description: t.chat.page.description(name) };
    case "automation":
      return { title: t.automation.title, description: t.automation.description(name) };
    case "archive":
      return { title: t.archive.title, description: t.archive.description };
    case "collective":
      return { title: t.collective.title, description: t.collective.description };
    case "questions":
      return { title: t.questions.page.title, description: t.questions.page.description };
    case "memories":
      return { title: t.memories.page.title, description: t.memories.page.description };
    case "experiences":
      return { title: t.experiences.page.title, description: t.experiences.page.description };
    case "people":
      return { title: t.people.page.title, description: t.people.page.description };
    case "writings":
      return { title: t.writings.page.title, description: t.writings.page.description };
    case "gallery":
      return { title: t.gallery.title, description: t.gallery.description };
    case "voice":
      return { title: t.voice.title, description: t.voice.description };
    case "face":
      return { title: t.face.title, description: t.face.description };
    case "body":
      return { title: t.body.title, description: t.body.description };
    case "dna":
      return { title: t.dna.title, description: t.dna.description };
    case "account":
      return { title: t.account.title, description: t.account.description };
    default:
      return null;
  }
}

export function PageFallback({ page, name = "" }: { page?: string; name?: string }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setVisible(true), 200);
    return () => window.clearTimeout(id);
  }, []);
  const heading = page ? pageHeading(page, name) : null;
  if (heading) {
    return (
      <div role="status" aria-label={t.common.loading} className="flex min-h-0 flex-1 flex-col">
        <div className={cn(PAGE_CONTAINER, "shrink-0 pt-5 md:pt-12 short:pt-5")}>
          <PageHeader title={heading.title} description={heading.description} />
        </div>
        <div className={cn(PAGE_CONTAINER, "pt-4")}>{visible && <BlockSkeleton blocks={3} />}</div>
      </div>
    );
  }
  return (
    <div role="status" className="grid min-h-0 flex-1 place-items-center">
      {visible && <BrandLoader />}
      <span className="sr-only">{t.common.loading}</span>
    </div>
  );
}
