import { useState } from "react";
import { ChevronRight, Reply } from "lucide-react";

import { t } from "@/i18n";
import type { TalkPerson } from "@/lib/api";
import { displayName } from "@/lib/human-text";
import { Avatar, photoSrc } from "@/components/ui/avatar";
import { clock } from "@/pages/chat/helpers";
import { ContactPane } from "./contact-frame";
import { RoomPane } from "./room-frame";

export type NoticeTarget = { kind: "contact"; sessionId: string; peer: string; conversation: string } | { kind: "room"; sessionId: string; room: string };

export function PaneDialog({ target, open, onClose }: { target: NoticeTarget; open: boolean; onClose: () => void }) {
  return target.kind === "room" ? <RoomPane open={open} onClose={onClose} sessionId={target.sessionId} room={target.room} /> : <ContactPane open={open} onClose={onClose} sessionId={target.sessionId} peer={target.peer} conversation={target.conversation} />;
}

export function ReplyNotice({ id, peer, name, person, at, target }: { id: string; peer: string; name: string; person?: TalkPerson; at: number; target: NoticeTarget }) {
  const N = t.chat.talk.replyNotice;
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const shown = displayName(person?.name, name);
  return (
    <li id={`chat-message-${id}`} data-reply-notice={target.kind} className="flex justify-center">
      <div className="flex max-w-[min(32rem,92%)] min-w-0 items-center gap-2.5 rounded-xl bg-background/40 py-1.5 pr-1.5 pl-2 ring-1 ring-inset ring-border/60">
        <span className="relative shrink-0">
          <Avatar seed={peer} name={shown} src={photoSrc(person?.photo)} className="size-6 rounded-md text-[10px]" />
          <span className="absolute -right-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full bg-background ring-1 ring-border/70">
            <Reply className="size-2.5 text-brand-lavender" />
          </span>
        </span>
        <span className="min-w-0 truncate text-[12.5px] text-muted-foreground">
          <span className="font-medium text-foreground/90">{shown}</span> {target.kind === "room" ? N.inRoom : N.replied}
        </span>
        <span className="shrink-0 text-[11px] text-muted-foreground/80 tabular-nums">{clock(at)}</span>
        <button
          type="button"
          onClick={() => {
            setMounted(true);
            setOpen(true);
          }}
          className="flex shrink-0 cursor-pointer items-center gap-0.5 rounded-lg px-2 py-1 text-[12px] font-medium text-brand-lavender outline-none transition-colors hover:bg-brand-violet/10 focus-visible:ring-2 focus-visible:ring-ring"
        >
          {N.open}
          <ChevronRight className="size-3.5" />
        </button>
      </div>
      {mounted && <PaneDialog target={target} open={open} onClose={() => setOpen(false)} />}
    </li>
  );
}
