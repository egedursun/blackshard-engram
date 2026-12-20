import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Gem } from "lucide-react";

import { t } from "@/i18n";
import { useBrain } from "@/brain/brain-provider";
import { REGION_POINTS, type RegionKey } from "@/brain/catalog";
import { cn } from "@/lib/utils";
import { percentLabel } from "@/brain/fill";

export type EngramPage = "questions" | "memories" | "experiences" | "people" | "writings" | "gallery" | "voice" | "face" | "body";

const REGION_OF: Record<Exclude<EngramPage, "questions">, RegionKey> = { memories: "memories", experiences: "experiences", people: "people", writings: "writings", gallery: "photos", voice: "voice", face: "face", body: "body" };

const GALLERY_REGIONS: RegionKey[] = ["photos", "videos", "audio"];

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
      people: of(REGION_OF.people),
      writings: of(REGION_OF.writings),
      gallery: GALLERY_REGIONS.reduce((s, k) => s + of(k) * REGION_POINTS[k], 0) / GALLERY_REGIONS.reduce((s, k) => s + REGION_POINTS[k], 0),
      voice: of(REGION_OF.voice),
      face: of(REGION_OF.face),
      body: of(REGION_OF.body),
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

function useEdges(ref: React.RefObject<HTMLUListElement | null>) {
  const [edges, setEdges] = useState({ up: false, down: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const up = el.scrollTop > 2;
      const down = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
      setEdges((prev) => (prev.up === up && prev.down === down ? prev : { up, down }));
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    for (const child of Array.from(el.children)) observer.observe(child);
    return () => {
      el.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, [ref]);
  return edges;
}

function EdgeButton({ direction, visible, label, onClick }: { direction: "up" | "down"; visible: boolean; label: string; onClick: () => void }) {
  const Icon = direction === "up" ? ChevronUp : ChevronDown;
  if (!visible) return null;
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      title={label}
      onClick={onClick}
      className="mx-auto my-0.5 grid h-4 w-8 shrink-0 cursor-pointer place-items-center rounded-full bg-card/90 text-brand-lavender ring-1 ring-inset ring-brand-violet/25 transition-colors hover:bg-brand-violet/20 hover:text-foreground"
    >
      <Icon className={cn("size-3", direction === "down" && "animate-nudge motion-reduce:animate-none")} strokeWidth={2.5} />
    </button>
  );
}

const FADE: Record<string, string> = {
  none: "",
  up: "[mask-image:linear-gradient(to_bottom,transparent,black_28px)]",
  down: "[mask-image:linear-gradient(to_top,transparent,black_28px)]",
  both: "[mask-image:linear-gradient(to_bottom,transparent,black_28px,black_calc(100%-28px),transparent)]",
};

export function EngramGroup({ onOpen, disabled, activeKey, children }: { onOpen: () => void; disabled?: boolean; activeKey?: string; children: (progress: Record<EngramPage, number>) => ReactNode }) {
  const L = t.shell.engram;
  const { pages } = useEngramProgress();
  const listRef = useRef<HTMLUListElement>(null);
  const edges = useEdges(listRef);
  const fade = edges.up && edges.down ? "both" : edges.up ? "up" : edges.down ? "down" : "none";

  useEffect(() => {
    const el = listRef.current;
    const active = el?.querySelector<HTMLElement>("[aria-current=page]");
    if (!el || !active) return;
    const top = active.offsetTop - el.offsetTop;
    if (top < el.scrollTop + 8 || top + active.offsetHeight > el.scrollTop + el.clientHeight - 8) {
      el.scrollTo({ top: Math.max(0, top - el.clientHeight / 2 + active.offsetHeight / 2), behavior: "smooth" });
    }
  }, [activeKey]);

  const step = (sign: number) => listRef.current?.scrollBy({ top: sign * Math.max(64, (listRef.current?.clientHeight ?? 0) * 0.6), behavior: "smooth" });

  return (
    <li className="mt-1.5 flex min-h-0 w-full flex-col">
      <div className="flex min-h-0 flex-col rounded-2xl bg-brand-violet/[0.06] pb-1 ring-1 ring-inset ring-brand-violet/20">
        <button
          type="button"
          onClick={onOpen}
          disabled={disabled}
          title={L.hint}
          className="flex w-full shrink-0 cursor-pointer items-center justify-center rounded-t-2xl px-1.5 pt-2 pb-1.5 outline-none transition-colors hover:bg-brand-violet/[0.06] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span className="text-[11px] leading-none font-semibold text-brand-lavender">{L.label}</span>
        </button>
        <div className="flex min-h-0 flex-col">
          <EdgeButton direction="up" visible={edges.up} label={L.scrollUp} onClick={() => step(-1)} />
          <ul ref={listRef} className={cn("flex min-h-0 flex-col gap-0.5 overflow-y-auto overscroll-contain px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", FADE[fade])}>
            {children(pages)}
          </ul>
          <EdgeButton direction="down" visible={edges.down} label={L.scrollDown} onClick={() => step(1)} />
        </div>
      </div>
    </li>
  );
}

export function EngramEntry({ active, open, disabled, onOpen }: { active: boolean; open: boolean; disabled?: boolean; onOpen: () => void }) {
  const L = t.shell.engram;
  const { overall } = useEngramProgress();
  return (
    <li className="mt-1.5 w-full">
      <button
        type="button"
        onClick={onOpen}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-current={active ? "page" : undefined}
        aria-label={`${L.label} · ${L.filled(percentLabel(overall))}`}
        title={L.hint}
        className={cn(
          "group relative flex w-full cursor-pointer flex-col items-center gap-[7px] rounded-xl pt-[7px] pb-1 ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
          active || open ? "bg-brand-violet/[0.14] text-foreground ring-brand-violet/45" : "bg-brand-violet/[0.06] text-brand-lavender ring-brand-violet/20 hover:bg-brand-violet/[0.1]",
        )}
      >
        {active && <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-gradient-to-b from-brand-violet to-brand-cyan" />}
        <span className="relative grid size-[19px] place-items-center">
          <ProgressRing value={overall} />
          <Gem className="size-[19px]" aria-hidden="true" />
        </span>
        <span className="px-1 text-[11px] leading-none font-semibold whitespace-nowrap">{L.label}</span>
      </button>
    </li>
  );
}

