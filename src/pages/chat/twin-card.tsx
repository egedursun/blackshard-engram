import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { profilePhotoUrl, useProfilePhoto } from "@/lib/profile-photo";
import { CroppedPhoto } from "@/components/profile-avatar";
import { ShardAvatar } from "@/components/icons";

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
  sessionCount: number;
  hasVoice: boolean;
}) {
  const { photo } = useProfilePhoto(profileId);
  const P = t.chat.page;
  return (
    <div className="flex gap-4 rounded-2xl bg-card/40 p-3 ring-1 ring-inset ring-border/70">
      <div
        className={cn(
          "relative aspect-square w-[112px] shrink-0 self-start overflow-hidden rounded-xl bg-background/60 ring-1 transition-shadow duration-500",
          speaking ? "neon-speaking ring-brand-pink/80" : "ring-inset ring-white/10",
        )}
      >
        {photo ? (
          <CroppedPhoto src={profilePhotoUrl(photo)} crop={photo.crop} className="absolute inset-0 size-full rounded-none shadow-none ring-0" />
        ) : (
          <div className="absolute inset-0 grid place-items-center">
            <ShardAvatar seed={profileId} initial={initial} className="size-16" />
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
      </div>
      <div className="flex min-w-0 flex-1 flex-col py-1">
        <p className="text-[11.5px] font-medium text-muted-foreground">{P.twin.label}</p>
        <p className="mt-0.5 line-clamp-2 text-[16px] leading-tight font-semibold text-foreground [overflow-wrap:anywhere]">{name}</p>
        <span className={cn("mt-2 inline-flex w-fit max-w-full items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ring-1 ring-inset", TONE_CLASS[state.tone])} role="status">
          <span className={cn("size-1.5 shrink-0 rounded-full bg-current", (state.tone === "busy" || state.tone === "live") && "animate-pulse")} />
          <span className="truncate">{state.label}</span>
        </span>
        {progress !== null && (
          <div className="mt-2 h-1 w-full max-w-[140px] overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label={state.label}>
            <div className="h-full rounded-full bg-gradient-to-r from-brand-violet via-brand-cyan to-brand-pink transition-[width] duration-300 ease-out" style={{ width: `${Math.max(4, progress)}%` }} />
          </div>
        )}
        <p className="mt-auto pt-2 text-[11.5px] text-muted-foreground tabular-nums">
          {sessionCount > 0 ? P.chatCount(sessionCount) : P.noChatsYet}
          {hasVoice ? ` · ${P.withOwnVoice}` : ""}
        </p>
      </div>
    </div>
  );
}
