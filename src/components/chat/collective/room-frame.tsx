import { useEffect, useMemo, useState } from "react";
import { ChevronRight, UserMinus, UserPlus, Users } from "lucide-react";

import { t } from "@/i18n";
import { api, type ChatMessage, type ChatToolBlock, type RoomView } from "@/lib/api";
import { formatCredits } from "@/lib/format";
import { displayName } from "@/lib/human-text";
import { parseJson } from "@/components/chat/trace/tool-results";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Avatar, photoSrc } from "@/components/ui/avatar";
import { Delayed, ListSkeleton } from "@/components/ui/skeleton";
import { DeliveryNote, ReceivedFiles } from "@/pages/chat/talk/talk-parts";
import { clock } from "@/pages/chat/helpers";
import { FaceStack, type RoomFace } from "@/pages/chat/room/room-parts";
import { shortId } from "./shared";
import { RatingPicker, rateable } from "./rating";
import { DeliveryChip, OfferSlot } from "./offers";

type OpenInput = { room_id?: unknown; add?: unknown; remove?: unknown };
type AskInput = { room_id?: unknown; to?: unknown; message?: unknown; files?: unknown };
type Result = { room_id?: string; chat_id?: string; to?: string[]; held_credits?: number; messages?: Record<string, string>; people?: { id: string; name: string }[] };

function useRoomViews(sessionId: string): RoomView[] {
  const [views, setViews] = useState<RoomView[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => api.collectiveRoomsIn(sessionId).then((v) => live && setViews(v), () => undefined);
    void load();
    const off = api.onCollectiveThreads(() => void load());
    return () => {
      live = false;
      void off.then((f) => f());
    };
  }, [sessionId]);
  return views;
}

function facesOf(view: RoomView | undefined): Map<string, RoomFace> {
  return new Map((view?.people ?? []).map((p) => [p.peer, { name: p.name, photo: p.photo }]));
}

function idsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => (typeof v === "string" ? v : v && typeof v === "object" && "id" in v && typeof (v as { id: unknown }).id === "string" ? (v as { id: string }).id : "")).filter(Boolean);
}

export function RoomFrame({ block, sessionId }: { block: ChatToolBlock; sessionId: string }) {
  const R = t.chat.talk.room.frame;
  const views = useRoomViews(sessionId);
  const result = useMemo(() => (parseJson(block.result) ?? {}) as Result, [block.result]);
  const input = (block.input ?? {}) as OpenInput & AskInput;
  const roomId = result.room_id ?? (typeof input.room_id === "string" ? input.room_id : "");
  const view = views.find((v) => v.room.id === roomId);
  const faces = facesOf(view);
  const [open, setOpen] = useState(false);
  if (block.status === "error") return null;
  const present = (view?.people ?? []).filter((p) => !p.removed);
  const spent = (view?.messages ?? []).reduce((sum, m) => sum + (m.chargedMicro ?? 0), 0);
  const name = (id: string) => displayName(faces.get(id)?.name) || result.people?.find((p) => p.id === id)?.name || shortId(id);
  const asking = block.name === "engram_room_ask";
  const added = idsOf(input.add);
  const removed = idsOf(input.remove);
  const text = typeof input.message === "string" ? input.message : "";
  const to = result.to ?? [];
  return (
    <>
      <section aria-label={R.title} className="max-w-2xl overflow-hidden rounded-2xl bg-background/30 ring-1 ring-inset ring-border/60">
        <button type="button" onClick={() => setOpen(true)} disabled={!view} className="block w-full cursor-pointer p-3 text-left outline-none transition-colors hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default">
          <span className="flex items-center gap-2.5">
            <FaceStack ids={present.map((p) => p.peer)} faces={faces} size="size-8" />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-foreground">
                <Users className="size-3.5 shrink-0 text-brand-lavender" />
                <span className="min-w-0 truncate">{R.title}</span>
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">{[R.people(present.length + 1), spent > 0 ? R.spent(t.collective.credits(formatCredits(spent))) : null].filter(Boolean).join(" · ")}</span>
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
          {asking && to.length > 0 && <span className="mt-2 block truncate text-[11.5px] text-muted-foreground">{t.chat.talk.room.toLine(to.map(name).join(", "))}</span>}
          {asking && text && <span className="mt-1 line-clamp-2 block rounded-xl bg-brand-violet/[0.08] px-3 py-2 text-[13px] leading-[1.55] whitespace-pre-wrap text-foreground/90 ring-1 ring-inset ring-brand-violet/20 [overflow-wrap:anywhere]">{text}</span>}
        </button>
        {asking && view && (
          <ul className="space-y-0.5 border-t border-border/50 px-3 py-1.5">
            {view.messages
              .filter((m) => Object.values(result.messages ?? {}).includes(m.id))
              .map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2">
                  <span className="truncate text-[11.5px] text-muted-foreground">{name(m.peer)}</span>
                  <DeliveryNote message={m} onCancel={(id) => void api.collectiveCancel(id)} />
                </li>
              ))}
          </ul>
        )}
      </section>
      {view && <RoomDialog open={open} onClose={() => setOpen(false)} sessionId={sessionId} view={view} spent={spent} />}
    </>
  );
}

