import { lazy, Suspense, useState } from "react";
import { ChevronRight, Reply } from "lucide-react";

import type { MessageView } from "../../../protocol";
import { EngramAvatar } from "../../engram-avatar";
import { Clock } from "../clock";
import { ContactPane, firstOf } from "./contact-frame";
import { useEngramReply } from "./engram-message";
import { useWords } from "./shared";

const RoomPane = lazy(() => import("./room-frame").then((m) => ({ default: m.RoomPane })));

export function ReplyNotice({ m, messages, autoPlay = null }: { m: MessageView; messages: readonly MessageView[]; autoPlay?: number | null }) {
  const w = useWords();
  const N = w.talk.replyNotice;
  const reply = useEngramReply(m);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const chat = reply.chat;
  const room = m.collective?.room ?? null;
  return (
    <div data-reply-notice={room ? "room" : "contact"} className="flex justify-center">
      <div className="flex max-w-[min(32rem,100%)] min-w-0 items-center gap-2.5 rounded-xl bg-background/40 py-1.5 pr-1.5 pl-2 ring-1 ring-inset ring-border/60">
        <span className="relative shrink-0">
          <EngramAvatar name={reply.name} seed={reply.seed} photo={reply.photo} className="size-6 rounded-md text-[10px]" />
          <span className="absolute -right-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full bg-background ring-1 ring-border/70">
            <Reply className="size-2.5 text-brand-lavender" aria-hidden="true" />
          </span>
        </span>
        <span className="min-w-0 text-[12.5px] [overflow-wrap:anywhere] text-muted-foreground">
          <span className="font-medium text-foreground/90">{reply.name}</span> {room ? N.inRoom : N.replied}
        </span>
        <Clock at={m.created_at} className="shrink-0 text-[11px] text-muted-foreground/80" />
        {chat && (
          <button
            type="button"
            data-reply-open
            onClick={() => {
              setMounted(true);
              setOpen(true);
            }}
            className="flex shrink-0 cursor-pointer items-center gap-0.5 rounded-lg px-2 py-1 text-[12px] font-medium text-brand-lavender outline-none transition-colors hover:bg-brand-violet/10 focus-visible:ring-2 focus-visible:ring-ring"
          >
            {N.open}
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      {chat && mounted && room && (
        <Suspense fallback={null}>
          <RoomPane open={open} onClose={() => setOpen(false)} chat={chat} room={room} />
        </Suspense>
      )}
      {chat && mounted && !room && <ContactPane chat={chat} to={m.collective?.peer ?? ""} open={open} onClose={() => setOpen(false)} messages={messages} loaded={reply.loaded} first={firstOf(chat)} autoPlay={autoPlay} />}
    </div>
  );
}
