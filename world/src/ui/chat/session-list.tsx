import { memo, useEffect, useRef, useState } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Ellipsis, Hand, Loader2, Pencil, Sparkles, SquarePen, Trash2, UserRound, type LucideIcon } from "lucide-react";

import { useUi, type Lang } from "../i18n";
import { cn } from "../utils";
import { Tip } from "../tip";
import { TipLabel } from "../kbd";
import { InlineError } from "../inline-error";
import { LoadError } from "../load-error";
import { NoResults } from "../no-results";
import { Delayed, ListSkeleton } from "../skeleton";
import { Text } from "../typography";
import { useFloatingContainer } from "../floating-layer";
import { MenuContent } from "../menu-content";

export type SessionRow = {
  id: number;
  title: string;
  preview: string;
  updatedAt: number;
  unread: boolean;
  proactive: boolean;
  speaker: string | null;
  speakerLearned: boolean;
  canSpeaker: boolean;
  queued: boolean;
};

type Words = ReturnType<typeof useUi>["sessions"];

const LOCALES: Record<Lang, string> = { en: "en-GB", tr: "tr-TR" };

export function formatRelative(W: Words, lang: Lang, ms: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - ms) / 1000));
  if (seconds < 10) return W.justNow;
  if (seconds < 60) return W.secondsAgo(String(seconds));
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return W.minutesAgo(String(minutes));
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return W.hoursAgo(String(hours));
  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  const hour = lang === "tr" ? "2-digit" : "numeric";
  return new Intl.DateTimeFormat(LOCALES[lang], sameYear ? { day: "numeric", month: "short", hour, minute: "2-digit" } : { day: "numeric", month: "short", year: "numeric", hour, minute: "2-digit" }).format(date);
}

export function MenuItem({ icon: Icon, label, danger, onSelect }: { icon: LucideIcon; label: string; danger?: boolean; onSelect: () => void }) {
  return (
    <Menu.Item
      onSelect={onSelect}
      className={cn(
        "flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] outline-none select-none transition-colors",
        danger ? "text-destructive data-[highlighted]:bg-destructive/10" : "text-foreground/90 data-[highlighted]:bg-accent data-[highlighted]:text-foreground",
      )}
    >
      <Icon className={cn("size-3.5 shrink-0", danger ? "text-destructive" : "text-muted-foreground")} />
      <span className="min-w-0 truncate">{label}</span>
    </Menu.Item>
  );
}

