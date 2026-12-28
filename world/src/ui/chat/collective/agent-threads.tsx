import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { FileSignature, Ghost } from "lucide-react";

import type { Text } from "../../../protocol";
import { useLang, useUi } from "../../i18n";
import { cn } from "../../utils";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Dialog, DialogContent } from "../../dialog";
import { LoadError } from "../../load-error";
import { Delayed, ListSkeleton } from "../../skeleton";
import { EngramAvatar } from "../../engram-avatar";
import { CopyButton } from "../controls";
import { Markdown } from "../markdown";
import { formatRelative, groupSessions } from "../session-list";
import { ResearchTrace } from "../trace/research-trace";
import type { ChatNoteBlock, ChatToolBlock } from "../blackshard/api";
import { CollectiveError, errorOf, photoOf, type OfferView, type TalkMessage, type TalkPerson, type TalkThread } from "./api";
import { DeliveredStamp, OfferCard } from "./offers";
import { clockText, PeerAvatar, specterNameOf, useWords } from "./shared";
import { PeerBubble } from "./talk-parts";

type Block = { type: string; id?: string; name?: string; status?: string; text?: string; result?: string | null };

export type ThreadChat = { id: string; role: string; content: { text?: string; blocks?: Block[]; origin?: { kind?: string; specters?: string[] } | null }; status: string; createdAt: number };

export type AgentThread = { thread: TalkThread; person: TalkPerson | null; messages: TalkMessage[]; offers: OfferView[]; preview: string | null; updatedAt: number };

export type AgentThreadPage = { thread: TalkThread; person: TalkPerson | null; messages: TalkMessage[]; offers: OfferView[]; chat: ThreadChat[]; specters: Record<string, { kind: string; name: string | null }> };

export type AgentThreadsApi = {
  list(): Promise<{ threads: AgentThread[]; specters: Record<string, { kind: string; name: string | null }> }>;
  read(session: string): Promise<AgentThreadPage>;
  withdraw(offer: string): Promise<OfferView>;
};

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export function httpAgentThreads(fetcher: Fetch = (i, init) => fetch(i, init)): AgentThreadsApi {
  const call = async <T,>(method: string, path: string): Promise<T> => {
    const init: RequestInit = { method, credentials: "same-origin" };
    if (method === "POST") {
      init.body = "{}";
      init.headers = { "content-type": "application/json" };
    }
    const r = await fetcher(path, init);
    if (!r.ok) {
      let answer: { error?: Text; detail?: string | null } = {};
      try {
        answer = (await r.json()) as typeof answer;
      } catch {
        answer = {};
      }
      throw new CollectiveError(r.status, answer.error ?? null, answer.detail ?? null);
    }
    return (await r.json()) as T;
  };
  return {
    list: () => call("GET", "/api/collective-threads"),
    read: (session) => call("GET", `/api/collective-threads/${encodeURIComponent(session)}`),
    withdraw: async (offer) => (await call<{ offer: OfferView }>("POST", `/api/collective-offers/${encodeURIComponent(offer)}/withdraw`)).offer,
  };
}

const NO_PHOTOS = new Map();

export const AgentThreadsApiContext = createContext<AgentThreadsApi>(httpAgentThreads());

export type Me = { name: string; photo: string | null; seed: string };

