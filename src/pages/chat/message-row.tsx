import { memo, useMemo, useState, type ReactNode } from "react";
import { AlarmClock, AlertCircle, ChevronDown, Ghost, Globe, Link2, MessageSquareOff, PenLine, CircleSlash, RotateCcw, Send, Settings2, Undo2, Users } from "lucide-react";

import { locale, t } from "@/i18n";
import { type ChatMessage, type TalkPerson, type ChatNoteBlock, type ChatToolBlock, type HelperView, type Photo } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import type { ToolLabel } from "@/lib/use-tools";
import { cn } from "@/lib/utils";
import type { SettingsTab } from "@/components/chat/settings/chat-settings-dialog";
import { Markdown, domainOf, sourceKey } from "@/components/chat/markdown";
import { LinkFailed, useOpenLink } from "@/components/chat/use-open-link";
import { fetched, parseJson, webHits } from "@/components/chat/trace/tool-results";
import { ResearchTrace } from "@/components/chat/trace/research-trace";
import { ArtifactCard } from "@/components/chat/artifacts/artifact-card";
import { AgentRunCard } from "@/components/chat/agent-run";
import { InspectFrame } from "@/components/chat/collective/inspect-frame";
import { ContactFrame } from "@/components/chat/collective/contact-frame";
import { RoomFrame } from "@/components/chat/collective/room-frame";
import { ReplyNotice, type NoticeTarget } from "@/components/chat/collective/reply-notice";
import { SearchFrame } from "@/components/chat/collective/search-frame";
import { AcceptedMarker, DeliveredStamp, DeliveryChip, OfferSlot, OfferStateNote, ReplyOffer, messageAnchor } from "@/components/chat/collective/offers";
import { DrawingCard } from "@/components/chat/drawing-card";
import { SongCard } from "@/components/chat/song-card";
import { PeerMessage, ReceivedFiles } from "./talk/talk-parts";
import { RoomHeard, RoomTo, RoomRefused } from "./room/room-parts";
import { AttachmentCard, ChatAudio, ChatImage, ChatVideo } from "@/components/chat/chat-media";
import { AskedCard } from "@/components/chat/question-bar";
import { ProfileAvatar } from "@/components/profile-avatar";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tip";
import { CopyButton, IconButton } from "./controls";
import { ListenButton } from "./listen-button";
import { artifactsIn, clock, messageText, segment, type MessageArtifact } from "./helpers";
import type { SpeechPhase } from "./use-speech";
import { Avatar, photoSrc } from "@/components/ui/avatar";

function offerIdOf(block: ChatToolBlock): string | null {
  const id = (parseJson(block.result) as { offer_id?: unknown } | null)?.offer_id;
  return typeof id === "string" && id ? id : null;
}

function earnedOf(block: ChatToolBlock): number | null {
  const earned = (parseJson(block.result) as { earned_credits?: unknown } | null)?.earned_credits;
  return typeof earned === "number" && Number.isFinite(earned) ? earned : null;
}

function traced(blocks: (ChatToolBlock | ChatNoteBlock)[]) {
  return blocks.filter((b) => !(b.type === "tool" && b.name === "ask_user" && b.status !== "running"));
}

function HelpersOrigin({ count, text }: { count: number; text: string }) {
  const [open, setOpen] = useState(false);
  const reports = text.replace(/^\([^)]*\)\s*/, "");
  return (
    <div className="flex w-full max-w-[80%] flex-col items-end gap-1.5">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex cursor-pointer items-center gap-1.5 rounded-full bg-brand-pink/10 px-2.5 py-1 text-[11.5px] font-medium text-brand-pink ring-1 ring-inset ring-brand-pink/25 outline-none transition-colors hover:bg-brand-pink/15 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Users className="size-3.5 shrink-0" />
        <span className="truncate">{t.chat.originHelpers(count)}</span>
        <span className="text-brand-pink/70">· {open ? t.chat.hideReports : t.chat.showReports}</span>
        <ChevronDown className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="w-full rounded-xl bg-background/40 px-4 py-3 ring-1 ring-inset ring-border/60">
          <Markdown text={reports} className="text-[13.5px] leading-[1.65]" />
        </div>
      )}
    </div>
  );
}

