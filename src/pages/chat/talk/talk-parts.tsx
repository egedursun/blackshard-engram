import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Check, MousePointerClick, Plus, Wallet, Ghost, Inbox, Send, MessagesSquare, AudioLines, Ban, ScanFace, Volume2, VolumeOff, CircleCheck, CircleSlash, Clock3, Loader2, Star, Tag, UserX, X } from "lucide-react";
import { displayName } from "@/lib/human-text";

import { t } from "@/i18n";
import { api, type ChatAttachmentRef, type ChatMessage, type ChatTab, type InspectedSpecter, type TalkMessage, type TalkPerson } from "@/lib/api";
import { formatCredits, formatInteger, formatTime } from "@/lib/format";
import { initialOf } from "@/lib/people";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tip";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { InlineError } from "@/components/ui/inline-error";
import { useAction } from "@/lib/use-action";
import { reasonOf } from "@/lib/load-reason";
import { useFloatingContainer } from "@/components/ui/floating-layer";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { RecordingPlayer } from "@/components/recording-player";
import { AttachmentCard, ChatAudio, ChatImage, ChatVideo } from "@/components/chat/chat-media";
import { CopyId, describeSpecter, specterTitle } from "@/components/chat/collective/shared";
import { PersonPicker } from "@/components/chat/collective/person-picker";
import { formatScore } from "@/components/chat/collective/rating";
import { SpecterPanel } from "@/components/chat/collective/inspect-frame";
import { ProfileAvatar } from "@/components/profile-avatar";
import { Markdown } from "@/components/chat/markdown";
import { CopyButton } from "@/pages/chat/controls";
import { MICRO_PER_CREDIT } from "@/lib/rules.generated";
import { Bar, Delayed, ListSkeleton } from "@/components/ui/skeleton";
import { Segmented } from "@/components/ui/segmented";
import { Avatar, photoSrc } from "@/components/ui/avatar";
import { MenuContent, MenuHeader } from "@/components/ui/menu-content";

export function priceText(micro: number): string {
  return micro <= 0 ? t.chat.talk.free : t.collective.credits(formatCredits(micro));
}

const TABS: { value: ChatTab; icon: typeof MessagesSquare }[] = [
  { value: "own", icon: MessagesSquare },
  { value: "out", icon: Send },
  { value: "in", icon: Inbox },
];

export function ChatTabs({ value, onChange, waiting = 0 }: { value: ChatTab; onChange: (tab: ChatTab) => void; waiting?: number }) {
  const T = t.chat.talk;
  return (
    <Segmented<ChatTab>
      fill
      label={T.tabsLabel}
      value={value}
      onChange={onChange}
      options={TABS.map(({ value: tab, icon }) => ({
        value: tab,
        label: T.tabs[tab],
        icon,
        iconClassName: tab === "out" ? "text-brand-cyan" : tab === "in" ? "text-brand-pink" : "text-brand-lavender",
        hint: T.tabHints[tab],
        dot: tab === "out" && waiting > 0 ? T.unreadOut(waiting) : undefined,
      }))}
    />
  );
}


export function NewThread({ known, onOpen, onClose }: { known: Set<string>; onOpen: (peer: string) => Promise<void>; onClose: () => void }) {
  const T = t.chat.talk;
  return (
    <div className="relative rounded-xl bg-background/40 p-2.5 ring-1 ring-inset ring-border/60">
      <button type="button" aria-label={t.common.close} onClick={onClose} className="absolute top-2 right-2 grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        <X className="size-3.5" />
      </button>
      <PersonPicker
        inputId="talk-new-id"
        label={T.newTitle}
        action={T.open}
        autoFocus
        include={(p) => p.saved || known.has(p.peer)}
        onPick={async (peer) => {
          await onOpen(peer);
          onClose();
        }}
      />
    </div>
  );
}

export function PersonAvatar({ person, peer, online }: { person: TalkPerson | null; peer: string; online?: boolean }) {
  const name = displayName(person?.name);
  return (
    <span className="relative shrink-0">
      <Avatar seed={peer} name={name} src={photoSrc(person?.photo)} className="size-8 rounded-lg text-[11.5px]" />
      {online !== undefined && <span aria-hidden="true" className={cn("absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-background", online ? "bg-success" : "bg-destructive")} />}
    </span>
  );
}

