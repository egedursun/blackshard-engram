import { memo, useId, useState, type ComponentType, type ReactNode } from "react";
import { Bot, ChevronDown, Droplets, Footprints, GlassWater, Hand, LocateFixed, Lock, MessageCircleQuestion, Moon, Mouse, Smile, Utensils, X } from "lucide-react";

import { band } from "../life/settings";
import { ToiletIcon } from "./icons";
import { Progress, TONE } from "./progress";
import { ScrollFit } from "./scroll-fit";
import { EngramAvatar } from "./engram-avatar";
import { cn } from "./utils";
import { Button } from "./button";
import { Tip } from "./tip";

// The status card's padding under the needs list, kept free above the window's bottom edge.
const CARD_PAD = 12;

export const NEED_ORDER = ["hunger", "thirst", "sleep", "hygiene", "oral", "toilet", "movement"] as const;

type Icon = ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>;

export const NEED_ICON: Record<string, Icon> = { hunger: Utensils, thirst: GlassWater, sleep: Moon, hygiene: Droplets, oral: Smile, toilet: ToiletIcon, movement: Footprints };

export type NeedMeter = { need: string; label: string; sentence: string; value: number };

function Glyph({ need, className }: { need: string; className?: string }) {
  const Icon = NEED_ICON[need] ?? Smile;
  return <Icon className={className} aria-hidden="true" />;
}

const NeedIcon = memo(function NeedIcon({ need, value, size = "sm" }: { need: string; value: number; size?: "sm" | "md" }) {
  const tone = band(value);
  return (
    <span data-need={need} data-tone={tone} data-low={tone === "low" || undefined} className="flex shrink-0 flex-col items-center gap-1">
      <span className={cn("grid place-items-center rounded-lg ring-1 ring-inset transition-[box-shadow,background-color] duration-500", size === "sm" ? "size-[26px]" : "size-8", TONE[tone].tile)}>
        <Glyph need={need} className={size === "sm" ? "size-3.5" : "size-4"} />
      </span>
      {size === "sm" && <Progress aria-hidden="true" value={value} tone={tone} className="h-1 w-[22px] bg-foreground/10" />}
    </span>
  );
});

type NeedsProps = { meters: NeedMeter[]; title: string; showLabel: string; hideLabel: string };

export function sameNeeds(a: NeedsProps, b: NeedsProps): boolean {
  if (a.title !== b.title || a.showLabel !== b.showLabel || a.hideLabel !== b.hideLabel || a.meters.length !== b.meters.length) return false;
  return a.meters.every((m, i) => {
    const n = b.meters[i];
    return m.need === n.need && m.value === n.value && m.label === n.label && m.sentence === n.sentence;
  });
}

export const Needs = memo(function Needs({ meters, title, showLabel, hideLabel }: NeedsProps) {
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  const open = pinned || hover;
  const id = useId();
  return (
    <div data-needs={open ? "open" : "closed"} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          if (pinned) {
            setPinned(false);
            setHover(false);
          } else setPinned(true);
        }}
        className="flex w-full cursor-pointer items-center gap-1.5 rounded-xl p-1 outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="sr-only">{open ? hideLabel : showLabel}</span>
        {meters.map((m) => (
          <NeedIcon key={m.need} need={m.need} value={m.value} />
        ))}
        <ChevronDown className={cn("ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <div className="mt-1.5 animate-result-in space-y-1 border-t border-border/60 pt-2 motion-reduce:animate-none">
            <p className="px-1 pb-0.5 text-[10.5px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{title}</p>
            <ScrollFit data-needs-scroll margin={CARD_PAD} aria-label={title}>
              <ul className="space-y-1.5 pb-px">
                {meters.map((m) => (
                  <li key={m.need} data-need-row={m.need} className="grid grid-cols-[auto_minmax(0,1fr)_5.5rem] items-center gap-x-2.5 px-1">
                    <NeedIcon need={m.need} value={m.value} size="md" />
                    <span className="min-w-0">
                      <span className="block truncate text-[12px] font-medium text-foreground">{m.label}</span>
                      <span className="block text-[11.5px] leading-4 text-muted-foreground">{m.sentence}</span>
                    </span>
                    <Progress role="meter" aria-label={m.label} aria-valuetext={m.sentence} value={m.value} tone={band(m.value)} />
                  </li>
                ))}
              </ul>
            </ScrollFit>
          </div>
        )}
      </div>
    </div>
  );
}, sameNeeds);

