import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { AnswerDto, Photo, Profile } from "@/lib/api";
import { t } from "@/i18n";
import { prefs } from "@/lib/utils";
import { usePersistentState } from "@/lib/use-persistent-state";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import { ALL_QUESTIONS, QUESTION_BY_ID, QUESTION_TREE, TOTAL_QUESTIONS, type Question } from "@/lib/questions";
import { QuestionSidebar, STATUS_FILTERS, type StatusFilter } from "@/components/question-sidebar";
import { QuestionView } from "@/components/question-view";
import { SplitPage } from "@/components/layout/page";
import { entryDraftPrefix, useEntryDrafts } from "@/components/entry/drafts";

const lastQuestionKey = (profileId: string) => `blackshard.lastQuestion.${profileId}`;

interface Props {
  profile: Profile;
  answers: Record<string, AnswerDto>;
  modelReady: boolean;

  initialId?: string;
  onAnswerChange: (questionId: string, dto: AnswerDto | null) => void;
  onBusyChange: (busy: boolean) => void;
  photos: Photo[];
  onPhotoAdded: (photo: Photo) => void;
  onPhotoUpdated: (photo: Photo) => void;
  onPhotoRemoved: (photoId: string) => void;
}

function resolveInitial(profileId: string, initialId?: string): Question {
  if (initialId && QUESTION_BY_ID.get(initialId)) return QUESTION_BY_ID.get(initialId)!;
  const saved = prefs.get(lastQuestionKey(profileId));
  return (saved && QUESTION_BY_ID.get(saved)) || ALL_QUESTIONS[0];
}

export function QuestionsPage({
  profile,
  answers,
  modelReady,
  initialId,
  onAnswerChange,
  onBusyChange,
  photos,
  onPhotoAdded,
  onPhotoUpdated,
  onPhotoRemoved,
}: Props) {
  const profileId = profile.id;
  const [selected, setSelected] = useState<Question>(() => resolveInitial(profileId, initialId));
  const [openPart, setOpenPart] = usePersistentState<string | null>(
    `blackshard.questions.openPart.${profileId}`,
    selected.partId,
    (v): v is string | null => v === null || typeof v === "string",
  );
  const listScrollRef = useScrollMemory<HTMLDivElement>(`blackshard.scroll.${profileId}.questions`);
  const queryKey = `blackshard.questions.query.${profileId}`;
  const [query, setQuery] = useState(() => prefs.get(queryKey) ?? "");
  useEffect(() => {
    prefs.set(queryKey, query);
  }, [query, queryKey]);
  const [status, setStatus] = usePersistentState<StatusFilter>(`blackshard.questions.status.${profileId}`, "", (v): v is StatusFilter => STATUS_FILTERS.some((s) => s === v));
  const [partFilter, setPartFilter] = usePersistentState<string>(`blackshard.questions.part.${profileId}`, "", (v): v is string => typeof v === "string" && (v === "" || QUESTION_TREE.some((p) => p.id === v)));
  const [navLocked, setNavLocked] = useState(false);
  const draftPrefix = entryDraftPrefix(profileId, "answer");
  const drafts = useEntryDrafts(draftPrefix);

  useEffect(() => {
    if (!initialId || !QUESTION_BY_ID.get(initialId)) return;
    setOpenPart(selected.partId);
    prefs.set(lastQuestionKey(profileId), selected.id);
  }, []);

  const locked = useRef(navLocked);
  locked.current = navLocked;
  const select = useCallback(
    (question: Question) => {
      if (locked.current) return;
      setSelected(question);
      setOpenPart(question.partId);
      prefs.set(lastQuestionKey(profileId), question.id);
    },
    [profileId, setOpenPart],
  );

  const selectById = useCallback(
    (id: string) => {
      const q = QUESTION_BY_ID.get(id);
      if (q) select(q);
    },
    [select],
  );

  const navigate = useCallback(
    (delta: -1 | 1) => {
      const next = ALL_QUESTIONS[selected.index + delta];
      if (next) select(next);
    },
    [selected.index, select],
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (target?.closest('[role="slider"], [role="grid"], [role="dialog"], [role="tablist"], [role="listbox"], [role="menu"], [data-roving]')) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      if (e.key === "ArrowLeft") navigate(-1);
      if (e.key === "ArrowRight") navigate(1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  const part = useMemo(() => QUESTION_TREE.find((p) => p.id === selected.partId), [selected.partId]);
  const groupNotes = useMemo(() => part?.groups.find((g) => g.name === selected.group)?.notes ?? [], [part, selected.group]);
  const questionPhotos = useMemo(() => photos.filter((p) => p.questionId === selected.id), [photos, selected.id]);

  const handleBusy = useCallback(
    (busy: boolean) => {
      setNavLocked(busy);
      onBusyChange(busy);
    },
    [onBusyChange],
  );

  return (
    <SplitPage
      title={t.questions.page.title}
      description={t.questions.page.description}
      mainKey={selected.id}
      aside={
        <QuestionSidebar
          tree={QUESTION_TREE}
          answers={answers}
          drafts={drafts}
          selectedId={selected.id}
          onSelect={selectById}
          query={query}
          onQueryChange={setQuery}
          status={status}
          onStatusChange={setStatus}
          part={partFilter}
          onPartChange={setPartFilter}
          openPart={openPart}
          onOpenPartChange={setOpenPart}
          navLocked={navLocked}
          listViewportRef={listScrollRef}
        />
      }
    >
        <QuestionView
          question={selected}
          partTitle={part?.title ?? selected.partTitle}
          groupNotes={groupNotes}
          answer={answers[selected.id]}
          draftKey={`${draftPrefix}${selected.id}`}
          modelReady={modelReady}
          position={selected.index + 1}
          total={TOTAL_QUESTIONS}
          canPrev={selected.index > 0}
          canNext={selected.index < TOTAL_QUESTIONS - 1}
          onNavigate={navigate}
          onAnswerChange={onAnswerChange}
          onBusyChange={handleBusy}
          photos={questionPhotos}
          onPhotoAdded={onPhotoAdded}
          onPhotoUpdated={onPhotoUpdated}
          onPhotoRemoved={onPhotoRemoved}
        />
    </SplitPage>
  );
}