export function ThreadTitle({ kind, person, peer, online, sub, badge, avatar, title }: { kind: "h2a" | "in"; person: TalkPerson | null; peer: string; online?: boolean; sub: ReactNode; badge?: ReactNode; avatar?: ReactNode; title?: string }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2.5">
      {avatar ?? <PersonAvatar person={person} peer={peer} online={kind === "h2a" ? online : undefined} />}
      <div className="min-w-0 leading-tight">
        <p className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[14px] font-semibold text-foreground">{title ?? displayName(person?.name)}</span>
          {badge && <span className="shrink-0 text-[11.5px] font-normal text-muted-foreground">{badge}</span>}
        </p>
        <div className="truncate text-[11.5px] text-muted-foreground">{sub}</div>
      </div>
    </div>
  );
}

export function BlockButton({ name, blocked, onBlock, className }: { name: string; blocked: boolean; onBlock: (blocked: boolean) => Promise<void>; className?: string }) {
  const T = t.chat.talk;
  const [asking, setAsking] = useState(false);
  const lifting = useAction();
  const unblock = () => void lifting.run(() => onBlock(false).catch((err) => Promise.reject(new Error(reasonOf(err, t.collective.loadFailed.unblock)))));
  return (
    <>
      <Button type="button" variant="ghost" size="sm" data-block disabled={lifting.busy} onClick={() => (blocked ? unblock() : setAsking(true))} aria-label={blocked ? T.unblock : T.block} className={cn("h-8 shrink-0 gap-1.5 text-[12px] max-md:w-8 max-md:px-0", blocked ? "text-muted-foreground" : "text-destructive/85 hover:text-destructive", className)}>
        {lifting.busy ? <Loader2 className="size-3.5 animate-spin" /> : <Ban className="size-4 md:size-3.5" />}
        <span className="max-md:sr-only">{blocked ? T.unblock : T.block}</span>
      </Button>
      <InlineError message={lifting.error} onRetry={unblock} className="order-last basis-full justify-end" />
      <ConfirmAction open={asking} copy={{ title: T.blockTitle(name), body: T.blockBody, action: T.block, cancel: t.common.cancel, content: { "data-block-dialog": true }, confirm: { "data-block-confirm": true } }} run={() => onBlock(true).catch((err) => Promise.reject(new Error(reasonOf(err, t.collective.loadFailed.block))))} onClose={() => setAsking(false)} />
    </>
  );
}

export function SpecterMeta({ specter }: { specter: InspectedSpecter }) {
  const free = specter.price_micro <= 0;
  return (
    <span className="flex shrink-0 items-center gap-1 text-[11.5px] text-muted-foreground tabular-nums" title={specter.prestige ? t.chat.collective.prestigeHint(formatInteger(specter.prestige.raters)) : undefined}>
      {specter.prestige ? (
        <>
          <Star className="size-3 fill-warning text-warning" />
          {formatScore(specter.prestige.score)}
        </>
      ) : (
        <span className="text-brand-cyan">{t.chat.collective.isNew}</span>
      )}
      <span aria-hidden="true">·</span>
      <span className={free ? "text-success" : undefined}>{priceText(specter.price_micro)}</span>
    </span>
  );
}

