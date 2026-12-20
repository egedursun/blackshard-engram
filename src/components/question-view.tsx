import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import type { AnswerDto, Photo } from "@/lib/api";
import { t } from "@/i18n";
import { formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { answerAdapter } from "@/lib/entries";
import type { Question } from "@/lib/questions";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";
import { STATUS_STYLE } from "@/components/question-sidebar";
import { EntryEditor } from "@/components/entry/entry-editor";

interface Props {
  question: Question;
  partTitle: string;
  groupNotes: string[];
  answer: AnswerDto | undefined;
  draftKey: string;
  modelReady: boolean;
  position: number;
  total: number;
  canPrev: boolean;
  canNext: boolean;
  onNavigate: (delta: -1 | 1) => void;
  onAnswerChange: (questionId: string, dto: AnswerDto | null) => void;
  onBusyChange: (busy: boolean) => void;
  photos: Photo[];
  onPhotoAdded: (photo: Photo) => void;
  onPhotoUpdated: (photo: Photo) => void;
  onPhotoRemoved: (photoId: string) => void;
}

export function QuestionView({
  question,
  partTitle,
  groupNotes,
  answer,
  draftKey,
  modelReady,
  position,
  total,
  canPrev,
  canNext,
  onNavigate,
  onAnswerChange,
  onBusyChange,
  photos,
  onPhotoAdded,
  onPhotoUpdated,
  onPhotoRemoved,
}: Props) {
  const [busy, setBusy] = useState(false);
  const adapter = useMemo(() => answerAdapter(question.id), [question.id]);
  const handleChange = useCallback((dto: AnswerDto | null) => onAnswerChange(question.id, dto), [onAnswerChange, question.id]);
  const handleBusy = useCallback(
    (next: boolean) => {
      setBusy(next);
      onBusyChange(next);
    },
    [onBusyChange],
  );
  const status = answer?.status;
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setStuck(!entry.isIntersecting), { threshold: 0 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="min-w-0">
      <div ref={sentinelRef} aria-hidden="true" className="h-px" />
      <header
        className={cn(
          "sticky top-0 z-10 -mx-3 flex items-center justify-between gap-6 rounded-xl px-3 py-2.5 transition-[background-color,box-shadow,backdrop-filter] duration-200 max-md:-mx-4 max-md:gap-3 max-md:rounded-none max-md:px-4",
          stuck
            ? "bg-[color-mix(in_oklab,var(--card)_82%,transparent)] shadow-[0_8px_24px_-16px_rgb(0_0_0/0.8)] ring-1 ring-inset ring-border/60 backdrop-blur-xl max-md:bg-[color-mix(in_oklab,var(--card)_96%,transparent)] max-md:ring-0 max-md:border-b max-md:border-border/60"
            : "bg-transparent",
        )}
      >
        <nav aria-label={t.questions.view.location} className="min-w-0 space-y-0.5">
          <p className="flex min-w-0 items-center gap-2 text-[11.5px] text-muted-foreground">
            <span className="shrink-0 font-mono">{question.partId}</span>
            <span aria-hidden="true" className="text-muted-foreground/50">·</span>
            <span className="truncate" title={partTitle}>{partTitle}</span>
          </p>
          <p className="truncate text-[13.5px] font-medium text-foreground/90" title={question.group}>
            {question.group}
          </p>
        </nav>
        <div className="flex shrink-0 items-center gap-1.5">
          {!modelReady && (
            <Badge variant="warning" className="mr-2">
              {t.questions.view.modelRequired}
            </Badge>
          )}
          <span className="mr-2 text-[12px] text-muted-foreground tabular-nums">
            {formatInteger(position)} / {formatInteger(total)}
          </span>
          <Button variant="ghost" size="icon-sm" onClick={() => onNavigate(-1)} disabled={!canPrev || busy} aria-label={t.questions.view.prev} title={t.questions.view.prevHint}>
            <ChevronLeft />
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={() => onNavigate(1)} disabled={!canNext || busy} aria-label={t.questions.view.next} title={t.questions.view.nextHint}>
            <ChevronRight />
          </Button>
        </div>
      </header>

      <div className="space-y-6 pt-8">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="violet" className="tabular-nums">
                {t.questions.number(question.index + 1)}
              </Badge>
              {status && (
                <Badge variant="outline">
                  <span className={cn("size-1.5 rounded-full", STATUS_STYLE[status].dot)} />
                  {STATUS_STYLE[status].label}
                </Badge>
              )}
            </div>
            <Text as="h1" variant="question">
              {question.text}
            </Text>
            {groupNotes.length > 0 && (
              <Alert tone="info" title={t.questions.view.groupNote}>
                <div className="space-y-1.5">
                  {groupNotes.map((n, i) => (
                    <p key={i}>{n}</p>
                  ))}
                </div>
              </Alert>
            )}
          </div>

          <EntryEditor
            key={question.id}
            entry={answer}
            adapter={adapter}
            draftKey={draftKey}
            modelReady={modelReady}
            onChange={handleChange}
            onBusyChange={handleBusy}
            owner={{ kind: "answer", key: question.id }}
            photos={photos}
            onPhotoAdded={onPhotoAdded}
            onPhotoUpdated={onPhotoUpdated}
            onPhotoRemoved={onPhotoRemoved}
            labels={t.questions.answer}
          />
      </div>
    </div>
  );
}
