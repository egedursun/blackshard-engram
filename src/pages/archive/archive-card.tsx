import { memo, useState } from "react";
import { AlertTriangle, AudioLines, Brush, Code2, File, FileText, Film, FolderClosed, ImageOff, LayoutTemplate, Loader2, Music, Package, PenLine, Presentation, Shapes, Sheet, type LucideIcon } from "lucide-react";

import { fileUrl, type ArchiveItem } from "@/lib/api";
import { formatBytes, formatClock, formatInteger, formatRelative } from "@/lib/format";
import { t } from "@/i18n";
import { svgUrl } from "@/components/chat/artifacts/artifact-body";
import { IconFill, ImageFill, TextFill, TileCard, TileFrame, TileStatus, TileText, VideoFill } from "@/components/tile-card";

const SENT_ICONS: Record<string, LucideIcon> = { document: FileText, image: ImageOff, audio: AudioLines, video: Film, package: Package, file: File, folder: FolderClosed };
const MADE_ICONS: Record<string, LucideIcon> = { document: PenLine, code: Code2, html: LayoutTemplate, svg: Shapes, slides: Presentation, sheet: Sheet, drawing: Brush, song: Music };

export function isFile(item: ArchiveItem): boolean {
  return item.side === "sent" || item.written;
}

export function itemIcon(item: ArchiveItem): LucideIcon {
  if (isFile(item) && item.category === "code") return Code2;
  return (isFile(item) ? SENT_ICONS[item.kind] : MADE_ICONS[item.kind]) ?? File;
}

export function kindName(item: ArchiveItem): string {
  if (isFile(item) && item.category === "code") return t.archive.made.code;
  return isFile(item) ? (t.archive.kinds[item.kind] ?? item.kind) : (t.archive.made[item.kind] ?? item.kind);
}

export function personName(item: ArchiveItem): string {
  const name = item.speakerName ?? item.speaker ?? t.archive.card.unknownPerson;
  return item.sentByYou ? t.archive.card.toPerson(name) : name;
}

function sameAsPerson(item: ArchiveItem): boolean {
  const chat = chatName(item).toLocaleLowerCase();
  const person = (item.speakerName ?? item.speaker ?? "").toLocaleLowerCase();
  return person !== "" && (chat === person || chat.startsWith(`${person} ·`));
}

export function chatName(item: ArchiveItem): string {
  if (item.sessionTitle) return item.sessionTitle;
  if (item.sessionId === null && item.source !== "chat") return t.archive.card.noChat;
  return t.archive.card.deletedChat;
}

export function extensionOf(name: string): string | null {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return null;
  const ext = name.slice(dot + 1);
  return ext.length <= 6 ? ext.toUpperCase() : null;
}

function badge(item: ArchiveItem): string | null {
  const C = t.archive.card;
  if (item.durationMs !== null && (item.kind === "audio" || item.kind === "video" || item.kind === "song")) return formatClock(item.durationMs);
  if (item.kind === "drawing") return item.reason === "proactive" ? C.proactive : null;
  if (item.missing) return C.missing;
  if (item.side === "made" && !item.written) return item.kind === "code" && item.language ? item.language : item.lines ? C.lines(formatInteger(item.lines)) : null;
  if (item.kind === "document") return C.chars(formatInteger(item.chars));
  if (item.kind === "package") return item.files ? C.files(item.files) : extensionOf(item.title);
  if (item.kind === "file") return extensionOf(item.title);
  return null;
}

function Tile({ item }: { item: ArchiveItem }) {
  const [failed, setFailed] = useState(false);
  const src = item.thumb ? fileUrl(item.thumb) : item.path ? fileUrl(item.path) : "";
  const Icon = itemIcon(item);
  const corner = badge(item);
  const status =
    item.heard === "pending" ? (
      <TileStatus icon={Loader2} tone="progress" spin>
        {t.archive.card.pending}
      </TileStatus>
    ) : item.missing ? (
      <TileStatus icon={AlertTriangle} tone="warning">
        {t.archive.card.missing}
      </TileStatus>
    ) : item.heard === "failed" ? (
      <TileStatus icon={AlertTriangle} tone="warning">
        {t.archive.card.failed}
      </TileStatus>
    ) : null;

  let fill;
  if ((item.kind === "image" || item.kind === "drawing") && src && !failed) fill = <ImageFill src={src} onFail={() => setFailed(true)} />;
  else if (item.kind === "video" && src) fill = <VideoFill src={src} fallback={Film} />;
  else if (item.kind === "svg" && item.svg)
    fill = (
      <span className="grid size-full place-items-center bg-white p-5">
        <img src={svgUrl(item.svg)} alt="" loading="lazy" className="max-h-full max-w-full object-contain transition-transform duration-300 group-hover:scale-[1.03]" />
      </span>
    );
  else if (item.head) fill = <TextFill text={item.head} mono={item.category === "code"} />;
  else if (item.excerpt && !item.heard && (item.kind === "document" || item.kind === "code" || item.kind === "file")) fill = <TextFill text={item.excerpt} mono={item.kind === "code"} />;
  else fill = <IconFill icon={Icon} tone={item.kind === "audio" || item.kind === "song" ? "audio" : item.side === "made" ? "made" : "sent"} caption={corner || status ? null : extensionOf(item.title)} />;

  return (
    <TileFrame badge={corner} status={status}>
      {fill}
    </TileFrame>
  );
}

export const ArchiveCard = memo(function ArchiveCard({ item, onOpen }: { item: ArchiveItem; onOpen: (item: ArchiveItem) => void }) {
  const C = t.archive.card;
  const said = item.heard === "ready" ? (item.excerpt ?? C.noSpeech) : item.kind === "song" ? item.excerpt : null;
  const size = item.kind === "folder" || item.missing ? null : isFile(item) || item.kind === "drawing" || item.kind === "song" ? formatBytes(item.bytes) : item.version && item.version > 1 ? C.version(item.version) : null;
  return (
    <TileCard
      label={C.open(item.title)}
      onOpen={() => onOpen(item)}
      tile={<Tile item={item} />}
      text={<TileText top={[personName(item), kindName(item)]} title={item.title} detail={said} detailMuted={!item.excerpt} foot={[sameAsPerson(item) ? "" : chatName(item), [formatRelative(item.createdAt), size].filter(Boolean).join(" · ")]} />}
    />
  );
});
