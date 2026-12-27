import { useMemo, useState } from "react";
import { ChevronRight, UserMinus, UserPlus, Users } from "lucide-react";

import { t } from "@/i18n";
import { api, type ChatMessage, type ChatToolBlock, type RoomView } from "@/lib/api";
import { formatCredits } from "@/lib/format";
import { displayName } from "@/lib/human-text";
import { parseJson } from "@/components/chat/trace/tool-results";
import { DeliveryNote } from "@/pages/chat/talk/talk-parts";
import { FaceStack, type RoomFace } from "@/pages/chat/room/room-parts";
import { shortId } from "./shared";
import { rateable } from "./rating";
import { TranscriptDialog, type TranscriptEntry } from "./transcript-dialog";
import { InlineError } from "@/components/ui/inline-error";
import { useCancel, useCollectiveLive, type Live } from "./live";

type OpenInput = { room_id?: unknown; add?: unknown; remove?: unknown };
type AskInput = { room_id?: unknown; to?: unknown; message?: unknown; files?: unknown };
type Result = { room_id?: string; chat_id?: string; to?: string[]; held_credits?: number; messages?: Record<string, string>; people?: { id: string; name: string }[] };

const NO_VIEWS: RoomView[] = [];

function useRoomViews(sessionId: string): Live<RoomView[]> {
  return useCollectiveLive(sessionId, () => api.collectiveRoomsIn(sessionId), NO_VIEWS, t.collective.loadFailed.room);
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
  const { value: views, error, reload: retry } = useRoomViews(sessionId);
  const cancelling = useCancel();
  const result = useMemo(() => (parseJson(block.result) ?? {}) as Result, [block.result]);
  const input = (block.input ?? {}) as OpenInput & AskInput;
  const roomId = result.room_id ?? (typeof input.room_id === "string" ? input.room_id : "");
  const view = views.find((v) => v.room.id === roomId);
  const faces = facesOf(view);
  const [open, setOpen] = useState(false);
  if (block.status === "error") return null;
  const present = (view?.people ?? []).filter((p) => !p.removed);
  const spent = (view?.messages ?? []).reduce((sum, m) => sum + (m.chargedMicro ?? 0), 0);
  const name = (id: string) => displayName(faces.get(id)?.name || result.people?.find((p) => p.id === id)?.name) || shortId(id);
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
                <span className="min-w-0 [overflow-wrap:anywhere]">{R.title}</span>
              </span>
              <span className="block text-[11px] [overflow-wrap:anywhere] text-muted-foreground">{[R.people(present.length + 1), spent > 0 ? R.spent(t.collective.credits(formatCredits(spent))) : null].filter(Boolean).join(" · ")}</span>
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
          {asking && to.length > 0 && <span className="mt-2 block text-[11.5px] [overflow-wrap:anywhere] text-muted-foreground">{t.chat.talk.room.toLine(to.map(name).join(", "))}</span>}
          {asking && text && <span className="mt-1 block rounded-xl bg-brand-violet/[0.08] px-3 py-2 ring-1 ring-inset ring-brand-violet/20"><span className="line-clamp-2 text-[13px] leading-[1.55] whitespace-pre-wrap text-foreground/90 [overflow-wrap:anywhere]">{text}</span></span>}
        </button>
        {asking && view && (
          <ul className="space-y-0.5 border-t border-border/50 px-3 py-1.5">
            {view.messages
              .filter((m) => Object.values(result.messages ?? {}).includes(m.id))
              .map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] [overflow-wrap:anywhere] text-muted-foreground">{name(m.peer)}</span>
                  <DeliveryNote message={m} onCancel={cancelling.cancel} />
                </li>
              ))}
          </ul>
        )}
        <InlineError message={error ?? cancelling.error} onRetry={error ? retry : undefined} className="border-t border-border/50 px-3 py-1.5" />
      </section>
      {view && <RoomDialog open={open} onClose={() => setOpen(false)} sessionId={sessionId} view={view} spent={spent} />}
    </>
  );
}

