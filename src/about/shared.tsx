import { useRef, type KeyboardEvent, type ReactNode } from "react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";

export type AboutTab = "intro" | "guide" | "faq" | "about";
export type GuideTarget = "overview" | "chat" | "automation" | "archive" | "questions" | "memories" | "experiences" | "people" | "writings" | "gallery" | "voice" | "face" | "body" | "dna" | "account" | "collective" | "mobile";

function Slogan() {
  return <>{t.about.slogan}</>;
}

function BrandLine() {
  return <>{t.about.brandLine}</>;
}

function Positioning() {
  return <>{t.about.positioning}</>;
}

export const SLOGAN = <Slogan />;
export const BRAND_LINE = <BrandLine />;
export const POSITIONING = <Positioning />;

const TABS: AboutTab[] = ["intro", "guide", "faq", "about"];

export function AboutTabs({ tab, onChange }: { tab: AboutTab; onChange: (tab: AboutTab) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.indexOf(tab);
    const next = e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowLeft" ? (i - 1 + TABS.length) % TABS.length : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    onChange(TABS[next]);
    ref.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  };
  return (
    <div ref={ref} role="tablist" aria-label={t.about.tabsLabel} onKeyDown={onKey} className="flex gap-7 border-b border-border/60">
      {TABS.map((key) => {
        const active = key === tab;
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={active}
            id={`about-tab-${key}`}
            aria-controls="about-panel"
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(key)}
            className={cn(
              "-mb-px cursor-pointer border-b-2 pb-3.5 text-[14px] outline-none max-md:min-h-11 max-md:min-w-11 max-md:px-1 transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              active ? "border-brand-violet font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.about.tabs[key]}
          </button>
        );
      })}
    </div>
  );
}

export function OptionalBadge({ className }: { className?: string }) {
  return <span className={cn("inline-flex items-center rounded-full bg-brand-cyan/12 px-2 py-0.5 text-[11px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25", className)}>{t.about.optional}</span>;
}

export function Kicker({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-[12.5px] font-medium tracking-[0.01em] text-brand-lavender", className)}>{children}</p>;
}

export function SectionTitle({ kicker, title, body, className }: { kicker?: string; title: ReactNode; body?: ReactNode; className?: string }) {
  return (
    <div className={cn("max-w-2xl space-y-2.5", className)}>
      {kicker && <Kicker>{kicker}</Kicker>}
      <h3 className="text-balance text-[26px] leading-tight font-semibold tracking-[-0.025em] text-foreground">{title}</h3>
      {body && <p className="text-pretty text-[14.5px] leading-7 text-muted-foreground">{body}</p>}
    </div>
  );
}
