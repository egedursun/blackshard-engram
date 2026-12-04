import { useRef, useState } from "react";
import { ImagePlus, Pencil, Save, Trash2 } from "lucide-react";

import { api, toBackendError, type Photo, type PhotoOwner } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { PhotoImage } from "@/components/photo-image";
import { PhotoLightbox } from "@/components/photo-lightbox";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const MAX_PHOTOS = 5;
const MAX_EXPERIENCE_PHOTOS = 10;
const MAX_BYTES = 100 * 1024 * 1024;
const MAX_CAPTION = 32_000;
const ACCEPT = "image/jpeg,image/png,image/webp";

interface Props {
  owner: PhotoOwner;
  photos: Photo[];
  hasOwner: boolean;
  emptyHint: string;
  onAdded: (photo: Photo) => void;
  onUpdated: (photo: Photo) => void;
  onRemoved: (photoId: string) => void;
}

function PhotoRowItem({
  photo,
  onUpdated,
  onRequestDelete,
  onError,
  onOpen,
}: {
  photo: Photo;
  onUpdated: (photo: Photo) => void;
  onRequestDelete: (photo: Photo) => void;
  onError: (message: string) => void;
  onOpen: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(photo.caption ?? "");
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const dirty = draft.trim() !== (photo.caption ?? "");

  function startEdit() {
    setDraft(photo.caption ?? "");
    setEditing(true);
  }

  async function save() {
    setSaving(true);
    try {
      const next = await api.updatePhotoCaption(photo.id, draft.trim() === "" ? null : draft.trim());
      onUpdated(next);
      setEditing(false);
    } catch (err) {
      onError(toBackendError(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className="flex gap-5 border-t border-border/60 py-5 first:border-t-0 first:pt-0 last:pb-0">
      <button
        type="button"
        onClick={onOpen}
        aria-label={t.photos.section.enlarge}
        className="group h-24 w-32 shrink-0 cursor-zoom-in overflow-hidden rounded-lg ring-1 ring-inset ring-border/70 outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring"
      >
        <PhotoImage photo={photo} className="size-full transition-transform duration-300 group-hover:scale-[1.03]" />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {editing ? (
          <>
            <textarea
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={MAX_CAPTION}
              rows={4}
              placeholder={t.photos.section.captionPlaceholder}
              aria-label={t.photos.section.captionLabel}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && dirty && !saving) void save();
                if (e.key === "Escape") setEditing(false);
              }}
              className="max-h-80 min-h-24 w-full resize-y rounded-lg bg-input px-3 py-2.5 text-[14px] leading-6 text-foreground ring-1 ring-inset ring-border outline-none placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div className="flex items-center justify-between gap-3">
              <Text variant="caption" className="tabular-nums">
                {draft.length}/{MAX_CAPTION}
              </Text>
              <div className="flex items-center gap-1.5">
                <Button variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={saving}>
                  {t.common.cancel}
                </Button>
                <Button size="sm" onClick={() => void save()} disabled={!dirty || saving}>
                  <Save /> {t.common.save}
                </Button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-1">
              <p
                className={cn(
                  "text-[14px] leading-6 whitespace-pre-wrap break-words",
                  photo.caption ? "text-foreground" : "text-muted-foreground",
                  !expanded && "line-clamp-4",
                )}
              >
                {photo.caption ?? t.photos.noCaption}
              </p>
              {photo.caption && (photo.caption.length > 280 || photo.caption.split("\n").length > 4) && (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="cursor-pointer text-[12.5px] font-medium text-brand-cyan outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {expanded ? t.photos.section.showLess : t.photos.section.showAll}
                </button>
              )}
            </div>
            <div className="mt-auto flex items-center justify-end gap-1.5">
              <Button variant="ghost" size="sm" onClick={startEdit}>
                <Pencil /> {photo.caption ? t.common.edit : t.photos.section.addCaption}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => onRequestDelete(photo)} className="hover:text-destructive">
                <Trash2 /> {t.common.delete}
              </Button>
            </div>
          </>
        )}
      </div>
    </li>
  );
}

export function PhotosSection({ owner, photos, hasOwner, emptyHint, onAdded, onUpdated, onRemoved }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Photo | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const limit = owner.kind === "experience" ? MAX_EXPERIENCE_PHOTOS : MAX_PHOTOS;
  const canAdd = hasOwner && photos.length < limit && !busy;

  function validate(file: File): string | null {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      return t.photos.section.unsupported;
    }
    if (file.size > MAX_BYTES) return t.photos.section.tooLarge;
    return null;
  }

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const file = files[0];
    if (inputRef.current) inputRef.current.value = "";
    const problem = validate(file);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onAdded(await api.savePhoto(owner, file));
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    const target = toDelete;
    setToDelete(null);
    setError(null);
    try {
      await api.deletePhoto(target.id);
      onRemoved(target.id);
    } catch (err) {
      setError(toBackendError(err).message);
    }
  }

  return (
    <Section
      title={t.photos.section.title}
      description={t.photos.section.description(limit)}
      actions={
        <>
          <Text variant="caption" className="tabular-nums">
            {formatInteger(photos.length)}/{limit}
          </Text>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => void onFiles(e.target.files)}
            aria-label={t.photos.section.choose}
          />
          <Button variant="secondary" size="sm" disabled={!canAdd} onClick={() => inputRef.current?.click()}>
            <ImagePlus /> {t.photos.section.add}
          </Button>
        </>
      }
    >
      {!hasOwner && <Text variant="small" className="pb-2">{emptyHint}</Text>}
      {error && (
        <div className="pb-4">
          <Alert tone="destructive" onDismiss={() => setError(null)}>{error}</Alert>
        </div>
      )}
      {photos.length > 0 && (
        <ul className="pb-2">
          {photos.map((p, i) => (
            <PhotoRowItem
              key={p.id}
              photo={p}
              onUpdated={onUpdated}
              onRequestDelete={setToDelete}
              onError={setError}
              onOpen={() => setLightboxIndex(i)}
            />
          ))}
        </ul>
      )}

      <PhotoLightbox
        photos={photos}
        index={lightboxIndex}
        onIndexChange={setLightboxIndex}
        onClose={() => setLightboxIndex(null)}
      />

      <AlertDialog open={toDelete !== null} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.photos.section.confirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {t.photos.section.confirmBody}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); void confirmDelete(); }}>{t.photos.section.deleteForever}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}