export function RoomPane({ open, onClose, sessionId, room, focus = null }: { open: boolean; onClose: () => void; sessionId: string; room: string; focus?: string | null }) {
  const { value: views, error, reload } = useRoomViews(sessionId);
  const view = views.find((v) => v.room.id === room);
  if (!view) return error ? <TranscriptDialog open={open} onClose={onClose} avatar={null} title={t.chat.talk.room.frame.title} description="" latest={null} entries={null} error={error} onRetry={reload} /> : null;
  const spent = view.messages.reduce((sum, m) => sum + (m.chargedMicro ?? 0), 0);
  return <RoomDialog open={open} onClose={onClose} sessionId={sessionId} view={view} spent={spent} focus={focus} />;
}

function RoomDialog({ open, onClose, sessionId, view, spent, focus = null }: { open: boolean; onClose: () => void; sessionId: string; view: RoomView; spent: number; focus?: string | null }) {
  const R = t.chat.talk.room.frame;
  const faces = facesOf(view);
  const { value: messages, error, reload } = useCollectiveLive<ChatMessage[] | null>(open ? sessionId : null, () => api.chatMessages(sessionId), null, t.collective.loadFailed.transcript);
  const name = (id: string) => displayName(faces.get(id)?.name) || shortId(id);
  const conversations = useMemo(() => new Map(view.people.map((p) => [p.conversation, p.peer])), [view.people]);
  const entries = useMemo((): TranscriptEntry[] | null => {
    if (messages === null) return null;
    const out: TranscriptEntry[] = [];
    const lastOf = new Map<string, string>();
    for (const m of messages) {
      const origin = m.content.origin;
      if (m.role === "user" && origin?.kind === "collective_reply" && origin.room === view.room.id) {
        const tracked = view.messages.find((x) => x.id === origin.message) ?? null;
        out.push({ key: m.id, side: "reply", at: m.createdAt, text: typeof m.content.text === "string" ? m.content.text : "", peer: origin.peer, name: name(origin.peer), photo: faces.get(origin.peer)?.photo ?? null, files: m.content.attachments ?? [], offer: origin.offer?.offer_id, delivers: origin.delivers ?? null, rate: rateable(tracked) ? tracked : null });
        if (tracked) lastOf.set(tracked.id, m.id);
      } else if (m.role === "user" && origin?.kind === "collective_offer" && conversations.has(origin.conversation)) {
        out.push({ key: m.id, side: "offer", name: name(conversations.get(origin.conversation) as string), state: origin.state, cause: origin.cause ?? null });
      } else if (m.role === "user" && origin?.kind === "collective_dropped" && origin.room === view.room.id) {
        out.push({ key: m.id, side: "dropped", name: name(origin.peer) });
      } else if (m.role === "assistant") {
        for (const b of m.content.blocks ?? []) {
          if (b.type !== "tool" || b.name !== "engram_room_ask" || b.status !== "done") continue;
          const result = (parseJson(b.result) ?? {}) as Result;
          const input = (b.input ?? {}) as AskInput;
          if (result.room_id !== view.room.id) continue;
          const ids = Object.values(result.messages ?? {});
          out.push({ key: `${m.id}:${b.id}`, side: "sent", at: m.createdAt, text: typeof input.message === "string" ? input.message : "", label: `${t.chat.talk.contact.agent} · ${t.chat.talk.room.toLine((result.to ?? []).map(name).join(", "))}`, fileNames: Array.isArray(input.files) ? input.files.filter((f): f is string => typeof f === "string") : [], tracked: view.messages.filter((x) => ids.includes(x.id)).map((x) => ({ message: x, name: name(x.peer) })) });
        }
      }
    }
    const last = new Set(lastOf.values());
    return out.map((e) => (e.side === "reply" && !last.has(e.key) ? { ...e, rate: null } : e));
  }, [messages, view, conversations]);
  const latest = useMemo(() => [...view.messages].sort((a, b) => b.createdAt - a.createdAt).find((m) => rateable(m)) ?? null, [view.messages]);
  const present = view.people.filter((p) => !p.removed);
  return (
    <TranscriptDialog
      open={open}
      onClose={onClose}
      avatar={<FaceStack ids={present.map((p) => p.peer)} faces={faces} size="size-8" />}
      title={R.title}
      description={[present.map((p) => `${p.name} (${p.names.join(", ")})`).join(" · "), spent > 0 ? R.spent(t.collective.credits(formatCredits(spent))) : null].filter(Boolean).join(" · ")}
      latest={latest}
      entries={entries}
      error={error}
      onRetry={reload}
      focus={focus}
      empty={R.empty}
    />
  );
}
