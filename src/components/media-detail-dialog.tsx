import { useEffect, useRef, useState } from "react";
import { Check, ExternalLink, Loader2, Save, Trash2 } from "lucide-react";

import { api, fileUrl, toBackendError, type MediaItem } from "@/lib/api";
import { formatBytes, todayIso } from "@/lib/format";
import { t } from "@/i18n";
import { AudioPlayer, useExclusive } from "@/components/media-player";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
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
import { useLatched } from "@/lib/use-latched";
import { SpecterVisibility } from "@/components/specter-visibility";

interface Props {
  item: MediaItem | null;
  sourceLabel: string | null;
  birthDate: string | null;
  onClose: () => void;
  onUpdated: (item: MediaItem) => void;
  onRemoved: (id: string) => void;
  onOpenSource: (item: MediaItem) => void;
}

export function MediaDetailDialog({ item: current, sourceLabel, birthDate, onClose, onUpdated, onRemoved, onOpenSource }: Props) {
  const D = t.gallery.mediaDetail;
  const item = useLatched(current);
  const [caption, setCaption] = useState("");
  const [takenOn, setTakenOn] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const announce = useExclusive(videoRef);
  const shown = useRef<{ id: string; caption: string; takenOn: string } | null>(null);

  useEffect(() => {
    const next = { id: item?.id ?? "", caption: item?.caption ?? "", takenOn: item?.takenOn ?? "" };
    const before = shown.current;
    shown.current = next;
    if (!before || before.id !== next.id) {
      setCaption(next.caption);
      setTakenOn(next.takenOn);
      setError(null);
      setFailed(false);
      setSaved(false);
      return;
    }
    setCaption((draft) => (draft.trim() === before.caption ? next.caption : draft));
    setTakenOn((draft) => (draft === before.takenOn ? next.takenOn : draft));
  }, [item?.id, item?.caption, item?.takenOn]);

  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(false), 2200);
    return () => window.clearTimeout(timer);
  }, [saved]);

  if (!item) return null;
  const standalone = item.ownerKind === "standalone";
  const dirty = caption.trim() !== (item.caption ?? "") || (standalone && takenOn !== (item.takenOn ?? ""));
  const src = fileUrl(item.path);

  async function save() {
    if (!item) return;
    setSaving(true);
    setError(null);
    try {
      if (caption.trim() !== (item.caption ?? "")) onUpdated(await api.updateMediaCaption(item.id, caption.trim() || null));
      if (standalone && takenOn !== (item.takenOn ?? "")) onUpdated(await api.updateMediaDate(item.id, takenOn || null));
      setSaved(true);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!item) return;
    setConfirm(false);
    try {
      await api.deleteMedia(item.id);
      onRemoved(item.id);
      onClose();
    } catch (err) {
      setError(toBackendError(err).message);
    }
  }

  return (
    <Dialog open={current !== null} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="w-[min(94vw,46rem)]">
        <DialogHeader>
          <DialogTitle>{standalone ? t.gallery.standaloneKind[item.kind === "video" ? "videos" : "audio"] : t.attachments.kinds[item.kind]}</DialogTitle>
          <DialogDescription>{D.file(item.originalName, formatBytes(item.byteSize))}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5">
          {item.kind === "video" ? (
            src && !failed ? (
              <video ref={videoRef} src={src} controls playsInline onPlay={(e) => announce(e.currentTarget)} onError={() => setFailed(true)} className="max-h-[52vh] w-full rounded-xl bg-black" />
            ) : (
              <Text variant="small">{t.attachments.cannotPlay}</Text>
            )
          ) : (
            <AudioPlayer item={item} />
          )}
          <label className="block space-y-1.5">
            <span className="text-[12.5px] font-medium text-muted-foreground">{D.caption}</span>
            <Textarea value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={D.captionPlaceholder[item.kind]} maxLength={32_000} className="min-h-24 rounded-lg bg-input px-3 py-2 text-[14px] leading-6" />
          </label>
          {standalone ? (
            <>
              <DateField label={D.date} value={takenOn} onChange={setTakenOn} min={birthDate ?? "1900-01-01"} max={todayIso()} clearable placeholder={D.datePlaceholder} size="sm" className="w-56" />
              <SpecterVisibility recordKey={`media:${item.id}`} item className="pt-1" />
            </>
          ) : (
            sourceLabel && (
              <div className="flex items-center justify-between gap-3 rounded-lg bg-background/50 px-3 py-2.5 ring-1 ring-inset ring-border/70">
                <span className="min-w-0 text-[13px]">
                  <span className="text-muted-foreground">{D.source}: </span>
                  <span className="text-foreground">{sourceLabel}</span>
                </span>
                <Button variant="ghost" size="sm" onClick={() => onOpenSource(item)}>
                  <ExternalLink /> {D.openSource}
                </Button>
              </div>
            )
          )}
          {error && <p className="text-[12.5px] text-destructive">{error}</p>}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setConfirm(true)} className="hover:text-destructive">
            <Trash2 /> {D.delete}
          </Button>
          <div className="flex items-center gap-2">
            {saved && !dirty && (
              <span role="status" className="flex items-center gap-1.5 text-[12.5px] text-success">
                <Check className="size-3.5" /> {D.saved}
              </span>
            )}
            <Button variant="ghost" onClick={onClose} disabled={saving}>
              {D.close}
            </Button>
            <Button onClick={() => void save()} disabled={!dirty || saving}>
              {saving ? <Loader2 className="animate-spin" /> : <Save />} {t.common.save}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.attachments.confirmTitle[item.kind]}</AlertDialogTitle>
            <AlertDialogDescription>{t.attachments.confirmBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void remove();
              }}
            >
              {t.attachments.deleteForever}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