export function StatusCard({ name, photo, about, doing, tone = "calm", waitingIcon = "lock", robots, robotTitles, needs, className }: { name: string; photo?: string | null; about?: string; doing: string; tone?: "calm" | "busy" | "waiting" | "quiet"; robots?: string | null; robotTitles?: string[]; needs?: ReactNode; className?: string; waitingIcon?: "lock" | "bot" | "question" }) {
  return (
    <section
      data-status-card
      aria-label={name}
      className={cn(
        "pointer-events-auto w-[312px] rounded-2xl bg-card/85 p-3 shadow-[0_24px_48px_-24px_rgb(0_0_0/0.9)] ring-1 ring-inset ring-border/80 backdrop-blur-xl [background-image:linear-gradient(180deg,rgb(255_255_255/0.05),transparent_60%)]",
        "animate-result-in motion-reduce:animate-none",
        className,
      )}
    >
      <div className="flex items-center gap-3">
        <span className="relative shrink-0">
          <EngramAvatar name={name} photo={photo} className="size-11 rounded-xl text-[15px]" />
          <span aria-hidden="true" className={cn("absolute -right-0.5 -bottom-0.5 size-3 rounded-full ring-2 ring-card", tone === "busy" ? "bg-brand-cyan" : tone === "waiting" ? "bg-warning" : tone === "quiet" ? "bg-muted-foreground" : "bg-success")} />
        </span>
        <div className="min-w-0 flex-1">
          <div data-engram-line className="flex min-w-0 flex-wrap items-center gap-x-2">
            <p className="flex max-w-full flex-auto flex-wrap items-baseline gap-x-1.5" title={about ? `${name} · ${about}` : name}>
              <span data-engram-name className="max-w-full shrink-0 text-[14px] leading-5 font-semibold text-foreground [overflow-wrap:anywhere]">{name}</span>
              {about && <span data-engram-about className="max-w-full min-w-0 truncate text-[11px] leading-5 text-muted-foreground">{about}</span>}
            </p>
            {robots && (
              <Tip content={robotTitles?.length ? robotTitles.join(" · ") : null} align="end">
                <span data-robots-chip tabIndex={0} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-cyan/10 px-1.5 py-px text-[11px] leading-4 font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25 outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Bot className="size-3" aria-hidden="true" />
                  {robots}
                </span>
              </Tip>
            )}
          </div>
          <p role="status" aria-live="polite" title={doing} className="flex min-w-0 items-center gap-1.5 text-[12.5px] leading-5 text-foreground/80">
            {tone === "waiting" && (waitingIcon === "bot" ? <Bot className="size-3 shrink-0 text-brand-cyan" aria-hidden="true" /> : waitingIcon === "question" ? <MessageCircleQuestion data-waiting-icon="question" className="size-3 shrink-0 text-brand-lavender" aria-hidden="true" /> : <Lock className="size-3 shrink-0 text-warning" aria-hidden="true" />)}
            <span data-doing className="truncate">{doing}</span>
          </p>
        </div>
      </div>
      {needs && <div className="mt-2.5">{needs}</div>}
    </section>
  );
}

export function Coachmark({ title, items, dismiss, onDismiss, className }: { title: string; items: { icon: "drag" | "wheel" | "double"; label: string }[]; dismiss: string; onDismiss: () => void; className?: string }) {
  const ICON = { drag: Hand, wheel: Mouse, double: LocateFixed };
  return (
    <aside data-coachmark aria-label={title} className={cn("pointer-events-auto w-[300px] animate-result-in rounded-2xl bg-popover/95 p-3.5 shadow-[0_24px_48px_-20px_rgb(0_0_0/0.95)] ring-1 ring-inset ring-brand-violet/35 backdrop-blur-xl motion-reduce:animate-none", className)}>
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-[13px] font-semibold text-foreground">{title}</p>
        <button type="button" onClick={onDismiss} aria-label={dismiss} className="-mt-1 -mr-1 grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      <ul className="mt-2 space-y-1.5">
        {items.map((it) => {
          const Icon = ICON[it.icon];
          return (
            <li key={it.label} className="flex items-center gap-2.5 text-[12.5px] text-foreground/85">
              <span className="grid size-6 shrink-0 place-items-center rounded-md bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
                <Icon className="size-3.5" aria-hidden="true" />
              </span>
              {it.label}
            </li>
          );
        })}
      </ul>
      <Button size="sm" className="mt-3 w-full" onClick={onDismiss}>
        {dismiss}
      </Button>
    </aside>
  );
}
