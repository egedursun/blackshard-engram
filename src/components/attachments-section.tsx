import { useState, type ReactNode } from "react";
import { AudioLines, Film, ImageIcon, Loader2, Paperclip, Pencil, Save, Trash2 } from "lucide-react";

import { api, toBackendError, type MediaItem, type Photo, type PhotoOwner } from "@/lib/api";
import { formatBytes, formatInteger } from "@/lib/format";
import { mediaOf, useMedia } from "@/lib/media-context";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { AudioPlayer, VideoDialog, VideoThumb } from "@/components/media-player";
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
const MAX_PER_KIND = 5;
const MAX_CAPTION = 32_000;

type AttachableKind = "answer" | "memory" | "anecdote" | "writing" | "experience";

interface Props {
  owner: PhotoOwner;
  photos: Photo[];
  hasOwner: boolean;
  emptyHint?: string;
  onAdded: (photo: Photo) => void;
  onUpdated: (photo: Photo) => void;
  onRemoved: (photoId: string) => void;
}

function IconAction({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "grid size-8 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        danger ? "hover:bg-destructive/12 hover:text-destructive" : "hover:bg-accent hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function CaptionBlock({
  value,
  placeholder,
  label,
  onSave,
  onError,
  editing,
  onEditingChange,
}: {
  value: string | null;
  placeholder: string;
  label: string;
  onSave: (caption: string | null) => Promise<void>;
  onError: (message: string) => void;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
}) {
  const [draft, setDraft] = useState(value ?? "");
  const [saving, setSaving] = useState(false);
  const dirty = draft.trim() !== (value ?? "");

  async function save() {
    setSaving(true);
    try {
      await onSave(draft.trim() === "" ? null : draft.trim());
      onEditingChange(false);
    } catch (err) {
      onError(toBackendError(err).message);
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setDraft(value ?? "");
          onEditingChange(true);
        }}
        className={cn(
          "line-clamp-3 w-full cursor-text rounded-md text-left text-[13.5px] leading-6 break-words whitespace-pre-wrap outline-none focus-visible:ring-2 focus-visible:ring-ring",
          value ? "text-foreground" : "text-muted-foreground/80 italic",
        )}
      >
        {value ?? t.attachments.addCaption}
      </button>
    );
  }
  return (
    <div className="space-y-2">
      <textarea
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        maxLength={MAX_CAPTION}
        rows={3}
        placeholder={placeholder}
        aria-label={label}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && dirty && !saving) void save();
          if (e.key === "Escape") onEditingChange(false);
        }}
        className="min-h-20 w-full resize-y rounded-lg bg-input px-3 py-2 text-[13.5px] leading-6 text-foreground ring-1 ring-inset ring-border outline-none placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-ring"
      />
      <div className="flex justify-end gap-1.5">
        <Button variant="ghost" size="sm" onClick={() => onEditingChange(false)} disabled={saving}>
          {t.common.cancel}
        </Button>
        <Button size="sm" onClick={() => void save()} disabled={!dirty || saving}>
          {saving ? <Loader2 className="animate-spin" /> : <Save />} {t.common.save}
        </Button>
      </div>
    </div>
  );
}

function Card({ visual, name, meta, caption, removing, onEdit, onDelete }: { visual: ReactNode; name: string; meta: string; caption: ReactNode; removing: boolean; onEdit: () => void; onDelete: () => void }) {
  const A = t.attachments;
  return (
    <li aria-busy={removing || undefined} className={cn("flex flex-col overflow-hidden rounded-xl bg-card/50 ring-1 ring-inset ring-border/70 transition-opacity", removing && "pointer-events-none opacity-40")}>
      {visual}
      <div className="flex flex-1 flex-col gap-2 p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium text-foreground" title={name}>
              {name}
            </p>
            <p className="text-[11.5px] text-muted-foreground tabular-nums">{meta}</p>
          </div>
          <span className="-mt-1 -mr-1.5 flex shrink-0 items-center">
            <IconAction label={A.edit} onClick={onEdit}>
              <Pencil className="size-3.5" />
            </IconAction>
            <IconAction label={A.remove} onClick={onDelete} danger>
              <Trash2 className="size-3.5" />
            </IconAction>
          </span>
        </div>
        {caption}
      </div>
    </li>
  );
}