function offerIdOf(block: Block): string | null {
  try {
    const id = (JSON.parse(block.result ?? "") as { offer_id?: unknown } | null)?.offer_id;
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}

function earnedOf(block: Block): number | null {
  try {
    const earned = (JSON.parse(block.result ?? "") as { earned_credits?: unknown } | null)?.earned_credits;
    return typeof earned === "number" && Number.isFinite(earned) ? earned : null;
  } catch {
    return null;
  }
}

function textOf(m: ThreadChat): string {
  if (typeof m.content.text === "string") return m.content.text;
  return (m.content.blocks ?? []).filter((b) => b.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n\n");
}

function ThreadRow({ item, active, onSelect, now }: { item: AgentThread; active: boolean; onSelect: (session: string) => void; now: number }) {
  const U = useUi().sessions;
  const lang = useLang();
  const name = item.person?.name || item.thread.peer.slice(0, 12);
  return (
    <li data-agent-thread={item.thread.sessionId} className={cn("group relative rounded-xl transition-colors", active ? "bg-accent" : "hover:bg-accent/50")}>
      <button type="button" onClick={() => onSelect(item.thread.sessionId)} className="block w-full cursor-pointer rounded-xl px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-current={active ? "true" : undefined}>
        <span className="flex items-start gap-2.5">
          <span className="mt-0.5 shrink-0">
            <PeerAvatar seed={item.thread.peer} name={name} src={photoOf(item.person?.photo, item.thread.peer)} className="size-9 rounded-lg text-[12px]" />
          </span>
          <span className="block min-w-0 flex-1">
            <span className="flex items-center gap-1.5 pr-7">
              <span className="truncate text-[13.5px] font-medium text-foreground/90">{name}</span>
            </span>
            <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">{item.preview ?? U.noMessagesYet}</span>
            <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground/80 tabular-nums">
              <span className="shrink-0">{formatRelative(U, lang, item.updatedAt, now)}</span>
            </span>
          </span>
        </span>
      </button>
    </li>
  );
}

export function PeerMessage({ message, peer, name, person, specters }: { message: ThreadChat; peer: string; name: string; person: TalkPerson | null; specters: string[] }) {
  const lang = useLang();
  const text = textOf(message).trim();
  return (
    <li id={`chat-message-${message.id}`} className="group flex gap-3 outline-none">
      <PeerAvatar seed={peer} name={name} src={photoOf(person?.photo, peer)} className="mt-0.5 size-7 rounded-full text-[11px]" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[13px] font-semibold text-foreground/90">{name}</span>
          {specters.map((s) => (
            <span key={s} className="flex shrink-0 items-center gap-1 rounded-md bg-brand-violet/10 px-1.5 py-px text-[10.5px] font-medium text-brand-lavender ring-1 ring-inset ring-brand-violet/20">
              <Ghost className="size-3" />
              {s}
            </span>
          ))}
          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{clockText(message.createdAt, lang)}</span>
        </div>
        {text && text !== "…" && <PeerBubble text={text} />}
        {text && text !== "…" && (
          <div className="-ml-1 flex items-center gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
            <CopyButton text={text} />
          </div>
        )}
      </div>
    </li>
  );
}

function MissingOffer() {
  const w = useWords();
  return (
    <p role="status" className="flex max-w-2xl items-center gap-2 rounded-2xl bg-card/50 px-3.5 py-3 text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/60">
      <FileSignature className="size-4 shrink-0" aria-hidden="true" />
      {w.offers.missing}
    </p>
  );
}

export function OwnAnswer({ message, me, session, offers, onWithdrawn }: { message: ThreadChat; me: Me; session: string; offers: OfferView[]; onWithdrawn: (offer: OfferView) => void }) {
  const lang = useLang();
  const api = useContext(AgentThreadsApiContext);
  const text = textOf(message).trim();
  const blocks = message.content.blocks ?? [];
  const withdraw = useCallback(
    async (id: string) => {
      const done = await api.withdraw(id);
      onWithdrawn(done);
      return done;
    },
    [api, onWithdrawn],
  );
  const traced = blocks.filter((b) => (b.type === "tool" || b.type === "note") && !(b.type === "tool" && b.name === "ask_user" && b.status !== "running")) as unknown as (ChatToolBlock | ChatNoteBlock)[];
  const made = blocks.filter((b) => b.type === "tool" && b.status === "done" && (b.name === "engram_offer_make" || b.name === "engram_offer_deliver"));
  return (
    <li id={`chat-message-${message.id}`} className="group flex flex-col items-end outline-none">
      <div className="mb-2 flex flex-row-reverse items-center gap-2">
        <EngramAvatar name={me.name} photo={me.photo} seed={me.seed} className="size-6 rounded-full text-[10.5px]" />
        <span className="min-w-0 truncate text-[13px] font-semibold text-foreground/90">{me.name}</span>
        <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{clockText(message.createdAt, lang)}</span>
      </div>
      <div className="flex w-full flex-col items-end gap-3">
        {(traced.length > 0 || made.length > 0) && (
          <div className="w-full max-w-[85%] space-y-2">
            {traced.length > 0 && <ResearchTrace blocks={traced} photos={NO_PHOTOS} live={false} labelFor={() => null} />}
            {made.map((b) => {
              const id = offerIdOf(b);
              if (!id) return null;
              if (b.name === "engram_offer_deliver") return <DeliveredStamp key={b.id ?? id} offerId={id} earnedMicro={earnedOf(b) === null ? null : Math.round((earnedOf(b) ?? 0) * 1_000_000)} />;
              const offer = offers.find((o) => o.id === id);
              return offer ? <OfferCard key={b.id ?? id} chat={session} offer={offer} withdraw={withdraw} /> : <MissingOffer key={b.id ?? id} />;
            })}
          </div>
        )}
        {text && (
          <div className="max-w-[85%] rounded-2xl rounded-tr-md bg-gradient-to-br from-brand-violet/[0.2] to-brand-violet/[0.1] px-4 py-2.5 ring-1 ring-inset ring-brand-violet/25">
            <Markdown text={text} />
          </div>
        )}
        {text && (
          <div className="flex w-full flex-wrap items-center justify-end gap-x-2 gap-y-2 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
            <span className="order-2 flex shrink-0 items-center gap-0.5">
              <CopyButton text={text} />
            </span>
          </div>
        )}
      </div>
    </li>
  );
}

export function ThreadTitle({ person, peer, sub }: { person: TalkPerson | null; peer: string; sub: string }) {
  const name = person?.name || peer.slice(0, 12);
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2.5">
      <span className="relative shrink-0">
        <PeerAvatar seed={peer} name={name} src={photoOf(person?.photo, peer)} className="size-8 rounded-lg text-[11.5px]" />
      </span>
      <div className="min-w-0 leading-tight">
        <p className="flex min-w-0 items-center gap-2">
          <DialogPrimitive.Title asChild>
            <span className="truncate text-[14px] font-semibold text-foreground">{name}</span>
          </DialogPrimitive.Title>
        </p>
        <DialogPrimitive.Description asChild>
          <div className="truncate text-[11.5px] text-muted-foreground">{sub}</div>
        </DialogPrimitive.Description>
      </div>
    </div>
  );
}

export function ReadOnlyNote() {
  const w = useWords();
  return <p className="rounded-xl bg-muted/30 px-4 py-3 text-center text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/50">{w.talk.readOnly}</p>;
}

export function ThreadView({ session, me }: { session: string; me: Me }) {
  const w = useWords();
  const lang = useLang();
  const api = useContext(AgentThreadsApiContext);
  const [page, setPage] = useState<AgentThreadPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    api.read(session).then(
      (p) => live && setPage(p),
      (err: unknown) => live && setError(errorOf(err, lang)),
    );
    return () => {
      live = false;
    };
  }, [api, session, lang, n]);
  const withdrawn = useCallback((offer: OfferView) => setPage((p) => (p ? { ...p, offers: p.offers.map((o) => (o.id === offer.id ? offer : o)) } : p)), []);
  if (!page)
    return error ? (
      <LoadError compact title={w.talk.loadFailed.conversation} detail={error} onRetry={() => setN((x) => x + 1)} className="py-10" />
    ) : (
      <Delayed>
        <ListSkeleton rows={4} lines={2} className="px-6 pt-5" />
      </Delayed>
    );
  const name = page.person?.name || page.thread.peer.slice(0, 12);
  const specters = page.thread.specters.map((id) => specterNameOf(w, id, page.specters));
  return (
    <>
      <div className="flex shrink-0 items-center gap-3 border-b border-border/70 px-6 py-4 pr-14">
        <ThreadTitle person={page.person} peer={page.thread.peer} sub={[w.talk.incoming, specters.join(", ")].filter(Boolean).join(" · ")} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 scrollbar-thin">
        <ul className="space-y-6">
          {page.chat.map((m) =>
            m.role === "user" ? (
              <PeerMessage key={m.id} message={m} peer={page.thread.peer} name={name} person={page.person} specters={(m.content.origin?.specters ?? page.thread.specters).map((id) => specterNameOf(w, id, page.specters))} />
            ) : m.role === "assistant" ? (
              <OwnAnswer key={m.id} message={m} me={me} session={session} offers={page.offers} onWithdrawn={withdrawn} />
            ) : null,
          )}
        </ul>
      </div>
      <div className="shrink-0 border-t border-border/60 px-6 pt-4 pb-5">
        <ReadOnlyNote />
      </div>
    </>
  );
}

