import { useCallback, useEffect, useRef, useState } from "react";
import { todayIso } from "@/lib/format";
import { AlertCircle, Check, ImagePlus, Loader2, Trash2, Upload } from "lucide-react";

import { api, toBackendError, type Photo } from "@/lib/api";
import { readExifDate } from "@/lib/exif-date";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Textarea } from "@/components/ui/textarea";
import { Text } from "@/components/ui/typography";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const MAX_BATCH = 50;
const MAX_BYTES = 100 * 1024 * 1024;
const ACCEPT = ["image/jpeg", "image/png", "image/webp"];

type ItemStatus = "ready" | "uploading" | "done" | "error";

interface Item {
  key: string;
  file: File;
  url: string;
  caption: string;
  takenOn: string;
  dateFromExif: boolean;
  status: ItemStatus;
  error: string | null;
}

export function AddPhotoMemoriesDialog({
  open,
  onOpenChange,
  birthDate,
  onAdded,
  defaultDate = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  birthDate: string | null;
  onAdded: (photo: Photo) => void;
  defaultDate?: string | null;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const cancelRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef<Item[]>([]);
  const generation = useRef(0);
  const nextKey = useRef(0);
  const dragDepth = useRef(0);
  itemsRef.current = items;

  const reset = useCallback(() => {
    generation.current += 1;
    itemsRef.current.forEach((i) => URL.revokeObjectURL(i.url));
    itemsRef.current = [];
    setItems([]);
    setNotice(null);
    setUploading(false);
    setDragging(false);
    dragDepth.current = 0;
    cancelRef.current = false;
  }, []);

  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  useEffect(() => () => itemsRef.current.forEach((i) => URL.revokeObjectURL(i.url)), []);

  function usableExifDate(exif: string | null, max: string): string | null {
    if (!exif || exif > max || (birthDate && exif < birthDate)) return null;
    return exif;
  }

  async function addFiles(list: FileList | File[]) {
    const run = generation.current;
    const rejected: string[] = [];
    const accepted: File[] = [];
    for (const f of Array.from(list)) {
      if (!ACCEPT.includes(f.type)) rejected.push(t.photos.addDialog.unsupported(f.name));
      else if (f.size > MAX_BYTES) rejected.push(t.photos.addDialog.tooLarge(f.name));
      else accepted.push(f);
    }
    const today = todayIso();
    const dates = await Promise.all(accepted.map((file) => readExifDate(file).catch(() => null)));
    if (run !== generation.current) return;
    const room = Math.max(0, MAX_BATCH - itemsRef.current.filter((i) => i.status !== "done").length);
    if (accepted.length > room) rejected.push(t.photos.addDialog.tooMany(MAX_BATCH, accepted.length - room));
    const prepared: Item[] = accepted.slice(0, room).map((file, i) => {
      const exif = usableExifDate(dates[i], today);
      return {
        key: `photo-${(nextKey.current += 1)}`,
        file,
        url: URL.createObjectURL(file),
        caption: "",
        takenOn: exif ?? defaultDate ?? "",
        dateFromExif: exif !== null,
        status: "ready",
        error: null,
      };
    });
    itemsRef.current = [...itemsRef.current, ...prepared];
    setItems(itemsRef.current);
    setNotice(rejected.length > 0 ? rejected.slice(0, 4).join(" · ") + (rejected.length > 4 ? ` · +${rejected.length - 4}` : "") : null);
  }

  function update(key: string, patch: Partial<Item>) {
    setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  }

  function remove(key: string) {
    setItems((prev) => {
      const target = prev.find((i) => i.key === key);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((i) => i.key !== key);
    });
  }

  async function upload() {
    if (uploading) return;
    setUploading(true);
    cancelRef.current = false;
    const queue = itemsRef.current.filter((i) => i.status !== "done");
    let failures = 0;
    let stopped = false;
    for (const item of queue) {
      if (cancelRef.current) {
        stopped = true;
        break;
      }
      update(item.key, { status: "uploading", error: null });
      try {
        const photo = await api.addPhotoMemory(item.file, {
          caption: item.caption.trim() || null,
          takenOn: item.takenOn || null,
        });
        onAdded(photo);
        update(item.key, { status: "done" });
      } catch (err) {
        failures += 1;
        update(item.key, { status: "error", error: toBackendError(err).message });
      }
    }
    setUploading(false);
    if (!stopped && failures === 0) onOpenChange(false);
  }

  const pending = items.filter((i) => i.status !== "done").length;
  const done = items.filter((i) => i.status === "done").length;
  const failed = items.filter((i) => i.status === "error").length;
  const max = todayIso();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (uploading && !next) return;
        onOpenChange(next);
      }}
    >
      <DialogContent hideClose={uploading} onInteractOutside={(e) => uploading && e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t.photos.addDialog.title}</DialogTitle>
          <DialogDescription>
            {t.photos.addDialog.description}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div
            onDragEnter={(e) => {
              e.preventDefault();
              dragDepth.current += 1;
              if (!uploading) setDragging(true);
            }}
            onDragOver={(e) => e.preventDefault()}
            onDragLeave={() => {
              dragDepth.current = Math.max(0, dragDepth.current - 1);
              if (dragDepth.current === 0) setDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              dragDepth.current = 0;
              setDragging(false);
              if (!uploading) void addFiles(e.dataTransfer.files);
            }}
            className={cn(
              "flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 text-center transition-colors",
              items.length === 0 ? "py-12" : "py-5",
              dragging ? "border-brand-violet bg-brand-violet/[0.06]" : "border-border/80",
            )}
          >
            <ImagePlus className="size-6 text-muted-foreground" aria-hidden="true" />
            <Text variant="small" className="text-foreground/90">
              {t.photos.addDialog.dropHere}
            </Text>
            <Text variant="caption">{t.photos.addDialog.limits(MAX_BATCH)}</Text>
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading} className="mt-1">
              <Upload /> {t.photos.addDialog.choose}
            </Button>
            <input
              ref={fileRef}
              type="file"
              multiple
              accept={ACCEPT.join(",")}
              className="hidden"
              aria-label={t.photos.addDialog.choose}
              onChange={(e) => {
                if (e.target.files) void addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
          {notice && (
            <div className="flex items-start gap-2 rounded-lg bg-warning/10 px-3 py-2 text-[12.5px] text-warning ring-1 ring-inset ring-warning/30">
              <AlertCircle className="mt-0.5 size-4 shrink-0" /> {notice}
            </div>
          )}
          {items.length > 0 && (
            <ul className="space-y-3">
              {items.map((item) => (
                <li
                  key={item.key}
                  className={cn(
                    "grid grid-cols-[112px_minmax(0,1fr)] gap-4 rounded-xl p-3 ring-1 ring-inset",
                    item.status === "error" ? "bg-destructive/[0.05] ring-destructive/40" : item.status === "done" ? "bg-success/[0.05] ring-success/30" : "bg-background/40 ring-border/70",
                  )}
                >
                  <div className="relative aspect-square overflow-hidden rounded-lg bg-black/30">
                    <img src={item.url} alt="" className="size-full object-cover" />
                    {item.status === "uploading" && (
                      <div className="absolute inset-0 grid place-items-center bg-black/50">
                        <Loader2 className="size-5 animate-spin text-white" />
                      </div>
                    )}
                    {item.status === "done" && (
                      <div className="absolute inset-0 grid place-items-center bg-black/40">
                        <Check className="size-6 text-success" strokeWidth={3} />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="min-w-0 truncate text-[12.5px] text-muted-foreground" title={item.file.name}>
                        {item.file.name}
                      </p>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t.photos.addDialog.removeFromList}
                        onClick={() => remove(item.key)}
                        disabled={uploading || item.status === "done"}
                        className="shrink-0 hover:text-destructive"
                      >
                        <Trash2 />
                      </Button>
                    </div>
                    <Textarea
                      value={item.caption}
                      onChange={(e) => update(item.key, { caption: e.target.value })}
                      placeholder={t.photos.addDialog.captionPlaceholder}
                      disabled={uploading || item.status === "done"}
                      className="min-h-16 rounded-lg bg-input px-3 py-2 text-[13.5px] leading-5"
                    />
                    <div className="flex flex-wrap items-center gap-3">
                      <DateField
                        label={t.photos.date}
                        value={item.takenOn}
                        onChange={(v) => update(item.key, { takenOn: v, dateFromExif: false })}
                        min={birthDate ?? "1900-01-01"}
                        max={max}
                        clearable
                        placeholder={t.photos.addDialog.datePlaceholder}
                        disabled={uploading || item.status === "done"}
                        size="sm"
                        className="w-48"
                      />
                      {item.dateFromExif && item.takenOn && <Text variant="caption">{t.photos.addDialog.dateFromExif}</Text>}
                      {!item.takenOn && <Text variant="caption">{t.photos.addDialog.savedUndated}</Text>}
                    </div>
                    {item.error && <p className="text-[12.5px] text-destructive">{item.error}</p>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </DialogBody>
        <DialogFooter>
          <Text variant="caption" className="tabular-nums" aria-live="polite">
            {items.length === 0
              ? t.photos.addDialog.noneSelected
              : `${t.photos.addDialog.count(items.length)}${done > 0 ? ` · ${t.photos.addDialog.added(done)}` : ""}${failed > 0 ? ` · ${t.photos.addDialog.failed(failed)}` : ""}`}
          </Text>
          <div className="flex gap-2">
            {uploading ? (
              <Button variant="ghost" onClick={() => (cancelRef.current = true)}>
                {t.photos.addDialog.stopRemaining}
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                {done > 0 ? t.common.close : t.common.cancel}
              </Button>
            )}
            <Button onClick={() => void upload()} disabled={uploading || pending === 0}>
              {uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />}
              {uploading ? t.photos.addDialog.adding : failed > 0 ? t.common.retry : pending > 0 ? t.photos.addDialog.addN(pending) : t.photos.addDialog.title}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
