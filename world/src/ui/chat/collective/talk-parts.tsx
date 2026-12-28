import { lazy, Suspense } from "react";
import { CircleCheck, CircleSlash, Clock3, Info, Loader2, Tag } from "lucide-react";

import { useLang } from "../../i18n";
import { cn } from "../../utils";
import { AudioPlayer, ChatImage, FileCard, fileKind, RECEIVED_IMAGE, VideoCard } from "../media";
import { Tip } from "../../tip";
import { Markdown } from "../markdown";
import { Clock } from "../clock";
import { OfferStateNote, Pill } from "./offers";
import { engramFileUrl, type TalkMessage } from "./api";
import { formatCredits, useWords } from "./shared";
import type { CollectiveFile } from "../../../protocol";

const RecordingPlayer = lazy(() => import("../recording-player").then((m) => ({ default: m.RecordingPlayer })));

const ICON = { sending: Loader2, queued: Clock3, processing: Loader2, answered: CircleCheck, dropped: CircleSlash, cancelled: CircleSlash } as const;

export function DeliveryNote({ message, onCancel }: { message: TalkMessage; onCancel?: (id: string) => void }) {
  const w = useWords();
  const lang = useLang();
  const T = w.talk;
  const priceChanged = message.reason === "price_changed";
  const silent = message.state === "answered" && message.reason === "silent";
  const balance = message.reason === "balance";
  const away = message.reason === "away" && (message.state === "queued" || message.state === "processing");
  const label = priceChanged ? T.status.priceChanged : balance ? T.status.balance : silent ? T.status.silent : away ? T.status.away : T.status[message.state];
  const hint = priceChanged ? T.statusHint.priceChanged : balance ? T.statusHint.balance : silent ? T.statusHint.silent : away ? T.statusHint.away : T.statusHint[message.state];
  const Icon = priceChanged ? Tag : away ? Clock3 : ICON[message.state];
  const spinning = !away && (message.state === "sending" || message.state === "processing");
  const tone = message.state === "dropped" || priceChanged || balance || away ? "text-warning" : "text-muted-foreground";
  const money =
    message.state === "answered" && message.chargedMicro !== null && message.chargedMicro > 0
      ? T.charged(w.credits(formatCredits(message.chargedMicro, lang)))
      : message.state === "queued" || message.state === "processing"
        ? T.held(w.credits(formatCredits(message.heldMicro, lang)))
        : null;
  return (
    <div data-delivery={message.state} className={cn("flex items-center justify-end gap-1.5 pr-1 text-[11px]", tone)}>
      <Icon className={cn("size-3", spinning && "animate-spin motion-reduce:animate-none")} />
      <Tip content={hint}>
        <span tabIndex={0} className="cursor-default rounded outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {label}
          <span className="sr-only"> · {hint}</span>
        </span>
      </Tip>
      {money && <span className="text-muted-foreground/80 tabular-nums">· {money}</span>}
      {message.state === "queued" && onCancel && (
        <button type="button" data-cancel onClick={() => onCancel(message.id)} className="ml-1 cursor-pointer rounded px-1 font-medium text-foreground/80 underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          {T.cancel}
        </button>
      )}
    </div>
  );
}

export function PeerBubble({ text, compact = false }: { text: string; compact?: boolean }) {
  return (
    <div data-peer-bubble className={cn("w-fit max-w-[85%] rounded-2xl rounded-tl-md bg-card/70 text-foreground ring-1 ring-inset ring-border/70 [overflow-wrap:anywhere]", compact ? "px-3.5 py-2" : "px-4 py-2.5")}>
      <Markdown text={text} breaks className={compact ? "text-[13.5px] leading-[1.6]" : undefined} />
    </div>
  );
}

export function ReceivedFiles({ message, files, autoPlay = false }: { message: number; files: CollectiveFile[]; autoPlay?: boolean }) {
  if (files.length === 0) return null;
  const firstAudio = files.findIndex((f) => fileKind(f.mime) === "audio");
  return (
    <div data-received className="flex flex-col gap-2">
      {files.map((f, i) => {
        const url = engramFileUrl(message, i);
        const kind = fileKind(f.mime);
        const key = `e${message}-${i}`;
        return kind === "image" ? (
          <ChatImage key={key} id={key} url={url} name={f.name} size={f.size} imageClassName={RECEIVED_IMAGE} />
        ) : kind === "audio" ? (
          <AudioPlayer
            key={key}
            url={url}
            name={f.name}
            size={f.size}
            player={(lost) => (
              <Suspense fallback={<div className="h-16 w-full" aria-hidden="true" />}>
                <RecordingPlayer url={url} autoPlay={autoPlay && i === firstAudio} onFileError={lost} />
              </Suspense>
            )}
          />
        ) : kind === "video" ? (
          <VideoCard key={key} url={url} name={f.name} size={f.size} />
        ) : (
          <FileCard key={key} url={url} name={f.name} size={f.size} mime={f.mime} />
        );
      })}
    </div>
  );
}

export function TypedMessage({ text, at }: { text: string; at?: number }) {
  const w = useWords();
  return (
    <div data-typed className="group flex flex-col items-end gap-1.5">
      <p className="text-right text-[11px] text-muted-foreground">
        {w.world.typed}
        {at !== undefined && (
          <>
            {" · "}
            <Clock at={at} />
          </>
        )}
      </p>
      <div className="max-w-[80%] rounded-2xl rounded-br-md bg-gradient-to-br from-brand-violet/[0.2] to-brand-violet/[0.1] px-4 py-2.5 text-foreground ring-1 ring-inset ring-brand-violet/25 [overflow-wrap:anywhere]">
        <Markdown text={text} breaks className="text-[14.5px] leading-[1.65] text-foreground" />
      </div>
    </div>
  );
}

export function CollectiveNote({ kind, state, cause, text, name, at }: { kind: string; state: string; cause: string | null; text: string; name: string; at?: number }) {
  const w = useWords();
  if (kind === "offer" || kind === "decision") {
    return (
      <ul className="list-none">
        <OfferStateNote name={name} state={state} cause={cause} />
      </ul>
    );
  }
  if (kind === "dropped") {
    return (
      <div data-notice="dropped" className="flex justify-center">
        <span className="flex max-w-[90%] items-center gap-1.5 rounded-full bg-warning/10 px-3 py-1 text-[11.5px] font-medium text-warning ring-1 ring-inset ring-warning/25">
          <CircleSlash className="size-3.5 shrink-0" />
          <span className="truncate">{w.talk.originDropped(name)}</span>
        </span>
      </div>
    );
  }
  if (kind === "typed") return <TypedMessage text={text} at={at} />;
  if (kind === "notice") {
    return (
      <div data-notice="notice" role="status" className="flex justify-center">
        <span className="flex max-w-[92%] items-start gap-2 rounded-2xl bg-warning/[0.08] px-3.5 py-2 text-[12.5px] leading-5 text-foreground/85 ring-1 ring-inset ring-warning/25">
          <CircleSlash className="mt-0.5 size-3.5 shrink-0 text-warning" />
          <span>{text || w.world.notice}</span>
        </span>
      </div>
    );
  }
  return (
    <div data-notice={kind || "note"} role="status" className="flex justify-center">
      <Pill tone="muted" icon={Info}>
        {text || w.world.notice}
      </Pill>
    </div>
  );
}