function PhotoCard({ photo, removing, onOpen, onUpdated, onDelete, onError }: { photo: Photo; removing: boolean; onOpen: () => void; onUpdated: (photo: Photo) => void; onDelete: () => void; onError: (message: string) => void }) {
  const [editing, setEditing] = useState(false);
  return (
    <Card
      visual={
        <button type="button" onClick={onOpen} aria-label={t.attachments.enlarge} className="group block aspect-[16/10] w-full cursor-zoom-in overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
          <PhotoImage photo={photo} className="size-full transition-transform duration-300 group-hover:scale-[1.03]" />
        </button>
      }
      name={t.attachments.photoName}
      meta={formatBytes(photo.byteSize)}
      caption={
        <CaptionBlock
          value={photo.caption}
          placeholder={t.photos.section.captionPlaceholder}
          label={t.photos.section.captionLabel}
          onSave={async (caption) => onUpdated(await api.updatePhotoCaption(photo.id, caption))}
          onError={onError}
          editing={editing}
          onEditingChange={setEditing}
        />
      }
      removing={removing}
      onEdit={() => setEditing(true)}
      onDelete={onDelete}
    />
  );
}

function VideoCard({ item, removing, onOpenVideo, onUpdated, onDelete, onError }: { item: MediaItem; removing: boolean; onOpenVideo: () => void; onUpdated: (item: MediaItem) => void; onDelete: () => void; onError: (message: string) => void }) {
  const A = t.attachments;
  const [editing, setEditing] = useState(false);
  return (
    <Card
      visual={<VideoThumb item={item} onOpen={onOpenVideo} className="block aspect-[16/10] w-full rounded-none ring-0" />}
      name={item.originalName}
      meta={formatBytes(item.byteSize)}
      caption={
        <CaptionBlock
          value={item.caption}
          placeholder={A.captionPlaceholder.video}
          label={A.captionLabel.video}
          onSave={async (caption) => onUpdated(await api.updateMediaCaption(item.id, caption))}
          onError={onError}
          editing={editing}
          onEditingChange={setEditing}
        />
      }
      removing={removing}
      onEdit={() => setEditing(true)}
      onDelete={onDelete}
    />
  );
}

function AudioRow({ item, removing, onUpdated, onDelete, onError }: { item: MediaItem; removing: boolean; onUpdated: (item: MediaItem) => void; onDelete: () => void; onError: (message: string) => void }) {
  const A = t.attachments;
  const [editing, setEditing] = useState(false);
  return (
    <li aria-busy={removing || undefined} className={cn("space-y-2.5 rounded-xl bg-card/50 p-3.5 ring-1 ring-inset ring-border/70 transition-opacity", removing && "pointer-events-none opacity-40")}>
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-cyan/10 ring-1 ring-inset ring-brand-cyan/30">
          <AudioLines className="size-[18px] text-brand-cyan" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-medium text-foreground" title={item.originalName}>
            {item.originalName}
          </p>
          <p className="text-[11.5px] text-muted-foreground tabular-nums">{formatBytes(item.byteSize)}</p>
        </div>
        <span className="flex shrink-0 items-center">
          <IconAction label={A.edit} onClick={() => setEditing(true)}>
            <Pencil className="size-3.5" />
          </IconAction>
          <IconAction label={A.remove} onClick={onDelete} danger>
            <Trash2 className="size-3.5" />
          </IconAction>
        </span>
      </div>
      <AudioPlayer item={item} />
      <CaptionBlock
        value={item.caption}
        placeholder={A.captionPlaceholder.audio}
        label={A.captionLabel.audio}
        onSave={async (caption) => onUpdated(await api.updateMediaCaption(item.id, caption))}
        onError={onError}
        editing={editing}
        onEditingChange={setEditing}
      />
    </li>
  );
}

function Usage({ icon, label, n, max }: { icon: ReactNode; label: string; n: number; max: number }) {
  return (
    <span
      title={t.attachments.usageLabel(label, n, max)}
      className={cn(
        "flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] tabular-nums ring-1 ring-inset",
        n >= max ? "bg-warning/10 text-warning ring-warning/30" : "bg-card/50 text-muted-foreground ring-border/70",
      )}
    >
      {icon}
      {label}
      <span className="font-medium text-foreground/90">
        {formatInteger(n)}/{formatInteger(max)}
      </span>
    </span>
  );
}

