import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, LifeBuoy, Megaphone, ShieldCheck, Tag, Wrench, X, type LucideIcon } from "lucide-react";

import { api, type CollectiveLocalized, type CollectiveNotices } from "@/lib/api";
import { t } from "@/i18n";
import { language } from "@/i18n/runtime";
import { formatDateTime, formatShortDate } from "@/lib/format";
import { cn, prefs } from "@/lib/utils";
import { Tip } from "@/components/ui/tip";
import { ShowMoreButton } from "@/components/ui/show-more";
import { StateCard } from "./state-card";

const DISMISSED = "blackshard.collective.announcements.dismissed";
const FOLDED = 2;
const LEAVE_MS = 220;
const DAY = 86_400_000;
const FRESH_MS = 3 * DAY;

type Announcement = CollectiveNotices["announcements"][number];
export type AnnouncementKind = "maintenance" | "pricing" | "security" | "general";

const KINDS: Record<AnnouncementKind, { icon: LucideIcon; tile: string; label: string }> = {
  maintenance: { icon: Wrench, tile: "bg-warning/12 text-warning ring-warning/30", label: "text-warning" },
  pricing: { icon: Tag, tile: "bg-brand-violet/15 text-brand-lavender ring-brand-violet/35", label: "text-brand-lavender" },
  security: { icon: ShieldCheck, tile: "bg-brand-cyan/12 text-brand-cyan ring-brand-cyan/25", label: "text-brand-cyan" },
  general: { icon: Megaphone, tile: "bg-accent/60 text-muted-foreground ring-border/60", label: "text-foreground/80" },
};

const CLUES: [AnnouncementKind, RegExp][] = [
  ["maintenance", /bakım|maintenance|kesinti|downtime|outage/],
  ["security", /güvenlik|security|kurtarma|recovery|parola|şifre|password|phishing|oltalama/],
  ["pricing", /fiyat|ücret|tarife|price|pricing|billing|fatura/],
];

function fold(text: CollectiveLocalized): string {
  return `${text.tr.toLocaleLowerCase("tr-TR")} ${text.en.toLocaleLowerCase("en-US")}`;
}

export function announcementKind(a: Pick<Announcement, "title" | "body">): AnnouncementKind {
  for (const text of [fold(a.title), fold(a.body)]) {
    const hit = CLUES.find(([, clue]) => clue.test(text));
    if (hit) return hit[0];
  }
  return "general";
}

function pick(text: CollectiveLocalized): string {
  const tr = language() === "tr";
  return ((tr ? text.tr : text.en) || text.en || text.tr).trim();
}

function dismissed(): number[] {
  try {
    const raw = JSON.parse(prefs.get(DISMISSED) ?? "[]");
    return Array.isArray(raw) ? raw.filter((n): n is number => typeof n === "number") : [];
  } catch {
    return [];
  }
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useServerNotices() {
  const [notices, setNotices] = useState<CollectiveNotices | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => api.collectiveNotices().then((n) => live && setNotices(n), () => live && setNotices(null));
    load();
    const timer = window.setInterval(load, 5 * 60_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, []);
  return notices;
}

function Meta({ a, kind }: { a: Announcement; kind: AnnouncementKind }) {
  const N = t.collective.notices;
  const now = Date.now();
  const ahead = a.starts_at > now ? Math.ceil((a.starts_at - now) / DAY) : 0;
  const fresh = !ahead && now - a.starts_at < FRESH_MS;
  const ends = a.ends_at && a.ends_at > now ? a.ends_at : null;
  const dot = <span aria-hidden="true" className="size-0.5 shrink-0 rounded-full bg-muted-foreground/60" />;
  return (
    <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] leading-4 text-muted-foreground tabular-nums">
      <span className={cn("font-medium", KINDS[kind].label)}>{N.kinds[kind]}</span>
      {dot}
      {ahead ? <span>{N.startsIn(ahead)}</span> : <time dateTime={new Date(a.starts_at).toISOString()}>{formatShortDate(a.starts_at)}</time>}
      {ends && (
        <>
          {dot}
          <span>{N.endsOn(formatShortDate(ends))}</span>
        </>
      )}
      {fresh && <span className="ml-0.5 rounded-full bg-brand-cyan/10 px-1.5 text-[10.5px] leading-4 font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">{N.fresh}</span>}
    </p>
  );
}

