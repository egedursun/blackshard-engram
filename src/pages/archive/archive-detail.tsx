import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Download, FolderOpen, Loader2, MessageSquare, Save, Trash2, X, PenLine } from "lucide-react";

import { api, fileUrl, toBackendError, type ArchiveItem, type ArtifactKind } from "@/lib/api";
import { formatBytes, formatClock, formatDateTime, formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { locale, t } from "@/i18n";
import { AudioPlayer, useExclusive } from "@/components/media-player";
import { ArtifactBody } from "@/components/chat/artifacts/artifact-body";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { chatName, isFile, itemIcon, kindName, personName } from "@/pages/archive/archive-card";
import { FileExplorer } from "@/components/file-explorer";
import { useLatched } from "@/lib/use-latched";
import { useCopy } from "@/components/chat/use-copy";
import { isRemote } from "@/lib/preview-flag";

interface Heard {
  language: string | null;
  speakers: number;
  lines: { from: number; to: number; speaker: string; text: string }[];
  quiet: { from: number; to: number }[];
}

type Moment = { kind: "said"; from: number; to: number; speaker: string; text: string } | { kind: "quiet"; from: number; to: number };

const JOIN_GAP = 1.5;
const PARAGRAPH = 45;
const SHOWN_QUIET = 3;

export function seconds(clock: string): number {
  return clock
    .trim()
    .split(":")
    .reduce((total, part) => total * 60 + (Number(part) || 0), 0);
}

export function parseHeard(text: string): Heard {
  const out: Heard = { language: null, speakers: 0, lines: [], quiet: [] };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const said = /^\[([^\]–-]+)[–-]([^\]]+)\] Speaker (\d+): (.*)$/.exec(line);
    if (said) {
      out.lines.push({ from: seconds(said[1]), to: seconds(said[2]), speaker: said[3], text: said[4].trim() });
      continue;
    }
    if (line.startsWith("No speech:")) {
      out.quiet = line
        .slice("No speech:".length)
        .replace(/\.$/, "")
        .split(",")
        .map((range) => range.split(/[–-]/))
        .filter((pair) => pair.length === 2)
        .map(([a, b]) => ({ from: seconds(a), to: seconds(b) }));
      continue;
    }
    const language = /language: ([a-z-]+)/i.exec(line);
    if (language) out.language = language[1];
    const speakers = /speakers: (\d+)/i.exec(line);
    if (speakers) out.speakers = Number(speakers[1]);
  }
  return out;
}

export function moments(heard: Heard): Moment[] {
  const said: Moment[] = [];
  for (const line of heard.lines) {
    const last = said[said.length - 1];
    if (last && last.kind === "said" && last.speaker === line.speaker && line.from - last.to <= JOIN_GAP && line.to - last.from <= PARAGRAPH) {
      last.to = line.to;
      last.text = `${last.text} ${line.text}`;
    } else {
      said.push({ kind: "said", ...line });
    }
  }
  const quiet: Moment[] = heard.quiet.filter((q) => q.to - q.from >= SHOWN_QUIET).map((q) => ({ kind: "quiet", ...q }));
  return [...said, ...quiet].sort((a, b) => a.from - b.from || (a.kind === "quiet" ? -1 : 1));
}

