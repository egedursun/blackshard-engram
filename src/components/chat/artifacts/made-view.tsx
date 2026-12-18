import { useEffect, useState } from "react";
import { ArrowLeft, FolderOpen, ListX, Loader2, Save, X } from "lucide-react";

import { t } from "@/i18n";
import { api, fileUrl, toBackendError, type ArchiveItem } from "@/lib/api";
import { formatBytes, formatClock, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/pages/chat/controls";
import { itemIcon, kindName } from "@/pages/archive/archive-card";
import { SentBody, SongBody } from "@/pages/archive/archive-detail";
import type { ArtifactPanel } from "./use-artifact-panel";
import { isRemote } from "@/lib/preview-flag";

export function MadeIcon({ item, className }: { item: ArchiveItem; className?: string }) {
  const Icon = itemIcon(item);
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-violet/25 to-brand-cyan/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/25", className)}>
      <Icon className="size-[55%]" />
    </span>
  );
}

export function MadeView({ id, panel }: { id: string; panel: ArtifactPanel }) {
  const L = t.chat.artifacts;
  const D = t.archive.detail;
  const [item, setItem] = useState<ArchiveItem | null | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setItem(undefined);
    api
      .archiveItem(id)
      .then((found) => live && setItem(found))
      .catch((err) => live && setError(toBackendError(err).message));
    return () => {
      live = false;
    };
  }, [id]);

  const act = async (action: () => Promise<void>) => {
    setNotice(null);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(toBackendError(err).message);
    }
  };

  const saveCopy = () =>
    act(async () => {
      const path = await api.archiveSaveCopy(id);
      if (path) setNotice(D.savedTo(path));
    });

  const forget = () =>
    act(async () => {
      await api.fileForget(id);
      panel.library();
    });

  const drawing = item?.kind === "drawing";
  const song = item?.kind === "song" ? item.song : null;
  const facts: [string, string][] = [];
  if (item && song) {
    facts.push([D.voice, D.voices[song.voice] ?? song.voice]);
    if (item.durationMs !== null) facts.push([D.length, formatClock(item.durationMs)]);
    if (song.bpm) facts.push([D.tempo, D.bpm(song.bpm)]);
    if (song.keyscale) facts.push([D.key, song.keyscale]);
    if (song.timesignature) facts.push([D.meter, D.meterValue(song.timesignature)]);
    facts.push([D.size, formatBytes(item.bytes)]);
    if (item.seed !== null) facts.push([D.seed, String(item.seed)]);
  }
  if (item && !song) {
    if (drawing && item.prompt) facts.push([D.prompt, item.prompt]);
    if (item.written && item.path) facts.push([D.where, item.path]);
    if (drawing && item.width && item.height) facts.push([D.dimensions, `${item.width} × ${item.height} · ${formatBytes(item.bytes)}`]);
    if (item.written && !item.missing && item.kind !== "folder") facts.push([D.size, formatBytes(item.bytes)]);
    if (drawing && item.seed !== null) facts.push([D.seed, String(item.seed)]);
  }

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border/60 pr-3 pl-3">
        <IconButton label={L.back} onClick={panel.library}>
          <ArrowLeft className="size-4" />
        </IconButton>
        {item && <MadeIcon item={item} className="size-8" />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold text-foreground">{item?.title ?? ""}</p>
          {item && <p className="truncate text-[11.5px] text-muted-foreground tabular-nums">{[kindName(item), formatRelative(item.updatedAt), item.speakerName ?? item.speaker, item.source !== "chat" ? L.fromApi : null].filter(Boolean).join(" · ")}</p>}
        </div>
        <IconButton label={L.close} onClick={panel.close}>
          <X className="size-4" />
        </IconButton>
      </header>
      {item === undefined && !error ? (
        <div className="grid flex-1 place-items-center" role="status" aria-label={L.loading}>
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : !item ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
          <p className="max-w-[320px] text-[13px] text-muted-foreground">{error ?? L.unavailable}</p>
          <Button variant="outline" size="sm" onClick={panel.library}>
            <ArrowLeft /> {L.back}
          </Button>
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 scrollbar-thin">
          {drawing ? (
            item.path && fileUrl(item.path) && <img src={fileUrl(item.path)} alt={item.title} className="mx-auto max-h-[60vh] w-auto rounded-xl object-contain ring-1 ring-inset ring-border/60" />
          ) : item.kind === "song" ? (
            <SongBody key={item.id} item={item} />
          ) : (
            <SentBody key={item.id} item={item} />
          )}
          <div className="flex flex-wrap gap-2">
            {!item.missing && item.kind !== "folder" && (
              <Button size="sm" variant="outline" onClick={() => void saveCopy()}>
                <Save /> {D.saveCopy}
              </Button>
            )}
            {!item.missing && !isRemote && (
              <Button size="sm" variant="outline" onClick={() => void act(() => api.archiveReveal(id))}>
                <FolderOpen /> {item.kind === "folder" ? D.revealFolder : D.reveal}
              </Button>
            )}
            {item.written && (
              <Button size="sm" variant="ghost" onClick={() => void forget()}>
                <ListX /> {D.forget}
              </Button>
            )}
          </div>
          {notice && <p className="text-[12px] break-all text-success">{notice}</p>}
          {error && <p className="text-[12px] text-destructive">{error}</p>}
          {facts.length > 0 && (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[12.5px]">
              {facts.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className={cn("whitespace-pre-wrap text-foreground/85 [overflow-wrap:anywhere]", (label === D.seed || label === D.where) && "font-mono tabular-nums")}>{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </>
  );
}
