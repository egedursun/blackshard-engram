import { useMemo, useState } from "react";
import { ChevronRight, Paperclip, UserMinus, UserPlus, Users } from "lucide-react";

import type { ActivityRecord, MessageView } from "../../../protocol";
import { useLang } from "../../i18n";
import { cn } from "../../utils";
import { EngramAvatar } from "../../engram-avatar";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../dialog";
import { InlineError } from "../../inline-error";
import { Delayed, ListSkeleton } from "../../skeleton";
import { LoadMore } from "../session-list";
import { Clock } from "../clock";
import { Markdown } from "../markdown";
import { photoOf, useCollectiveApi, type RoomLine, type RoomPerson, type TalkMessage } from "./api";
import { parseObject } from "./contact-frame";
import { DeliveryChip, deliveryAnchor, OfferSlot, OfferStateNote, OffersScope } from "./offers";
import { RatingPicker, RatingStrip, rateable } from "./rating";
import { formatCredits, useCollective, useWords } from "./shared";
import { DeliveryNote, PeerBubble, ReceivedFiles } from "./talk-parts";
import { roomError, useRoomLive, type RoomLive, type RoomState } from "./room-live";
import { ROOM_WORDS } from "./room-words";

type OpenInput = { room_id?: unknown; add?: unknown; remove?: unknown };
type AskInput = { room_id?: unknown; to?: unknown; message?: unknown; files?: unknown };
type Result = { room_id?: string; chat_id?: string; to?: string[]; held_credits?: number; messages?: Record<string, string>; people?: { id: string; name: string }[] };

export type RoomFace = { name: string; photo: string | null };

export type RoomEntry =
  | { key: string; side: "sent"; at: number; text: string; to: string[]; files: number; tracked: { message: TalkMessage; name: string }[] }
  | { key: string; side: "reply"; at: number; text: string; peer: string; name: string; photo: string | null; world: MessageView | null; delivers: string | null; tracked: TalkMessage | null; hidden: boolean }
  | { key: string; side: "offer"; at: number; name: string; state: string; cause: string | null }
  | { key: string; side: "dropped"; at: number; name: string };

function useRoomWords() {
  return ROOM_WORDS[useLang()];
}

const RAW_ID = /^[0-9a-f]{32}$/i;

function shown(fallback: string, ...names: (string | null | undefined)[]): string {
  for (const name of names) {
    const plain = name?.trim();
    if (plain && !RAW_ID.test(plain)) return plain;
  }
  return fallback;
}

function facesOf(view: RoomState | undefined): Map<string, RoomFace> {
  return new Map((view?.people ?? []).map((p) => [p.peer, { name: p.name, photo: photoOf(null, p.peer) }]));
}

function idsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => (typeof v === "string" ? v : v && typeof v === "object" && "id" in v && typeof (v as { id: unknown }).id === "string" ? (v as { id: string }).id : "")).filter(Boolean);
}

function spentOf(view: RoomState): number {
  return view.spentMicro;
}

function useCancel(chat: string | null, done: () => void) {
  const api = useCollectiveApi();
  const lang = useLang();
  const [failure, setFailure] = useState<unknown>(null);
  const cancel = (id: string) => {
    if (!chat) return;
    setFailure(null);
    api.cancel(chat, id).then(done, (err: unknown) => setFailure(err ?? new Error("cancel")));
  };
  return { cancel, error: failure ? roomError(failure, lang, "cancel") : null };
}

export function FaceStack({ ids, faces, size = "size-7", max = 4 }: { ids: string[]; faces: Map<string, RoomFace>; size?: string; max?: number }) {
  const W = useRoomWords();
  const first = ids.slice(0, max);
  return (
    <span data-face-stack className="flex shrink-0 -space-x-2">
      {first.map((id) => (
        <EngramAvatar key={id} seed={id} name={shown(W.someone, faces.get(id)?.name)} photo={faces.get(id)?.photo ?? null} className={cn(size, "rounded-full text-[10px] ring-2 ring-background")} />
      ))}
      {ids.length > max && <span className={cn(size, "grid place-items-center rounded-full bg-muted text-[10px] font-medium text-muted-foreground ring-2 ring-background")}>+{ids.length - max}</span>}
    </span>
  );
}

export function TranscriptEmpty({ text }: { text: string }) {
  return (
    <p data-room-empty className="py-10 text-center text-[12.5px] text-muted-foreground">
      {text}
    </p>
  );
}

