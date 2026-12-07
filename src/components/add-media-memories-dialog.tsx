import { useEffect, useState } from "react";
import { AudioLines, Film, FolderOpen, Loader2, Trash2 } from "lucide-react";

import { api, toBackendError, type MediaCandidate, type MediaItem, type RejectedFile } from "@/lib/api";
import { formatBytes, todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/typography";

interface Row extends MediaCandidate {
  caption: string;
  takenOn: string;
}

export function AddMediaMemoriesDialog({
  kind,
  open,
  onOpenChange,
  birthDate,
  defaultDate,
  onAdded,
}: {
  kind: "videos" | "audio";
  defaultDate?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  birthDate: string | null;
  onAdded: (items: MediaItem[]) => void;
}) {
  const D = t.gallery.addMediaDialog;
  const [token, setToken] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejected, setRejected] = useState<RejectedFile[]>([]);

  useEffect(() => {
    if (open) return;
    setToken(null);
    setRows([]);
    setError(null);
    setRejected([]);
  }, [open]);

  async function pick() {
    setPicking(true);
    setError(null);
    setRejected([]);
    try {
      const picked = await api.pickMedia(kind === "videos" ? "video" : "audio");
      if (!picked) return;
      setToken(picked.token);
      setRows(picked.candidates.map((c) => ({ ...c, caption: "", takenOn: defaultDate ?? "" })));
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setPicking(false);
    }
  }

  const usable = rows.filter((r) => r.error === null);

  async function add() {
    if (!token || usable.length === 0) return;
    setAdding(true);
    setError(null);
    try {
      const done = await api.addStandaloneMedia(
        token,
        usable.map((r) => ({ index: r.index, caption: r.caption.trim() || null, takenOn: r.takenOn || null })),
      );
      if (done.media.length) onAdded(done.media);
      if (done.rejected.length) {
        setRejected(done.rejected);
        setToken(null);
        setRows([]);
      } else {
        onOpenChange(false);
      }
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setAdding(false);
    }
  }

  const Icon = kind === "videos" ? Film : AudioLines;

  return (
    <Dialog open={open} onOpenChange={(next) => !adding && onOpenChange(next)}>
      <DialogContent hideClose={adding} onInteractOutside={(e) => adding && e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{D.title[kind]}</DialogTitle>
          <DialogDescription>{D.description[kind]}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div className={cn("flex flex-col items-center gap-2 rounded-xl border border-dashed border-border/80 px-6 text-center", rows.length === 0 ? "py-12" : "py-5")}>
            <Icon className="size-6 text-muted-foreground" aria-hidden="true" />
            <Text variant="caption">{D.hint[kind]}</Text>
            <Button variant="outline" size="sm" onClick={() => void pick()} disabled={picking || adding} className="mt-1">
              {picking ? <Loader2 className="animate-spin" /> : <FolderOpen />} {rows.length ? D.chooseAgain : D.choose}
            </Button>
          </div>
          {error && (
            <Alert tone="destructive" onDismiss={() => setError(null)}>
              {error}
            </Alert>
          )}
          {rejected.length > 0 && (
            <Alert tone="destructive" onDismiss={() => setRejected([])}>
              <span className="block">{t.attachments.rejected}</span>
              <ul className="mt-1 list-disc pl-5">
                {rejected.map((r) => (
                  <li key={`${r.name}-${r.reason}`}>
                    <span className="font-medium">{r.name}</span>: {r.reason}
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          {rows.length > 0 && (
            <ul className="space-y-3">
              {rows.map((row) => (
                <li key={row.index} className={cn("space-y-2.5 rounded-xl p-3 ring-1 ring-inset", row.error ? "bg-destructive/[0.05] ring-destructive/40" : "bg-background/40 ring-border/70")}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-[12.5px] text-muted-foreground" title={row.name}>
                      {row.kind ? `${t.attachments.kinds[row.kind]} · ` : ""}
                      {row.name}
                      {row.byteSize > 0 && ` · ${formatBytes(row.byteSize)}`}
                    </p>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={D.remove}
                      onClick={() => setRows((prev) => prev.filter((r) => r.index !== row.index))}
                      disabled={adding}
                      className="shrink-0 hover:text-destructive"
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  {row.error ? (
                    <p className="text-[12.5px] text-destructive">{row.error}</p>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      <Input
                        value={row.caption}
                        onChange={(e) => setRows((prev) => prev.map((r) => (r.index === row.index ? { ...r, caption: e.target.value } : r)))}
                        placeholder={D.captionPlaceholder}
                        aria-label={t.gallery.mediaDetail.caption}
                        disabled={adding}
                        className="h-9 min-w-0 flex-1 text-[13.5px]"
                      />
                      <DateField
                        label={t.gallery.mediaDetail.date}
                        value={row.takenOn}
                        onChange={(v) => setRows((prev) => prev.map((r) => (r.index === row.index ? { ...r, takenOn: v } : r)))}
                        min={birthDate ?? "1900-01-01"}
                        max={todayIso()}
                        clearable
                        placeholder={t.gallery.mediaDetail.datePlaceholder}
                        disabled={adding}
                        size="sm"
                        className="w-48"
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </DialogBody>
        <DialogFooter>
          <Text variant="caption">{rows.length === 0 ? D.none : ""}</Text>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={adding}>
              {t.common.cancel}
            </Button>
            <Button onClick={() => void add()} disabled={adding || usable.length === 0}>
              {adding ? <Loader2 className="animate-spin" /> : <Icon />} {adding ? D.adding : D.add(usable.length)}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