export function AttachmentsSection({ owner, photos, hasOwner, emptyHint, onAdded, onUpdated, onRemoved }: Props) {
  const A = t.attachments;
  const store = useMedia();
  const items = hasOwner ? mediaOf(store.media, owner.kind as AttachableKind, owner.key) : [];
  const videos = items.filter((m) => m.kind === "video");
  const audio = items.filter((m) => m.kind === "audio");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejected, setRejected] = useState<{ name: string; reason: string }[]>([]);
  const [photoToDelete, setPhotoToDelete] = useState<Photo | null>(null);
  const [mediaToDelete, setMediaToDelete] = useState<MediaItem | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [video, setVideo] = useState<MediaItem | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const photoLimit = owner.kind === "experience" ? MAX_EXPERIENCE_PHOTOS : MAX_PHOTOS;
  const full = photos.length >= photoLimit && videos.length >= MAX_PER_KIND && audio.length >= MAX_PER_KIND;
  const canAdd = hasOwner && !busy && !full;
  const empty = photos.length === 0 && items.length === 0;

  async function add() {
    setBusy(true);
    setError(null);
    setRejected([]);
    try {
      const added = await api.addAttachments(owner.kind as AttachableKind, owner.key);
      added.photos.forEach(onAdded);
      if (added.media.length) store.add(added.media);
      setRejected(added.rejected);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    setError(null);
    const photo = photoToDelete;
    const item = mediaToDelete;
    setPhotoToDelete(null);
    setMediaToDelete(null);
    setRemoving(photo?.id ?? item?.id ?? null);
    try {
      if (photo) {
        await api.deletePhoto(photo.id);
        onRemoved(photo.id);
      }
      if (item) {
        await api.deleteMedia(item.id);
        store.remove(item.id);
      }
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setRemoving(null);
    }
  }

  const addButton = (
    <Button variant="secondary" size="sm" disabled={!canAdd} onClick={() => void add()}>
      {busy ? <Loader2 className="animate-spin" /> : <Paperclip />} {busy ? A.adding : A.add}
    </Button>
  );

  return (
    <Section title={A.title} description={A.description} actions={hasOwner && !empty ? addButton : undefined}>
      <div className="space-y-4 pb-2">
        {hasOwner && (
          <div className="flex flex-wrap gap-2">
            <Usage icon={<ImageIcon className="size-3.5" />} label={A.usage.photos} n={photos.length} max={photoLimit} />
            <Usage icon={<Film className="size-3.5" />} label={A.usage.videos} n={videos.length} max={MAX_PER_KIND} />
            <Usage icon={<AudioLines className="size-3.5" />} label={A.usage.audio} n={audio.length} max={MAX_PER_KIND} />
          </div>
        )}
        {hasOwner && full && <Text variant="caption">{A.full}</Text>}
        {error && (
          <Alert tone="destructive" onDismiss={() => setError(null)}>
            {error}
          </Alert>
        )}
        {rejected.length > 0 && (
          <Alert tone="destructive" onDismiss={() => setRejected([])}>
            <span className="block">{A.rejected}</span>
            <ul className="mt-1 list-disc pl-5">
              {rejected.map((r) => (
                <li key={`${r.name}-${r.reason}`}>
                  <span className="font-medium">{r.name}</span>: {r.reason}
                </li>
              ))}
            </ul>
          </Alert>
        )}
        {empty ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border/80 px-6 py-8 text-center">
            <span className="flex items-center -space-x-2">
              {[ImageIcon, Film, AudioLines].map((Icon, i) => (
                <span key={i} className="grid size-10 place-items-center rounded-xl bg-card ring-1 ring-inset ring-border/80">
                  <Icon className={cn("size-[18px]", i === 0 ? "text-brand-lavender" : i === 1 ? "text-brand-pink" : "text-brand-cyan")} />
                </span>
              ))}
            </span>
            <div className="space-y-1">
              <p className="text-[14px] font-medium text-foreground">{A.emptyTitle}</p>
              <Text variant="small" className="max-w-md">
                {hasOwner || !emptyHint ? A.emptyHint : emptyHint}
              </Text>
            </div>
            {hasOwner && addButton}
          </div>
        ) : (
          <>
            {(photos.length > 0 || videos.length > 0) && (
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {photos.map((p, i) => (
                  <PhotoCard key={p.id} photo={p} removing={removing === p.id} onOpen={() => setLightboxIndex(i)} onUpdated={onUpdated} onDelete={() => setPhotoToDelete(p)} onError={setError} />
                ))}
                {videos.map((m) => (
                  <VideoCard key={m.id} item={m} removing={removing === m.id} onOpenVideo={() => setVideo(m)} onUpdated={store.update} onDelete={() => setMediaToDelete(m)} onError={setError} />
                ))}
              </ul>
            )}
            {audio.length > 0 && (
              <ul className="space-y-3">
                {audio.map((m) => (
                  <AudioRow key={m.id} item={m} removing={removing === m.id} onUpdated={store.update} onDelete={() => setMediaToDelete(m)} onError={setError} />
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      <PhotoLightbox photos={photos} index={lightboxIndex} onIndexChange={setLightboxIndex} onClose={() => setLightboxIndex(null)} />
      <VideoDialog item={video} onClose={() => setVideo(null)} />

      <AlertDialog
        open={photoToDelete !== null || mediaToDelete !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPhotoToDelete(null);
            setMediaToDelete(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{mediaToDelete ? A.confirmTitle[mediaToDelete.kind] : t.photos.section.confirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>{mediaToDelete ? A.confirmBody : t.photos.section.confirmBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmDelete();
              }}
            >
              {A.deleteForever}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}