export function RoomFrames({ records }: { records: readonly ActivityRecord[] }) {
  return (
    <div data-rooms className="flex flex-col gap-2">
      {records.map((r) => (
        <RoomFrame key={r.id} name={r.name} input={r.input} result={r.result} failed={r.status === "error" || r.status === "cancelled"} />
      ))}
    </div>
  );
}

export function RoomFrame({ name: tool, input: rawInput, result: rawResult, failed }: { name: string; input: string; result: string | null; failed: boolean }) {
  const w = useWords();
  const lang = useLang();
  const W = useRoomWords();
  const R = W.frame;
  const result = useMemo(() => parseObject(rawResult) as Result, [rawResult]);
  const input = useMemo(() => parseObject(rawInput) as OpenInput & AskInput, [rawInput]);
  const chat = typeof result.chat_id === "string" ? result.chat_id : null;
  const live = useRoomLive(failed ? null : chat);
  const roomId = result.room_id ?? (typeof input.room_id === "string" ? input.room_id : "");
  const view = live.rooms?.find((v) => v.room.id === roomId);
  const faces = facesOf(view);
  const [open, setOpen] = useState(false);
  if (failed) return null;
  const present = (view?.people ?? []).filter((p) => !p.removed);
  const spent = view ? spentOf(view) : 0;
  const name = (id: string) => shown(W.someone, faces.get(id)?.name, result.people?.find((p) => p.id === id)?.name);
  const asking = tool === "engram_room_ask";
  const added = idsOf(input.add);
  const removed = idsOf(input.remove);
  const text = typeof input.message === "string" ? input.message : "";
  const to = result.to ?? [];
  const cancelling = useCancel(chat, live.reload);
  const cancel = cancelling.cancel;
  const asked = Object.values(result.messages ?? {});
  return (
    <>
      <section data-room-frame aria-label={R.title} className="max-w-2xl overflow-hidden rounded-2xl bg-background/30 ring-1 ring-inset ring-border/60">
        <button type="button" onClick={() => setOpen(true)} disabled={!view} className="block w-full cursor-pointer p-3 text-left outline-none transition-colors hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default">
          <span className="flex items-center gap-2.5">
            <FaceStack ids={present.map((p) => p.peer)} faces={faces} size="size-8" />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-foreground">
                <Users className="size-3.5 shrink-0 text-brand-lavender" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{R.title}</span>
              </span>
              <span className="block text-[11px] [overflow-wrap:anywhere] text-muted-foreground">{[R.people(present.length + 1), spent > 0 ? R.spent(w.credits(formatCredits(spent, lang))) : null].filter(Boolean).join(" · ")}</span>
            </span>
            {view && (
              <span className="flex shrink-0 items-center gap-0.5 text-[12px] font-medium text-brand-lavender">
                <span className="max-md:sr-only">{R.open}</span>
                <ChevronRight className="size-4" />
              </span>
            )}
          </span>
          {!asking && (added.length > 0 || removed.length > 0) && (
            <span className="mt-2 flex flex-wrap gap-1.5 text-[11.5px]">
              {added.map((id) => (
                <span key={`a${id}`} className="flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-success ring-1 ring-inset ring-success/25">
                  <UserPlus className="size-3" /> {name(id)}
                </span>
              ))}
              {removed.map((id) => (
                <span key={`r${id}`} className="flex items-center gap-1 rounded-full bg-accent/60 px-2 py-0.5 text-muted-foreground ring-1 ring-inset ring-border/60">
                  <UserMinus className="size-3" /> {name(id)}
                </span>
              ))}
            </span>
          )}
          {asking && to.length > 0 && <span className="mt-2 block text-[11.5px] [overflow-wrap:anywhere] text-muted-foreground">{W.toLine(to.map(name).join(", "))}</span>}
          {asking && text && <span className="mt-1 block rounded-xl bg-brand-violet/[0.08] px-3 py-2 ring-1 ring-inset ring-brand-violet/20"><span className="line-clamp-2 text-[13px] leading-[1.55] whitespace-pre-wrap text-foreground/90 [overflow-wrap:anywhere]">{text}</span></span>}
        </button>
        {asking && view && (
          <ul className="space-y-0.5 border-t border-border/50 px-3 py-1.5">
            {[...view.messages.values()]
              .filter((m) => asked.includes(m.id))
              .map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] [overflow-wrap:anywhere] text-muted-foreground">{name(m.peer)}</span>
                  <DeliveryNote message={m} onCancel={cancel} />
                </li>
              ))}
          </ul>
        )}
        <InlineError data-room-error message={live.error ?? cancelling.error} onRetry={live.error ? live.reload : undefined} className="border-t border-border/50 px-3 py-1.5" />
      </section>
      {view && chat && <RoomDialog open={open} onClose={() => setOpen(false)} chat={chat} view={view} live={live} />}
    </>
  );
}