export const SessionItem = memo(function SessionItem({
  session,
  active,
  running,
  waiting,
  lang,
  now,
  onSelect,
  onRename,
  onSpeaker,
  onDelete,
}: {
  session: SessionRow;
  active: boolean;
  running: boolean;
  waiting: boolean;
  lang: Lang;
  now: number;
  onSelect: (id: number) => void;
  onRename: (id: number, title: string) => void;
  onSpeaker: (id: number, speaker: string | null) => void;
  onDelete: (id: number) => void;
}) {
  const ui = useUi();
  const W = ui.sessions;
  const S = ui.speaker;
  const [draft, setDraft] = useState<string | null>(null);
  const [field, setField] = useState<"title" | "speaker">("title");
  const editing = useRef(false);
  const shown = session.title;
  const speakerNote = session.speaker ? (session.speakerLearned ? S.byAgent(session.speaker) : S.byUser(session.speaker)) : null;
  const container = useFloatingContainer();
  const chose = useRef(false);

  const start = (which: "title" | "speaker") => {
    editing.current = true;
    setField(which);
    setDraft(which === "title" ? shown : (session.speaker ?? ""));
  };
  const cancel = () => {
    editing.current = false;
    setDraft(null);
  };
  const commit = () => {
    if (!editing.current) return;
    editing.current = false;
    const value = draft?.trim().replace(/\s+/g, " ") ?? "";
    if (field === "title") {
      if (value && value !== shown) onRename(session.id, value);
    } else if (value !== (session.speaker ?? "")) {
      onSpeaker(session.id, value || null);
    }
    setDraft(null);
  };

  return (
    <li data-conversation={session.id} className={cn("group relative rounded-xl transition-colors", active ? "bg-accent" : "hover:bg-accent/50")}>
      {draft !== null ? (
        <form
          className="p-2"
          onSubmit={(e) => {
            e.preventDefault();
            commit();
          }}
        >
          <input
            autoFocus
            data-row-edit={field}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                cancel();
              }
            }}
            maxLength={field === "title" ? 200 : 80}
            placeholder={field === "speaker" ? W.speakerPlaceholder : undefined}
            className="h-8 w-full rounded-lg bg-input px-2.5 text-[13px] text-foreground outline-none ring-1 ring-inset ring-brand-violet/50 placeholder:text-muted-foreground/70"
            aria-label={field === "title" ? W.chatName : S.inputLabel}
          />
        </form>
      ) : (
        <>
          <button type="button" onClick={() => onSelect(session.id)} className="block w-full cursor-pointer rounded-xl px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-current={active ? "true" : undefined}>
            <span className="">
              <span className="block min-w-0 flex-1">
                <span className="flex items-center gap-1.5 pr-7">
                  {session.unread && (
                    <span
                      data-unread
                      role="img"
                      aria-label={W.unreadHint}
                      title={W.unreadHint}
                      className="size-2 shrink-0 rounded-full bg-[radial-gradient(circle_at_35%_30%,color-mix(in_oklab,white_70%,var(--color-brand-pink))_0%,var(--color-brand-pink)_55%,color-mix(in_oklab,black_35%,var(--color-brand-pink))_100%)] shadow-[0_0_6px_color-mix(in_oklab,var(--color-brand-pink)_70%,transparent)]"
                    />
                  )}
                  {session.proactive && (
                    <Sparkles className="size-3 shrink-0 text-brand-lavender" role="img" aria-label={W.originProactive}>
                      <title>{W.originProactive}</title>
                    </Sparkles>
                  )}
                  {waiting ? <Hand data-waiting className="size-3 shrink-0 text-brand-lavender" aria-label={W.waitingOne} /> : running && <Loader2 className="size-3 shrink-0 animate-spin text-brand-cyan" />}
                  <span data-title className={cn("truncate text-[13.5px]", session.unread ? "font-semibold text-foreground" : "font-medium text-foreground/90")}>
                    {shown}
                  </span>
                  {session.queued && (
                    <span data-badge className="shrink-0 rounded-md bg-brand-cyan/10 px-1.5 py-px text-[10.5px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">
                      {W.queued}
                    </span>
                  )}
                </span>
                <span data-preview className="mt-0.5 block truncate text-[12px] text-muted-foreground">
                  {session.preview || W.noMessagesYet}
                </span>
                <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground/80 tabular-nums">
                  <span className="shrink-0">{formatRelative(W, lang, session.updatedAt, now)}</span>
                  {session.speaker && (
                    <span data-row-speaker className="flex min-w-0 items-center gap-1" title={speakerNote ?? undefined}>
                      <span aria-hidden="true">·</span>
                      <UserRound className={cn("size-3 shrink-0", session.speakerLearned ? "text-muted-foreground/70" : "text-brand-lavender")} />
                      <span className="truncate">{session.speaker}</span>
                    </span>
                  )}
                </span>
              </span>
            </span>
          </button>
          <div className="absolute top-1.5 right-1.5">
            <Menu.Root modal={false}>
              <Tip content={W.options}>
                <Menu.Trigger asChild>
                  <button
                    type="button"
                    aria-label={W.options}
                    className="grid size-7 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.07] hit-44 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-foreground/[0.07] data-[state=open]:text-foreground"
                  >
                    <Ellipsis className="size-4" />
                  </button>
                </Menu.Trigger>
              </Tip>
              <Menu.Portal container={container}>
                <MenuContent
                  align="end"
                  sideOffset={4}
                  onCloseAutoFocus={(e) => {
                    if (chose.current) e.preventDefault();
                    chose.current = false;
                  }}
                  className="min-w-[12rem] max-w-[18rem] p-1"
                >
                  {session.canSpeaker && (
                    <MenuItem
                      icon={UserRound}
                      label={speakerNote ?? S.button}
                      onSelect={() => {
                        chose.current = true;
                        start("speaker");
                      }}
                    />
                  )}
                  <MenuItem
                    icon={Pencil}
                    label={W.rename}
                    onSelect={() => {
                      chose.current = true;
                      start("title");
                    }}
                  />
                  <Menu.Separator className="mx-1.5 my-1 h-px bg-border/70" />
                  <MenuItem
                    icon={Trash2}
                    label={W.delete}
                    danger
                    onSelect={() => {
                      chose.current = true;
                      onDelete(session.id);
                    }}
                  />
                </MenuContent>
              </Menu.Portal>
            </Menu.Root>
          </div>
        </>
      )}
    </li>
  );
});

