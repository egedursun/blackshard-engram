import type { ComponentType, ReactNode } from "react";

import { Tip } from "./tip";
import { cn } from "./utils";

// A square icon button on exactly the date chip's card (season-chip.tsx): the same dark glass, radius, ring, shadow and
// padding, and the same 32 px toned icon tile, so it reads as one group with the chip at the scene's top right. The
// card never changes colour; only the tile's tone does. Its name stays the accessible name; the tooltip says more.
const CARD =
  "group pointer-events-auto grid aspect-square cursor-pointer place-items-center self-stretch rounded-2xl bg-card/85 p-2 shadow-[0_24px_48px_-24px_rgb(0_0_0/0.9)] ring-1 ring-inset ring-border/80 backdrop-blur-xl outline-none transition-colors duration-200 [background-image:linear-gradient(180deg,rgb(255_255_255/0.05),transparent_60%)] hover:bg-accent/80 focus-visible:ring-2 focus-visible:ring-ring animate-result-in motion-reduce:animate-none";
const TILE = "grid size-8 place-items-center rounded-xl ring-1 ring-inset transition-transform duration-200 group-hover:scale-105 group-active:scale-95 motion-reduce:transform-none";
const TONES = {
  violet: "bg-brand-violet/12 text-brand-lavender ring-brand-violet/25",
  pink: "bg-brand-pink/12 text-brand-pink ring-brand-pink/25",
} as const;

export function HudIconButton({ icon: Icon, tone, label, tip, pressed, onClick, ...rest }: { icon: ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>; tone: keyof typeof TONES; label: string; tip: ReactNode; pressed?: boolean; onClick: () => void; "data-action"?: string }) {
  return (
    <Tip content={tip} align="end" className="shrink-0">
      <button type="button" aria-pressed={pressed} aria-label={label} onClick={onClick} className={CARD} {...rest}>
        <span className={cn(TILE, TONES[tone])}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </button>
    </Tip>
  );
}
