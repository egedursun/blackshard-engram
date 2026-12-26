import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronRight, MessagesSquare, Paperclip } from "lucide-react";

import { t } from "@/i18n";
import { api, type AgentConversation, type ChatAttachmentRef, type ChatMessage, type ChatToolBlock, type TalkMessage } from "@/lib/api";
import { formatCredits } from "@/lib/format";
import { parseJson } from "@/components/chat/trace/tool-results";
import { shortId, specterTitle } from "./shared";
import { RatingPicker, rateable } from "./rating";
import { DeliveryNote } from "@/pages/chat/talk/talk-parts";
import { TranscriptDialog, type TranscriptEntry } from "./transcript-dialog";
import { OfferCard, useFramed, useOfferList } from "./offers";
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

function useAgentConversations(sessionId: string): AgentConversation[] {
  const [conversations, setConversations] = useState<AgentConversation[]>([]);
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
  return conversations;
}

function useSpecterText(to: string, specters: string[]): string {
  const [names, setNames] = useState<Map<string, string>>(new Map());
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
  return specters.map((s) => names.get(s) ?? (PRESETS.has(s) ? specterTitle(s) : "…")).join(", ");
}

export function ContactPane({ open, onClose, sessionId, peer, conversation }: { open: boolean; onClose: () => void; sessionId: string; peer: string; conversation: string }) {
  const conversations = useAgentConversations(sessionId);
  const talk = conversations.find((c) => c.thread.conversation === conversation && c.thread.peer === peer);
  const person = talk?.person ?? null;
  const name = person?.name || shortId(peer);
  const spent = (talk?.messages ?? []).reduce((sum, m) => sum + (m.chargedMicro ?? 0), 0);
  const specterText = useSpecterText(peer, talk?.thread.specters ?? []);
  return <ContactDialog open={open} onClose={onClose} sessionId={sessionId} peer={peer} photo={person?.photo ?? null} conversation={conversation} name={name} specters={specterText} spent={spent} tracked={talk?.messages ?? []} avatar={<Avatar seed={peer || "?"} name={name} src={photoSrc(person?.photo)} className="size-8 rounded-lg text-[11.5px]" />} />;
}

export function ContactFrame({ block, sessionId }: { block: ChatToolBlock; sessionId: string }) {
  const C = t.chat.talk.contact;
  const input = (block.input ?? {}) as Input;
  const to = typeof input.to === "string" ? input.to : "";
  const text = typeof input.message === "string" ? input.message : "";
  const fileCount = Array.isArray(input.files) ? input.files.length : 0;
  const specters = Array.isArray(input.specters) ? input.specters.filter((s): s is string => typeof s === "string") : [];
  const result = useMemo(() => (parseJson(block.result) ?? {}) as Result, [block.result]);
  const conversations = useAgentConversations(sessionId);
  const [open, setOpen] = useState(false);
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
  const specterText = useSpecterText(to, specters);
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
                <span className="min-w-0 [overflow-wrap:anywhere]">{C.with(name)}</span>
              </span>
              <span className="block text-[11px] [overflow-wrap:anywhere] text-muted-foreground">{[specterText, spent > 0 ? C.spent(t.collective.credits(formatCredits(spent))) : null].filter(Boolean).join(" · ")}</span>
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
      {result.conversation && <ContactDialog open={open} onClose={() => setOpen(false)} sessionId={sessionId} peer={to} photo={person?.photo ?? null} conversation={result.conversation} name={name} specters={specterText} spent={spent} tracked={conversation?.messages ?? []} avatar={avatar("size-8")} />}
    </>
  );
}

function ContactDialog({ open, onClose, sessionId, peer, photo, conversation, name, specters, spent, tracked, avatar }: { open: boolean; onClose: () => void; sessionId: string; peer: string; photo: string | null; conversation: string; name: string; specters: string; spent: number; tracked: TalkMessage[]; avatar: ReactNode }) {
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
  const shown: TranscriptEntry[] | null = messages === null
    ? null
    : entries.map((e): TranscriptEntry =>
        e.side === "sent"
          ? { key: e.key, side: "sent", at: e.at, text: e.text, label: C.agent, fileNames: e.fileNames, tracked: e.tracked ? [{ message: e.tracked }] : [] }
          : e.side === "reply"
            ? { key: e.key, side: "reply", at: e.at, text: e.text, peer, name, photo, files: e.files, offer: e.offer, delivers: e.delivers, rate: lastReply.has(e.key) && rateable(e.tracked) ? e.tracked : null }
            : e.side === "offer"
              ? { key: e.key, side: "offer", name, state: e.state ?? "", cause: e.cause ?? null }
              : { key: e.key, side: "dropped", name },
      );
  return <TranscriptDialog open={open} onClose={onClose} avatar={avatar} title={C.with(name)} description={[specters, spent > 0 ? C.spent(t.collective.credits(formatCredits(spent))) : null].filter(Boolean).join(" · ")} latest={latest} entries={shown} />;
}