export function SpecterPicker({ specters, chosen, onChoose, compact = false }: { specters: InspectedSpecter[] | null; chosen: string[]; onChoose: (ids: string[]) => void; compact?: boolean }) {
  const T = t.chat.talk;
  const container = useFloatingContainer();
  if (specters === null) {
    return (
      <Delayed>
        <span className="flex h-8 items-center gap-2">
          <Bar className="h-6 w-24 rounded-full" />
          <Bar className="h-6 w-20 rounded-full" />
        </span>
      </Delayed>
    );
  }
  if (specters.length === 0) {
    return (
      <p className="flex h-8 items-center gap-2 text-[12px] text-muted-foreground">
        <UserX className="size-3.5" /> {T.noSpecter}
      </p>
    );
  }
  const none = chosen.length === 0;
  const picked = specters.filter((s) => chosen.includes(s.id));
  const toggle = (id: string) => onChoose(chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id]);
  return (
    <div className="flex min-w-0 items-center gap-2">
      {compact ? null : none ? (
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] font-medium text-brand-lavender max-md:hidden">
          <MousePointerClick className="size-3.5 shrink-0" />
          <span className="truncate">{T.pickPrompt}</span>
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          <span className="shrink-0 text-[12px] text-muted-foreground max-md:sr-only">{T.chooseSpecters}</span>
          {picked.slice(0, 2).map((s) => (
            <span key={s.id} className="flex min-w-0 items-center gap-1.5 rounded-lg bg-brand-violet/12 px-2 py-0.5 ring-1 ring-inset ring-brand-violet/40">
              <span className="truncate text-[12px] font-medium text-foreground">{specterTitle(s.kind, s.name)}</span>
              <SpecterMeta specter={s} />
            </span>
          ))}
          {picked.length > 2 && <span className="shrink-0 text-[12px] text-muted-foreground tabular-nums">+{picked.length - 2}</span>}
        </span>
      )}
      <Menu.Root modal={false}>
        <Menu.Trigger asChild>
          <Button type="button" size="sm" variant={none ? "default" : "outline"} className={cn("h-8 shrink-0 gap-1.5 px-3 text-[12.5px] max-md:h-11", none && !compact && "max-md:flex-1 max-md:text-[13.5px]", compact && "px-2.5")}>
            {none ? T.pickButton(specters.length) : T.changeButton}
            <ChevronDown className="size-3.5" />
          </Button>
        </Menu.Trigger>
        <Menu.Portal container={container}>
          <MenuContent align="end" sideOffset={6} className="w-[26rem] max-w-[calc(100vw-2rem)] p-1.5">
            <MenuHeader className="-top-1.5 -mx-1.5 -mt-1.5 px-3.5 pt-2.5 pb-1.5 text-[11.5px] leading-4 text-muted-foreground">{T.pickHint}</MenuHeader>
            {specters.map((s) => {
              const on = chosen.includes(s.id);
              return (
                <Menu.CheckboxItem
                  key={s.id}
                  checked={on}
                  onSelect={(e) => {
                    e.preventDefault();
                    toggle(s.id);
                  }}
                  className={cn("flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 outline-none select-none data-[highlighted]:bg-accent/70", on && "bg-brand-violet/[0.08]")}
                >
                  <span className={cn("grid size-4 shrink-0 place-items-center rounded-[5px] ring-1 ring-inset transition-colors", on ? "bg-primary-from text-primary-foreground ring-primary-from" : "ring-foreground/40")}>{on && <Check className="size-3" strokeWidth={3} />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-foreground">{specterTitle(s.kind, s.name)}</span>
                      <SpecterMeta specter={s} />
                    </span>
                    {describeSpecter(s.kind, s.description) && <span className="mt-0.5 line-clamp-2 text-[11.5px] leading-[1.45] text-foreground/75">{describeSpecter(s.kind, s.description)}</span>}
                    <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{[s.workspace ? T.workspaceOn : T.workspaceOff, s.online ? t.chat.collective.inspect.online : t.chat.collective.inspect.offline].join(" · ")}</span>
                  </span>
                </Menu.CheckboxItem>
              );
            })}
          </MenuContent>
        </Menu.Portal>
      </Menu.Root>
    </div>
  );
}

const ICON = { sending: Loader2, queued: Clock3, processing: Loader2, answered: CircleCheck, dropped: CircleSlash, cancelled: CircleSlash } as const;

export function DeliveryNote({ message, onCancel }: { message: TalkMessage; onCancel: (id: string) => void }) {
  const T = t.chat.talk;
  const priceChanged = message.reason === "price_changed";
  const silent = message.state === "answered" && message.reason === "silent";
  const balance = message.reason === "balance";
  const away = message.reason === "away" && (message.state === "queued" || message.state === "processing");
  const label = priceChanged ? T.status.priceChanged : balance ? T.status.balance : silent ? T.status.silent : away ? T.status.away : T.status[message.state];
  const hint = priceChanged ? T.statusHint.priceChanged : balance ? T.statusHint.balance : silent ? T.statusHint.silent : away ? T.statusHint.away : T.statusHint[message.state];
  const Icon = priceChanged ? Tag : away ? Clock3 : ICON[message.state];
  const spinning = !away && (message.state === "sending" || message.state === "processing");
  const tone = message.state === "dropped" || priceChanged || balance || away ? "text-warning" : "text-muted-foreground";
  const money = message.state === "answered" && message.chargedMicro !== null && message.chargedMicro > 0 ? T.charged(t.collective.credits(formatCredits(message.chargedMicro))) : message.state === "queued" || message.state === "processing" ? T.held(t.collective.credits(formatCredits(message.heldMicro))) : null;
  return (
    <div className={cn("flex items-center justify-end gap-1.5 pr-1 text-[11px]", tone)}>
      <Icon className={cn("size-3", spinning && "animate-spin motion-reduce:animate-none")} />
      <Tip content={hint}>
        <span tabIndex={0} className="cursor-default rounded outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {label}
          <span className="sr-only"> · {hint}</span>
        </span>
      </Tip>
      {money && <span className="text-muted-foreground/80 tabular-nums">· {money}</span>}
      {message.state === "queued" && (
        <button type="button" onClick={() => onCancel(message.id)} className="ml-1 cursor-pointer rounded px-1 font-medium text-foreground/80 underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          {T.cancel}
        </button>
      )}
    </div>
  );
}

