import { useEffect, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Loader2, Pencil, Trash2 } from "lucide-react";

import { api, toBackendError, type Photo } from "@/lib/api";
import { formatInteger, formatMemoryDate, todayIso } from "@/lib/format";
import type { MemoryOwners } from "@/lib/memory-when";
import { QUESTION_BY_ID } from "@/lib/questions";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { PhotoImage, photoSource } from "@/components/photo-image";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";
import { Textarea } from "@/components/ui/textarea";
import { DateField } from "@/components/ui/date-field";
import { SpecterVisibility } from "@/components/specter-visibility";
import { LightboxShell, isInFloatingPanel } from "@/components/lightbox-shell";
import { questionNumber } from "@/lib/questions";

interface Props {
  photos: Photo[];
  index: number | null;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  onOpenQuestion?: (questionId: string) => void;
  onOpenMemory?: (memoryId: string) => void;
  onOpenWriting?: (id: string) => void;
  writingTitles?: Record<string, string>;
  memoryOwners?: MemoryOwners;
  onOpenExperience?: (id: string) => void;
  experienceTitles?: Record<string, string>;
  onOpenPerson?: (id: string) => void;
  onOpenAnecdote?: (id: string) => void;
  peopleTitles?: Record<string, string>;
  anecdoteTitles?: Record<string, string>;
  birthDate?: string | null;
  onPhotoUpdated?: (photo: Photo) => void;
  onPhotoRemoved?: (photoId: string) => void;
}

function StandaloneDetails({
  photo,
  birthDate,
  onUpdated,
  onRemoved,
  onEditingChange,
}: {
  photo: Photo;
  birthDate: string | null;
  onUpdated?: (photo: Photo) => void;
  onRemoved?: (photoId: string) => void;
  onEditingChange: (editing: boolean) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState(photo.caption ?? "");
  const [takenOn, setTakenOn] = useState(photo.takenOn ?? "");
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEditing(false);
    setConfirming(false);
    setError(null);
    setCaption(photo.caption ?? "");
    setTakenOn(photo.takenOn ?? "");
  }, [photo.id, photo.caption, photo.takenOn]);

  useEffect(() => {
    onEditingChange(editing || confirming);
  }, [editing, confirming, onEditingChange]);

  useEffect(() => () => onEditingChange(false), [onEditingChange]);

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Escape" || saving || isInFloatingPanel(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    setEditing(false);
    setConfirming(false);
    setError(null);
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      let updated = photo;
      const nextCaption = caption.trim() || null;
      if (nextCaption !== photo.caption) updated = await api.updatePhotoCaption(photo.id, nextCaption);
      const nextDate = takenOn || null;
      if (nextDate !== photo.takenOn) updated = await api.updatePhotoDate(photo.id, nextDate);
      onUpdated?.(updated);
      setEditing(false);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setSaving(true);
    setError(null);
    try {
      await api.deletePhoto(photo.id);
      onRemoved?.(photo.id);
    } catch (err) {
      setError(toBackendError(err).message);
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <div onKeyDown={onKeyDown} className="w-[min(88vw,560px)] space-y-3 rounded-xl bg-card/80 p-4 text-left ring-1 ring-inset ring-border/70">
        <Textarea
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder={t.photos.lightbox.captionPlaceholder}
          autoFocus
          className="min-h-20 rounded-lg bg-input px-3 py-2 text-[14px] leading-6"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <DateField label={t.photos.date} value={takenOn} onChange={setTakenOn} min={birthDate ?? "1900-01-01"} max={todayIso()} clearable placeholder={t.photos.undated} size="sm" className="w-48" />
          <div className="flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setEditing(false);
                setError(null);
                setCaption(photo.caption ?? "");
                setTakenOn(photo.takenOn ?? "");
              }}
              disabled={saving}
            >
              {t.common.cancel}
            </Button>
            <Button size="sm" onClick={() => void save()} disabled={saving}>
              {saving && <Loader2 className="animate-spin" />} {t.common.save}
            </Button>
          </div>
        </div>
        {error && <p className="text-[12.5px] text-destructive">{error}</p>}
      </div>
    );
  }

  return (
    <div onKeyDown={onKeyDown} className="flex flex-col items-center gap-2">
      <Text variant="body" className={cn("max-h-28 overflow-y-auto whitespace-pre-wrap break-words scrollbar-thin", photo.caption ? "text-foreground" : "text-muted-foreground")}>
        {photo.caption ?? t.photos.noCaption}
      </Text>
      <Text variant="caption">{t.photos.lightbox.photoMemory(photo.takenOn ? formatMemoryDate(photo.takenOn) : t.photos.undated)}</Text>
      {confirming ? (
        <div className="mt-1 flex items-center gap-2 rounded-lg bg-destructive/10 px-3 py-1.5 ring-1 ring-inset ring-destructive/30">
          <Text variant="caption" className="text-destructive">{t.photos.lightbox.confirmDelete}</Text>
          <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={saving} autoFocus>
            {t.common.cancel}
          </Button>
          <Button size="sm" onClick={() => void remove()} disabled={saving} className="bg-none bg-destructive text-white shadow-none hover:bg-destructive/90 hover:brightness-100">
            {saving && <Loader2 className="animate-spin" />} {t.common.delete}
          </Button>
        </div>
      ) : (
        <div className="mt-1 flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            <Pencil /> {t.common.edit}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setConfirming(true)} className="hover:text-destructive">
            <Trash2 /> {t.common.delete}
          </Button>
        </div>
      )}
      <SpecterVisibility recordKey={`photo:${photo.id}`} item className="mt-2 rounded-xl bg-card/60 px-4 py-3 text-left ring-1 ring-inset ring-border/70" />
      {error && <p className="text-[12.5px] text-destructive">{error}</p>}
    </div>
  );
}

