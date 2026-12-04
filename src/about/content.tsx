import { Faq } from "./faq";
import { Guide } from "./guide";
import { AboutInfo } from "./info";
import { Intro } from "./intro";
import type { AboutTab, GuideTarget } from "./shared";

export { AboutTabs, BRAND_LINE, POSITIONING, SLOGAN, type AboutTab, type GuideTarget } from "./shared";

export function AboutBody({ tab, onNavigate }: { tab: AboutTab; onNavigate?: (target: GuideTarget) => void }) {
  if (tab === "guide") return <Guide onNavigate={onNavigate} />;
  if (tab === "faq") return <Faq />;
  if (tab === "about") return <AboutInfo />;
  return <Intro />;
}
