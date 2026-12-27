import { useEffect, type ReactNode } from "react";
import { Paperclip } from "lucide-react";

import { t } from "@/i18n";
import type { ChatAttachmentRef, TalkMessage } from "@/lib/api";
import { InlineError } from "@/components/ui/inline-error";
import { useCancel } from "./live";
import { Avatar, photoSrc } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Delayed, ListSkeleton } from "@/components/ui/skeleton";
import { Markdown } from "@/components/chat/markdown";
import { DeliveryNote, PeerBubble, ReceivedFiles } from "@/pages/chat/talk/talk-parts";
import { clock } from "@/pages/chat/helpers";
import { RatingPicker, RatingStrip } from "./rating";
import { DeliveryChip, OfferSlot, OfferStateNote, deliveryAnchor, scrollToAnchor } from "./offers";

export type TranscriptEntry =
  | { key: string; side: "sent"; at: number; text: string; label: string; fileNames: string[]; tracked: { message: TalkMessage; name?: string }[] }
  | { key: string; side: "reply"; at: number; text: string; peer: string; name: string; photo: string | null; files: ChatAttachmentRef[]; offer?: string; delivers?: string | null; rate: TalkMessage | null }
  | { key: string; side: "offer"; name: string; state: string; cause: string | null }
  | { key: string; side: "dropped"; name: string };

export function TranscriptEmpty({ text }: { text: string }) {
  return <p className="py-10 text-center text-[12.5px] text-muted-foreground">{text}</p>;
}

export function TranscriptDialog({ open, onClose, avatar, title, description, latest, entries, error = null, onRetry, focus = null, empty }: { open: boolean; onClose: () => void; avatar: ReactNode; title: string; description: string; latest: TalkMessage | null; entries: TranscriptEntry[] | null; error?: string | null; onRetry?: () => void; focus?: string | null; empty?: string }) {
  const C = t.chat.talk.contact;
  const cancelling = useCancel();
  const ready = entries !== null;
  useEffect(() => {
    if (!open || !ready || !focus) return;
    const frame = requestAnimationFrame(() => scrollToAnchor(deliveryAnchor(focus)));
    return () => cancelAnimationFrame(frame);
  }, [open, ready, focus]);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[720px]">
        <div className="flex h-[min(640px,calc(100vh-6rem))] flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border/70 px-6 py-4 pr-14">
            {avatar}
            <div className="min-w-0 flex-1">
              <DialogTitle className="[overflow-wrap:anywhere]">{title}</DialogTitle>
              <DialogDescription className="mt-0.5 text-[12px] [overflow-wrap:anywhere]">{description}</DialogDescription>
            </div>
          </div>
          {latest && <RatingStrip key={latest.id} message={latest} className="shrink-0" />}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5 scrollbar-thin">
            <InlineError message={error ?? cancelling.error} onRetry={error ? onRetry : undefined} />
            {entries === null ? (
              error ? null : <Delayed>
                <ListSkeleton rows={4} lines={2} lead />
              </Delayed>
            ) : entries.length === 0 && empty ? (
              <TranscriptEmpty text={empty} />
            ) : (
              entries.map((e) =>
                e.side === "sent" ? (
                  <div key={e.key} className="ml-auto max-w-[85%] space-y-1">
                    <p className="text-right text-[11px] text-muted-foreground">
                      {e.label} · {clock(e.at)}
                    </p>
                    <div className="rounded-2xl rounded-br-md bg-brand-violet/[0.12] px-4 py-2.5 text-foreground ring-1 ring-inset ring-brand-violet/25 [overflow-wrap:anywhere]">
                      <Markdown text={e.text} breaks />
                    </div>
                    {e.fileNames.length > 0 && (
                      <p className="flex items-center justify-end gap-1 text-[11.5px] text-muted-foreground">
                        <Paperclip className="size-3" /> {C.files(e.fileNames.length)}
                      </p>
                    )}
                    {e.tracked.map(({ message, name }) => (
                      <div key={message.id} className="flex items-center justify-end gap-1.5">
                        {name && <span className="text-[11px] text-muted-foreground">{name}:</span>}
                        <DeliveryNote message={message} onCancel={cancelling.cancel} />
                      </div>
                    ))}
                  </div>
                ) : e.side === "reply" ? (
                  <div key={e.key} className="group flex max-w-[85%] gap-2.5 outline-none">
                    <Avatar seed={e.peer} name={e.name} src={photoSrc(e.photo)} className="mt-0.5 size-7 rounded-full text-[11px]" />
                    <div id={e.delivers ? deliveryAnchor(e.delivers) : undefined} className="min-w-0 flex-1 space-y-1 outline-none">
                      <p className="text-[11px] text-muted-foreground">
                        {e.name} · {clock(e.at)}
                      </p>
                      {e.delivers && <DeliveryChip />}
                      {e.files.length > 0 && <ReceivedFiles items={e.files} at={e.at} />}
                      {e.text && e.text !== "…" && <PeerBubble text={e.text} />}
                      {e.offer && <OfferSlot id={e.offer} />}
                      {e.rate && e.rate.id !== latest?.id && <RatingPicker message={e.rate} side="caller" className="pl-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none" />}
                    </div>
                  </div>
                ) : e.side === "offer" ? (
                  <ul key={e.key} className="list-none">
                    <OfferStateNote messageId={`${e.key}-frame`} name={e.name} state={e.state} cause={e.cause} />
                  </ul>
                ) : (
                  <p key={e.key} className="text-center text-[11.5px] text-warning">
                    {t.chat.talk.originDropped(e.name)}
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
