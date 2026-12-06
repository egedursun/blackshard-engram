import type { ReactNode } from "react";

import { t } from "@/i18n";
import { useBrain } from "@/brain/brain-provider";
import type { RegionKey } from "@/brain/catalog";
import { cn } from "@/lib/utils";

export type EngramPage = "questions" | "memories" | "experiences" | "writings" | "gallery" | "voice" | "face";

const REGION_OF: Record<Exclude<EngramPage, "questions">, RegionKey> = { memories: "memories", experiences: "experiences", writings: "writings", gallery: "photos", voice: "voice", face: "face" };

export function useEngramProgress(): { overall: number; pages: Record<EngramPage, number>; loaded: boolean } {
  const { fill, loaded } = useBrain();
  const of = (key: RegionKey) => fill.regions.find((r) => r.region.key === key)?.fraction ?? 0;
  const questions = fill.regions.filter((r) => r.region.group === "questions");
  const units = questions.reduce((s, r) => s + r.region.units, 0);
  const answered = questions.reduce((s, r) => s + r.fraction * r.region.units, 0);
  return {
    overall: fill.overall,
    loaded,
    pages: {
      questions: units ? answered / units : 0,
      memories: of(REGION_OF.memories),
      experiences: of(REGION_OF.experiences),
      writings: of(REGION_OF.writings),
      gallery: of(REGION_OF.gallery),
      voice: of(REGION_OF.voice),
      face: of(REGION_OF.face),
    },
  };
}

export function ProgressRing({ value }: { value: number }) {
  const r = 14;
  const length = 2 * Math.PI * r;
  const v = Math.min(1, Math.max(0, value));
  return (
    <svg viewBox="0 0 32 32" className="pointer-events-none absolute -top-[6px] -left-[6px] size-[31px] -rotate-90" aria-hidden="true">
      <circle cx="16" cy="16" r={r} fill="none" stroke="currentColor" strokeOpacity={0.14} strokeWidth="2" />
      {v > 0 && <circle cx="16" cy="16" r={r} fill="none" strokeWidth="2" strokeLinecap="round" strokeDasharray={length} strokeDashoffset={length * (1 - v)} className={cn("transition-[stroke-dashoffset] duration-700", v >= 1 ? "stroke-success" : "stroke-brand-lavender")} />}
    </svg>
  );
}

export function EngramGroup({ onOpen, disabled, children }: { onOpen: () => void; disabled?: boolean; children: (progress: Record<EngramPage, number>) => ReactNode }) {
  const L = t.shell.engram;
  const { pages } = useEngramProgress();
  return (
    <li className="my-1 w-full [@media(max-height:820px)]:my-0">
      <div className="rounded-2xl bg-brand-violet/[0.06] pb-1.5 ring-1 ring-inset ring-brand-violet/20">
        <button
          type="button"
          onClick={onOpen}
          disabled={disabled}
          title={L.hint}
          className="flex w-full cursor-pointer items-center justify-center rounded-t-2xl px-1.5 pt-2.5 pb-1.5 outline-none transition-colors hover:bg-brand-violet/[0.06] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 [@media(max-height:820px)]:pt-1.5 [@media(max-height:820px)]:pb-1"
        >
          <span className="text-[11px] leading-none font-semibold text-brand-lavender">{L.label}</span>
        </button>
        <ul className="flex flex-col gap-1 px-1 [@media(max-height:820px)]:gap-0">{children(pages)}</ul>
      </div>
    </li>
  );
}