export const UserMessage = memo(function UserMessage({ message, onOpenArtifact, canRewind, onRewind, people, specterName }: { message: ChatMessage; onOpenArtifact: (id: string) => void; canRewind: boolean; onRewind: (message: ChatMessage) => void; people?: Map<string, TalkPerson>; specterName?: (id: string) => string | null }) {
  const text = messageText(message);
  const attachments = message.content.attachments ?? [];
  const focus = message.content.artifact;
  const origin = message.content.origin;
  if (origin?.kind === "collective" && origin.offer) {
    return <AcceptedMarker messageId={message.id} name={people?.get(origin.from)?.name || origin.name} offerId={origin.offer.id} />;
  }
  if (origin?.kind === "collective_offer") {
    return <OfferStateNote messageId={message.id} name={people?.get(origin.peer)?.name || origin.name} state={origin.state} cause={origin.cause} />;
  }
  if (origin?.kind === "collective_reply" && origin.pane) {
    const target: NoticeTarget = origin.pane === "room" && origin.room ? { kind: "room", sessionId: message.sessionId, room: origin.room } : { kind: "contact", sessionId: message.sessionId, peer: origin.peer, conversation: origin.conversation };
    return <ReplyNotice id={message.id} peer={origin.peer} name={origin.name} person={people?.get(origin.peer)} at={message.createdAt} target={target} />;
  }
  if (origin?.kind === "collective" || origin?.kind === "collective_reply") {
    const peer = origin.kind === "collective" ? origin.from : origin.peer;
    const ids = origin.kind === "collective" ? origin.specters : (origin.specters ?? []);
    const offer = origin.kind === "collective_reply" ? origin.offer?.offer_id : undefined;
    const delivers = origin.kind === "collective_reply" ? origin.delivers : undefined;
    const room = origin.kind === "collective" ? origin.room : undefined;
    const heardFiles = new Set((room?.said ?? []).flatMap((l) => l.files.map((f) => f.id)));
    const own = room ? { ...message, content: { ...message.content, attachments: (message.content.attachments ?? []).filter((a) => !heardFiles.has(a.id)) } } : message;
    const peerMessage = (
      <PeerMessage message={own} peer={peer} name={origin.name} person={people?.get(peer)} specters={ids.map((id) => specterName?.(id) ?? null).filter((n): n is string => Boolean(n))} badge={delivers ? <DeliveryChip /> : room ? <RoomTo room={room} /> : undefined}>
        {offer && <ReplyOffer id={offer} />}
      </PeerMessage>
    );
    if (!room || room.said.length === 0) return peerMessage;
    return (
      <>
        <RoomHeard room={room} attachments={message.content.attachments ?? []} at={message.createdAt} />
        {peerMessage}
      </>
    );
  }
  if (origin?.kind === "collective_dropped") {
    return (
      <li className="flex justify-center">
        <span className="flex max-w-[90%] items-center gap-1.5 rounded-full bg-warning/10 px-3 py-1 text-[11.5px] font-medium text-warning ring-1 ring-inset ring-warning/25">
          <CircleSlash className="size-3.5 shrink-0" />
          <span className="truncate">{t.chat.talk.originDropped(origin.name)}</span>
        </span>
      </li>
    );
  }
  if (origin?.kind === "helpers") {
    return (
      <li className="group flex flex-col items-end gap-1.5">
        <HelpersOrigin count={origin.titles.length} text={text} />
      </li>
    );
  }
  return (
    <li className="group flex flex-col items-end gap-1.5">
      {origin?.kind === "trigger" && (
        <span className="flex max-w-[80%] items-center gap-1.5 rounded-full bg-brand-pink/10 px-2.5 py-1 text-[11.5px] font-medium text-brand-pink ring-1 ring-inset ring-brand-pink/25">
          <AlarmClock className="size-3.5 shrink-0" />
          <span className="truncate">{t.chat.origin(origin.name)}</span>
        </span>
      )}
      {focus && (
        <button
          type="button"
          onClick={() => onOpenArtifact(focus.id)}
          className="flex max-w-[80%] cursor-pointer flex-col items-start gap-1 rounded-xl bg-background/60 px-3 py-2 text-left ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex max-w-full items-center gap-1.5 text-[12px] font-medium text-foreground/85">
            <PenLine className="size-3.5 shrink-0 text-brand-lavender" />
            <span className="truncate">{focus.title}</span>
            <span className="shrink-0 text-muted-foreground">· {focus.selection ? t.chat.artifacts.selection : t.chat.artifacts.whole}</span>
          </span>
          {focus.selection && <span className="line-clamp-2 border-l-2 border-brand-violet/50 pl-2 text-[12px] leading-5 text-muted-foreground [overflow-wrap:anywhere]">{focus.selection}</span>}
        </button>
      )}
      {attachments.length > 0 && (
        <div className="flex max-w-[80%] flex-wrap justify-end gap-2">
          {attachments.map((a) =>
            a.kind === "image" ? (
              <ChatImage key={a.id} item={a} at={message.createdAt} imageClassName="h-28 max-w-[220px] max-md:h-24 max-md:max-w-[9rem]" />
            ) : a.kind === "video" ? (
              <ChatVideo key={a.id} item={a} className="max-w-xs" />
            ) : a.kind === "audio" ? (
              <ChatAudio key={a.id} item={a} className="max-w-sm" />
            ) : (
              <AttachmentCard key={a.id} item={a} className="max-w-sm" />
            ),
          )}
        </div>
      )}
      {message.content.room && <RoomTo to={message.content.room.to} />}
      {text && (
        <div className="max-w-[80%] rounded-2xl rounded-br-md bg-gradient-to-br from-brand-violet/[0.2] to-brand-violet/[0.1] px-4 py-2.5 text-foreground ring-1 ring-inset ring-brand-violet/25 [overflow-wrap:anywhere]">
          <Markdown text={text} breaks className="text-[14.5px] leading-[1.65] text-foreground" />
        </div>
      )}
      {message.content.room?.refused && message.content.room.refused.length > 0 && <RoomRefused refused={message.content.room.refused} />}
      <div className="flex items-center gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <span className="text-[11px] text-muted-foreground tabular-nums">{clock(message.createdAt)}</span>
        {text && <CopyButton text={text} />}
        {!origin && (
          <IconButton label={t.chat.rewindHere} onClick={() => onRewind(message)} disabled={!canRewind}>
            <Undo2 className="size-3.5" />
          </IconButton>
        )}
      </div>
    </li>
  );
});

