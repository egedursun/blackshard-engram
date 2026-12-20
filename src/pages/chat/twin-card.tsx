import { useState } from "react";
import { Maximize2 } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { profilePhotoUrl, useProfilePhoto } from "@/lib/profile-photo";
import { CroppedPhoto } from "@/components/profile-avatar";
import { ShardAvatar } from "@/components/icons";
import { LightboxShell } from "@/components/lightbox-shell";
import { ValueSkeleton } from "@/components/ui/skeleton";
import { ErrorValue } from "@/components/ui/load-error";

export type TwinTone = "muted" | "busy" | "live" | "ready";

const TONE_CLASS: Record<TwinTone, string> = {
  muted: "bg-muted text-muted-foreground ring-border",
  busy: "bg-brand-cyan/10 text-brand-cyan ring-brand-cyan/30",
  live: "bg-brand-pink/12 text-brand-pink ring-brand-pink/30",
  ready: "bg-success/10 text-success ring-success/30",
};

export function TwinCard({
  profileId,
  name,
  initial,
  attachFirst,
  attachSecond,
  slot,
  talking,
  speaking,
  state,
  progress,
  sessionCount,
  countFailed = false,
  hasVoice,
}: {
  profileId: string;
  name: string;
  initial: string;
  attachFirst: (video: HTMLVideoElement | null) => void;
  attachSecond: (video: HTMLVideoElement | null) => void;
  slot: 0 | 1;
  talking: boolean;
  speaking: boolean;
  state: { label: string; tone: TwinTone };
  progress: number | null;
  sessionCount: number | null;
  countFailed?: boolean;
  hasVoice: boolean;
}) {
  const { photo } = useProfilePhoto(profileId);
  const [viewing, setViewing] = useState(false);
  const P = t.chat.page;
  const Frame = photo ? "button" : "div";
  return (
    <div className="flex gap-4 rounded-2xl bg-card/40 p-3 ring-1 ring-inset ring-border/70 max-md:items-center max-md:gap-3 max-md:p-2.5">
      <Frame
        {...(photo ? { type: "button" as const, onClick: () => setViewing(true), "aria-label": P.twin.enlarge, title: P.twin.enlarge } : {})}
        className={cn(
          "group relative aspect-square w-[112px] shrink-0 self-start overflow-hidden rounded-xl transition-shadow duration-500 max-md:w-12 max-md:self-center",
          photo ? "bg-background/60 ring-1" : "ring-0",
          photo && (speaking ? "neon-speaking ring-brand-pink/80" : "ring-inset ring-white/10"),
          photo && "cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-ring",
        )}
      >
        {photo ? (
          <CroppedPhoto src={profilePhotoUrl(photo)} crop={photo.crop} className="absolute inset-0 size-full rounded-none shadow-none ring-0" />
        ) : (
          <div className="absolute inset-0 grid place-items-center">
            <ShardAvatar seed={profileId} initial={initial} className={cn("size-full rounded-xl text-[34px] max-md:text-[18px]", speaking && "neon-speaking")} />
          </div>
        )}
        {photo &&
          [attachFirst, attachSecond].map((attach, index) => (
            <video
              key={index}
              ref={attach}
              playsInline
              preload="auto"
              className={cn("absolute inset-0 size-full object-cover", talking ? (slot === index ? "z-10 opacity-100" : "z-0 opacity-100") : "opacity-0 transition-opacity duration-300")}
            />
          ))}
        {photo && (
          <span className="pointer-events-none absolute inset-0 z-20 grid place-items-center bg-black/0 text-white opacity-0 transition duration-200 group-hover:bg-black/30 group-hover:opacity-100 group-focus-visible:bg-black/30 group-focus-visible:opacity-100">
            <Maximize2 className="size-5 drop-shadow" />
          </span>
        )}
      </Frame>
      {viewing && photo && (
        <LightboxShell label={name} onClose={() => setViewing(false)} leading={<span className="text-[12.5px] text-muted-foreground">{name}</span>}>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 pb-8 scrollbar-thin">
            <div className="max-h-[min(80vh,calc(100vh-10rem))] max-w-[min(88vw,1100px)] shrink-0 overflow-hidden rounded-xl ring-1 ring-inset ring-border/70 shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)]">
              <img src={profilePhotoUrl(photo)} alt={name} draggable={false} className="block max-h-[min(80vh,calc(100vh-10rem))] w-auto max-w-[min(88vw,1100px)] object-contain" />
            </div>
          </div>
        </LightboxShell>
      )}
      <div className="flex min-w-0 flex-1 flex-col py-1 max-md:py-0">
        <p className="text-[11.5px] font-medium text-muted-foreground max-md:hidden">{P.twin.label}</p>
        <p className="mt-0.5 line-clamp-2 text-[16px] leading-tight font-semibold text-foreground [overflow-wrap:anywhere]">{name}</p>
        <span className={cn("mt-2 inline-flex w-fit max-w-full max-md:mt-1 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ring-1 ring-inset", TONE_CLASS[state.tone])} role="status">
          <span className={cn("size-1.5 shrink-0 rounded-full bg-current", (state.tone === "busy" || state.tone === "live") && "animate-pulse")} />
          <span className="truncate">{state.label}</span>
        </span>
        {progress !== null && (
          <div className="mt-2 h-1 w-full max-w-[140px] overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label={state.label}>
            <div className="h-full rounded-full bg-gradient-to-r from-brand-violet via-brand-cyan to-brand-pink transition-[width] duration-300 ease-out" style={{ width: `${Math.max(4, progress)}%` }} />
          </div>
        )}
        <p className="mt-auto pt-2 text-[11.5px] text-muted-foreground tabular-nums max-md:hidden">
          {sessionCount === null ? (countFailed ? <ErrorValue /> : <ValueSkeleton className="w-24" />) : sessionCount > 0 ? P.chatCount(sessionCount) : P.noChatsYet}
          {sessionCount !== null && hasVoice ? ` · ${P.withOwnVoice}` : ""}
        </p>
      </div>
    </div>
  );
}
