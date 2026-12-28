import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronRight, MessagesSquare, Paperclip } from "lucide-react";

import type { MessageView } from "../../../protocol";
import { useLang } from "../../i18n";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../dialog";
import { InlineError } from "../../inline-error";
import { Markdown } from "../markdown";
import { shortId } from "../engram/shared";
import { photoOf, type OfferView, type TalkMessage } from "./api";
import { DeliveryChip, deliveryAnchor, OfferCard, OfferSlot, OfferStateNote, OffersScope } from "./offers";
import { RatingPicker, RatingStrip, rateable } from "./rating";
import { BlockButton, PayLimitNote, ReportButton } from "./report";
import { clockText, formatCredits, PeerAvatar, reasonOf, specterNameOf, useCancel, useCollective, useWords, type Loaded } from "./shared";
import { CollectiveNote, DeliveryNote, PeerBubble, ReceivedFiles, TypedMessage } from "./talk-parts";

export type ContactInput = { to?: unknown; specters?: unknown; message?: unknown; files?: unknown };
export type ContactResult = { message_id?: string; conversation?: string; chat_id?: string };

export function parseObject(text: string | null | undefined): Record<string, unknown> {
  if (!text) return {};
  try {
    const v = JSON.parse(text.slice(Math.max(0, text.indexOf("{")))) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export type First = { text: string; at: number; message_id?: string; files: number; specters: string[] };

const firsts = new Map<string, First>();

export function firstOf(chat: string): First | undefined {
  return firsts.get(chat);
}

export type Entry =
  | { key: string; side: "sent"; text: string; at: number; tracked: TalkMessage | null; files: number }
  | { key: string; side: "reply"; text: string; at: number; tracked: TalkMessage | null; message: MessageView }
  | { key: string; side: "typed"; text: string; at: number }
  | { key: string; side: "note"; at: number; kind: string; state: string; cause: string | null; text: string };

export function entriesOf(messages: readonly MessageView[], chat: string, tracked: readonly TalkMessage[], first?: { text: string; at: number; message_id?: string; files: number }): Entry[] {
  const find = (id: string | null | undefined) => (id ? (tracked.find((t) => t.id === id) ?? null) : null);
  const out: Entry[] = [];
  if (first) out.push({ key: `first:${first.message_id ?? ""}`, side: "sent", text: first.text, at: first.at, tracked: find(first.message_id), files: first.files });
  for (const m of messages) {
    const c = m.collective;
    if (!c || c.chat_id !== chat) continue;
    if (c.kind === "reply") out.push({ key: `m${m.message_id}`, side: "reply", text: m.text, at: m.created_at, tracked: find(c.message), message: m });
    else if (c.kind === "typed") out.push({ key: `m${m.message_id}`, side: "typed", text: m.text, at: m.created_at });
    else if (c.kind === "agent") c.sent.forEach((s, i) => out.push({ key: `m${m.message_id}:${i}`, side: "sent", text: s.text, at: m.created_at, tracked: find(s.message_id), files: Number(s.files) }));
    else out.push({ key: `m${m.message_id}`, side: "note", at: m.created_at, kind: c.kind, state: c.state ?? "", cause: c.cause, text: m.text });
  }
  return out;
}

export function ContactPane({ chat, to, open, onClose, messages, loaded, first, autoPlay = null }: { chat: string; to: string; open: boolean; onClose: () => void; messages: readonly MessageView[]; loaded: Loaded; first?: First; autoPlay?: number | null }) {
  const w = useWords();
  const lang = useLang();
  const talk = loaded.state?.conversations.find((c) => c.thread.peer === to) ?? loaded.state?.conversations[0] ?? null;
  const person = talk?.person ?? null;
  const peer = talk?.thread.peer ?? to;
  const name = person?.name || shortId(peer);
  const spent = (talk?.messages ?? []).reduce((sum, m) => sum + (m.chargedMicro ?? 0), 0);
  const specterText = (first?.specters ?? talk?.thread.specters ?? []).map((s) => specterNameOf(w, s, loaded.state?.specters)).join(", ");
  return (
    <OffersScope chat={chat} loaded={loaded}>
      <ContactDialog
        open={open}
        onClose={onClose}
        chat={chat}
        name={name}
        peer={peer}
        blocked={person?.blocked ?? false}
        owner={loaded.state?.owner ?? false}
        payLimit={loaded.state?.pay_limit_micro ?? null}
        specters={specterText}
        spent={spent}
        tracked={talk?.messages ?? []}
        entries={entriesOf(messages, chat, talk?.messages ?? [], first)}
        avatar={<PeerAvatar seed={peer || "?"} name={name} src={photoOf(person?.photo, peer)} className="size-8 rounded-lg text-[11.5px]" />}
        photo={photoOf(person?.photo, peer)}
        autoPlay={autoPlay}
        error={loaded.failure !== undefined ? reasonOf(loaded.failure, lang, w.talk.loadFailed.conversation) : null}
        onRetry={loaded.reload}
        onChanged={loaded.reload}
      />
    </OffersScope>
  );
}

export function framedOffer(offers: readonly OfferView[], messages: readonly TalkMessage[], r: ContactResult, to: string): OfferView | null {
  const mine = offers.filter((o) => o.conversation === r.conversation && o.peer === to).sort((a, b) => b.createdAt - a.createdAt)[0];
  if (!mine || !r.message_id) return null;
  const before = messages.filter((m) => m.createdAt <= mine.createdAt).sort((a, b) => b.createdAt - a.createdAt)[0];
  return before?.id === r.message_id ? mine : null;
}

export function ContactFrame({ input, result, running, failed, at, messages }: { input: string; result: string | null; running: boolean; failed: boolean; at: number; messages: readonly MessageView[] }) {
  const w = useWords();
  const lang = useLang();
  const C = w.talk.contact;
  const i = parseObject(input) as ContactInput;
  const r = parseObject(result) as ContactResult;
  const chat = typeof r.chat_id === "string" ? r.chat_id : null;
  const loaded = useCollective(chat);
  const cancelling = useCancel(chat, loaded.reload);
  const [open, setOpen] = useState(false);
  const to = typeof i.to === "string" ? i.to : "";
  const text = typeof i.message === "string" ? i.message : "";
  const fileCount = Array.isArray(i.files) ? i.files.length : 0;
  const specters = useMemo(() => (Array.isArray(i.specters) ? i.specters.filter((s): s is string => typeof s === "string") : []), [i.specters]);
  const first = useMemo((): First => ({ text, at, message_id: r.message_id, files: fileCount, specters }), [text, at, r.message_id, fileCount, specters]);
  useEffect(() => {
    if (chat && !failed && !firsts.has(chat)) firsts.set(chat, first);
  }, [chat, failed, first]);
  const talk = loaded.state?.conversations.find((c) => c.thread.peer === to) ?? loaded.state?.conversations[0] ?? null;
  const tracked = talk?.messages.find((m) => m.id === r.message_id) ?? null;
  const person = talk?.person ?? null;
  const name = person?.name || shortId(to);
  const spent = (talk?.messages ?? []).reduce((sum, m) => sum + (m.chargedMicro ?? 0), 0);
  const framed = framedOffer(loaded.state?.offers ?? [], talk?.messages ?? [], r, to);
  if (failed) return null;
  const specterText = specters.map((s) => specterNameOf(w, s, loaded.state?.specters)).join(", ");
  const avatar = (size: string) => <PeerAvatar seed={to || "?"} name={name} src={photoOf(person?.photo, to)} className={`${size} rounded-lg text-[11.5px]`} />;
  const loadError = loaded.failure !== undefined ? reasonOf(loaded.failure, lang, w.talk.loadFailed.conversation) : null;
  return (
    <>
      <section data-contact-frame aria-label={C.title} className="max-w-2xl overflow-hidden rounded-2xl bg-background/30 ring-1 ring-inset ring-border/60">
        <button type="button" onClick={() => setOpen(true)} disabled={!chat} className="block w-full cursor-pointer p-3 text-left outline-none transition-colors hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default">
          <span className="flex items-center gap-2.5">
            {avatar("size-8")}
            <span className="min-w-0 flex-1 leading-tight">
              <span className="flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-foreground">
                <MessagesSquare className="size-3.5 shrink-0 text-brand-lavender" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{C.with(name)}</span>
              </span>
              <span className="block text-[11px] [overflow-wrap:anywhere] text-muted-foreground">{[specterText, spent > 0 ? C.spent(w.credits(formatCredits(spent, lang))) : null].filter(Boolean).join(" · ")}</span>
            </span>
            {chat && (
              <span className="flex shrink-0 items-center gap-0.5 text-[12px] font-medium text-brand-lavender">
                <span className="max-md:sr-only">{C.open}</span>
                <ChevronRight className="size-4" />
              </span>
            )}
          </span>
          {text && <span className="mt-2 block rounded-xl bg-brand-violet/[0.08] px-3 py-2 ring-1 ring-inset ring-brand-violet/20"><span className="line-clamp-2 text-[13px] leading-[1.55] whitespace-pre-wrap text-foreground/90 [overflow-wrap:anywhere]">{text}</span></span>}
          {fileCount > 0 && (
            <span className="mt-1.5 flex items-center gap-1 text-[11.5px] text-muted-foreground">
              <Paperclip className="size-3" /> {C.files(fileCount)}
            </span>
          )}
        </button>
        {chat && framed && (
          <div className="border-t border-border/50 p-3">
            <OfferCard chat={chat} offer={framed} onChanged={loaded.reload} className="max-w-none" />
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border/50 px-3 py-1.5">
          {chat && rateable(tracked) ? <RatingPicker chat={chat} message={tracked} onRated={loaded.reload} /> : <span />}
          {tracked ? <DeliveryNote message={tracked} onCancel={cancelling.cancel} /> : running ? <p className="text-right text-[11px] text-muted-foreground">{w.talk.status.sending}</p> : null}
          <InlineError data-collective-error message={loadError ?? cancelling.error} onRetry={loadError ? loaded.reload : undefined} className="basis-full" />
        </div>
      </section>
      {chat && <ContactPane chat={chat} to={to} open={open} onClose={() => setOpen(false)} messages={messages} loaded={loaded} first={first} />}
    </>
  );
}

function ContactDialog(props: {
  open: boolean;
  onClose: () => void;
  chat: string;
  name: string;
  peer: string;
  blocked: boolean;
  owner: boolean;
  payLimit: number | null;
  specters: string;
  spent: number;
  tracked: TalkMessage[];
  entries: Entry[];
  avatar: ReactNode;
  photo: string | null;
  autoPlay: number | null;
  error: string | null;
  onRetry: () => void;
  onChanged: () => void;
}) {
  const { open, onClose, chat, name, peer, blocked, owner, payLimit, specters, spent, tracked, entries, avatar, photo, autoPlay, error, onRetry, onChanged } = props;
  const cancelling = useCancel(chat, onChanged);
  const w = useWords();
  const lang = useLang();
  const C = w.talk.contact;
  const latest = useMemo(() => [...tracked].sort((a, b) => b.createdAt - a.createdAt).find((m) => rateable(m)) ?? null, [tracked]);
  const lastReply = useMemo(() => {
    const last = new Map<string, string>();
    for (const e of entries) if (e.side === "reply" && e.tracked) last.set(e.tracked.id, e.key);
    return new Set(last.values());
  }, [entries]);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[720px]" data-contact-dialog>
        <div className="flex h-[min(640px,calc(100vh-6rem))] flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border/70 px-6 py-4 pr-14">
            {avatar}
            <div className="min-w-0 flex-1">
              <DialogTitle className="[overflow-wrap:anywhere]">{C.with(name)}</DialogTitle>
              <DialogDescription className="mt-0.5 text-[12px] [overflow-wrap:anywhere]">{[specters, spent > 0 ? C.spent(w.credits(formatCredits(spent, lang))) : null].filter(Boolean).join(" · ")}</DialogDescription>
            </div>
            <ReportButton chat={chat} name={name} peer={peer} />
            {owner && <BlockButton chat={chat} name={name} peer={peer} blocked={blocked} onDone={onChanged} />}
          </div>
          {owner && payLimit !== null && <PayLimitNote micro={payLimit} />}
          {latest && <RatingStrip key={latest.id} chat={chat} message={latest} className="shrink-0" onRated={onChanged} />}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5 scrollbar-thin">
            <InlineError data-collective-error message={error ?? cancelling.error} onRetry={error ? onRetry : undefined} />
            {entries.map((e) =>
              e.side === "sent" ? (
                <div key={e.key} data-entry="sent" className="ml-auto max-w-[85%] space-y-1">
                  <p className="text-right text-[11px] text-muted-foreground">
                    {C.agent} · {clockText(e.at, lang)}
                  </p>
                  <div className="rounded-2xl rounded-br-md bg-brand-violet/[0.12] px-4 py-2.5 text-foreground ring-1 ring-inset ring-brand-violet/25 [overflow-wrap:anywhere]">
                    <Markdown text={e.text} breaks />
                  </div>
                  {e.files > 0 && (
                    <p className="flex items-center justify-end gap-1 text-[11.5px] text-muted-foreground">
                      <Paperclip className="size-3" /> {C.files(e.files)}
                    </p>
                  )}
                  {e.tracked && (
                    <div className="flex items-center justify-end gap-1.5">
                      <DeliveryNote message={e.tracked} onCancel={cancelling.cancel} />
                    </div>
                  )}
                </div>
              ) : e.side === "reply" ? (
                <div key={e.key} data-entry="reply" className="group flex max-w-[85%] gap-2.5 outline-none">
                  <PeerAvatar seed={peer} name={name} src={photo} className="mt-0.5 size-7 rounded-full text-[11px]" />
                  <div id={e.message.collective?.delivers ? deliveryAnchor(e.message.collective.delivers) : undefined} className="min-w-0 flex-1 space-y-1 outline-none">
                    <p className="text-[11px] text-muted-foreground">
                      {name} · {clockText(e.at, lang)}
                    </p>
                    {e.message.collective?.delivers && <DeliveryChip />}
                    <ReceivedFiles message={e.message.message_id} files={e.message.collective?.files ?? []} autoPlay={autoPlay === e.message.message_id} />
                    {e.text && e.text !== "…" && <PeerBubble text={e.text} />}
                    {e.message.collective?.offer_id && <OfferSlot id={e.message.collective.offer_id} />}
                    {lastReply.has(e.key) && rateable(e.tracked) && e.tracked.id !== latest?.id && <RatingPicker chat={chat} message={e.tracked} onRated={onChanged} className="pl-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none" />}
                  </div>
                </div>
              ) : e.side === "typed" ? (
                <div key={e.key} data-entry="typed">
                  <TypedMessage text={e.text} at={e.at} />
                </div>
              ) : e.kind === "offer" || e.kind === "decision" ? (
                <ul key={e.key} data-entry="note" className="list-none">
                  <OfferStateNote name={name} state={e.state} cause={e.cause} />
                </ul>
              ) : e.kind === "dropped" ? (
                <p key={e.key} data-entry="note" data-notice="dropped" className="text-center text-[11.5px] text-warning">
                  {w.talk.originDropped(name)}
                </p>
              ) : (
                <div key={e.key} data-entry="note">
                  <CollectiveNote kind={e.kind} state={e.state} cause={e.cause} text={e.text} name={name} />
                </div>
              ),
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
