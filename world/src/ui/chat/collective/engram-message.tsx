import { Orbit } from "lucide-react";

import type { MessageView } from "../../../protocol";
import { useLang } from "../../i18n";
import { cn } from "../../utils";
import { EngramAvatar } from "../../engram-avatar";
import { Markdown } from "../markdown";
import { DeliveryChip, OfferCard, OfferStateNote, OffersScope } from "./offers";
import { RatingPicker, rateable } from "./rating";
import { formatClock, shortId, specterNameOf, useCollective, useWords } from "./shared";
import { ReceivedFiles } from "./talk-parts";

export function isCollective(m: MessageView): boolean {
  return m.role === "engram" || m.role === "notice";
}

export function EngramMessage({ m }: { m: MessageView }) {
  const w = useWords();
  const lang = useLang();
  const c = m.collective;
  const chat = c?.chat_id ?? null;
  const loaded = useCollective(chat);
  const name = c?.name || (c?.peer ? shortId(c.peer) : w.world.reply);
  const talk = loaded.state?.conversations.find((t) => t.thread.peer === c?.peer) ?? loaded.state?.conversations[0] ?? null;
  const tracked = talk?.messages.find((t) => t.id === c?.message) ?? null;
  const offer = c?.offer_id ? (loaded.state?.offers.find((o) => o.id === c.offer_id) ?? null) : null;
  const specters = (c?.specters ?? []).map((s) => specterNameOf(w, s, loaded.state?.specters)).join(", ");
  return (
    <div data-engram-message className="flex gap-3">
      <EngramAvatar name={name} photo={talk?.person?.photo ?? null} className="size-8 shrink-0 rounded-lg text-[11.5px]" />
      <div className="group min-w-0 max-w-[85%] flex-1 space-y-1.5">
        <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-muted-foreground">
          <Orbit className="size-3.5 shrink-0 text-brand-lavender" aria-hidden="true" />
          <span className="min-w-0 font-medium [overflow-wrap:anywhere] text-foreground/85">{w.world.from(name)}</span>
          {specters && <span className="min-w-0 [overflow-wrap:anywhere]">· {specters}</span>}
          <span className="shrink-0 tabular-nums">· {formatClock(m.created_at, lang)}</span>
        </p>
        {c?.delivers && <DeliveryChip />}
        {c && <ReceivedFiles message={m.message_id} files={c.files} />}
        {m.text && (
          <div className="rounded-2xl rounded-tl-md bg-card/70 px-4 py-2.5 text-[14px] leading-[1.65] text-foreground ring-1 ring-inset ring-brand-violet/20 [overflow-wrap:anywhere]">
            <Markdown text={m.text} />
          </div>
        )}
        {chat && c?.offer_id && (
          <OffersScope chat={chat} loaded={loaded}>
            {offer ? <OfferCard chat={chat} offer={offer} onChanged={loaded.reload} /> : null}
          </OffersScope>
        )}
        {chat && rateable(tracked) && <RatingPicker chat={chat} message={tracked} onRated={loaded.reload} className={cn("pl-1")} />}
      </div>
    </div>
  );
}

export function NoticeLine({ m }: { m: MessageView }) {
  const w = useWords();
  const c = m.collective;
  const name = c?.name || (c?.peer ? shortId(c.peer) : "");
  if (c && (c.kind === "offer" || c.kind === "decision")) return <OfferStateNote name={name} state={c.state ?? ""} cause={c.cause} />;
  if (c?.kind === "dropped") return <p data-notice="dropped" className="text-center text-[11.5px] text-warning">{w.talk.originDropped(name)}</p>;
  return (
    <p data-notice={c?.kind ?? "notice"} className="text-center text-[11.5px] text-muted-foreground">
      {m.text || w.world.notice}
    </p>
  );
}

export function CollectiveMessage({ m }: { m: MessageView }) {
  return m.role === "engram" ? <EngramMessage m={m} /> : <NoticeLine m={m} />;
}