export function AgentThreads({ me, now = Date.now() }: { me: Me; now?: number }) {
  const w = useWords();
  const U = useUi().sessions;
  const lang = useLang();
  const api = useContext(AgentThreadsApiContext);
  const [list, setList] = useState<AgentThread[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.list().then(
      (page) => {
        if (!live) return;
        setList(page.threads);
        setError(null);
      },
      (err: unknown) => live && setError(errorOf(err, lang)),
    );
    return () => {
      live = false;
    };
  }, [api, lang, n]);
  const sorted = useMemo(() => [...(list ?? [])].sort((a, b) => b.updatedAt - a.updatedAt), [list]);
  return (
    <div data-agent-threads>
      {list === null ? (
        error ? (
          <LoadError compact title={U.listFailed} detail={error} onRetry={() => setN((x) => x + 1)} />
        ) : (
          <Delayed>
            <ListSkeleton rows={6} lines={2} className="pt-1" />
          </Delayed>
        )
      ) : sorted.length === 0 ? (
        <p data-slot="text" className="text-pretty text-[12px] leading-[1.45] text-muted-foreground px-2 py-6 text-center">
          {w.world.emptyAgents}
        </p>
      ) : (
        <div className="space-y-4 pb-2 transition-opacity">
          {groupSessions(U, sorted, now).map(([label, items]) => (
            <section key={label} aria-label={label}>
              <p className="px-2 pb-1 text-[11px] font-medium text-muted-foreground/80">{label}</p>
              <ul className="space-y-0.5">
                {items.map((item) => (
                  <ThreadRow key={item.thread.sessionId} item={item} active={open === item.thread.sessionId} onSelect={setOpen} now={now} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-w-[720px]" data-agent-thread-dialog>
          <div className="flex h-[min(640px,calc(100vh-6rem))] flex-col">{open && <ThreadView session={open} me={me} />}</div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
