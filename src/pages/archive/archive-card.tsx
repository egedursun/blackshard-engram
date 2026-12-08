import { memo, useState } from "react";
import { AlertTriangle, AudioLines, Brush, Code2, File, FileText, Film, ImageOff, LayoutTemplate, Loader2, Package, PenLine, Play, Presentation, Shapes, Sheet, type LucideIcon } from "lucide-react";

import { fileUrl, type ArchiveItem } from "@/lib/api";
import { formatBytes, formatClock, formatInteger, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { svgUrl } from "@/components/chat/artifacts/artifact-body";

const SENT_ICONS: Record<string, LucideIcon> = { document: FileText, image: ImageOff, audio: AudioLines, video: Film, package: Package, file: File };
const MADE_ICONS: Record<string, LucideIcon> = { document: PenLine, code: Code2, html: LayoutTemplate, svg: Shapes, slides: Presentation, sheet: Sheet, drawing: Brush };

export function itemIcon(item: ArchiveItem): LucideIcon {
  if (item.side === "sent" && item.category === "code") return Code2;
  return (item.side === "made" ? MADE_ICONS[item.kind] : SENT_ICONS[item.kind]) ?? File;
}

export function kindName(item: ArchiveItem): string {
  if (item.side === "sent" && item.category === "code") return t.archive.made.code;
  return item.side === "made" ? (t.archive.made[item.kind] ?? item.kind) : (t.archive.kinds[item.kind] ?? item.kind);
}

export function personName(item: ArchiveItem): string {
  return item.speaker ?? t.archive.card.unknownPerson;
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
  if (item.durationMs !== null && (item.kind === "audio" || item.kind === "video")) return formatClock(item.durationMs);
  if (item.kind === "drawing") return item.reason === "proactive" ? C.proactive : null;
  if (item.side === "made") return item.kind === "code" && item.language ? item.language : item.lines ? C.lines(formatInteger(item.lines)) : null;
  if (item.kind === "document") return C.chars(formatInteger(item.chars));
  if (item.kind === "package") return item.files ? C.files(item.files) : extensionOf(item.title);
  if (item.kind === "file") return extensionOf(item.title);
  return null;
}

function Tile({ item }: { item: ArchiveItem }) {
  const [failed, setFailed] = useState(false);
  const src = item.thumb ? fileUrl(item.thumb) : item.path ? fileUrl(item.path) : "";
  const Icon = itemIcon(item);
  const label = badge(item);

  let body;
  if ((item.kind === "image" || item.kind === "drawing") && src && !failed) {
    body = <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />;
  } else if (item.kind === "video" && src && !failed) {
    body = (
      <>
        <video src={`${src}#t=0.1`} preload="metadata" muted playsInline onError={() => setFailed(true)} className="size-full bg-black object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        <span className="absolute inset-0 grid place-items-center">
          <span className="grid size-10 place-items-center rounded-full bg-black/55 text-white ring-1 ring-white/25 backdrop-blur-sm transition-transform group-hover:scale-110">
            <Play className="size-4 translate-x-px" />
          </span>
        </span>
      </>
    );
  } else if (item.kind === "svg" && item.svg) {
    body = (
      <span className="grid size-full place-items-center bg-white p-5">
        <img src={svgUrl(item.svg)} alt="" loading="lazy" className="max-h-full max-w-full object-contain transition-transform duration-300 group-hover:scale-[1.03]" />
      </span>
    );
  } else {
    const audio = item.kind === "audio";
    body = (
      <span className={cn("grid size-full place-items-center bg-gradient-to-br", audio ? "from-brand-cyan/20 to-brand-violet/15" : item.side === "made" ? "from-brand-violet/25 to-brand-cyan/10" : "from-brand-violet/15 to-brand-cyan/10")}>
        <span className={cn("grid size-14 place-items-center rounded-2xl bg-background/40 ring-1 ring-inset ring-white/10 backdrop-blur-sm transition-transform duration-300 group-hover:scale-105", audio ? "text-brand-cyan" : "text-brand-lavender")}>
          <Icon className="size-6" />
        </span>
      </span>
    );
  }

  return (
    <span className="relative block aspect-[16/10] w-full overflow-hidden rounded-xl bg-card/60 ring-1 ring-inset ring-border/70">
      {body}
      {item.heard === "pending" && (
        <span className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-full bg-background/80 px-2 py-1 text-[11px] font-medium text-foreground ring-1 ring-inset ring-border/70 backdrop-blur-sm">
          <Loader2 className="size-3 animate-spin text-brand-cyan motion-reduce:animate-none" aria-hidden="true" />
          {t.archive.card.pending}
        </span>
      )}
      {item.heard === "failed" && (
        <span className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-full bg-background/80 px-2 py-1 text-[11px] font-medium text-warning ring-1 ring-inset ring-warning/30 backdrop-blur-sm">
          <AlertTriangle className="size-3" aria-hidden="true" />
          {t.archive.card.failed}
        </span>
      )}
      {label && <span className="absolute right-2.5 bottom-2.5 max-w-[70%] truncate rounded-md bg-background/80 px-1.5 py-0.5 font-mono text-[11px] text-foreground/90 tabular-nums ring-1 ring-inset ring-border/60 backdrop-blur-sm">{label}</span>}
    </span>
  );
}

export const ArchiveCard = memo(function ArchiveCard({ item, onOpen }: { item: ArchiveItem; onOpen: (item: ArchiveItem) => void }) {
  const C = t.archive.card;
  const said = item.heard === "ready" ? (item.excerpt ?? C.noSpeech) : null;
  const size = item.side === "sent" || item.kind === "drawing" ? formatBytes(item.bytes) : item.version && item.version > 1 ? C.version(item.version) : null;
  return (
    <button type="button" onClick={() => onOpen(item)} aria-label={C.open(item.title)} className="group flex w-full cursor-pointer flex-col gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background">
      <Tile item={item} />
      <span className="flex min-w-0 flex-col gap-1 px-0.5">
        <span className="flex items-center justify-between gap-3 text-[11.5px] text-muted-foreground">
          <span className="min-w-0 truncate" title={personName(item)}>
            {personName(item)}
          </span>
          <span className="shrink-0">{kindName(item)}</span>
        </span>
        <span className="line-clamp-2 text-[14px] leading-6 font-medium break-words text-foreground" title={item.title}>
          {item.title}
        </span>
        {said && <span className={cn("line-clamp-2 text-[12.5px] leading-5 break-words", item.excerpt ? "text-foreground/75" : "text-muted-foreground")}>{said}</span>}
        <span className="flex items-center justify-between gap-3 pt-0.5 text-[11.5px] text-muted-foreground/80">
          <span className="min-w-0 truncate" title={chatName(item)}>
            {chatName(item)}
          </span>
          <span className="shrink-0 tabular-nums">{[formatRelative(item.createdAt), size].filter(Boolean).join(" · ")}</span>
        </span>
      </span>
    </button>
  );
});