export function PhotoLightbox({
  photos,
  index,
  onIndexChange,
  onClose,
  onOpenQuestion,
  onOpenMemory,
  onOpenWriting,
  writingTitles,
  memoryOwners,
  onOpenExperience,
  experienceTitles,
  onOpenPerson,
  onOpenAnecdote,
  peopleTitles,
  anecdoteTitles,
  birthDate = null,
  onPhotoUpdated,
  onPhotoRemoved,
}: Props) {
  const [editing, setEditing] = useState(false);
  const open = index !== null && index >= 0 && index < photos.length;
  const photo = open ? photos[index!] : null;

  useEffect(() => {
    if (!open) return;
    for (const neighbor of [photos[index! - 1], photos[index! + 1]]) {
      const src = neighbor ? photoSource(neighbor) : null;
      if (src) new Image().src = src;
    }
  }, [open, index, photos]);

  if (!open || !photo) return null;
  const isMemory = photo.ownerKind === "memory";
  const isWriting = photo.ownerKind === "writing";
  const question = photo.ownerKind === "answer" ? QUESTION_BY_ID.get(photo.questionId) : undefined;
  const hasPrev = index! > 0;
  const hasNext = index! < photos.length - 1;

  return (
    <LightboxShell
      label={t.photos.lightbox.label}
      onClose={onClose}
      holdKeys={editing}
      onStep={(delta) => {
        const next = index! + delta;
        if (next >= 0 && next < photos.length) onIndexChange(next);
      }}
      leading={
        <Text variant="caption" className="tabular-nums">
          {t.photos.lightbox.position(formatInteger(index! + 1), formatInteger(photos.length))}
        </Text>
      }
      actions={
        <>
          {isMemory && onOpenMemory && (
            <Button variant="outline" size="sm" onClick={() => onOpenMemory(photo.ownerKey)}>
              <ExternalLink /> {t.photos.lightbox.goToMemory}
            </Button>
          )}
          {isWriting && onOpenWriting && (
            <Button variant="outline" size="sm" onClick={() => onOpenWriting(photo.ownerKey)}>
              <ExternalLink /> {t.photos.lightbox.goToWriting}
            </Button>
          )}
          {photo.ownerKind === "experience" && onOpenExperience && (
            <Button variant="outline" size="sm" onClick={() => onOpenExperience(photo.ownerKey)}>
              <ExternalLink /> {t.photos.lightbox.goToExperience}
            </Button>
          )}
          {photo.ownerKind === "person" && onOpenPerson && (
            <Button variant="outline" size="sm" onClick={() => onOpenPerson(photo.ownerKey)}>
              <ExternalLink /> {t.photos.lightbox.goToPerson}
            </Button>
          )}
          {photo.ownerKind === "anecdote" && onOpenAnecdote && (
            <Button variant="outline" size="sm" onClick={() => onOpenAnecdote(photo.ownerKey)}>
              <ExternalLink /> {t.photos.lightbox.goToAnecdote}
            </Button>
          )}
          {photo.ownerKind === "answer" && onOpenQuestion && (
            <Button variant="outline" size="sm" onClick={() => onOpenQuestion(photo.questionId)}>
              <ExternalLink /> {t.photos.lightbox.goToQuestion}
            </Button>
          )}
        </>
      }
    >
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-20">
        <Button
          variant="ghost"
          size="icon"
          className="absolute left-4 top-1/2 -translate-y-1/2"
          onClick={() => onIndexChange(index! - 1)}
          disabled={!hasPrev}
          aria-label={t.photos.lightbox.previous}
        >
          <ChevronLeft />
        </Button>

        <figure className="flex max-h-full max-w-full flex-col items-center gap-4">
          <div className="max-h-[min(72vh,calc(100vh-18rem))] max-w-[min(88vw,1100px)] overflow-hidden rounded-xl ring-1 ring-inset ring-border/70 shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)]">
            <PhotoImage
              key={photo.id}
              photo={photo}
              className="block max-h-[min(72vh,calc(100vh-18rem))] w-auto max-w-[min(88vw,1100px)] object-contain"
              fallbackClassName="flex h-[min(50vh,calc(100vh-18rem))] w-[min(70vw,720px)]"
            />
          </div>
          <figcaption className="max-w-[min(88vw,760px)] text-center">
            {photo.ownerKind === "standalone" ? (
              <StandaloneDetails
                photo={photo}
                birthDate={birthDate}
                onUpdated={onPhotoUpdated}
                onRemoved={onPhotoRemoved}
                onEditingChange={setEditing}
              />
            ) : (
              <>
              <Text
                variant="body"
                className={cn(
                  "max-h-28 overflow-y-auto whitespace-pre-wrap break-words scrollbar-thin",
                  photo.caption ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {photo.caption ?? t.photos.noCaption}
              </Text>
              {question && (
                <Text variant="caption" className="mt-1 font-mono">
                  {questionNumber(photo.questionId)} · {question.text}
                </Text>
              )}
              {isMemory && memoryOwners?.[photo.ownerKey] && (
                <Text variant="caption" className="mt-1">
                  {t.photos.lightbox.memory(memoryOwners[photo.ownerKey].label)}
                </Text>
              )}
              {isWriting && (
                <Text variant="caption" className="mt-1">
                  {t.photos.lightbox.writing(writingTitles?.[photo.ownerKey] ?? t.photos.lightbox.untitled)}
                </Text>
              )}
              {photo.ownerKind === "experience" && (
                <Text variant="caption" className="mt-1">
                  {t.photos.lightbox.experience(experienceTitles?.[photo.ownerKey] ?? t.photos.lightbox.conversation)}
                </Text>
              )}
              {photo.ownerKind === "person" && peopleTitles?.[photo.ownerKey] && (
                <Text variant="caption" className="mt-1">
                  {t.photos.lightbox.person(peopleTitles[photo.ownerKey])}
                </Text>
              )}
              {photo.ownerKind === "anecdote" && anecdoteTitles?.[photo.ownerKey] && (
                <Text variant="caption" className="mt-1">
                  {t.photos.lightbox.anecdote(anecdoteTitles[photo.ownerKey])}
                </Text>
              )}
              </>
            )}
          </figcaption>
        </figure>

        <Button
          variant="ghost"
          size="icon"
          className="absolute right-4 top-1/2 -translate-y-1/2"
          onClick={() => onIndexChange(index! + 1)}
          disabled={!hasNext}
          aria-label={t.photos.lightbox.next}
        >
          <ChevronRight />
        </Button>
      </div>
    </LightboxShell>
  );
}