export type SessionGroups = [string, SessionRow[]][];

export function groupSessions<T extends { updatedAt: number } = SessionRow>(W: Words, list: T[], now = Date.now(), oldestFirst = false): [string, T[]][] {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const today = start.getTime();
  const day = 86_400_000;
  const G = W.groups;
  const buckets: [string, (ms: number) => boolean][] = [
    [G.today, (ms) => ms >= today],
    [G.yesterday, (ms) => ms >= today - day && ms < today],
    [G.lastWeek, (ms) => ms >= today - 7 * day && ms < today - day],
    [G.older, (ms) => ms < today - 7 * day],
  ];
  const groups = buckets.map(([label, test]) => [label, list.filter((s) => test(s.updatedAt))] as [string, T[]]).filter(([, items]) => items.length > 0);
  return oldestFirst ? groups.reverse() : groups;
}

export function SessionList({
  sessions,
  hasMore,
  onMore,
  query,
  activeId,
  isRunning,
  isWaiting,
  onSelect,
  onRename,
  onSpeaker,
  onDelete,
  lang,
  now,
  oldestFirst = false,
  ready = true,
  searching = false,
  error = null,
  onRetry,
  onClearQuery,
}: {
  sessions: SessionRow[];
  hasMore: boolean;
  onMore: () => void;
  query: string;
  activeId: number | null;
  isRunning: (id: number) => boolean;
  isWaiting: (id: number) => boolean;
  onSelect: (id: number) => void;
  onRename: (id: number, title: string) => void;
  onSpeaker: (id: number, speaker: string | null) => void;
  onDelete: (id: number) => void;
  lang: Lang;
  now: number;
  oldestFirst?: boolean;
  ready?: boolean;
  searching?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onClearQuery?: () => void;
}) {
  const W = useUi().sessions;
  const grouped = groupSessions(W, sessions, now, oldestFirst);
  const sentinel = useRef<HTMLDivElement | null>(null);
  const more = useRef(onMore);
  more.current = onMore;

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && more.current(), { root: el.closest("[data-session-scroll]"), rootMargin: "240px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, sessions]);

  return !ready ? (
    error ? (
      <LoadError compact title={W.listFailed} detail={error} onRetry={onRetry} />
    ) : (
      <Delayed>
        <ListSkeleton rows={6} lines={2} className="pt-1" />
      </Delayed>
    )
  ) : grouped.length === 0 ? (
    query.trim() ? (
      <NoResults compact noun={W.noun} onClear={onClearQuery ?? (() => undefined)} className={cn(searching && "opacity-50")} />
    ) : (
      <Text variant="caption" className="px-2 py-6 text-center">
        {W.emptyList}
      </Text>
    )
  ) : (
    <div className={cn("space-y-4 pb-2 transition-opacity", searching && "opacity-50")} aria-busy={searching || undefined}>
      {error && <InlineError message={W.refreshFailed} onRetry={onRetry} className="px-2" />}
      {grouped.map(([label, items]) => (
        <section key={label} aria-label={label}>
          <p className="px-2 pb-1 text-[11px] font-medium text-muted-foreground/80">{label}</p>
          <ul className="space-y-0.5">
            {items.map((s) => (
              <SessionItem key={s.id} session={s} active={s.id === activeId} running={isRunning(s.id)} waiting={isWaiting(s.id)} lang={lang} now={now} onSelect={onSelect} onRename={onRename} onSpeaker={onSpeaker} onDelete={onDelete} />
            ))}
          </ul>
        </section>
      ))}
      {hasMore && (
        <div ref={sentinel} data-list-more className="flex justify-center py-2" role="status" aria-label={W.loadingChats}>
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        </div>
      )}
    </div>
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
