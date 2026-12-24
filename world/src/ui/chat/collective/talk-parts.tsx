import { CircleCheck, CircleSlash, Clock3, Loader2, Tag } from "lucide-react";

import { useLang } from "../../i18n";
import { cn } from "../../utils";
import { FileCard } from "../media";
import { engramFileUrl, type TalkMessage } from "./api";
import { formatCredits, useWords } from "./shared";
import type { CollectiveFile } from "../../../protocol";

const ICON = { sending: Loader2, queued: Clock3, processing: Loader2, answered: CircleCheck, dropped: CircleSlash, cancelled: CircleSlash } as const;

export function DeliveryNote({ message, onCancel }: { message: TalkMessage; onCancel?: (id: string) => void }) {
  const w = useWords();
  const lang = useLang();
  const T = w.talk;
  const priceChanged = message.reason === "price_changed";
  const silent = message.state === "answered" && message.reason === "silent";
  const label = priceChanged ? T.status.priceChanged : message.reason === "balance" ? T.status.balance : silent ? T.status.silent : T.status[message.state];
  const Icon = priceChanged ? Tag : ICON[message.state];
  const spinning = message.state === "sending" || message.state === "processing";
  const tone = message.state === "dropped" || priceChanged ? "text-warning" : "text-muted-foreground";
  const money =
    message.state === "answered" && message.chargedMicro !== null && message.chargedMicro > 0
      ? T.charged(w.credits(formatCredits(message.chargedMicro, lang)))
      : message.state === "queued" || message.state === "processing"
        ? T.held(w.credits(formatCredits(message.heldMicro, lang)))
        : null;
  return (
    <div data-delivery={message.state} className={cn("flex items-center justify-end gap-1.5 pr-1 text-[11px]", tone)}>
      <Icon className={cn("size-3", spinning && "animate-spin motion-reduce:animate-none")} />
      <span>{label}</span>
      {money && <span className="text-muted-foreground/80 tabular-nums">· {money}</span>}
      {message.state === "queued" && onCancel && (
        <button type="button" data-cancel onClick={() => onCancel(message.id)} className="ml-1 cursor-pointer rounded px-1 font-medium text-foreground/80 underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          {T.cancel}
        </button>
      )}
    </div>
  );
}

export function ReceivedFiles({ message, files }: { message: number; files: CollectiveFile[] }) {
  const w = useWords();
  if (!files.length) return null;
  return (
    <div data-received className="flex flex-col gap-2" aria-label={w.world.files}>
      {files.map((f, i) => (
        <FileCard key={f.id} url={engramFileUrl(message, i)} name={f.name} size={f.size} mime={f.mime} note={w.world.fileNote} className="my-0" />
      ))}
    </div>
  );
}
