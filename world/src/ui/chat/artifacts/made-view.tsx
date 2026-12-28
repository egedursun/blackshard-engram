import { useEffect, useState } from "react";
import { ArrowLeft, ListX, Save, X } from "lucide-react";

import { t } from "../blackshard/i18n";
import { fileUrl, toBackendError, type ArchiveItem } from "../blackshard/api";
import { formatBytes, formatClock, formatRelative } from "../blackshard/format";
import { cn } from "../../utils";
import { Button } from "../../button";
import { IconButton } from "../controls";
import { itemIcon, kindName } from "../blackshard/archive-card";
import { SongCard } from "../media";
import { BlockSkeleton, Delayed } from "../../skeleton";
import { controls } from "../../../panel/controls-api";

export function MadeIcon({ item, className }: { item: ArchiveItem; className?: string }) {
  const Icon = itemIcon(item);
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-violet/25 to-brand-cyan/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/25", className)}>
      <Icon className="size-[55%]" />
    </span>
  );
}

export type MadePanel = { library: () => void; close: () => void };

function download(href: string, name: string) {
  const link = document.createElement("a");
  link.href = href;
  link.download = name;
  link.rel = "noopener";
  link.click();
}

export function MadeView({ id, panel, load }: { id: string; panel: MadePanel; load: (id: string) => Promise<ArchiveItem | null> }) {
  const L = t.chat.artifacts;
  const D = t.archive.detail;
  const [item, setItem] = useState<ArchiveItem | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setItem(undefined);
    load(id)
      .then((found) => live && setItem(found))
      .catch((err) => live && setError(toBackendError(err).message));
    return () => {
      live = false;
    };
  }, [id, load]);

  const act = async (action: () => Promise<void>) => {
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(toBackendError(err).message);
    }
  };

  const saveCopy = () => item?.path && download(fileUrl(item.path), `${item.title}.${item.kind === "song" ? "mp3" : "png"}`);

  const forget = () =>
    act(async () => {
      await controls.forget(id);
      panel.library();
    });

  const drawing = item?.kind === "drawing";
  const song = item?.kind === "song" ? item.song : null;
  const facts: [string, string][] = [];
  if (item && song) {
    if (item.durationMs !== null) facts.push([D.length, formatClock(item.durationMs)]);
    if (song.bpm) facts.push([D.tempo, D.bpm(song.bpm)]);
    if (song.keyscale) facts.push([D.key, song.keyscale]);
  }
  if (item && !song) {
    if (drawing && item.prompt) facts.push([D.prompt, item.prompt]);
    if (item.written && item.path) facts.push([D.where, item.path]);
    if (drawing && item.width && item.height) facts.push([D.dimensions, `${item.width} × ${item.height}`]);
    if (item.written && !item.missing && item.kind !== "folder") facts.push([D.size, formatBytes(item.bytes)]);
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
        <div className="flex-1 p-5">
          <Delayed>
            <BlockSkeleton />
          </Delayed>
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
            item.path && !failed ? (
              <img src={fileUrl(item.path)} alt={item.title} onError={() => setFailed(true)} className="mx-auto max-h-[60vh] w-auto rounded-xl object-contain ring-1 ring-inset ring-border/60" />
            ) : (
              <p className="rounded-xl bg-background/40 px-4 py-3 text-[13px] text-muted-foreground ring-1 ring-inset ring-border/60">{D.cannotPlay}</p>
            )
          ) : item.kind === "song" ? (
            item.path && <SongCard url={item.path} name={`${item.title}.mp3`} seconds={item.durationMs ? item.durationMs / 1000 : undefined} />
          ) : (
            item.missing && <p className="rounded-xl bg-background/40 px-4 py-3 text-[13px] text-muted-foreground ring-1 ring-inset ring-border/60">{D.missing}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {!item.missing && !item.written && (
              <Button size="sm" variant="outline" onClick={saveCopy}>
                <Save /> {D.saveCopy}
              </Button>
            )}
            {item.written && (
              <Button size="sm" variant="ghost" onClick={() => void forget()}>
                <ListX /> {D.forget}
              </Button>
            )}
          </div>
          {error && <p className="text-[12px] text-destructive">{error}</p>}
          {song?.style && (
            <section className="space-y-1.5">
              <h3 className="text-[12px] font-medium text-muted-foreground">{D.style}</h3>
              <p className="max-h-48 overflow-auto rounded-xl bg-background/40 px-3.5 py-3 text-[12.5px] leading-5 break-words whitespace-pre-wrap text-foreground/85 ring-1 ring-inset ring-border/60 scrollbar-thin" lang="en">
                {song.style}
              </p>
            </section>
          )}
          {facts.length > 0 && (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[12.5px]">
              {facts.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className={cn("whitespace-pre-wrap text-foreground/85 [overflow-wrap:anywhere]", label === D.where && "tabular-nums")}>{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </>
  );
}
