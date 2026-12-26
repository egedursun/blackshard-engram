import { useState, type ReactNode } from "react";
import { Play, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export type FillTone = "audio" | "made" | "sent";

export function TileFrame({ children, badge, status }: { children: ReactNode; badge?: ReactNode; status?: ReactNode }) {
  return (
    <span className="relative block aspect-[16/10] w-full overflow-hidden rounded-xl bg-card/60 ring-1 ring-inset ring-border/70">
      {children}
      {status && <span className="absolute top-2.5 left-2.5">{status}</span>}
      {badge && <span className="absolute right-2 bottom-2 max-w-[70%] truncate rounded-md bg-background/80 px-1.5 py-0.5 text-[10.5px] md:right-2.5 md:bottom-2.5 md:text-[11px] text-foreground/90 tabular-nums ring-1 ring-inset ring-border/60 backdrop-blur-sm">{badge}</span>}
    </span>
  );
}

export function TileStatus({ icon: Icon, tone, spin, children }: { icon: LucideIcon; tone: "progress" | "warning"; spin?: boolean; children: ReactNode }) {
  return (
    <span className={cn("flex items-center gap-1.5 rounded-full bg-background/80 px-2 py-1 text-[11px] font-medium ring-1 ring-inset backdrop-blur-sm", tone === "warning" ? "text-warning ring-warning/30" : "text-foreground ring-border/70")}>
      <Icon className={cn("size-3", tone === "progress" && "text-brand-cyan", spin && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
      {children}
    </span>
  );
}

export function IconFill({ icon: Icon, tone, caption }: { icon: LucideIcon; tone: FillTone; caption?: string | null }) {
  return (
    <span className={cn("flex size-full flex-col items-center justify-center gap-2.5 bg-gradient-to-br", tone === "audio" ? "from-brand-cyan/20 to-brand-violet/15" : tone === "made" ? "from-brand-violet/25 to-brand-cyan/10" : "from-brand-violet/15 to-brand-cyan/10")}>
      <span className={cn("grid size-10 place-items-center rounded-xl bg-background/40 md:size-14 md:rounded-2xl ring-1 ring-inset ring-white/10 backdrop-blur-sm transition-transform duration-300 group-hover:scale-105", tone === "audio" ? "text-brand-cyan" : "text-brand-lavender")}>
        <Icon className="size-5 md:size-6" />
      </span>
      {caption && <span className="text-[11px] font-semibold tracking-[0.12em] text-foreground/70">{caption}</span>}
    </span>
  );
}

export function TextFill({ text, mono = false }: { text: string; mono?: boolean }) {
  return (
    <span className="block size-full bg-gradient-to-br from-brand-violet/10 to-brand-cyan/5 p-3 md:p-4">
      <span className="block size-full overflow-hidden rounded-lg bg-background/55 px-3 py-2.5 ring-1 ring-inset ring-white/10 [mask-image:linear-gradient(to_bottom,black_70%,transparent)]">
        <span className={cn("block text-[11.5px] leading-[1.55] text-foreground/75", mono ? "font-mono text-[10.5px] whitespace-pre" : "whitespace-pre-line [overflow-wrap:anywhere]")}>{text}</span>
      </span>
    </span>
  );
}

export function ImageFill({ src, onFail }: { src: string; onFail: () => void }) {
  return <img src={src} alt="" loading="lazy" onError={onFail} className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />;
}

export function VideoFill({ src, fallback }: { src: string; fallback: LucideIcon }) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      {src && !failed ? <video src={`${src}#t=0.1`} preload="metadata" muted playsInline onError={() => setFailed(true)} className="size-full bg-black object-cover transition-transform duration-300 group-hover:scale-[1.03]" /> : <IconFill icon={fallback} tone="sent" />}
      <span className="absolute inset-0 grid place-items-center">
        <span className="grid size-10 place-items-center rounded-full bg-black/55 text-white ring-1 ring-white/25 backdrop-blur-sm transition-transform group-hover:scale-110">
          <Play className="size-4 translate-x-px" />
        </span>
      </span>
    </>
  );
}

export function TileText({ top, title, titleMuted, detail, detailMuted, foot }: { top: [string, string]; title: string; titleMuted?: boolean; detail?: string | null; detailMuted?: boolean; foot?: [string, string | null] }) {
  return (
    <span className="flex min-w-0 flex-col gap-1 px-0.5">
      <span className="flex items-center justify-between gap-3 text-[11.5px] text-muted-foreground">
        <span className="min-w-0 truncate" title={top[0]}>
          {top[0]}
        </span>
        <span className="shrink-0 tabular-nums">{top[1]}</span>
      </span>
      <span className={cn("line-clamp-2 text-[14px] leading-6 break-words", titleMuted ? "text-muted-foreground italic" : "font-medium text-foreground")} title={titleMuted ? undefined : title}>
        {title}
      </span>
      {detail && (
        <span className={cn("line-clamp-2 text-[12.5px] leading-5 break-words", detailMuted ? "text-muted-foreground" : "text-foreground/75")} title={detail}>
          {detail}
        </span>
      )}
      {foot && (
        <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 pt-0.5 text-[11.5px] text-muted-foreground/80 max-md:flex-col max-md:items-start">
          <span className="min-w-0 max-w-full truncate" title={foot[0]}>
            {foot[0]}
          </span>
          {foot[1] && <span className="ml-auto shrink-0 tabular-nums max-md:ml-0">{foot[1]}</span>}
        </span>
      )}
    </span>
  );
}

export function TileCard({ tile, text, label, onOpen, after }: { tile: ReactNode; text: ReactNode; label: string; onOpen: () => void; after?: ReactNode }) {
  return (
    <div className="flex h-full w-full flex-col">
      <button type="button" onClick={onOpen} aria-label={label} className="group flex w-full cursor-pointer flex-col gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background">
        {tile}
        {text}
      </button>
      {after && <div className="mt-auto pt-3">{after}</div>}
    </div>
  );
}
