import { useId, useState, type KeyboardEvent } from "react";
import { BrushCleaning } from "lucide-react";

import { BadgeAnchor, NavBadge } from "./nav-badge";
import { Progress, TONE, type ProgressTone } from "./progress";
import { ScrollFit } from "./scroll-fit";
import { cn } from "./utils";

// The popover's own padding under its list, kept free above the window's bottom edge.
const POP_PAD = 6;
// A section header: sticky while its section scrolls, and as opaque as the popover so the rows pass under it unseen.
const HEAD = "sticky top-0 z-[1] flex items-baseline justify-between gap-2 bg-popover px-1 pb-1.5";
const SPLIT = "border-t border-border/60 pt-2";
// Nothing in the popover is ever cut off: a label or status too long for the row wraps onto another line.
const WRAP = "[overflow-wrap:anywhere]";

export type ChoreRow = { chore: string; label: string; when: string; due: boolean; stage: number; part?: string };

export type MopRow = { id: string; label: string; when: string; busy: boolean };

export type MopsSection = { title: string; summary: string; rows: MopRow[] };

export type ChoresWords = { title: string; summary: string; none: string; upcoming: string; stage: (stage: number) => string };

export const STAGE_TOP = 3;

export function choresTone(rows: ChoreRow[]): Exclude<ProgressTone, "brand"> {
  const due = rows.filter((r) => r.due);
  if (!due.length) return "ok";
  return due.some((r) => r.stage >= STAGE_TOP) ? "low" : "mid";
}

function Stage({ stage, label }: { stage: number; label: string }) {
  return (
    <span data-chore-stage={stage} role="img" aria-label={label} className="flex shrink-0 items-center gap-0.5">
      {Array.from({ length: STAGE_TOP }, (_, i) => (
        <span key={i} aria-hidden="true" className={cn("size-1.5 rounded-full", i < stage ? (stage >= STAGE_TOP ? "bg-brand-pink" : "bg-warning") : "bg-foreground/15")} />
      ))}
    </span>
  );
}

export function Chores({ rows, words, mops }: { rows: ChoreRow[]; words: ChoresWords; mops?: MopsSection }) {
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const open = pinned || hover || focus;
  const id = useId();
  const due = rows.filter((r) => r.due);
  const upcoming = rows.filter((r) => !r.due);
  const tone = choresTone(rows);
  const worst = due.reduce((m, r) => Math.max(m, r.stage), 0);
  const close = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !open) return;
    e.stopPropagation();
    setPinned(false);
    setHover(false);
    setFocus(false);
  };
  return (
    <div
      data-chores={open ? "open" : "closed"}
      data-count={due.length}
      className="relative shrink-0"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onKeyDown={close}
      onFocus={() => setFocus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocus(false);
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${words.title}: ${words.summary}`}
        onClick={() => {
          if (pinned) {
            setPinned(false);
            setHover(false);
            setFocus(false);
          } else setPinned(true);
        }}
        className="flex cursor-pointer flex-col items-center gap-1 rounded-xl p-1 outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring"
      >
        <BadgeAnchor>
          <span className={cn("grid size-[26px] place-items-center rounded-lg ring-1 ring-inset transition-[box-shadow,background-color] duration-500", TONE[tone].tile)}>
            <BrushCleaning className="size-3.5" aria-hidden="true" />
          </span>
          <NavBadge count={due.length} />
        </BadgeAnchor>
        <Progress aria-hidden="true" value={(worst / STAGE_TOP) * 100} tone={tone} className="h-1 w-[22px] bg-foreground/10" />
      </button>
      <div id={id} role="group" aria-label={words.title} hidden={!open} className="absolute top-full right-0 z-10 w-[272px] pt-1.5">
        {open && (
          <div className="animate-result-in rounded-xl bg-popover py-1.5 pr-1 pl-2.5 text-left shadow-[0_24px_48px_-20px_rgb(0_0_0/0.95)] ring-1 ring-inset ring-border backdrop-blur-xl motion-reduce:animate-none">
            <ScrollFit data-chores-scroll margin={POP_PAD} aria-label={words.title} contentClassName="pr-1.5">
              <section data-chores-section="due">
                <p data-scroll-sticky className={cn(HEAD, "pt-1")}>
                  <span className="text-[10.5px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{words.title}</span>
                  <span className="text-[11.5px] text-foreground/80 tabular-nums">{words.summary}</span>
                </p>
                {due.length ? (
                  <ul data-chores-due className="space-y-0.5">
                    {due.map((r) => (
                      <li key={r.chore} data-chore-row={r.chore} className="flex items-center gap-2 rounded-lg px-1.5 py-1">
                        <Stage stage={r.stage} label={words.stage(r.stage)} />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className={cn("text-[12.5px] font-medium text-foreground", WRAP)}>{r.label}</span>
                          {r.part && (
                            <span data-chore-part className={cn("text-[11px] text-warning tabular-nums", WRAP)}>
                              {r.part}
                            </span>
                          )}
                        </span>
                        <span aria-hidden="true" className="text-muted-foreground">·</span>
                        <span className="shrink-0 text-[12px] text-muted-foreground tabular-nums">{r.when}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p data-chores-none className="px-1.5 py-1 text-[12.5px] text-muted-foreground">
                    {words.none}
                  </p>
                )}
              </section>
              {upcoming.length > 0 && (
                <section data-chores-section="upcoming" className="mt-1.5">
                  <p data-scroll-sticky className={cn(HEAD, SPLIT)}>
                    <span className="text-[10.5px] font-medium tracking-[0.08em] text-muted-foreground/80 uppercase">{words.upcoming}</span>
                  </p>
                  <ul data-chores-upcoming className="space-y-0.5 opacity-60">
                    {upcoming.map((r) => (
                      <li key={r.chore} data-chore-row={r.chore} className="flex items-center gap-2 rounded-lg px-1.5 py-1">
                        <span className={cn("min-w-0 flex-1 text-[12px] text-foreground/80", WRAP)}>{r.label}</span>
                        <span aria-hidden="true" className="text-muted-foreground">·</span>
                        <span className="shrink-0 text-[12px] text-muted-foreground tabular-nums">{r.when}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {mops && (
                <section data-chores-section="mops" className="mt-1.5">
                  <p data-scroll-sticky className={cn(HEAD, SPLIT)}>
                    <span className="text-[10.5px] font-medium tracking-[0.08em] text-muted-foreground/80 uppercase">{mops.title}</span>
                    <span data-mops-summary className="text-[11.5px] text-foreground/70 tabular-nums">{mops.summary}</span>
                  </p>
                  <ul data-mops className="space-y-0.5">
                    {mops.rows.map((r) => (
                      <li key={r.id} data-mop-row={r.id} data-busy={r.busy ? "1" : "0"} className="flex items-start gap-2 rounded-lg px-1.5 py-1">
                        <span aria-hidden="true" className={cn("mt-[6px] size-1.5 shrink-0 rounded-full", r.busy ? "bg-brand-cyan" : "bg-foreground/20")} />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span data-mop-name className={cn("text-[12px] text-foreground/80", WRAP)}>
                            {r.label}
                          </span>
                          <span data-mop-status className={cn("text-[11px] text-muted-foreground", WRAP)}>
                            {r.when}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </ScrollFit>
          </div>
        )}
      </div>
    </div>
  );
}