function Row({ a, leaving, onDismiss }: { a: Announcement; leaving: boolean; onDismiss: () => void }) {
  const N = t.collective.notices;
  const kind = announcementKind(a);
  const Icon = KINDS[kind].icon;
  const title = pick(a.title);
  const body = pick(a.body);
  const text = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  const id = useId();
  useLayoutEffect(() => {
    const el = text.current;
    if (!el || open) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [body, open]);
  return (
    <li data-announcement={a.id} aria-hidden={leaving || undefined} className={cn("grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none", leaving ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100")}>
      <div className="min-h-0 overflow-hidden">
        <div className="flex gap-3 py-3 pr-2.5 pl-4 max-sm:pl-3.5">
          <span className={cn("mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg ring-1 ring-inset", KINDS[kind].tile)}>
            <Icon className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[13.5px] leading-5 font-semibold [overflow-wrap:anywhere] text-foreground">{title}</h3>
            {body && (
              <p ref={text} id={id} className={cn("mt-0.5 text-[12.5px] leading-5 [overflow-wrap:anywhere] text-muted-foreground", !open && "line-clamp-2")}>
                {body}
              </p>
            )}
            {(long || open) && (
              <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)} className="hit-44 mt-0.5 inline-flex cursor-pointer items-center gap-1 rounded text-[12px] font-medium text-brand-lavender outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                {open ? N.readLess : N.readMore}
                <ChevronDown className={cn("size-3.5 transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
              </button>
            )}
            <Meta a={a} kind={kind} />
          </div>
          <Tip content={N.dismiss} className="shrink-0 self-start">
            <button
              type="button"
              data-dismiss={a.id}
              aria-label={N.dismissOne(title)}
              tabIndex={leaving ? -1 : undefined}
              onClick={onDismiss}
              className="hit-44 grid size-7 cursor-pointer place-items-center rounded-lg text-muted-foreground/80 outline-none transition-colors hover:bg-white/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </Tip>
        </div>
      </div>
    </li>
  );
}

function Announcements({ items, onHide }: { items: Announcement[]; onHide: (id: number) => void }) {
  const N = t.collective.notices;
  const heading = useId();
  const list = useRef<HTMLUListElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [leaving, setLeaving] = useState<number[]>([]);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((timer) => window.clearTimeout(timer)), []);

  const visible = expanded ? items : items.slice(0, FOLDED);
  const dismiss = (id: number) => {
    if (leaving.includes(id)) return;
    const at = visible.findIndex((a) => a.id === id);
    const rest = visible.filter((a) => a.id !== id && !leaving.includes(a.id));
    const incoming = items.find((a) => !visible.includes(a) && !leaving.includes(a.id));
    const next = rest[at] ?? incoming ?? rest[at - 1];
    const hadFocus = !!list.current?.contains(document.activeElement);
    const finish = () => {
      onHide(id);
      setLeaving((all) => all.filter((n) => n !== id));
      if (hadFocus && next) window.requestAnimationFrame(() => list.current?.querySelector<HTMLButtonElement>(`[data-dismiss="${next.id}"]`)?.focus());
    };
    if (reducedMotion()) return finish();
    setLeaving((all) => [...all, id]);
    timers.current.push(window.setTimeout(finish, LEAVE_MS));
  };

  const hiddenCount = items.length - FOLDED;
  return (
    <section aria-labelledby={heading} className="relative overflow-hidden rounded-2xl bg-card/30 ring-1 ring-border/70 ring-inset animate-panel-in">
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-cyan/45 to-transparent" />
      <header className="flex items-center gap-2 border-b border-border/50 px-4 py-2.5 max-sm:px-3.5">
        <Megaphone className="size-3.5 text-muted-foreground" aria-hidden="true" />
        <h2 id={heading} className="text-[12.5px] leading-5 font-semibold text-foreground">
          {N.announcements}
        </h2>
        <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent/70 px-1.5 text-[11px] leading-none font-medium text-muted-foreground tabular-nums ring-1 ring-border/60 ring-inset">{items.length}</span>
      </header>
      <ul ref={list} className="divide-y divide-border/40">
        {visible.map((a) => (
          <Row key={a.id} a={a} leaving={leaving.includes(a.id)} onDismiss={() => dismiss(a.id)} />
        ))}
      </ul>
      {hiddenCount > 0 && (
        <div className="flex border-t border-border/50 px-4 py-1.5 max-sm:px-3.5">
          <ShowMoreButton expanded={expanded} onClick={() => setExpanded((v) => !v)} className="text-muted-foreground hover:text-foreground">
            {expanded ? N.fewer : N.more(hiddenCount)}
          </ShowMoreButton>
        </div>
      )}
    </section>
  );
}

export function ServerNotices({ notices }: { notices: CollectiveNotices | null }) {
  const N = t.collective.notices;
  const [hidden, setHidden] = useState<number[]>(dismissed);
  if (!notices) return null;
  const hide = (id: number) => {
    setHidden((current) => {
      const next = [...current, id];
      prefs.set(DISMISSED, JSON.stringify(next.slice(-50)));
      return next;
    });
  };
  const shown = notices.announcements.filter((a) => !hidden.includes(a.id));
  return (
    <>
      {notices.maintenance && (
        <StateCard tone="warning" icon={Wrench} title={N.maintenanceTitle} body={pick(notices.maintenance.message) || N.maintenanceBody}>
          {notices.maintenance.until ? <p className="text-[12.5px] text-muted-foreground">{N.until(formatDateTime(notices.maintenance.until))}</p> : null}
        </StateCard>
      )}
      {shown.length > 0 && <Announcements items={shown} onHide={hide} />}
    </>
  );
}

export function SupportLine({ notices }: { notices: CollectiveNotices | null }) {
  const address = notices?.supportAddress;
  if (!address) return null;
  return (
    <p className="mt-8 flex items-center gap-2 text-[12.5px] text-muted-foreground">
      <LifeBuoy className="size-3.5 shrink-0" aria-hidden="true" />
      <span>
        {t.collective.notices.support}{" "}
        <a href={`mailto:${address}`} className="text-brand-cyan underline-offset-2 hover:underline">
          {address}
        </a>
      </span>
    </p>
  );
}
