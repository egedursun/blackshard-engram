import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { KeyRound, LogOut, MessagesSquare, PanelLeftClose, Pencil, Trash2, UserRound } from "lucide-react";

import type { ConversationView, Sort } from "../protocol";
import { InlineError } from "../ui/inline-error";
import { LoadError } from "../ui/load-error";
import { EmptyState } from "../ui/empty-state";
import { NoResults } from "../ui/no-results";
import { RowMenu } from "../ui/row-menu";
import { SearchField } from "../ui/search-field";
import { Select } from "../ui/select";
import { ListSkeleton } from "../ui/skeleton";
import { IconButton } from "../ui/chat/controls";
import { LoadMore, NewChatButton, SessionGroup, SessionItem } from "../ui/chat/session-list";
import { cn } from "../ui/utils";
import { useUi } from "../ui/i18n";
import { useController, usePanel, useTr } from "./hooks";
import { relative, say, type Key } from "./strings";
import { keysOf } from "./shortcuts";
import { plain } from "./plain";

const DAY = 86_400_000;

export const PREVIEW_CHARS = 140;

function groupOf(ms: number, now: number): Key {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const today = start.getTime();
  if (ms >= today) return "today";
  if (ms >= today - DAY) return "yesterday";
  if (ms >= today - 7 * DAY) return "lastWeek";
  return "olderGroup";
}

export function previewLine(conv: ConversationView, tr: (k: Key, v?: Record<string, string | number>) => string): string {
  const p = conv.preview;
  if (!p) return tr("previewNone");
  if (p.role !== "person" && p.status === "silent") return tr("silent");
  if (p.role !== "person" && p.status === "streaming" && !p.text) return tr("previewWriting");
  if (p.role !== "person" && p.status === "error" && !p.text) return tr("previewFailed");
  const files = p.files === 1 ? tr("previewFile") : p.files > 1 ? tr("previewFiles", { n: p.files }) : "";
  const body = plain(p.text, PREVIEW_CHARS) || files;
  return p.role === "person" ? tr("previewYou", { text: body }) : body;
}

const Row = memo(function Row({ c: conv, active, busy, queued, waiting, onPicked }: { c: ConversationView; active: boolean; busy: boolean; queued: boolean; waiting: boolean; onPicked: () => void }) {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const keyPerson = usePanel((p) => p.ui.keyPerson);
  const S = useUi().speaker;
  const id = conv.conversation_id;
  const named = !keyPerson && !conv.engram && conv.speaker ? conv.speaker : null;
  const learned = conv.speaker_source !== "person";
  const note = named ? (learned ? S.byAgent(named) : S.byUser(named)) : null;
  const menu = useMemo(
    () => [
      { icon: Pencil, label: tr("rename"), onSelect: () => c.startRename(id) },
      ...(keyPerson || conv.engram
        ? []
        : [
            {
              icon: UserRound,
              label: note ?? S.button,
              onSelect: () => {
                if (c.state.selected === id) c.editSpeaker(true);
                else void c.select(id).then(() => c.editSpeaker(true));
                onPicked();
              },
            },
          ]),
      { icon: Trash2, label: tr("remove"), danger: true, onSelect: () => c.askRemove(id) },
    ],
    [c, id, tr, keyPerson, conv.engram, note, S, onPicked],
  );
  return (
    <SessionItem
      id={id}
      title={conv.title || tr("fresh")}
      active={active}
      busy={busy}
      busyLabel={tr("answering")}
      selfStarted={conv.self_started}
      selfLabel={tr("selfStarted")}
      time={relative(lang, conv.updated_at, c.now())}
      timeIso={new Date(conv.updated_at).toISOString()}
      badge={queued ? tr("queued") : undefined}
      preview={previewLine(conv, tr)}
      speaker={named && note ? { name: named, note, learned } : undefined}
      unread={conv.unread && !active}
      unreadLabel={tr("unreadHint")}
      waiting={waiting}
      waitingLabel={tr("waitingHere")}
      onSelect={() => {
        void c.select(id);
        onPicked();
      }}
      menuLabel={tr("options")}
      menu={menu}
    />
  );
});