export function RoomPane({ open, onClose, chat, room }: { open: boolean; onClose: () => void; chat: string; room: string }) {
  const W = useRoomWords();
  const live = useRoomLive(chat);
  const view = live.rooms?.find((v) => v.room.id === room);
  if (view) return <RoomDialog open={open} onClose={onClose} chat={chat} view={view} live={live} />;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[720px]" data-room-dialog>
        <div className="flex h-[min(640px,calc(100vh-6rem))] flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border/70 px-6 py-4 pr-14">
            <div className="min-w-0 flex-1">
              <DialogTitle className="[overflow-wrap:anywhere]">{W.frame.title}</DialogTitle>
              <DialogDescription className="mt-0.5 text-[12px] [overflow-wrap:anywhere]">{""}</DialogDescription>
            </div>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5 scrollbar-thin">
            <InlineError data-room-error message={live.error} onRetry={live.reload} />
            {live.error ? null : (
              <Delayed>
                <ListSkeleton rows={4} lines={2} lead />
              </Delayed>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function roomEntries(view: RoomState, name: (id: string) => string, photo: (id: string) => string | null): RoomEntry[] {
  const conversations = new Map(view.people.map((p) => [p.conversation, p.peer]));
  const first = view.said[0]?.at ?? -Infinity;
  const out: RoomEntry[] = view.said.map((l: RoomLine): RoomEntry => {
    if (l.speaker === null) {
      return { key: `s${l.seq}`, side: "sent", at: l.at, text: l.text, to: l.to, files: l.files, tracked: l.asked.flatMap((id) => (view.messages.get(id) ? [{ message: view.messages.get(id)!, name: name(view.messages.get(id)!.peer) }] : [])) };
    }
    const c = l.world?.collective ?? null;
    const text = l.world ? l.world.text : l.kind === "delivered" ? "" : l.text;
    return { key: `s${l.seq}`, side: "reply", at: l.at, text, peer: l.speaker, name: name(l.speaker), photo: photo(l.speaker), world: l.world, delivers: c?.delivers ?? null, tracked: c?.message ? (view.messages.get(c.message) ?? null) : null, hidden: l.hidden };
  });
  for (const n of view.notes.values()) {
    const c = n.collective;
    const at = c?.at ?? n.created_at;
    if (!c || (view.moreBefore && at < first)) continue;
    if (c.kind === "dropped") out.push({ key: `n${n.message_id}`, side: "dropped", at, name: name(c.peer ?? "") });
    else out.push({ key: `n${n.message_id}`, side: "offer", at, name: name(conversations.get(c.conversation ?? "") ?? c.peer ?? ""), state: c.state ?? "", cause: c.cause });
  }
  const rank = { sent: 0, reply: 1, offer: 2, dropped: 2 } as const;
  return out.sort((a, b) => a.at - b.at || rank[a.side] - rank[b.side] || (a.key < b.key ? -1 : 1));
}

function RoomDialog({ open, onClose, chat, view, live }: { open: boolean; onClose: () => void; chat: string; view: RoomState; live: RoomLive }) {
  const w = useWords();
  const lang = useLang();
  const W = useRoomWords();
  const R = W.frame;
  const C = w.talk.contact;
  const loaded = useCollective(open ? chat : null);
  const faces = facesOf(view);
  const name = (id: string) => shown(W.someone, faces.get(id)?.name);
  const entries = useMemo(() => roomEntries(view, name, (id) => faces.get(id)?.photo ?? null), [view]);
  const lastReply = useMemo(() => {
    const last = new Map<string, string>();
    for (const e of entries) if (e.side === "reply" && e.tracked) last.set(e.tracked.id, e.key);
    return new Set(last.values());
  }, [entries]);
  const latest = useMemo(() => [...view.messages.values()].sort((a, b) => b.createdAt - a.createdAt).find((m) => rateable(m)) ?? null, [view.messages]);
  const present = view.people.filter((p: RoomPerson) => !p.removed);
  const spent = spentOf(view);
  const cancelling = useCancel(chat, live.reload);
  const cancel = cancelling.cancel;
  return (
    <OffersScope chat={chat} loaded={loaded}>
      <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-[720px]" data-room-dialog>
          <div className="flex h-[min(640px,calc(100vh-6rem))] flex-col">
            <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border/70 px-6 py-4 pr-14">
              <FaceStack ids={present.map((p) => p.peer)} faces={faces} size="size-8" />
              <div className="min-w-0 flex-1">
                <DialogTitle className="[overflow-wrap:anywhere]">{R.title}</DialogTitle>
                <DialogDescription className="mt-0.5 text-[12px] [overflow-wrap:anywhere]">{[present.map((p) => `${p.name} (${p.names.join(", ")})`).join(" · "), spent > 0 ? R.spent(w.credits(formatCredits(spent, lang))) : null].filter(Boolean).join(" · ")}</DialogDescription>
              </div>
            </div>
            {latest && <RatingStrip key={latest.id} chat={chat} message={latest} className="shrink-0" onRated={live.reload} />}
            <div data-room-transcript className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5 scrollbar-thin">
              <InlineError data-room-error message={live.error ?? cancelling.error} onRetry={live.error ? live.reload : undefined} />
              {view.moreBefore && <LoadMore label={W.earlier} onMore={() => live.earlier(view.room.id)} watch={view.said[0]?.seq} />}
              {entries.length === 0 ? (
                <TranscriptEmpty text={R.empty} />
              ) : (
                entries.map((e) =>
                  e.side === "sent" ? (
                    <div key={e.key} data-entry="sent" className="ml-auto max-w-[85%] space-y-1">
                      <p className="text-right text-[11px] text-muted-foreground">
                        {C.agent} · {W.toLine(e.to.map(name).join(", "))} · <Clock at={e.at} />
                      </p>
                      <div className="rounded-2xl rounded-br-md bg-brand-violet/[0.12] px-4 py-2.5 text-foreground ring-1 ring-inset ring-brand-violet/25 [overflow-wrap:anywhere]">
                        <Markdown text={e.text} breaks />
                      </div>
                      {e.files > 0 && (
                        <p className="flex items-center justify-end gap-1 text-[11.5px] text-muted-foreground">
                          <Paperclip className="size-3" /> {C.files(e.files)}
                        </p>
                      )}
                      {e.tracked.map(({ message, name: who }) => (
                        <div key={message.id} className="flex items-center justify-end gap-1.5">
                          {who && <span className="text-[11px] text-muted-foreground">{who}:</span>}
                          <DeliveryNote message={message} onCancel={cancel} />
                        </div>
                      ))}
                    </div>
                  ) : e.side === "reply" ? (
                    <div key={e.key} data-entry="reply" className="group flex max-w-[85%] gap-2.5 outline-none">
                      <EngramAvatar seed={e.peer} name={e.name} photo={e.photo} className="mt-0.5 size-7 rounded-full text-[11px]" />
                      <div id={e.delivers ? deliveryAnchor(e.delivers) : undefined} className="min-w-0 flex-1 space-y-1 outline-none">
                        <p className="text-[11px] text-muted-foreground">
                          {e.name} · <Clock at={e.at} />
                        </p>
                        {e.delivers && <DeliveryChip />}
                        {e.world && <ReceivedFiles message={e.world.message_id} files={e.world.collective?.files ?? []} />}
                        {e.text && e.text !== "…" && <PeerBubble text={e.text} />}
                        {e.world?.collective?.offer_id && <OfferSlot id={e.world.collective.offer_id} />}
                        {lastReply.has(e.key) && rateable(e.tracked) && e.tracked.id !== latest?.id && <RatingPicker chat={chat} message={e.tracked} onRated={live.reload} className="pl-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none" />}
                      </div>
                    </div>
                  ) : e.side === "offer" ? (
                    <ul key={e.key} data-entry="note" className="list-none">
                      <OfferStateNote name={e.name} state={e.state} cause={e.cause} />
                    </ul>
                  ) : (
                    <p key={e.key} data-entry="note" data-notice="dropped" className="text-center text-[11.5px] text-warning">
                      {w.talk.originDropped(e.name)}
                    </p>
                  ),
                )
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </OffersScope>
  );
}
