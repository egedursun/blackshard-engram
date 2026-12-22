import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronRight, MessagesSquare, Paperclip } from "lucide-react";

import { t } from "@/i18n";
import { api, type AgentConversation, type ChatAttachmentRef, type ChatMessage, type ChatToolBlock, type TalkMessage } from "@/lib/api";
import { formatCredits } from "@/lib/format";
import { parseJson } from "@/components/chat/trace/tool-results";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DeliveryNote, ReceivedFiles } from "@/pages/chat/talk/talk-parts";
import { clock } from "@/pages/chat/helpers";
import { shortId, specterTitle } from "./shared";
import { RatingPicker, RatingStrip, rateable } from "./rating";
import { DeliveryChip, OfferCard, OfferSlot, OfferStateNote, useFramed, useOfferList } from "./offers";
import { Delayed, ListSkeleton } from "@/components/ui/skeleton";
import { Avatar, photoSrc } from "@/components/ui/avatar";

const PRESETS = new Set(["legacy", "bond", "expert", "probe"]);

type Input = { to?: unknown; specters?: unknown; message?: unknown; files?: unknown };
type Result = { message_id?: string; conversation?: string };
type Entry = { key: string; side: "sent" | "reply" | "dropped" | "offer"; text: string; at: number; tracked: TalkMessage | null; files: ChatAttachmentRef[]; fileNames: string[]; offer?: string; delivers?: boolean; state?: string; cause?: string | null };

function entriesOf(messages: ChatMessage[], conversation: string, tracked: TalkMessage[]): Entry[] {
  const out: Entry[] = [];
  for (const m of messages) {
    const origin = m.content.origin;
    if (m.role === "user" && origin?.kind === "collective_reply" && origin.conversation === conversation) {
      out.push({ key: m.id, side: "reply", text: typeof m.content.text === "string" ? m.content.text : "", at: m.createdAt, tracked: tracked.find((x) => x.id === origin.message) ?? null, files: m.content.attachments ?? [], fileNames: [], offer: origin.offer?.offer_id, delivers: Boolean(origin.delivers) });
      continue;
    }
    if (m.role === "user" && origin?.kind === "collective_offer" && origin.conversation === conversation) {
      out.push({ key: m.id, side: "offer", text: "", at: m.createdAt, tracked: null, files: [], fileNames: [], offer: origin.offer, state: origin.state, cause: origin.cause });
      continue;
    }
    if (m.role === "user" && origin?.kind === "collective_dropped" && origin.conversation === conversation) {
      out.push({ key: m.id, side: "dropped", text: "", at: m.createdAt, tracked: null, files: [], fileNames: [] });
      continue;
    }
    if (m.role !== "assistant") continue;
    for (const b of m.content.blocks ?? []) {
      if (b.type !== "tool" || b.name !== "engram_contact" || b.status === "error") continue;
      const result = (parseJson(b.result) ?? {}) as Result;
      if (result.conversation !== conversation) continue;
      const input = (b.input ?? {}) as Input;
      const names = Array.isArray(input.files) ? input.files.filter((f): f is string => typeof f === "string") : [];
      out.push({ key: `${m.id}:${b.id}`, side: "sent", text: typeof input.message === "string" ? input.message : "", at: m.createdAt, tracked: tracked.find((x) => x.id === result.message_id) ?? null, files: [], fileNames: names });
    }
  }
  return out;
}

