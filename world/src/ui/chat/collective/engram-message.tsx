import { Ghost, Orbit } from "lucide-react";

import type { MessageView } from "../../../protocol";
import { InlineError } from "../../inline-error";
import { shortId } from "../engram/shared";
import { photoOf, type TalkMessage } from "./api";
import { DeliveryChip, OfferSlot, OffersScope } from "./offers";
import { RatingPicker, rateable } from "./rating";
import { specterNameOf, useCollective, useWords, type Loaded } from "./shared";
import { CollectiveNote, ReceivedFiles } from "./talk-parts";

export function isCollective(m: MessageView): boolean {
  return m.role === "engram" || m.role === "notice";
}

export type EngramReply = { m: MessageView; chat: string | null; loaded: Loaded; name: string; photo: string | null; seed: string; specters: string[]; tracked: TalkMessage | null };

export function useEngramReply(m: MessageView): EngramReply {
  const w = useWords();
  const c = m.collective;
  const chat = c?.chat_id ?? null;
  const loaded = useCollective(chat);
  const peer = c?.peer ?? "";
  const talk = loaded.state?.conversations.find((t) => t.thread.peer === peer) ?? loaded.state?.conversations[0] ?? null;
  const person = talk?.person ?? null;
  const name = person?.name || c?.name || (peer ? shortId(peer) : w.world.reply);
  const tracked = talk?.messages.find((t) => t.id === c?.message) ?? null;
  const specters = (c?.specters ?? []).map((s) => specterNameOf(w, s, loaded.state?.specters));
  return { m, chat, loaded, name, photo: photoOf(person?.photo, peer), seed: peer || name, specters, tracked };
}

export function EngramBadge({ reply }: { reply: EngramReply }) {
  const w = useWords();
  return (
    <span data-collective-badge className="flex min-w-0 flex-wrap items-center gap-1.5">
      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-brand-violet/10 px-1.5 py-px text-[10.5px] font-medium text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
        <Orbit className="size-3" aria-hidden="true" />
        {w.world.network}
      </span>
      {reply.specters.map((s) => (
        <span key={s} data-specter className="inline-flex min-w-0 items-center gap-1 rounded-md bg-brand-violet/10 px-1.5 py-px text-[10.5px] font-medium text-brand-lavender ring-1 ring-inset ring-brand-violet/20">
          <Ghost className="size-3 shrink-0" aria-hidden="true" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{s}</span>
        </span>
      ))}
    </span>
  );
}

export function EngramLead({ reply }: { reply: EngramReply }) {
  return reply.m.collective?.delivers ? <DeliveryChip /> : null;
}

export function EngramExtra({ reply, autoPlay = false }: { reply: EngramReply; autoPlay?: boolean }) {
  const c = reply.m.collective;
  const offer = c?.offer_id ?? null;
  return (
    <>
      {c && <ReceivedFiles message={reply.m.message_id} files={c.files} autoPlay={autoPlay} />}
      {reply.chat && offer && (
        <OffersScope chat={reply.chat} loaded={reply.loaded}>
          <OfferSlot id={offer} />
        </OffersScope>
      )}
      {!offer && <InlineError data-collective-error message={reply.loaded.error} onRetry={reply.loaded.reload} />}
    </>
  );
}

export function hasFooter(reply: EngramReply): boolean {
  return Boolean(reply.chat) && rateable(reply.tracked);
}

export function EngramFooter({ reply }: { reply: EngramReply }) {
  if (!reply.chat || !rateable(reply.tracked)) return null;
  return <RatingPicker chat={reply.chat} message={reply.tracked} onRated={reply.loaded.reload} />;
}

export function NoticeLine({ m }: { m: MessageView }) {
  const c = m.collective;
  const name = c?.name || (c?.peer ? shortId(c.peer) : "");
  return <CollectiveNote kind={c?.kind ?? "notice"} state={c?.state ?? ""} cause={c?.cause ?? null} text={m.text} name={name} />;
}