function moveFocus(e: KeyboardEvent<HTMLDivElement>): void {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-conversation] > button")];
  if (!items.length) return;
  const at = items.indexOf(e.target as HTMLElement);
  if (at < 0 && (e.key === "ArrowUp" || e.key === "ArrowDown")) return;
  e.preventDefault();
  const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : Math.max(0, Math.min(items.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
  items[next].focus();
  items[next].scrollIntoView({ block: "nearest" });
}

function Account() {
  const c = useController();
  const tr = useTr();
  const name = usePanel((p) => p.state.connection?.name ?? "");
  const items = useMemo(
    () => [
      { icon: KeyRound, label: tr("switchKey"), onSelect: () => void c.signOut(true) },
      { icon: LogOut, label: tr("signOut"), onSelect: () => void c.signOut(false) },
    ],
    [c, tr],
  );
  return (
    <div data-account className="flex items-center gap-2.5 border-t border-border/60 px-4 py-2.5">
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-foreground/[0.05] text-muted-foreground ring-1 ring-inset ring-border/70">
        <KeyRound className="size-3.5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] leading-4 text-muted-foreground">{tr("signedInTo")}</span>
        <span data-account-name className="block truncate text-[12.5px] leading-5 font-medium text-foreground/90">
          {name}
        </span>
      </span>
      <RowMenu label={tr("account")} items={items} />
    </div>
  );
}

export function ConversationList({ onPicked, onClose }: { onPicked?: () => void; onClose?: () => void }) {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const conversations = usePanel((p) => p.state.conversations);
  const total = usePanel((p) => p.state.total);
  const selected = usePanel((p) => p.state.selected);
  const chat = usePanel((p) => p.state.chat);
  const sort = usePanel((p) => p.state.sort);
  const hasMore = usePanel((p) => p.state.nextOffset !== null);
  const ready = usePanel((p) => p.ui.listReady);
  const searching = usePanel((p) => p.ui.searching);
  const listError = usePanel((p) => p.ui.listError);
  const [query, setQuery] = useState("");
  const pickedRef = useRef(onPicked);
  pickedRef.current = onPicked;
  const picked = useCallback(() => pickedRef.current?.(), []);

  useEffect(() => {
    if (selected !== null) pickedRef.current?.();
  }, [selected]);

  const queued = useMemo(() => new Set(chat.queued.map((m) => m.conversation_id)), [chat.queued]);
  const approvals = usePanel((p) => p.state.approvals);
  const unread = usePanel((p) => p.state.unread);
  const waiting = useMemo(() => new Set(approvals.map((a) => a.conversation_id).filter((x): x is number => x != null)), [approvals]);
  const groups = useMemo(() => {
    const now = c.now();
    const out: [Key, ConversationView[]][] = [];
    for (const conv of conversations) {
      const g = groupOf(conv.updated_at, now);
      const last = out[out.length - 1];
      if (last && last[0] === g) last[1].push(conv);
      else out.push([g, [conv]]);
    }
    return out;
  }, [conversations, c]);

  const search = (v: string) => {
    setQuery(v);
    c.setQuery(v);
  };

  return (
    <div data-list className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 px-4 pt-4 pb-3">
        {onClose && (
          <IconButton label={tr("backToChat")} onClick={onClose} active className="-ml-1 size-8">
            <PanelLeftClose className="size-4" />
          </IconButton>
        )}
        <h2 id="panel-list-title" className="min-w-0 flex-1 truncate text-[14px] font-semibold text-foreground">
          {tr("conversations")}
          {total > 0 && <span className="ml-1.5 text-[12px] font-normal text-muted-foreground tabular-nums">{total}</span>}
        </h2>
        {unread > 0 && (
          <span data-unread-count className="shrink-0 rounded-full bg-brand-pink/15 px-2 py-0.5 text-[11px] font-medium text-brand-pink ring-1 ring-inset ring-brand-pink/30 tabular-nums">
            {unread === 1 ? tr("unreadOne") : tr("unreadMany", { n: unread })}
          </span>
        )}
        <NewChatButton
          label={tr("newChat")}
          keys={keysOf("newChat")}
          onClick={() => {
            void c.select(null);
            onPicked?.();
          }}
        />
      </div>
      <div className="flex gap-2 px-4 pb-3">
        <SearchField value={query} onChange={search} placeholder={tr("searchShort")} label={tr("search")} className="min-w-0 flex-1" />
        <Select value={sort} onChange={(e) => c.setSort(e.target.value as Sort)} aria-label={tr("sortBy")} className="w-[104px] shrink-0">
          <option value="newest">{tr("newest")}</option>
          <option value="oldest">{tr("oldest")}</option>
        </Select>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 scrollbar-thin [mask-image:linear-gradient(to_bottom,transparent,black_12px)]" aria-labelledby="panel-list-title" onKeyDown={moveFocus}>
        {!ready ? (
          listError ? (
            <LoadError compact title={tr("listFailed")} hint={say(lang, listError) || undefined} onRetry={() => void c.loadList(false)} />
          ) : (
            <ListSkeleton rows={6} lines={2} className="pt-1" />
          )
        ) : conversations.length === 0 ? (
          c.state.query ? (
            <NoResults compact noun={{ one: tr("chatNoun"), other: tr("chatNoun") }} onClear={() => search("")} className={cn(searching && "opacity-50")} />
          ) : (
            <EmptyState compact icon={MessagesSquare} title={tr("empty")} className="px-2" />
          )
        ) : (
          <div className={cn("space-y-4 pb-2 transition-opacity", searching && "opacity-50")} aria-busy={searching || undefined}>
            {listError && <InlineError message={say(lang, listError)} onRetry={() => void c.loadList(false)} className="px-2" />}
            {groups.map(([label, items]) => (
              <SessionGroup key={label} label={tr(label)}>
                {items.map((conv) => (
                  <Row key={conv.conversation_id} c={conv} active={conv.conversation_id === selected} busy={chat.answering?.conversation_id === conv.conversation_id} queued={queued.has(conv.conversation_id)} waiting={waiting.has(conv.conversation_id)} onPicked={picked} />
                ))}
              </SessionGroup>
            ))}
            {hasMore && <LoadMore label={tr("more")} onMore={() => void c.loadList(true)} watch={conversations} />}
          </div>
        )}
      </div>
      <Account />
    </div>
  );
}