type Source = { url: string; title: string };

function sourcesOf(blocks: ChatMessage["content"]["blocks"], text: string): { cite: Map<string, string>; list: Source[] } {
  const known = new Map<string, Source>();
  const opened = new Set<string>();
  for (const b of blocks ?? []) {
    if (b.type !== "tool") continue;
    for (const hit of webHits(b)) if (!known.has(sourceKey(hit.url))) known.set(sourceKey(hit.url), { url: hit.url, title: hit.title });
    const page = fetched(b);
    if (page) {
      const key = sourceKey(page.url);
      known.set(key, { url: page.url, title: page.title ?? known.get(key)?.title ?? "" });
      opened.add(key);
    }
  }
  const linked = new Set<string>();
  for (const match of text.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)) linked.add(sourceKey(match[1]));
  const cite = new Map<string, string>();
  const list: Source[] = [];
  for (const [key, source] of known) {
    if (linked.has(key)) cite.set(key, source.title);
    if (linked.has(key) || opened.has(key)) list.push(source);
  }
  return { cite, list };
}

function Sources({ list }: { list: Source[] }) {
  const L = t.chat.sources;
  const [open, setOpen] = useState(false);
  const link = useOpenLink();
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex cursor-pointer items-center gap-1.5 rounded-full bg-background/50 px-2.5 py-1 text-[11.5px] font-medium text-muted-foreground ring-1 ring-inset ring-border/60 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Globe className="size-3.5" /> {L.title(list.length)}
        <span className="flex -space-x-1">
          {list.slice(0, 3).map((s) => (
            <span key={s.url} className="grid size-4 place-items-center rounded-full bg-brand-cyan/15 text-[8.5px] font-semibold text-brand-cyan uppercase ring-1 ring-background">
              {domainOf(s.url).slice(0, 1)}
            </span>
          ))}
        </span>
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ul className="mt-2 max-w-xl space-y-1 rounded-xl bg-background/30 p-1.5 ring-1 ring-inset ring-border/60">
          {list.map((s) => (
            <li key={s.url}>
              <button type="button" onClick={() => link.open(s.url)} title={s.url} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring">
                <span className="grid size-6 shrink-0 place-items-center rounded-md bg-brand-cyan/10 text-[10.5px] font-semibold text-brand-cyan uppercase ring-1 ring-inset ring-brand-cyan/25">{domainOf(s.url).slice(0, 1)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium text-foreground/90">{s.title || domainOf(s.url)}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{domainOf(s.url)}</span>
                  <LinkFailed show={link.failed === s.url} className="block" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Retrying({ retry }: { retry: { attempt: number; of: number; seconds: number } }) {
  return (
    <div className="flex items-center gap-2 py-1 text-[12.5px] text-warning" role="status">
      <RotateCcw className="size-3.5 shrink-0 animate-spin [animation-direction:reverse] [animation-duration:2s]" aria-hidden="true" />
      {t.chat.page.retrying(retry.seconds, retry.attempt, retry.of)}
    </div>
  );
}

function Thinking() {
  return (
    <div className="flex items-center gap-2 py-1 text-[12.5px] text-muted-foreground" role="status">
      <span className="flex gap-1" aria-hidden="true">
        {[0, 1, 2].map((d) => (
          <span key={d} className="size-1.5 animate-bounce rounded-full bg-brand-cyan/80" style={{ animationDelay: `${d * 140}ms` }} />
        ))}
      </span>
      {t.chat.page.recalling}
    </div>
  );
}

export function NoticeMessage({ message }: { message: ChatMessage }) {
  const text = messageText(message);
  return (
    <li role="status" className="flex justify-center">
      <span className="flex max-w-[92%] items-start gap-2 rounded-2xl bg-warning/[0.08] px-3.5 py-2 text-[12.5px] leading-5 text-foreground/85 ring-1 ring-inset ring-warning/25">
        <CircleSlash className="mt-0.5 size-3.5 shrink-0 text-warning" />
        <span>{text}</span>
      </span>
    </li>
  );
}

export const AssistantMessage = memo(function AssistantMessage({
  message,
  isLast,
  canRegenerate,
  fixed = false,
  playFiles = false,
  author,
  mine = false,
  speech,
  canSpeak,
  profileId,
  name,
  initial,
  specterName,
  photos,
  labelFor,
  activeArtifact,
  helpers,
  onOpenHelper,
  onRetry,
  onSpeak,
  onOpenSettings,
  onOpenArtifact,
  footer,
}: {
  footer?: ReactNode;
  message: ChatMessage;
  isLast: boolean;
  canRegenerate: boolean;
  fixed?: boolean;
  playFiles?: boolean;
  author?: { name: string; photo: string | null; seed: string };
  mine?: boolean;
  speech: SpeechPhase | null;
  canSpeak: boolean;
  profileId: string;
  name: string;
  initial: string;
  specterName: string | null;
  photos: Map<string, Photo>;
  labelFor: (name: string) => ToolLabel | null;
  activeArtifact: string | null;
  helpers: HelperView[];
  onOpenHelper: (target: { runId: string; index: number }) => void;
  onRetry: (message: ChatMessage) => void;
  onSpeak: (message: ChatMessage) => void;
  onOpenSettings: (tab?: SettingsTab) => void;
  onOpenArtifact: (id: string) => void;
}) {
  const P = t.chat.page;
  const segments = useMemo(() => segment(message.content.blocks ?? []), [message.content.blocks]);
  const written = useMemo(() => {
    const per: MessageArtifact[][] = segments.map((seg) => (seg.kind === "tools" ? artifactsIn(seg.blocks) : []));
    const seen = new Set<string>();
    for (let i = per.length - 1; i >= 0; i--) {
      per[i] = per[i].filter((a) => {
        if (seen.has(a.key)) return false;
        seen.add(a.key);
        return true;
      });
    }
    return per;
  }, [segments]);
  const text = useMemo(() => messageText(message), [message]);
  const sources = useMemo(() => sourcesOf(message.content.blocks, text), [message.content.blocks, text]);
  const streaming = message.status === "streaming";
  const speaking = speech !== null;
  const action = message.status === "error" ? (message.content.issue ?? null) : null;
  const silent = message.content.silent === true;
  const proactive = message.content.origin?.kind === "proactive";

  return (
    <li id={messageAnchor(message.id)} className={cn("group outline-none", mine && "flex flex-col items-end")}>
      <div className={cn("mb-2 flex items-center gap-2", mine && "flex-row-reverse")}>
        {author ? <Avatar seed={author.seed} name={author.name} src={photoSrc(author.photo)} className="size-6 rounded-full text-[10.5px]" /> : <ProfileAvatar seed={profileId} initial={initial} className="size-6" />}
        <span className="min-w-0 truncate text-[13px] font-semibold text-foreground/90">{author?.name ?? name}</span>
        <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{clock(message.createdAt)}</span>
        {message.status === "stopped" && <span className="shrink-0 rounded-md bg-accent px-1.5 py-px text-[10.5px] text-muted-foreground">{P.stopped}</span>}
        {proactive && (
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-brand-pink/10 px-2 py-px text-[10.5px] font-medium text-brand-pink ring-1 ring-inset ring-brand-pink/25">
            <Send className="size-3" /> {t.chat.originProactive}
          </span>
        )}
      </div>
      <div className={mine ? "flex w-full flex-col items-end gap-3" : "space-y-3 pl-8"} aria-busy={streaming || undefined}>
        {message.content.delivers && <DeliveryChip />}
        {silent && (
          <p className="flex items-center gap-2 text-[13px] text-muted-foreground italic">
            <MessageSquareOff className="size-4 shrink-0" /> {t.chat.silent(name)}
          </p>
        )}
        {!silent && segments.map((seg, i) =>
          seg.kind === "tools" ? (
            <div key={`t${i}`} className={cn("space-y-2", mine && "w-full max-w-[85%]")}>
              {traced(seg.blocks).length > 0 && <ResearchTrace blocks={traced(seg.blocks)} photos={photos} live={streaming && i === segments.length - 1} labelFor={labelFor} />}
              {seg.blocks.map((b) =>
                b.type === "tool" && b.name === "agent_run" ? (
                  <AgentRunCard key={b.id} block={b} helpers={helpers} onOpen={onOpenHelper} />
                ) : b.type === "tool" && b.name === "ask_user" && b.status !== "running" ? (
                  <AskedCard key={b.id} block={b} />
                ) : b.type === "tool" && b.name === "draw" && b.status !== "error" ? (
                  <DrawingCard key={b.id} block={b} />
                ) : b.type === "tool" && b.name === "compose" && b.status !== "error" ? (
                  <SongCard key={b.id} block={b} />
                ) : b.type === "tool" && b.name === "engram_search" && b.status !== "error" ? (
                  <SearchFrame key={b.id} block={b} />
                ) : b.type === "tool" && b.name === "engram_inspect" && b.status !== "error" ? (
                  <InspectFrame key={b.id} block={b} />
                ) : b.type === "tool" && b.name === "engram_contact" && b.status !== "error" ? (
                  <ContactFrame key={b.id} block={b} sessionId={message.sessionId} />
                ) : b.type === "tool" && (b.name === "engram_room_open" || b.name === "engram_room_ask") && b.status !== "error" ? (
                  <RoomFrame key={b.id} block={b} sessionId={message.sessionId} />
                ) : b.type === "tool" && b.name === "engram_offer_make" && b.status === "done" && offerIdOf(b) ? (
                  <OfferSlot key={b.id} id={offerIdOf(b) as string} />
                ) : b.type === "tool" && b.name === "engram_offer_deliver" && b.status === "done" && offerIdOf(b) ? (
                  <DeliveredStamp key={b.id} offerId={offerIdOf(b) as string} earnedCredits={earnedOf(b)} />
                ) : null,
              )}
              {written[i].map((a) => (
                <ArtifactCard key={a.key} item={a} active={a.id !== null && a.id === activeArtifact} onOpen={onOpenArtifact} />
              ))}
            </div>
          ) : (
            mine ? (
              <div key={`x${i}`} className="max-w-[85%] rounded-2xl rounded-tr-md bg-gradient-to-br from-brand-violet/[0.2] to-brand-violet/[0.1] px-4 py-2.5 ring-1 ring-inset ring-brand-violet/25">
                <Markdown text={seg.text} sources={sources.cite} />
              </div>
            ) : (
              <Markdown key={`x${i}`} text={seg.text} sources={sources.cite} />
            )
          ),
        )}
        {!silent && (message.content.attachments ?? []).length > 0 && <ReceivedFiles items={message.content.attachments ?? []} at={message.createdAt} autoPlay={playFiles && isLast && Date.now() - message.createdAt < 30_000} />}
        {message.content.offer && <OfferSlot id={message.content.offer} />}
        {streaming && !silent && segments.length === 0 && !message.content.retry && <Thinking />}
        {streaming && message.content.retry && <Retrying retry={message.content.retry} />}
        {!silent && !streaming && sources.list.length > 0 && <Sources list={sources.list} />}
        {message.status === "error" && message.error && (
          <div className="space-y-2.5 rounded-xl bg-destructive/[0.06] px-3.5 py-3 text-[12.5px] text-destructive ring-1 ring-inset ring-destructive/25" role="alert">
            <p className="flex items-start gap-2 whitespace-pre-line [overflow-wrap:anywhere]">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0">{message.error}</span>
            </p>
            {(action || isLast) && (
              <div className="flex flex-wrap gap-2 pl-6">
                {action === "connection" && (
                  <Button size="sm" variant="outline" onClick={() => onOpenSettings("connection")}>
                    <Link2 /> {P.fixConnection}
                  </Button>
                )}
                {action === "model" && (
                  <Button size="sm" variant="outline" onClick={() => onOpenSettings("model")}>
                    <Settings2 /> {P.changeModel}
                  </Button>
                )}
                {isLast && (
                  <Button size="sm" variant="outline" onClick={() => onRetry(message)} disabled={!canRegenerate}>
                    <RotateCcw /> {t.common.retry}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
        {!streaming && (
          <div className={cn("flex w-full flex-wrap items-center gap-x-2 gap-y-2 transition-opacity", mine ? "justify-end" : "-ml-1", speaking || isLast || footer ? "opacity-100" : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100")}>
            <span className={cn("flex shrink-0 items-center gap-0.5", mine && "order-2")}>
            {text && <CopyButton text={text} />}
            {isLast && !fixed && message.status !== "error" && (
              <IconButton label={P.regenerate} onClick={() => onRetry(message)} disabled={!canRegenerate}>
                <RotateCcw className="size-3.5" />
              </IconButton>
            )}
            {canSpeak && text && <ListenButton speech={speech} onClick={() => onSpeak(message)} />}
            </span>
            {(message.usage || specterName) && (
              <span className={cn("flex min-w-0 items-center gap-x-1.5 text-[11px] text-muted-foreground/80 tabular-nums", mine && "order-1")}>
                {message.usage && (
                  <Tip className="shrink-0" content={P.usage(formatInteger(message.usage.inputTokens), formatInteger(message.usage.outputTokens))}>
                    <span className="shrink-0 cursor-default whitespace-nowrap">
                      {P.seconds((message.usage.durationMs / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }))}
                      <span className="mx-1.5 text-muted-foreground/40">·</span>
                      {P.tokens(formatInteger(message.usage.inputTokens + message.usage.outputTokens))}
                    </span>
                  </Tip>
                )}
                {specterName && (
                  <Tip className="min-w-0" content={t.chat.settings.specter.answeredBy(specterName)}>
                    <span className="flex min-w-0 cursor-default items-center gap-1 rounded-md bg-brand-violet/[0.1] px-1.5 py-0.5 font-medium text-[color-mix(in_oklab,var(--brand-violet),white_40%)]">
                      <Ghost className="size-3 shrink-0" />
                      <span className="truncate">{specterName}</span>
                    </span>
                  </Tip>
                )}
              </span>
            )}
            {footer && <div className={cn("order-3 flex min-w-0 basis-full", mine && "justify-end")}>{footer}</div>}
          </div>
        )}
      </div>
    </li>
  );
});