function languageName(code: string): string {
  try {
    return new Intl.DisplayNames([locale()], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function Transcript({ item, time, onSeek }: { item: ArchiveItem; time: number; onSeek: ((at: number) => void) | null }) {
  const D = t.archive.detail;
  const ready = item.heard === "ready";
  const { text, failed } = useText(item.id, ready, item.updatedAt);
  const heard = useMemo(() => (text === null ? null : parseHeard(text)), [text]);
  const timeline = useMemo(() => (heard ? moments(heard) : []), [heard]);
  const said = timeline.filter((m) => m.kind === "said");
  const activeIndex = onSeek === null ? -1 : said.findIndex((m, i) => time >= m.from && time < (said[i + 1]?.from ?? m.to + 1));
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (activeIndex < 0) return;
    listRef.current?.querySelector(`[data-said="${activeIndex}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeIndex]);

  if (item.heard === null) return null;
  if (item.heard === "pending") return <Notice icon={<Loader2 className="size-4 animate-spin text-brand-cyan motion-reduce:animate-none" />}>{D.pendingBody}</Notice>;
  if (item.heard === "failed") return <Notice>{D.failedBody}</Notice>;
  if (failed) return <Notice>{D.loadFailed}</Notice>;
  if (!heard) return <Notice icon={<Loader2 className="size-4 animate-spin" />}>{D.loading}</Notice>;
  if (heard.lines.length === 0) return <Notice>{D.noSpeechBody}</Notice>;
  const many = heard.speakers > 1;
  let index = -1;
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-foreground">{D.transcript}</h3>
        <span className="text-[12px] text-muted-foreground">{[heard.language && `${D.language}: ${languageName(heard.language)}`, heard.speakers > 0 && D.speakers(heard.speakers)].filter(Boolean).join(" · ")}</span>
      </div>
      <ol ref={listRef} className="space-y-1 rounded-xl bg-background/40 p-2 ring-1 ring-inset ring-border/60">
        {timeline.map((m, i) => {
          if (m.kind === "quiet") {
            return (
              <li key={`q${i}`} className="flex items-center gap-3 px-3 py-1.5 text-[11.5px] text-muted-foreground/80" aria-label={`${D.quietLabel} ${formatClock(m.from * 1000)}–${formatClock(m.to * 1000)}`}>
                <span className="h-px flex-1 bg-border/70" />
                <span className="tabular-nums">
                  {D.quietLabel} · {formatClock(m.from * 1000)}–{formatClock(m.to * 1000)}
                </span>
                <span className="h-px flex-1 bg-border/70" />
              </li>
            );
          }
          index += 1;
          const active = index === activeIndex;
          return (
            <li key={`s${i}`} data-said={index} aria-current={active || undefined} className={cn("grid grid-cols-[52px_minmax(0,1fr)] gap-3 rounded-lg px-3 py-2.5 transition-colors", active ? "bg-brand-violet/[0.12] ring-1 ring-inset ring-brand-violet/25" : "hover:bg-accent/30")}>
              {onSeek ? (
                <button
                  type="button"
                  onClick={() => onSeek(m.from)}
                  aria-label={D.playFrom(formatClock(m.from * 1000))}
                  className={cn("h-6 cursor-pointer self-start rounded-md text-left text-[12px] tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", active ? "font-medium text-brand-lavender" : "text-muted-foreground hover:text-brand-lavender")}
                >
                  {formatClock(m.from * 1000)}
                </button>
              ) : (
                <span className="h-6 text-[12px] leading-6 text-muted-foreground tabular-nums">{formatClock(m.from * 1000)}</span>
              )}
              <div className="min-w-0 space-y-0.5">
                {many && <p className="text-[11.5px] font-medium text-brand-lavender">{D.speaker(m.speaker)}</p>}
                <p data-selectable className="text-[14px] leading-6 break-words text-foreground/90">
                  {m.text}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Notice({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 rounded-xl bg-background/50 px-4 py-3 text-[13px] text-muted-foreground ring-1 ring-inset ring-border/70">
      {icon}
      <span>{children}</span>
    </div>
  );
}

function useText(id: string, enabled: boolean, version: number) {
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setFailed(false);
    api.archiveText(id).then(
      (value) => live && setText(value),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [id, enabled, version]);
  return { text, failed };
}

export function SentBody({ item }: { item: ArchiveItem }) {
  const D = t.archive.detail;
  const src = item.path ? fileUrl(item.path) : "";
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const announce = useExclusive(videoRef);
  const seek = (at: number) => {
    const el = mediaRef.current;
    if (!el) return;
    el.currentTime = at;
    setTime(at);
    void el.play().catch(() => undefined);
  };
  const seekable = Boolean(src) && !failed ? seek : null;
  const needsText = !item.missing && item.kind === "document";
  const { text, failed: textFailed } = useText(item.id, needsText, item.updatedAt);

  if (item.missing) return <Notice>{D.missing}</Notice>;
  if (item.kind === "folder") return <FileExplorer id={item.id} root={item.path} />;
  if (item.kind === "package") return <FileExplorer id={item.id} root={null} />;
  if (item.kind === "image") {
    return src && !failed ? (
      <div className="grid place-items-center rounded-xl bg-black/30 p-2 ring-1 ring-inset ring-border/70">
        <img src={src} alt={item.title} onError={() => setFailed(true)} className="max-h-[58vh] max-w-full rounded-lg object-contain" />
      </div>
    ) : (
      <Notice>{D.cannotPlay}</Notice>
    );
  }
  if (item.kind === "video") {
    return (
      <div className="space-y-5">
        {src && !failed ? (
          <video
            ref={(el) => {
              videoRef.current = el;
              mediaRef.current = el;
            }}
            src={src}
            controls
            playsInline
            onPlay={(e) => announce(e.currentTarget)}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onError={() => setFailed(true)}
            className="max-h-[48vh] w-full rounded-xl bg-black"
          />
        ) : (
          <Notice>{D.cannotPlay}</Notice>
        )}
        <Transcript item={item} time={time} onSeek={seekable} />
      </div>
    );
  }
  if (item.kind === "audio") {
    return (
      <div className="space-y-5">
        {item.path && <AudioPlayer item={{ path: item.path }} mediaRef={mediaRef} onTime={setTime} onFailed={() => setFailed(true)} />}
        <Transcript item={item} time={time} onSeek={seekable} />
      </div>
    );
  }
  if (needsText) {
    if (textFailed) return <Notice>{D.loadFailed}</Notice>;
    if (text === null) return <Notice icon={<Loader2 className="size-4 animate-spin" />}>{D.loading}</Notice>;
    if (!text.trim()) return <Notice>{D.noText}</Notice>;
    return (
      <div className="space-y-3">
        {item.textOnly && <p className="text-[12px] text-muted-foreground">{D.documentNote}</p>}
        <pre data-selectable className="max-h-[56vh] overflow-auto rounded-xl bg-background/50 p-5 font-sans text-[13.5px] leading-6 whitespace-pre-wrap break-words text-foreground/90 ring-1 ring-inset ring-border/70 scrollbar-thin">
          {text}
        </pre>
      </div>
    );
  }
  return <Notice>{D.fileBody}</Notice>;
}

function DrawingBody({ item }: { item: ArchiveItem }) {
  const D = t.archive.detail;
  const [failed, setFailed] = useState(false);
  const src = item.path ? fileUrl(item.path) : "";
  return (
    <div className="space-y-5">
      {src && !failed ? (
        <div className="grid place-items-center rounded-xl bg-black/30 p-2 ring-1 ring-inset ring-border/70">
          <img src={src} alt={item.title} onError={() => setFailed(true)} className="max-h-[58vh] max-w-full rounded-lg object-contain" />
        </div>
      ) : (
        <Notice>{D.cannotPlay}</Notice>
      )}
      {item.excerpt && (
        <section className="space-y-1.5">
          <h3 className="text-[12px] font-medium text-muted-foreground">{D.depicts}</h3>
          <p className="text-[13.5px] leading-6 break-words text-foreground/90">{item.excerpt}</p>
        </section>
      )}
      {item.prompt && (
        <section className="space-y-1.5">
          <h3 className="flex items-center justify-between gap-3 text-[12px] font-medium text-muted-foreground">
            <span>{D.prompt}</span>
            <CopyText text={item.prompt} />
          </h3>
          <p className="max-h-48 overflow-auto rounded-xl bg-background/40 px-3.5 py-3 font-mono text-[12px] leading-5 break-words whitespace-pre-wrap text-foreground/85 ring-1 ring-inset ring-border/60 scrollbar-thin" lang="en">
            {item.prompt}
          </p>
        </section>
      )}
    </div>
  );
}

export function SongBody({ item }: { item: ArchiveItem }) {
  const D = t.archive.detail;
  const [failed, setFailed] = useState(false);
  const song = item.song;
  return (
    <div className="space-y-5">
      {item.path && !item.missing && !failed ? <AudioPlayer item={{ path: item.path }} onFailed={() => setFailed(true)} /> : <Notice>{D.cannotPlay}</Notice>}
      {song?.about && (
        <section className="space-y-1.5">
          <h3 className="text-[12px] font-medium text-muted-foreground">{D.about}</h3>
          <p className="text-[13.5px] leading-6 break-words text-foreground/90">{song.about}</p>
        </section>
      )}
      {song?.lyrics && (
        <section className="space-y-1.5">
          <h3 className="flex items-center justify-between gap-3 text-[12px] font-medium text-muted-foreground">
            <span>{D.lyrics}</span>
            <CopyText text={song.lyrics} />
          </h3>
          <pre data-selectable className="max-h-[40vh] overflow-auto rounded-xl bg-background/40 px-4 py-3.5 font-sans text-[13.5px] leading-6 whitespace-pre-wrap break-words text-foreground/90 ring-1 ring-inset ring-border/60 scrollbar-thin" lang={item.language ?? undefined}>
            {song.lyrics}
          </pre>
        </section>
      )}
      {song?.style && (
        <section className="space-y-1.5">
          <h3 className="flex items-center justify-between gap-3 text-[12px] font-medium text-muted-foreground">
            <span>{D.style}</span>
            <CopyText text={song.style} />
          </h3>
          <p className="max-h-48 overflow-auto rounded-xl bg-background/40 px-3.5 py-3 font-mono text-[12px] leading-5 break-words whitespace-pre-wrap text-foreground/85 ring-1 ring-inset ring-border/60 scrollbar-thin" lang="en">
            {song.style}
          </p>
        </section>
      )}
    </div>
  );
}

function CopyText({ text }: { text: string }) {
  const [done, copy, failed] = useCopy();
  return (
    <Button variant="ghost" size="sm" onClick={() => copy(text)} className={failed ? "text-destructive" : undefined}>
      {failed ? <X /> : done ? <Check /> : <Copy />} <span role={failed ? "alert" : undefined}>{failed ? t.common.copyFailed : done ? t.archive.detail.copied : t.archive.detail.copy}</span>
    </Button>
  );
}

function MadeBody({ item }: { item: ArchiveItem }) {
  const D = t.archive.detail;
  const [content, setContent] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [source, setSource] = useState(false);
  useEffect(() => {
    let live = true;
    setFailed(false);
    api.artifactGet(item.id).then(
      (view) => live && setContent(view.content),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [item.id, item.version]);
  if (failed) return <Notice>{D.loadFailed}</Notice>;
  if (content === null) return <Notice icon={<Loader2 className="size-4 animate-spin" />}>{D.loading}</Notice>;
  const switchable = item.kind === "html" || item.kind === "svg" || item.kind === "slides" || item.kind === "sheet";
  return (
    <div className="space-y-3">
      {switchable && (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" onClick={() => setSource((v) => !v)}>
            {source ? D.showRendered : D.showSource}
          </Button>
        </div>
      )}
      <div className={cn("overflow-auto rounded-xl bg-card ring-1 ring-inset ring-border/70 scrollbar-thin", item.kind === "html" && !source ? "h-[56vh]" : "max-h-[56vh]")}>
        <ArtifactBody kind={item.kind as ArtifactKind} language={item.language} text={content} source={source} title={item.title} />
      </div>
    </div>
  );
}

function Fact({ label, wide = false, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={cn("min-w-0 space-y-0.5", wide && "col-span-full")}>
      <dt className="text-[11.5px] text-muted-foreground">{label}</dt>
      <dd className={cn("text-[13px] text-foreground", wide ? "font-mono text-[12.5px] [overflow-wrap:anywhere]" : "truncate")} title={typeof children === "string" ? children : undefined}>
        {children}
      </dd>
    </div>
  );
}

export function ArchiveDetail({ item: current, onClose, onOpenChat, onOpenWriting }: { item: ArchiveItem | null; onClose: () => void; onOpenChat?: (sessionId: string) => void; onOpenWriting?: (artifactId: string) => void }) {
  const D = t.archive.detail;
  const item = useLatched(current);
  const [confirm, setConfirm] = useState(false);
  const [running, setRunning] = useState<"delete" | "reveal" | "keep" | null>(null);
  const busy = running !== null;
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const shown = item?.id;

  useEffect(() => {
    setError(null);
    setSaved(null);
    setConfirm(false);
  }, [shown]);

  if (!item) return null;
  const Icon = itemIcon(item);
  const sent = item.side === "sent";
  const file = isFile(item);
  const drawing = item.kind === "drawing";
  const song = item.kind === "song";
  const made = drawing || song;
  const length = item.durationMs !== null ? formatClock(item.durationMs) : null;
  const size = item.kind === "folder" || item.missing ? null : file || made ? formatBytes(item.bytes) : item.lines ? t.archive.card.lines(formatInteger(item.lines)) : null;
  const confirmKey = drawing ? "drawing" : song ? "song" : item.written ? "written" : item.side;
  const copyable = !item.missing && item.kind !== "folder";

  async function run(which: "delete" | "reveal" | "keep", action: () => Promise<void>) {
    setRunning(which);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setRunning(null);
    }
  }

  async function remove() {
    if (!item) return;
    setRunning("delete");
    setError(null);
    try {
      if (sent) await api.agentMemoryRemove(item.id);
      else if (item.written) await api.fileForget(item.id);
      else if (drawing) await api.drawingDelete(item.id);
      else if (song) await api.songDelete(item.id);
      else await api.artifactDelete(item.id);
      setConfirm(false);
      onClose();
    } catch (err) {
      setError(toBackendError(err).message);
      setConfirm(false);
    } finally {
      setRunning(null);
    }
  }

  const keep = () =>
    run("keep", async () => {
      const path = file || made ? await api.archiveSaveCopy(item.id) : await api.artifactExport(item.id);
      if (path) setSaved(path);
    });

  return (
    <Dialog open={current !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="w-[min(94vw,58rem)]">
        <DialogHeader>
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-violet/25 to-brand-cyan/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
              <Icon className="size-5" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <DialogTitle className="truncate" title={item.title}>
                {item.title}
              </DialogTitle>
              <DialogDescription>{[kindName(item), item.kind === "code" && item.language].filter(Boolean).join(" · ")}</DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <DialogBody className="space-y-6">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl bg-background/40 px-4 py-3.5 ring-1 ring-inset ring-border/60 sm:grid-cols-4">
            <Fact label={item.sentByYou ? D.to : sent ? D.from : D.by}>{item.sentByYou ? (item.speakerName ?? item.speaker) : personName(item)}</Fact>
            <Fact label={D.chat}>{chatName(item)}</Fact>
            <Fact label={D.source}>{t.archive.source[item.source] ?? item.source}</Fact>
            <Fact label={file ? D.date : drawing ? D.drawn : song ? D.composed : D.updated}>{formatDateTime(file || made ? item.createdAt : item.updatedAt)}</Fact>
            {length && <Fact label={D.length}>{length}</Fact>}
            {size && <Fact label={file || made ? D.size : D.extent}>{size}</Fact>}
            {drawing && item.width && item.height && <Fact label={D.dimensions}>{`${item.width} × ${item.height}`}</Fact>}
            {song && item.song && <Fact label={D.voice}>{D.voices[item.song.voice] ?? item.song.voice}</Fact>}
            {song && item.song?.bpm && <Fact label={D.tempo}>{D.bpm(item.song.bpm)}</Fact>}
            {song && item.song?.keyscale && <Fact label={D.key}>{item.song.keyscale}</Fact>}
            {song && item.song?.timesignature && <Fact label={D.meter}>{D.meterValue(item.song.timesignature)}</Fact>}
            {song && item.language && <Fact label={D.language}>{item.language.toUpperCase()}</Fact>}
            {made && item.reason && <Fact label={D.why}>{item.reason === "proactive" ? D.whyProactive : D.whyAsked}</Fact>}
            {made && item.seed !== null && <Fact label={D.seed}>{String(item.seed)}</Fact>}
            {file && item.mime && <Fact label={D.type}>{item.mime}</Fact>}
            {item.written && item.path && (
              <Fact label={D.where} wide>
                {item.path}
              </Fact>
            )}
          </dl>
          {file ? <SentBody key={item.id} item={item} /> : drawing ? <DrawingBody key={item.id} item={item} /> : song ? <SongBody key={item.id} item={item} /> : <MadeBody key={item.id} item={item} />}
          {saved && (
            <p role="status" className="flex items-center gap-1.5 text-[12.5px] break-all text-success">
              <Check className="size-3.5 shrink-0" /> {D.savedTo(saved)}
            </p>
          )}
          {error && <Text variant="small" className="text-destructive">{error}</Text>}
        </DialogBody>
        <DialogFooter className="max-md:flex-col-reverse max-md:items-stretch max-md:gap-2 max-md:px-4">
          <Button variant="ghost" onClick={() => setConfirm(true)} disabled={busy} className="hover:text-destructive max-md:text-muted-foreground">
            {running === "delete" ? <Loader2 className="animate-spin" /> : <Trash2 />} {item.written ? D.forget : D.delete}
          </Button>
          <div className="flex flex-wrap items-center gap-2 max-md:flex-col-reverse max-md:items-stretch">
            {onOpenWriting && item.side === "made" && item.version !== null && !made && (
              <Button variant="ghost" onClick={() => onOpenWriting(item.id)} disabled={busy}>
                <PenLine /> {D.openWriting}
              </Button>
            )}
            {onOpenChat && item.sessionId && item.sessionTitle && (
              <Button variant="ghost" onClick={() => onOpenChat(item.sessionId as string)} disabled={busy}>
                <MessageSquare /> {D.openChat}
              </Button>
            )}
            {item.path && !item.missing && !isRemote && (
              <Button variant="ghost" onClick={() => void run("reveal", () => api.archiveReveal(item.id))} disabled={busy}>
                {running === "reveal" ? <Loader2 className="animate-spin" /> : <FolderOpen />} {item.kind === "folder" ? D.revealFolder : D.reveal}
              </Button>
            )}
            {(copyable || !file) && (
              <Button variant="secondary" onClick={() => void keep()} disabled={busy}>
                {running === "keep" ? <Loader2 className="animate-spin" /> : file || made ? <Save /> : <Download />} {file || made ? D.saveCopy : D.export}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
      <AlertDialog open={confirm} onOpenChange={(open) => !busy && setConfirm(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{D.confirmTitle[confirmKey]}</AlertDialogTitle>
            <AlertDialogDescription>{D.confirmBody[confirmKey]}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void remove();
              }}
            >
              {running === "delete" && <Loader2 className="animate-spin" />}
              {item.written ? D.forget : D.deleteForever}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
