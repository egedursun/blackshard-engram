import { type ReactNode } from "react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { SubTabs } from "@/components/ui/sub-tabs";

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
  return <SubTabs size="lg" label={t.about.tabsLabel} value={tab} onChange={onChange} idPrefix="about-tab" controls="about-panel" tabs={TABS.map((key) => ({ value: key, label: t.about.tabs[key] }))} />;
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
