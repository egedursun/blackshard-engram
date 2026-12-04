import { memo, useMemo, useRef, useState } from "react";
import { Loader2, Pencil, Trash2 } from "lucide-react";

import { locale, t } from "@/i18n";
import type { ChatSession } from "@/lib/api";
import { formatRelative } from "@/lib/format";
import { sessionTitle } from "@/lib/use-connections";
import { cn } from "@/lib/utils";
import { Text } from "@/components/ui/typography";
import { IconButton } from "./controls";
import { groupSessions } from "./helpers";

const SessionItem = memo(function SessionItem({
  session,
  active,
  running,
  onSelect,
  onRename,
  onDelete,
}: {
  session: ChatSession;
  active: boolean;
  running: boolean;
  onSelect: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (session: ChatSession) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const editing = useRef(false);
  const shown = sessionTitle(session.title);
  const P = t.chat.page;

  const start = () => {
    editing.current = true;
    setDraft(shown);
  };
  const cancel = () => {
    editing.current = false;
    setDraft(null);
  };
  const commit = () => {
    if (!editing.current) return;
    editing.current = false;
    const title = draft?.trim() ?? "";
    if (title && title !== shown) onRename(session.id, title);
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
            maxLength={200}
            className="h-8 w-full rounded-lg bg-input px-2.5 text-[13px] text-foreground outline-none ring-1 ring-inset ring-brand-violet/50"
            aria-label={P.chatName}
          />
        </form>
      ) : (
        <>
          <button
            type="button"
            onClick={() => onSelect(session.id)}
            className="block w-full cursor-pointer rounded-xl px-3 py-2.5 pr-16 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-current={active ? "true" : undefined}
          >
            <span className="flex items-center gap-1.5">
              {running && <Loader2 className="size-3 shrink-0 animate-spin text-brand-cyan" />}
              <span className="truncate text-[13.5px] font-medium text-foreground/90">{shown}</span>
            </span>
            <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">{session.preview ?? P.noMessagesYet}</span>
            <span className="mt-0.5 block text-[11px] text-muted-foreground/80 tabular-nums">{formatRelative(session.updatedAt)}</span>
          </button>
          <div className={cn("absolute top-2 right-2 flex gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100", active && "opacity-100")}>
            <IconButton label={P.rename} onClick={start}>
              <Pencil className="size-3.5" />
            </IconButton>
            <IconButton label={t.common.delete} onClick={() => onDelete(session)}>
              <Trash2 className="size-3.5" />
            </IconButton>
          </div>
        </>
      )}
    </li>
  );
});

export function SessionList({
  sessions,
  query,
  activeId,
  isRunning,
  onSelect,
  onRename,
  onDelete,
}: {
  sessions: ChatSession[];
  query: string;
  activeId: string | null;
  isRunning: (id: string) => boolean;
  onSelect: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (session: ChatSession) => void;
}) {
  const P = t.chat.page;
  const grouped = useMemo(() => {
    const lang = locale();
    const q = query.trim().toLocaleLowerCase(lang);
    const filtered = q ? sessions.filter((s) => sessionTitle(s.title).toLocaleLowerCase(lang).includes(q) || (s.preview ?? "").toLocaleLowerCase(lang).includes(q)) : sessions;
    return groupSessions(filtered);
  }, [sessions, query]);

  return (
    <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 scrollbar-thin">
      {grouped.length === 0 ? (
        <Text variant="caption" className="px-2 py-6 text-center">
          {sessions.length === 0 ? P.emptyList : P.noMatch}
        </Text>
      ) : (
        <div className="space-y-4 pb-2">
          {grouped.map(([label, items]) => (
            <section key={label} aria-label={label}>
              <p className="px-2 pb-1 text-[11px] font-medium text-muted-foreground/80">{label}</p>
              <ul className="space-y-0.5">
                {items.map((s) => (
                  <SessionItem key={s.id} session={s} active={s.id === activeId} running={isRunning(s.id)} onSelect={onSelect} onRename={onRename} onDelete={onDelete} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