function ReceivedAudio({ item, autoPlay }: { item: ChatAttachmentRef; autoPlay: boolean }) {
  const adapter = useMemo(() => ({ recordingFile: async () => item.path || null, peaks: (bins: number) => api.collectiveFilePeaks(item.id, bins) }), [item.id, item.path]);
  return <ChatAudio item={item} player={<RecordingPlayer adapter={adapter} version={0} autoPlay={autoPlay} />} />;
}

export function ReceivedFiles({ items, at, autoPlay = false }: { items: ChatAttachmentRef[]; at: number; autoPlay?: boolean }) {
  const firstAudio = items.find((a) => a.kind === "audio");
  return (
    <div className="flex flex-col gap-2">
      {items.map((a) =>
        a.kind === "image" ? (
          <ChatImage key={a.id} item={a} at={at} imageClassName="max-h-80 min-h-24 min-w-24 max-w-[28rem] object-contain max-md:max-w-[16rem]" />
        ) : a.kind === "audio" ? (
          <ReceivedAudio key={a.id} item={a} autoPlay={autoPlay && a === firstAudio} />
        ) : a.kind === "video" ? (
          <ChatVideo key={a.id} item={a} />
        ) : (
          <AttachmentCard key={a.id} item={a} />
        ),
      )}
    </div>
  );
}

function Switch({ on, label, hint, icon: Icon, onToggle }: { on: boolean; label: string; hint: string; icon: typeof AudioLines; onToggle: () => void }) {
  return (
    <Tip content={<><span className="block font-medium">{label}</span><span className="mt-0.5 block max-w-64 text-muted-foreground">{hint}</span></>}>
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={on}
        aria-label={label}
        className={cn(
          "grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
          on ? "bg-brand-violet/[0.14] text-brand-lavender ring-brand-violet/40 hover:bg-brand-violet/[0.22]" : "text-muted-foreground ring-border/80 hover:bg-accent/60 hover:text-foreground",
        )}
      >
        <Icon className="size-4" />
      </button>
    </Tip>
  );
}

export function ClipSwitches({ name, voice, face, onChange }: { name: string; voice: boolean; face: boolean; onChange: (patch: { autoSpeak?: boolean; talkingFace?: boolean }) => void }) {
  const C = t.chat.talk.clips;
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <Switch on={voice} label={C.voice} hint={C.voiceHint(voice, name)} icon={voice ? Volume2 : VolumeOff} onToggle={() => onChange({ autoSpeak: !voice })} />
      <Switch on={face} label={C.face} hint={C.faceHint(face, name)} icon={ScanFace} onToggle={() => onChange({ talkingFace: !face })} />
    </div>
  );
}

export function PeerBubble({ text, compact = false }: { text: string; compact?: boolean }) {
  return (
    <div className={cn("w-fit max-w-[85%] rounded-2xl rounded-tl-md bg-card/70 text-foreground ring-1 ring-inset ring-border/70 [overflow-wrap:anywhere]", compact ? "px-3.5 py-2" : "px-4 py-2.5")}>
      <Markdown text={text} breaks className={compact ? "text-[13.5px] leading-[1.6]" : undefined} />
    </div>
  );
}

export function PeerMessage({ message, peer, name, person, specters, badge, children }: { message: ChatMessage; peer: string; name: string; person?: TalkPerson; specters: string[]; badge?: ReactNode; children?: ReactNode }) {
  const shown = displayName(person?.name, name);
  const text = typeof message.content.text === "string" ? message.content.text.trim() : "";
  const files = message.content.attachments ?? [];
  return (
    <li id={`chat-message-${message.id}`} className="group flex gap-3 outline-none">
      <Avatar seed={peer} name={shown} src={photoSrc(person?.photo)} className="mt-0.5 size-7 rounded-full text-[11px]" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[13px] font-semibold text-foreground/90">{shown}</span>
          {specters.map((s) => (
            <span key={s} className="flex shrink-0 items-center gap-1 rounded-md bg-brand-violet/10 px-1.5 py-px text-[10.5px] font-medium text-brand-lavender ring-1 ring-inset ring-brand-violet/20">
              <Ghost className="size-3" />
              {s}
            </span>
          ))}
          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{formatTime(message.createdAt)}</span>
        </div>
        {badge}
        {files.length > 0 && <ReceivedFiles items={files} at={message.createdAt} />}
        {text && text !== "…" && <PeerBubble text={text} />}
        {text && text !== "…" && (
          <div className="-ml-1 flex items-center gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
            <CopyButton text={text} />
          </div>
        )}
        {children}
      </div>
    </li>
  );
}

