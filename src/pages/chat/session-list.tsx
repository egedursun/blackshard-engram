import { memo, useEffect, useMemo, useRef, useState } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Cable, Ellipsis, Hand, Loader2, Pencil, Sparkles, Trash2, UserRound, type LucideIcon } from "lucide-react";
import { displayName } from "@/lib/human-text";

import { t } from "@/i18n";
import type { ChatSession, Prestige, TalkPerson } from "@/lib/api";
import { StandingPill } from "@/components/chat/collective/rating";
import { formatRelative } from "@/lib/format";
import { sessionTitle } from "@/lib/use-connections";
import { cn } from "@/lib/utils";
import { Text } from "@/components/ui/typography";
import { Tip } from "@/components/ui/tip";
import { InlineError } from "@/components/ui/inline-error";
import { LoadError } from "@/components/ui/load-error";
import { NoResults } from "@/components/ui/no-results";
import { Delayed, ListSkeleton } from "@/components/ui/skeleton";
import { useFloatingContainer } from "@/components/ui/floating-layer";
import { groupSessions } from "./helpers";
import { FadeScroll } from "@/components/layout/page";
import { Avatar, photoSrc } from "@/components/ui/avatar";
import { FaceStack } from "./room/room-parts";

function MenuItem({ icon: Icon, label, danger, onSelect }: { icon: LucideIcon; label: string; danger?: boolean; onSelect: () => void }) {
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

const SessionItem = memo(function SessionItem({
  session,
  person,
  faces,
  standing,
  active,
  running,
  waiting,
  onSelect,
  onRename,
  onSpeaker,
  onDelete,
}: {
  session: ChatSession;
  active: boolean;
  running: boolean;
  waiting: boolean;
  onSelect: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onSpeaker: (id: string, speaker: string | null) => void;
  onDelete: (session: ChatSession) => void;
  person?: TalkPerson;
  faces?: Map<string, TalkPerson>;
  standing?: Prestige | null;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [field, setField] = useState<"title" | "speaker">("title");
  const editing = useRef(false);
  const shown = sessionTitle(session.title);
  const P = t.chat.page;
  const S = P.speaker;
  const speakerNote = session.speaker ? (session.speakerSource === "agent" ? S.byAgent(session.speaker) : S.byUser(session.speaker)) : null;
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
    <li className={cn("group relative rounded-xl transition-colors", active ? "bg-accent" : "hover:bg-accent/50")}>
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
            placeholder={field === "speaker" ? S.inputPlaceholder : undefined}
            className="h-8 w-full rounded-lg bg-input px-2.5 text-[13px] text-foreground outline-none ring-1 ring-inset ring-brand-violet/50 placeholder:text-muted-foreground/70"
            aria-label={field === "title" ? P.chatName : S.inputLabel}
          />
        </form>
      ) : (
        <>
          <button
            type="button"
            onClick={() => onSelect(session.id)}
            className="block w-full cursor-pointer rounded-xl px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-current={active ? "true" : undefined}
          >
            <span className={cn((session.thread || session.room) && "flex items-start gap-2.5")}>
              {session.room && (
                <span className="mt-0.5 shrink-0">
                  <FaceStack ids={session.room.side === "in" && session.room.caller ? [session.room.caller, ...session.room.people] : session.room.people} faces={new Map([...(faces ?? new Map<string, TalkPerson>()).entries()].map(([k, v]) => [k, { name: v.name, photo: v.photo }]))} size="size-6" max={3} />
                </span>
              )}
              {session.thread && session.peer && !session.room && (
                <span className="mt-0.5 shrink-0">
                  <Avatar seed={session.peer} name={person?.name || shown} src={photoSrc(person?.photo)} className="size-9 rounded-lg text-[12px]" />
                </span>
              )}
              <span className="block min-w-0 flex-1">
              <span className="flex items-center gap-1.5 pr-7">
                {session.unread && (
                  <span
                    role="img"
                    aria-label={t.chat.unreadHint}
                    title={t.chat.unreadHint}
                    className="size-2 shrink-0 rounded-full bg-[radial-gradient(circle_at_35%_30%,color-mix(in_oklab,white_70%,var(--color-brand-pink))_0%,var(--color-brand-pink)_55%,color-mix(in_oklab,black_35%,var(--color-brand-pink))_100%)] shadow-[0_0_6px_color-mix(in_oklab,var(--color-brand-pink)_70%,transparent)]"
                  />
                )}
                {session.proactive && (
                  <Sparkles className="size-3 shrink-0 text-brand-lavender" role="img" aria-label={t.chat.originProactive}>
                    <title>{t.chat.originProactive}</title>
                  </Sparkles>
                )}
                {session.connection && <Cable className="size-3 shrink-0 text-brand-cyan" role="img" aria-label={t.chat.originConnection} />}
                {waiting ? <Hand className="size-3 shrink-0 text-brand-lavender" aria-label={t.chat.approvals.waiting(1)} /> : running && <Loader2 className="size-3 shrink-0 animate-spin text-brand-cyan" />}
                <span className={cn("truncate text-[13.5px]", session.unread ? "font-semibold text-foreground" : "font-medium text-foreground/90")}>{shown}</span>
                {session.thread === "in" && standing !== undefined && <StandingPill standing={standing} />}
                {session.room && <span className="shrink-0 rounded-md bg-brand-violet/10 px-1.5 py-px text-[10.5px] font-medium text-brand-lavender ring-1 ring-inset ring-brand-violet/20">{t.chat.talk.room.badge((session.room.side === "in" ? session.room.people.length + 1 : session.room.people.length + 1))}</span>}
              </span>
              <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">{session.preview ?? (session.connection ? P.connectionTitle : P.noMessagesYet)}</span>
              <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground/80 tabular-nums">
                <span className="shrink-0">{formatRelative(session.updatedAt)}</span>
                {session.speaker && !session.thread && (
                  <span className="flex min-w-0 items-center gap-1" title={speakerNote ?? undefined}>
                    <span aria-hidden="true">·</span>
                    <UserRound className={cn("size-3 shrink-0", session.speakerSource === "agent" ? "text-muted-foreground/70" : "text-brand-lavender")} />
                    <span className="truncate">{displayName(session.speaker)}</span>
                  </span>
                )}
              </span>
              </span>
            </span>
          </button>
          <div className="absolute top-1.5 right-1.5">
            <Menu.Root modal={false}>
              <Tip content={P.options}>
                <Menu.Trigger asChild>
                  <button
                    type="button"
                    aria-label={P.options}
                    className="grid size-7 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.07] hit-44 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-foreground/[0.07] data-[state=open]:text-foreground"
                  >
                    <Ellipsis className="size-4" />
                  </button>
                </Menu.Trigger>
              </Tip>
              <Menu.Portal container={container}>
                <Menu.Content
                  align="end"
                  sideOffset={4}
                  collisionPadding={12}
                  onCloseAutoFocus={(e) => {
                    if (chose.current) e.preventDefault();
                    chose.current = false;
                  }}
                  className="z-[150] min-w-[12rem] max-w-[18rem] rounded-xl bg-popover p-1 shadow-lg ring-1 ring-border/70 outline-none"
                >
                  {!session.thread && <MenuItem icon={UserRound} label={speakerNote ?? S.button} onSelect={() => { chose.current = true; start("speaker"); }} />}
                  <MenuItem icon={Pencil} label={P.rename} onSelect={() => { chose.current = true; start("title"); }} />
                  <Menu.Separator className="mx-1.5 my-1 h-px bg-border/70" />
                  <MenuItem icon={Trash2} label={t.common.delete} danger onSelect={() => { chose.current = true; onDelete(session); }} />
                </Menu.Content>
              </Menu.Portal>
            </Menu.Root>
          </div>
        </>
      )}
    </li>
  );
});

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
  emptyText,
  people,
  standings,
  ready = true,
  searching = false,
  error = null,
  onRetry,
  onClearQuery,
}: {
  ready?: boolean;
  searching?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onClearQuery?: () => void;
  emptyText?: string;
  people?: Map<string, TalkPerson>;
  standings?: Map<string, Prestige | null>;
  sessions: ChatSession[];
  hasMore: boolean;
  onMore: () => void;
  query: string;
  activeId: string | null;
  isRunning: (id: string) => boolean;
  isWaiting: (id: string) => boolean;
  onSelect: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onSpeaker: (id: string, speaker: string | null) => void;
  onDelete: (session: ChatSession) => void;
}) {
  const P = t.chat.page;
  const grouped = useMemo(() => groupSessions(sessions), [sessions]);
  const box = useRef<HTMLDivElement | null>(null);
  const sentinel = useRef<HTMLDivElement | null>(null);
  const more = useRef(onMore);
  more.current = onMore;

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && more.current(), { root: box.current, rootMargin: "240px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, sessions]);

  return (
    <FadeScroll ref={box} className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 scrollbar-thin">
      {!ready ? (
        error ? (
          <LoadError compact title={P.listFailed} detail={error} onRetry={onRetry} />
        ) : (
          <Delayed>
            <ListSkeleton rows={6} lines={2} className="pt-1" />
          </Delayed>
        )
      ) : grouped.length === 0 ? (
        query.trim() ? (
          <NoResults compact noun={t.common.nouns.chat} filtered={false} onClear={onClearQuery ?? (() => undefined)} className={cn(searching && "opacity-50")} />
        ) : (
          <Text variant="caption" className="px-2 py-6 text-center">
            {emptyText ?? P.emptyList}
          </Text>
        )
      ) : (
        <div className={cn("space-y-4 pb-2 transition-opacity", searching && "opacity-50")} aria-busy={searching || undefined}>
          {error && <InlineError message={P.refreshFailed} onRetry={onRetry} className="px-2" />}
          {grouped.map(([label, items]) => (
            <section key={label} aria-label={label}>
              <p className="px-2 pb-1 text-[11px] font-medium text-muted-foreground/80">{label}</p>
              <ul className="space-y-0.5">
                {items.map((s) => (
                  <SessionItem key={s.id} session={s} faces={s.room ? people : undefined} person={s.peer ? people?.get(s.peer) : undefined} standing={s.peer && standings?.has(s.peer) ? standings.get(s.peer) : undefined} active={s.id === activeId} running={isRunning(s.id)} waiting={isWaiting(s.id)} onSelect={onSelect} onRename={onRename} onSpeaker={onSpeaker} onDelete={onDelete} />
                ))}
              </ul>
            </section>
          ))}
          {hasMore && (
            <div ref={sentinel} className="flex justify-center py-2" role="status" aria-label={P.loadingChats}>
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            </div>
          )}
        </div>
      )}
    </FadeScroll>
  );
}
