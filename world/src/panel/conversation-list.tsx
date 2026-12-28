import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { KeyRound, LogOut, PanelLeftClose } from "lucide-react";

import type { ConversationView, Sort } from "../protocol";
import { RowMenu } from "../ui/row-menu";
import { SearchField } from "../ui/search-field";
import { Select } from "../ui/select";
import { IconButton } from "../ui/chat/controls";
import { NewChatButton, SessionList, type SessionRow } from "../ui/chat/session-list";
import { useController, usePanel, useTr } from "./hooks";
import { say, type Key } from "./strings";
import { keysOf } from "./shortcuts";
import { plain } from "./plain";
import { AgentThreads, ChatTabs, type ChatTab } from "./agent-tabs";
import { agentOf, engramOf } from "./engram";

export const PREVIEW_CHARS = 140;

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
  const agentsShown = usePanel((p) => p.ui.keyPerson === false);
  const [tab, setTab] = useState<ChatTab>("own");
  const incoming = agentsShown && tab === "in";
  const engramName = usePanel(agentOf);
  const engramPhoto = usePanel((p) => engramOf(p)?.photo ?? null);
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
  const keyPerson = usePanel((p) => p.ui.keyPerson);
  const rows = useMemo<SessionRow[]>(
    () =>
      conversations.map((conv) => {
        const canSpeaker = !keyPerson && !conv.engram;
        return {
          id: conv.conversation_id,
          title: conv.title || tr("fresh"),
          preview: previewLine(conv, tr),
          updatedAt: conv.updated_at,
          unread: conv.unread && conv.conversation_id !== selected,
          proactive: conv.self_started,
          speaker: canSpeaker ? conv.speaker : null,
          speakerLearned: conv.speaker_source !== "person",
          canSpeaker,
          queued: queued.has(conv.conversation_id),
        };
      }),
    [conversations, keyPerson, tr, selected, queued],
  );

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
      {agentsShown && (
        <div data-chat-tabs className="px-4 pb-3">
          <ChatTabs value={tab} onChange={setTab} />
        </div>
      )}
      {!incoming && (
      <div className="flex gap-2 px-4 pb-3">
        <SearchField value={query} onChange={search} placeholder={tr("searchShort")} label={tr("search")} className="min-w-0 flex-1" />
        <Select value={sort} onChange={(e) => c.setSort(e.target.value as Sort)} aria-label={tr("sortBy")} className="w-[104px] shrink-0">
          <option value="newest">{tr("newest")}</option>
          <option value="oldest">{tr("oldest")}</option>
        </Select>
      </div>
      )}
      <div data-session-scroll className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 scrollbar-thin [mask-image:linear-gradient(to_bottom,transparent,black_12px)]" aria-labelledby="panel-list-title" onKeyDown={moveFocus}>
        {incoming ? (
          <Suspense fallback={null}>
            <AgentThreads me={{ name: engramName, photo: engramPhoto, seed: engramName }} now={c.now()} />
          </Suspense>
        ) : (
        <SessionList
          sessions={rows}
          hasMore={hasMore}
          onMore={() => void c.loadList(true)}
          query={c.state.query}
          activeId={selected}
          isRunning={(id) => chat.answering?.conversation_id === id}
          isWaiting={(id) => waiting.has(id)}
          onSelect={(id) => {
            void c.select(id);
            picked();
          }}
          onRename={(id, title) => void c.rename(id, title)}
          onSpeaker={(id, name) => void c.setSpeakerFor(id, name)}
          onDelete={(id) => c.askRemove(id)}
          lang={lang}
          now={c.now()}
          oldestFirst={sort === "oldest"}
          ready={ready}
          searching={searching}
          error={listError ? say(lang, listError) : null}
          onRetry={() => void c.loadList(false)}
          onClearQuery={() => search("")}
        />
        )}
      </div>
      <Account />
    </div>
  );
}
