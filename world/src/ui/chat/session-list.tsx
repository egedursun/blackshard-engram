import { memo, useEffect, useRef, type ReactNode } from "react";
import { Hand, Loader2, Sparkles, SquarePen, UserRound } from "lucide-react";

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
  preview,
  speaker,
  unread = false,
  unreadLabel = "",
  waiting = false,
  waitingLabel = "",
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
  preview?: string;
  speaker?: { name: string; note: string; learned: boolean };
  unread?: boolean;
  unreadLabel?: string;
  waiting?: boolean;
  waitingLabel?: string;
  onSelect: () => void;
  menuLabel: string;
  menu: RowMenuItem[];
}) {
  return (
    <li data-conversation={id} className={cn("group relative rounded-xl transition-colors [contain-intrinsic-size:auto_80px] [content-visibility:auto]", active ? "bg-accent" : "hover:bg-accent/50")}>
      <button type="button" onClick={onSelect} className="block w-full cursor-pointer rounded-xl px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-current={active ? "true" : undefined}>
        <span className="flex items-center gap-1.5 pr-7">
          {unread && (
            <span
              data-unread
              role="img"
              aria-label={unreadLabel}
              title={unreadLabel}
              className="size-2 shrink-0 rounded-full bg-[radial-gradient(circle_at_35%_30%,color-mix(in_oklab,white_70%,var(--brand-pink))_0%,var(--brand-pink)_55%,color-mix(in_oklab,black_35%,var(--brand-pink))_100%)] shadow-[0_0_6px_color-mix(in_oklab,var(--brand-pink)_70%,transparent)]"
            />
          )}
          {selfStarted && (
            <Sparkles className="size-3 shrink-0 text-brand-lavender" role="img" aria-label={selfLabel}>
              <title>{selfLabel}</title>
            </Sparkles>
          )}
          {waiting ? (
            <Hand data-waiting className="size-3 shrink-0 text-brand-lavender" role="img" aria-label={waitingLabel}>
              <title>{waitingLabel}</title>
            </Hand>
          ) : (
            busy && <Loader2 className="size-3 shrink-0 animate-spin text-brand-cyan" aria-label={busyLabel} />
          )}
          <span data-title className={cn("line-clamp-2 text-[13.5px] leading-5 [overflow-wrap:anywhere]", unread ? "font-semibold text-foreground" : "font-medium text-foreground/90")}>
            {title}
          </span>
        </span>
        {preview && (
          <span data-preview className="mt-0.5 block truncate text-[12px] leading-[18px] text-muted-foreground" title={preview}>
            {preview}
          </span>
        )}
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground/80 tabular-nums">
          <time dateTime={timeIso}>{time}</time>
          {selfStarted && title !== selfLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-brand-lavender/90">{selfLabel}</span>
            </>
          )}
          {speaker && (
            <span data-row-speaker className="flex min-w-0 items-center gap-1" title={speaker.note}>
              <span aria-hidden="true">·</span>
              <UserRound className={cn("size-3 shrink-0", speaker.learned ? "text-muted-foreground/70" : "text-brand-lavender")} aria-hidden="true" />
              <span className="truncate">{speaker.name}</span>
            </span>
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
        className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg bg-gradient-to-br from-primary-from to-primary-to text-primary-foreground shadow-[0_8px_24px_-10px_var(--brand-violet)] outline-none transition-[filter] hover:from-primary-hover-from hover:to-primary-hover-to focus-visible:ring-2 focus-visible:ring-ring"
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
