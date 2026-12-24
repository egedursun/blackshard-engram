import { createContext, useContext } from "react";

import { useLang, type Lang } from "../i18n";
import { cn } from "../utils";

const NowContext = createContext<() => number>(() => Date.now());

export const NowProvider = NowContext.Provider;

function localeOf(lang: Lang): string {
  return lang === "tr" ? "tr-TR" : "en-GB";
}

export function when(lang: Lang, ms: number, now: number): string {
  const d = new Date(ms);
  const today = new Date(now);
  const sameDay = d.toDateString() === today.toDateString();
  if (sameDay) return d.toLocaleTimeString(localeOf(lang), { hour: "2-digit", minute: "2-digit" });
  const sameYear = d.getFullYear() === today.getFullYear();
  return d.toLocaleDateString(localeOf(lang), sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}

export function fullTime(lang: Lang, at: number): string {
  return new Date(at).toLocaleString(localeOf(lang), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function Clock({ at, className }: { at: number; className?: string }) {
  const lang = useLang();
  const now = useContext(NowContext)();
  return (
    <time data-clock dateTime={new Date(at).toISOString()} title={fullTime(lang, at)} className={cn("shrink-0 text-[11px] text-muted-foreground tabular-nums", className)}>
      {when(lang, at, now)}
    </time>
  );
}
