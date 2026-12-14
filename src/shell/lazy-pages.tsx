import { lazy, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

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

export function PageFallback() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setVisible(true), 200);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <div role="status" className="grid min-h-0 flex-1 place-items-center">
      {visible && <Loader2 className="size-6 animate-spin text-brand-cyan" aria-hidden="true" />}
      <span className="sr-only">{t.common.loading}</span>
    </div>
  );
}
