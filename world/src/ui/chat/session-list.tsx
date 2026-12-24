import { memo, useEffect, useRef, type ReactNode } from "react";
import { Loader2, Sparkles, SquarePen } from "lucide-react";

import { cn } from "../utils";
import { RowMenu, type RowMenuItem } from "../row-menu";
import { Tip } from "../tip";
import { TipLabel } from "../kbd";

export const SessionItem = memo(function SessionItem({
  id,
  title,
  active,
  busy,
  busyLabel,
  selfStarted,
  selfLabel,
  time,
  timeIso,
  badge,
  unread,
  onSelect,
  menuLabel,
  menu,
}: {
  id: number | string;
  title: string;
  active: boolean;
  busy: boolean;
  busyLabel: string;
  selfStarted: boolean;
  selfLabel: string;
  time: string;
  timeIso: string;
  badge?: string;
  unread?: string;
  onSelect: () => void;
  menuLabel: string;
  menu: RowMenuItem[];
}) {
  return (
    <li data-conversation={id} className={cn("group relative rounded-xl transition-colors [contain-intrinsic-size:auto_64px] [content-visibility:auto]", active ? "bg-accent" : "hover:bg-accent/50")}>
      <button type="button" onClick={onSelect} className="block w-full cursor-pointer rounded-xl px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-current={active ? "true" : undefined}>
        <span className="flex items-center gap-1.5 pr-7">
          {selfStarted && (
            <Sparkles className="size-3 shrink-0 text-brand-lavender" role="img" aria-label={selfLabel}>
              <title>{selfLabel}</title>
            </Sparkles>
          )}
          {busy && <Loader2 className="size-3 shrink-0 animate-spin text-brand-cyan" aria-label={busyLabel} />}
          <span data-title className={cn("truncate text-[13.5px] font-medium", unread ? "text-foreground" : "text-foreground/90")}>
            {title}
          </span>
          {unread && <span data-unread role="img" aria-label={unread} className="size-2 shrink-0 rounded-full bg-brand-cyan shadow-[0_0_0_3px_color-mix(in_oklab,var(--brand-cyan)_18%,transparent)]" />}
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground/80 tabular-nums">
          <time dateTime={timeIso}>{time}</time>
          {selfStarted && title !== selfLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-brand-lavender/90">{selfLabel}</span>
            </>
          )}
          {badge && (
            <span data-badge className="rounded-md bg-brand-cyan/10 px-1.5 py-px text-[10.5px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">
              {badge}
            </span>
          )}
        </span>
      </button>
      <div className="absolute top-1.5 right-1.5">
        <RowMenu label={`${menuLabel}: ${title}`} items={menu} className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100" />
      </div>
    </li>
  );
});

export function SessionGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label}>
      <p className="px-2 pb-1 text-[11px] font-medium text-muted-foreground/80">{label}</p>
      <ul className="space-y-0.5">{children}</ul>
    </section>
  );
}

export function NewChatButton({ label, onClick, keys }: { label: string; onClick: () => void; keys?: string[] }) {
  return (
    <Tip content={keys?.length ? <TipLabel label={label} keys={keys} /> : label}>
      <button
        type="button"
        data-action="new"
        onClick={onClick}
        aria-label={label}
        className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg bg-gradient-to-br from-brand-violet to-[color-mix(in_oklab,var(--brand-violet),var(--brand-cyan))] text-white shadow-[0_8px_24px_-10px_var(--brand-violet)] outline-none transition-[filter] hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <SquarePen className="size-4" />
      </button>
    </Tip>
  );
}

export function LoadMore({ label, onMore, watch }: { label: string; onMore: () => void; watch: unknown }) {
  const box = useRef<HTMLDivElement>(null);
  const more = useRef(onMore);
  more.current = onMore;
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && more.current(), { rootMargin: "240px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [watch]);
  return (
    <div ref={box} className="flex justify-center py-2">
      <button type="button" data-action="more" onClick={() => more.current()} aria-label={label} className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {label}
      </button>
    </div>
  );
}