export function ReadOnlyNote() {
  return <p className="rounded-xl bg-muted/30 px-4 py-3 text-center text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/50">{t.chat.talk.readOnly}</p>;
}

export function ThreadEmpty({ kind, person, peer, specters, me, chosen = [], onChoose }: { kind: "h2a" | "in"; person: TalkPerson | null; peer: string; specters: InspectedSpecter[] | null; me: { name: string; seed: string }; chosen?: string[]; onChoose?: (ids: string[]) => void }) {
  const T = t.chat.talk.empty;
  const name = displayName(person?.name);
  const unreachable = kind === "h2a" && specters !== null && specters.length === 0;
  const online = (specters ?? []).some((s) => s.online);
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 py-6">
      <div className="flex items-center gap-3.5">
        <span className="relative shrink-0">
          <Avatar seed={peer} name={name} src={photoSrc(person?.photo)} className="size-14 rounded-2xl text-[19px]" />
          {kind === "h2a" && specters !== null && <span role="img" aria-label={online ? t.chat.collective.inspect.online : t.chat.collective.inspect.offline} title={online ? t.chat.collective.inspect.online : t.chat.collective.inspect.offline} className={cn("absolute -right-0.5 -bottom-0.5 size-3 rounded-full ring-2 ring-background", online ? "bg-success" : "bg-destructive")} />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[18px] font-semibold tracking-tight text-foreground">{name}</h2>
          <p className="text-[11.5px] text-muted-foreground">
            <CopyId id={peer} />
          </p>
        </div>
      </div>
      {unreachable ? (
        <p className="rounded-xl bg-background/40 px-4 py-3 text-[13px] leading-6 text-muted-foreground ring-1 ring-inset ring-border/60">{T.unreachable(name)}</p>
      ) : kind === "in" ? (
        <p className="text-[13px] leading-6 text-muted-foreground">{T.in(name)}</p>
      ) : (
        <>
          {specters === null ? (
            <Delayed>
              <ListSkeleton rows={2} lines={2} lead className="-mx-3.5" />
            </Delayed>
          ) : (
            <section className="space-y-2" aria-label={T.specters}>
              <h3 className="text-[12px] font-medium text-muted-foreground">{T.specters}</h3>
              {specters.map((s) => {
                const on = chosen.includes(s.id);
                return (
                  <SpecterPanel
                    key={s.id}
                    seed={peer}
                    selected={on}
                    specter={{ ...s, price_per_reply_credits: s.price_micro / MICRO_PER_CREDIT, prestige: s.prestige ?? "new" }}
                    action={
                      onChoose && (
                        <Button type="button" size="sm" variant={on ? "default" : "outline"} aria-pressed={on} onClick={() => onChoose(on ? chosen.filter((c) => c !== s.id) : [...chosen, s.id])} className="h-7 gap-1 px-2.5 text-[12px]">
                          {on ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
                          {on ? T.chosen : T.choose}
                        </Button>
                      )
                    }
                  />
                );
              })}
            </section>
          )}
          <dl className="grid gap-2 sm:grid-cols-2">
            <div className="flex items-center gap-2.5 rounded-xl bg-background/40 px-3 py-2.5 ring-1 ring-inset ring-border/60">
              <ProfileAvatar seed={me.seed} initial={initialOf(me.name)} className="size-7 shrink-0 rounded-full" />
              <div className="min-w-0 leading-tight">
                <dt className="text-[11px] text-muted-foreground">{T.seenAs(name)}</dt>
                <dd className="truncate text-[12.5px] font-medium text-foreground">{me.name}</dd>
              </div>
            </div>
            <div className="flex items-center gap-2.5 rounded-xl bg-background/40 px-3 py-2.5 ring-1 ring-inset ring-border/60">
              <Wallet className="size-4 shrink-0 text-brand-lavender" />
              <div className="min-w-0 leading-tight">
                <dt className="text-[11px] text-muted-foreground">{T.moneyTitle}</dt>
                <dd className="text-[12px] text-foreground/85">{T.money}</dd>
              </div>
            </div>
          </dl>
        </>
      )}
    </div>
  );
}