type Entry = { key: string; peer: string | null; text: string; at: number; message?: ChatMessage; to?: string[]; dropped?: boolean };

function RoomDialog({ open, onClose, sessionId, view, spent }: { open: boolean; onClose: () => void; sessionId: string; view: RoomView; spent: number }) {
  const R = t.chat.talk.room.frame;
  const faces = facesOf(view);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    const load = () => api.chatMessages(sessionId).then((list) => live && setMessages(list), () => live && setMessages([]));
    void load();
    const off = api.onCollectiveThreads(() => void load());
    return () => {
      live = false;
      void off.then((f) => f());
    };
  }, [open, sessionId]);
  const entries = useMemo(() => {
    const out: Entry[] = [];
    for (const m of messages ?? []) {
      const origin = m.content.origin;
      if (m.role === "user" && origin?.kind === "collective_reply" && origin.room === view.room.id) out.push({ key: m.id, peer: origin.peer, text: typeof m.content.text === "string" ? m.content.text : "", at: m.createdAt, message: m });
      else if (m.role === "user" && origin?.kind === "collective_dropped" && origin.room === view.room.id) out.push({ key: m.id, peer: origin.peer, text: "", at: m.createdAt, dropped: true });
      else if (m.role === "assistant")
        for (const b of m.content.blocks ?? []) {
          if (b.type !== "tool" || b.name !== "engram_room_ask" || b.status !== "done") continue;
          const result = (parseJson(b.result) ?? {}) as Result;
          const input = (b.input ?? {}) as AskInput;
          if (result.room_id === view.room.id) out.push({ key: `${m.id}:${b.id}`, peer: null, text: typeof input.message === "string" ? input.message : "", at: m.createdAt, to: result.to ?? [] });
        }
    }
    return out;
  }, [messages, view.room.id]);
  const name = (id: string) => displayName(faces.get(id)?.name) || shortId(id);
  const tracked = (message: ChatMessage | undefined) => {
    const origin = message?.content.origin;
    return origin?.kind === "collective_reply" ? (view.messages.find((x) => x.id === origin.message) ?? null) : null;
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[720px]">
        <div className="flex h-[min(640px,calc(100vh-6rem))] flex-col">
          <div className="flex shrink-0 items-center gap-3 border-b border-border/70 px-6 py-4 pr-14">
            <FaceStack ids={view.people.filter((p) => !p.removed).map((p) => p.peer)} faces={faces} size="size-8" />
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate">{R.title}</DialogTitle>
              <DialogDescription className="mt-0.5 truncate text-[12px]">{[view.people.filter((p) => !p.removed).map((p) => `${p.name} (${p.names.join(", ")})`).join(" · "), spent > 0 ? R.spent(t.collective.credits(formatCredits(spent))) : null].filter(Boolean).join(" · ")}</DialogDescription>
            </div>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5 scrollbar-thin">
            {messages === null ? (
              <Delayed>
                <ListSkeleton rows={4} lines={2} lead />
              </Delayed>
            ) : (
              entries.map((e) =>
                e.peer === null ? (
                  <div key={e.key} className="ml-auto max-w-[85%] space-y-1">
                    <p className="text-right text-[11px] text-muted-foreground">
                      {t.chat.talk.contact.agent} · {t.chat.talk.room.toLine((e.to ?? []).map(name).join(", "))} · {clock(e.at)}
                    </p>
                    <div className="rounded-2xl rounded-br-md bg-brand-violet/[0.12] px-4 py-2.5 text-[14px] leading-[1.65] whitespace-pre-wrap text-foreground ring-1 ring-inset ring-brand-violet/25 [overflow-wrap:anywhere]">{e.text}</div>
                  </div>
                ) : e.dropped ? (
                  <p key={e.key} className="text-center text-[11.5px] text-warning">
                    {t.chat.talk.originDropped(name(e.peer))}
                  </p>
                ) : (
                  <div key={e.key} className="flex max-w-[85%] gap-2.5">
                    <Avatar seed={e.peer} name={name(e.peer)} src={photoSrc(faces.get(e.peer)?.photo)} className="mt-0.5 size-7 rounded-full text-[11px]" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-[11px] text-muted-foreground">
                        {name(e.peer)} · {clock(e.at)}
                      </p>
                      {e.message?.content.origin?.kind === "collective_reply" && e.message.content.origin.delivers && <DeliveryChip />}
                      {(e.message?.content.attachments ?? []).length > 0 && <ReceivedFiles items={e.message?.content.attachments ?? []} at={e.at} />}
                      {e.text && e.text !== "…" && <div className="rounded-2xl rounded-tl-md bg-card/70 px-4 py-2.5 text-[14px] leading-[1.65] whitespace-pre-wrap text-foreground ring-1 ring-inset ring-border/70 [overflow-wrap:anywhere]">{e.text}</div>}
                      {e.message?.content.origin?.kind === "collective_reply" && e.message.content.origin.offer && <OfferSlot id={e.message.content.origin.offer.offer_id} />}
                      {rateable(tracked(e.message)) && <RatingPicker message={tracked(e.message)!} side="caller" />}
                    </div>
                  </div>
                ),
              )
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