export function ContactFrame({ block, sessionId }: { block: ChatToolBlock; sessionId: string }) {
  const C = t.chat.talk.contact;
  const input = (block.input ?? {}) as Input;
  const to = typeof input.to === "string" ? input.to : "";
  const text = typeof input.message === "string" ? input.message : "";
  const fileCount = Array.isArray(input.files) ? input.files.length : 0;
  const specters = Array.isArray(input.specters) ? input.specters.filter((s): s is string => typeof s === "string") : [];
  const result = useMemo(() => (parseJson(block.result) ?? {}) as Result, [block.result]);
  const [conversations, setConversations] = useState<AgentConversation[]>([]);
  const [open, setOpen] = useState(false);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    let live = true;
    const load = () =>
      api.collectiveAgentConversations(sessionId).then(
        (list) => live && setConversations(list),
        () => undefined,
      );
    void load();
    const off = api.onCollectiveThreads(() => void load());
    return () => {
      live = false;
      void off.then((f) => f());
    };
  }, [sessionId]);
  const custom = specters.some((s) => !PRESETS.has(s));
  useEffect(() => {
    if (!custom || !to) return;
    let live = true;
    api.collectiveInspect([to]).then(
      (r) => live && setNames(new Map((r.people[0]?.specters ?? []).map((s) => [s.id, specterTitle(s.kind, s.name)]))),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [custom, to]);
  const conversation = conversations.find((c) => c.thread.conversation === result.conversation && c.thread.peer === to);
  const tracked = conversation?.messages.find((m) => m.id === result.message_id) ?? null;
  const person = conversation?.person ?? null;
  const name = person?.name || shortId(to);
  const spent = (conversation?.messages ?? []).reduce((sum, m) => sum + (m.chargedMicro ?? 0), 0);
  const { offers, reload } = useOfferList();
  const framed = useMemo(() => {
    const mine = offers.filter((o) => o.conversation === result.conversation && o.peer === to).sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!mine || !result.message_id) return null;
    const before = (conversation?.messages ?? []).filter((m) => m.createdAt <= mine.createdAt).sort((a, b) => b.createdAt - a.createdAt)[0];
    return before?.id === result.message_id ? mine : null;
  }, [offers, result.conversation, result.message_id, to, conversation?.messages]);
  useFramed(block.status === "error" ? null : (framed?.id ?? null));
  const specterText = specters.map((s) => names.get(s) ?? (PRESETS.has(s) ? specterTitle(s) : "…")).join(", ");
  if (block.status === "error") return null;
  const avatar = (size: string) => <Avatar seed={to || "?"} name={name} src={photoSrc(person?.photo)} className={`${size} rounded-lg text-[11.5px]`} />;
  return (
    <>
      <section aria-label={C.title} className="max-w-2xl overflow-hidden rounded-2xl bg-background/30 ring-1 ring-inset ring-border/60">
        <button type="button" onClick={() => setOpen(true)} disabled={!result.conversation} className="block w-full cursor-pointer p-3 text-left outline-none transition-colors hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default">
          <span className="flex items-center gap-2.5">
            {avatar("size-8")}
            <span className="min-w-0 flex-1 leading-tight">
              <span className="flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-foreground">
                <MessagesSquare className="size-3.5 shrink-0 text-brand-lavender" />
                <span className="min-w-0 truncate">{C.with(name)}</span>
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">{[specterText, spent > 0 ? C.spent(t.collective.credits(formatCredits(spent))) : null].filter(Boolean).join(" · ")}</span>
            </span>
            {result.conversation && (
              <span className="flex shrink-0 items-center gap-0.5 text-[12px] font-medium text-brand-lavender">
                <span className="max-md:sr-only">{C.open}</span>
                <ChevronRight className="size-4" />
              </span>
            )}
          </span>
          {text && <span className="mt-2 line-clamp-2 block rounded-xl bg-brand-violet/[0.08] px-3 py-2 text-[13px] leading-[1.55] whitespace-pre-wrap text-foreground/90 ring-1 ring-inset ring-brand-violet/20 [overflow-wrap:anywhere]">{text}</span>}
          {fileCount > 0 && (
            <span className="mt-1.5 flex items-center gap-1 text-[11.5px] text-muted-foreground">
              <Paperclip className="size-3" /> {C.files(fileCount)}
            </span>
          )}
        </button>
        {framed && (
          <div className="border-t border-border/50 p-3">
            <OfferCard offer={framed} onChanged={reload} className="max-w-none" />
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border/50 px-3 py-1.5">
          {rateable(tracked) ? <RatingPicker message={tracked} side="caller" /> : <span />}
          {tracked ? <DeliveryNote message={tracked} onCancel={(id) => void api.collectiveCancel(id)} /> : block.status === "running" ? <p className="text-right text-[11px] text-muted-foreground">{t.chat.talk.status.sending}</p> : null}
        </div>
      </section>
      {result.conversation && <ContactDialog open={open} onClose={() => setOpen(false)} sessionId={sessionId} conversation={result.conversation} name={name} specters={specterText} spent={spent} tracked={conversation?.messages ?? []} avatar={avatar("size-8")} />}
    </>
  );
}

function ContactDialog({ open, onClose, sessionId, conversation, name, specters, spent, tracked, avatar }: { open: boolean; onClose: () => void; sessionId: string; conversation: string; name: string; specters: string; spent: number; tracked: TalkMessage[]; avatar: ReactNode }) {
  const C = t.chat.talk.contact;
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    const load = () =>
      api.chatMessages(sessionId).then(
        (list) => live && setMessages(list),
        () => live && setMessages([]),
      );
    void load();
    const off = api.onCollectiveThreads(() => void load());
    return () => {
      live = false;
      void off.then((f) => f());
    };
  }, [open, sessionId]);
  const entries = useMemo(() => (messages ? entriesOf(messages, conversation, tracked) : []), [messages, conversation, tracked]);
  const lastReply = useMemo(() => {
    const last = new Map<string, string>();
    for (const e of entries) if (e.side === "reply" && e.tracked) last.set(e.tracked.id, e.key);
    return new Set(last.values());
  }, [entries]);
  const latest = useMemo(() => [...tracked].sort((a, b) => b.createdAt - a.createdAt).find((m) => rateable(m)) ?? null, [tracked]);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[720px]">
        <div className="flex h-[min(640px,calc(100vh-6rem))] flex-col">
          <div className="flex shrink-0 items-center gap-3 border-b border-border/70 px-6 py-4 pr-14">
            {avatar}
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate">{C.with(name)}</DialogTitle>
              <DialogDescription className="mt-0.5 truncate text-[12px]">{[specters, spent > 0 ? C.spent(t.collective.credits(formatCredits(spent))) : null].filter(Boolean).join(" · ")}</DialogDescription>
            </div>
          </div>
          {latest && <RatingStrip key={latest.id} message={latest} className="shrink-0" />}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5 scrollbar-thin">
            {messages === null ? (
              <Delayed>
                <ListSkeleton rows={4} lines={2} lead />
              </Delayed>
            ) : (
              entries.map((e) =>
                e.side === "sent" ? (
                  <div key={e.key} className="ml-auto max-w-[85%] space-y-1">
                    <p className="text-right text-[11px] text-muted-foreground">
                      {C.agent} · {clock(e.at)}
                    </p>
                    <div className="rounded-2xl rounded-br-md bg-brand-violet/[0.12] px-4 py-2.5 text-[14px] leading-[1.65] whitespace-pre-wrap text-foreground ring-1 ring-inset ring-brand-violet/25 [overflow-wrap:anywhere]">{e.text}</div>
                    {e.fileNames.length > 0 && (
                      <p className="flex items-center justify-end gap-1 text-[11.5px] text-muted-foreground">
                        <Paperclip className="size-3" /> {C.files(e.fileNames.length)}
                      </p>
                    )}
                    {e.tracked && <DeliveryNote message={e.tracked} onCancel={(id) => void api.collectiveCancel(id)} />}
                  </div>
                ) : e.side === "reply" ? (
                  <div key={e.key} className="group max-w-[85%] space-y-1">
                    <p className="text-[11px] text-muted-foreground">
                      {name} · {clock(e.at)}
                    </p>
                    {e.delivers && <DeliveryChip />}
                    {e.files.length > 0 && <ReceivedFiles items={e.files} at={e.at} />}
                    {e.text && e.text !== "…" && <div className="rounded-2xl rounded-tl-md bg-card/70 px-4 py-2.5 text-[14px] leading-[1.65] whitespace-pre-wrap text-foreground ring-1 ring-inset ring-border/70 [overflow-wrap:anywhere]">{e.text}</div>}
                    {e.offer && <OfferSlot id={e.offer} />}
                    {lastReply.has(e.key) && rateable(e.tracked) && e.tracked.id !== latest?.id && <RatingPicker message={e.tracked} side="caller" className="pl-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none" />}
                  </div>
                ) : e.side === "offer" ? (
                  <ul key={e.key} className="list-none">
                    <OfferStateNote messageId={`${e.key}-frame`} name={name} state={e.state ?? ""} cause={e.cause} />
                  </ul>
                ) : (
                  <p key={e.key} className="text-center text-[11.5px] text-warning">
                    {t.chat.talk.originDropped(name)}
                  </p>
                ),
              )
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
