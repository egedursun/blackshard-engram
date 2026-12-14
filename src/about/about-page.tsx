import { LegalLinks } from "@/components/legal/legal-links";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";

import { t } from "@/i18n";
import { prefs } from "@/lib/utils";
import { Aurora } from "@/components/ambient";
import { Page } from "@/components/layout/page";

import { AboutBody, AboutTabs, type AboutTab, type GuideTarget } from "./content";

export function aboutSeenKey(profileId: string): string {
  return `blackshard.about.seen.${profileId}`;
}

export function AboutPage({ profileId, onNavigate, onSeen }: { profileId: string; onNavigate: (target: GuideTarget) => void; onSeen: () => void }) {
  const [tab, setTab] = useState<AboutTab>("intro");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    prefs.set(aboutSeenKey(profileId), "1");
    onSeen();
  }, [profileId, onSeen]);

  return (
    <Page scrollRef={scrollRef} title="BlackShard" description={t.about.page.description}>
      <div className="space-y-8">
        <AboutTabs
          tab={tab}
          onChange={(next) => {
            setTab(next);
            scrollRef.current?.scrollTo({ top: 0 });
          }}
        />
        <div id="about-panel" role="tabpanel" aria-labelledby={`about-tab-${tab}`}>
          <AboutBody tab={tab} onNavigate={onNavigate} />
        </div>
        <LegalLinks />
      </div>
    </Page>
  );
}

export function AboutScreen({ onBack }: { onBack: () => void }) {
  const [tab, setTab] = useState<AboutTab>("intro");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);

  return (
    <div ref={scrollRef} className="relative h-full overflow-y-auto scrollbar-thin">
      <Aurora />
      <div className="relative z-10 mx-auto w-full max-w-5xl px-10 pt-14 pb-16">
        <button
          type="button"
          onClick={onBack}
          className="mb-8 flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 -ml-2 text-[13px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-4" /> {t.about.page.backToUsers}
        </button>
        <div className="space-y-8">
          <AboutTabs
            tab={tab}
            onChange={(next) => {
              setTab(next);
              scrollRef.current?.scrollTo({ top: 0 });
            }}
          />
          <div id="about-panel" role="tabpanel" aria-labelledby={`about-tab-${tab}`}>
            <AboutBody tab={tab} />
          </div>
          <LegalLinks />
        </div>
      </div>
    </div>
  );
}
