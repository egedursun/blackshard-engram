import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { Download, ChevronDown, Check, MousePointerClick, Plus, Wallet, Ghost, ArrowDownLeft, ArrowUpRight, MessagesSquare, AudioLines, Ban, ScanFace, Volume2, VolumeOff, CircleCheck, CircleSlash, Clock3, File, FileText, Film, FolderOpen, Loader2, Package, Star, Tag, UserX, X } from "lucide-react";

import { locale, t } from "@/i18n";
import { api, fileUrl, type ChatAttachmentRef, type MediaItem, type ChatMessage, type ChatTab, type InspectedSpecter, type TalkMessage, type TalkPerson } from "@/lib/api";
import { formatCredits, formatDecimal, formatInteger } from "@/lib/format";
import { fold, initialOf } from "@/lib/people";
import { cn } from "@/lib/utils";
import { Pagination } from "@/components/ui/pagination";
import { usePaged } from "@/lib/use-paged";
import { useAction } from "@/lib/use-action";
import { ShardAvatar } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tip } from "@/components/ui/tip";
import { useFloatingContainer } from "@/components/ui/floating-layer";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { VideoDialog, VideoThumb } from "@/components/media-player";
import { RecordingPlayer } from "@/components/recording-player";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { CopyId, describeSpecter, specterTitle } from "@/components/chat/collective/shared";
import { SpecterPanel } from "@/components/chat/collective/inspect-frame";
import { ProfileAvatar } from "@/components/profile-avatar";

export function priceText(micro: number): string {
  return micro <= 0 ? t.chat.talk.free : t.collective.credits(formatCredits(micro));
}

const TABS: { value: ChatTab; icon: typeof MessagesSquare }[] = [
  { value: "own", icon: MessagesSquare },
  { value: "out", icon: ArrowUpRight },
  { value: "in", icon: ArrowDownLeft },
];

export function ChatTabs({ value, onChange, waiting = 0 }: { value: ChatTab; onChange: (tab: ChatTab) => void; waiting?: number }) {
  const T = t.chat.talk;
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const index = (TABS.findIndex((tab) => tab.value === value) + step + TABS.length) % TABS.length;
    onChange(TABS[index].value);
    e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]")[index]?.focus();
  };
  return (
    <div role="tablist" aria-label={T.tabsLabel} onKeyDown={keys} className="grid grid-cols-3 gap-0.5 rounded-lg bg-input p-0.5 ring-1 ring-inset ring-border">
      {TABS.map(({ value: tab, icon: Icon }) => {
        const on = tab === value;
        return (
          <Tip key={tab} content={T.tabHints[tab]}>
            <button
              type="button"
              role="tab"
              aria-selected={on}
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(tab)}
              className={cn(
                "flex h-7 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md text-[12.5px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                on ? "bg-background text-foreground shadow-sm ring-1 ring-inset ring-border/80" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className={cn("size-3.5", on && (tab === "out" ? "text-brand-cyan" : tab === "in" ? "text-brand-pink" : "text-brand-lavender"))} />
              {T.tabs[tab]}
              {tab === "out" && waiting > 0 && !on && <span role="img" aria-label={T.unreadOut(waiting)} className="size-1.5 rounded-full bg-brand-pink shadow-[0_0_6px_color-mix(in_oklab,var(--color-brand-pink)_70%,transparent)]" />}
            </button>
          </Tip>
        );
      })}
    </div>
  );
}

const PICK_PAGE = 5;

export function NewThread({ known, onOpen, onClose }: { known: Set<string>; onOpen: (peer: string) => Promise<void>; onClose: () => void }) {
  const T = t.chat.talk;
  const open = true;
  const setOpen = (value: boolean) => !value && onClose();
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [people, setPeople] = useState<TalkPerson[] | null>(null);
  const query = fold(id.trim());
  const matches = (people ?? []).filter((p) => !query || p.peer.includes(query) || fold(p.name ?? "").includes(query));
  const picker = usePaged(matches, PICK_PAGE, -1, query);
  useEffect(() => {
    if (!open) return;
    api.collectivePeople().then(
      (list) => setPeople(list.filter((p) => !p.blocked && (p.saved || known.has(p.peer)))),
      () => setPeople([]),
    );
  }, [open]);
  const go = async (peer: string) => {
    if (!peer) return;
    setBusy(true);
    setError(null);
    try {
      await onOpen(peer);
      setId("");
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const typed = id.trim().toLowerCase();
    void go(!/^[0-9a-f]{32}$/.test(typed) && matches.length === 1 ? matches[0].peer : typed);
  };
  return (
    <form onSubmit={submit} className="space-y-1.5 rounded-xl bg-background/40 p-2.5 ring-1 ring-inset ring-border/60">
      <div className="flex items-center justify-between">
        <label htmlFor="talk-new-id" className="text-[12px] font-medium text-foreground/85">
          {T.newTitle}
        </label>
        <button type="button" aria-label={t.common.close} onClick={() => setOpen(false)} className="grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <X className="size-3.5" />
        </button>
      </div>
      {people && people.length > 0 && matches.length === 0 && <p className="px-1.5 py-1 text-[12px] text-muted-foreground">{T.noMatch}</p>}
      {matches.length > 0 && (
        <ul aria-label={T.peopleTitle} className="space-y-0.5">
          {picker.visible.map((p) => (
            <li key={p.peer}>
              <button type="button" disabled={busy} onClick={() => void go(p.peer)} className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-left outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
                <PersonAvatar person={p} peer={p.peer} />
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/90">{p.name || p.peer}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {picker.pageCount > 1 && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted-foreground tabular-nums">{t.common.range((picker.page - 1) * PICK_PAGE + 1, Math.min(matches.length, picker.page * PICK_PAGE), matches.length)}</span>
          <Pagination page={picker.page} pageCount={picker.pageCount} onPageChange={picker.setPage} className="scale-[0.85]" />
        </div>
      )}
      {people && people.length > 0 && <p className="pt-0.5 text-[11px] text-muted-foreground">{T.orPaste}</p>}
      <div className="flex gap-1.5">
        <Input id="talk-new-id" autoFocus value={id} onChange={(e) => setId(e.target.value)} placeholder={T.idPlaceholder} aria-label={T.idLabel} spellCheck={false} autoComplete="off" className="h-8 flex-1 text-[12.5px]" />
        <Button type="submit" size="sm" disabled={busy || !id.trim()} className="h-8 shrink-0">
          {busy ? <Loader2 className="animate-spin" /> : T.open}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-[11.5px] leading-4 text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

function PersonAvatar({ person, peer, online }: { person: TalkPerson | null; peer: string; online?: boolean }) {
  const name = person?.name || peer;
  return (
    <span className="relative shrink-0">
      {person?.photo ? <img src={`data:image/jpeg;base64,${person.photo}`} alt="" className="size-8 rounded-lg object-cover ring-1 ring-inset ring-white/10" /> : <ShardAvatar seed={peer} initial={initialOf(name)} className="size-8 rounded-lg text-[11.5px]" />}
      {online !== undefined && <span aria-hidden="true" className={cn("absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-background", online ? "bg-success" : "bg-destructive")} />}
    </span>
  );
}

export function ThreadTitle({ kind, person, peer, online, sub }: { kind: "h2a" | "in"; person: TalkPerson | null; peer: string; online?: boolean; sub: string }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2.5">
      <PersonAvatar person={person} peer={peer} online={kind === "h2a" ? online : undefined} />
      <div className="min-w-0 leading-tight">
        <p className="truncate text-[14px] font-semibold text-foreground">{person?.name || peer}</p>
        <p className="truncate text-[11.5px] text-muted-foreground">{sub}</p>
      </div>
    </div>
  );
}

export function BlockButton({ name, blocked, onBlock }: { name: string; blocked: boolean; onBlock: (blocked: boolean) => Promise<void> }) {
  const T = t.chat.talk;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (next: boolean) => {
    setBusy(true);
    try {
      await onBlock(next);
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };
  return (
    <>
      <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => (blocked ? void run(false) : setAsking(true))} className={cn("h-8 shrink-0 gap-1.5 text-[12px]", blocked ? "text-muted-foreground" : "text-destructive/85 hover:text-destructive")}>
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Ban className="size-3.5" />}
        {blocked ? T.unblock : T.block}
      </Button>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{T.blockTitle(name)}</AlertDialogTitle>
            <AlertDialogDescription>{T.blockBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void run(true)}>{T.block}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function SpecterMeta({ specter }: { specter: InspectedSpecter }) {
  const free = specter.price_micro <= 0;
  return (
    <span className="flex shrink-0 items-center gap-1 text-[11.5px] text-muted-foreground tabular-nums" title={specter.prestige ? t.chat.collective.prestigeHint(formatInteger(specter.prestige.raters)) : undefined}>
      {specter.prestige ? (
        <>
          <Star className="size-3 fill-warning text-warning" />
          {formatDecimal(specter.prestige.score)}
        </>
      ) : (
        <span className="text-brand-cyan">{t.chat.collective.isNew}</span>
      )}
      <span aria-hidden="true">·</span>
      <span className={free ? "text-success" : undefined}>{priceText(specter.price_micro)}</span>
    </span>
  );
}

export function SpecterPicker({ specters, chosen, onChoose }: { specters: InspectedSpecter[] | null; chosen: string[]; onChoose: (ids: string[]) => void }) {
  const T = t.chat.talk;
  const container = useFloatingContainer();
  if (specters === null) {
    return (
      <p className="flex h-8 items-center gap-2 text-[12px] text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" /> {T.loadingSpecters}
      </p>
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
      {none ? (
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] font-medium text-brand-lavender">
          <MousePointerClick className="size-3.5 shrink-0" />
          <span className="truncate">{T.pickPrompt}</span>
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          <span className="shrink-0 text-[12px] text-muted-foreground">{T.chooseSpecters}</span>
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
          <Button type="button" size="sm" variant={none ? "default" : "outline"} className="h-8 shrink-0 gap-1.5 px-3 text-[12.5px]">
            {none ? T.pickButton(specters.length) : T.changeButton}
            <ChevronDown className="size-3.5" />
          </Button>
        </Menu.Trigger>
        <Menu.Portal container={container}>
          <Menu.Content align="end" sideOffset={6} collisionPadding={12} className="z-[150] w-[26rem] max-w-[calc(100vw-2rem)] rounded-xl bg-popover p-1.5 shadow-lg ring-1 ring-border/70 outline-none">
            <p className="px-2 pt-1 pb-1.5 text-[11.5px] leading-4 text-muted-foreground">{T.pickHint}</p>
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
                  <span className={cn("grid size-4 shrink-0 place-items-center rounded-[5px] ring-1 ring-inset transition-colors", on ? "bg-brand-violet text-white ring-brand-violet" : "ring-foreground/40")}>{on && <Check className="size-3" strokeWidth={3} />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-foreground">{specterTitle(s.kind, s.name)}</span>
                      <SpecterMeta specter={s} />
                    </span>
                    {describeSpecter(s.kind, s.description) && <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-[1.45] text-foreground/75">{describeSpecter(s.kind, s.description)}</span>}
                    <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{[s.workspace ? T.workspaceOn : T.workspaceOff, s.online ? t.chat.collective.inspect.online : t.chat.collective.inspect.offline].join(" · ")}</span>
                  </span>
                </Menu.CheckboxItem>
              );
            })}
          </Menu.Content>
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
  const label = priceChanged ? T.status.priceChanged : message.reason === "balance" ? T.status.balance : silent ? T.status.silent : T.status[message.state];
  const Icon = priceChanged ? Tag : ICON[message.state];
  const spinning = message.state === "sending" || message.state === "processing";
  const tone = message.state === "dropped" || priceChanged ? "text-warning" : message.state === "answered" && !silent ? "text-muted-foreground" : "text-muted-foreground";
  const money = message.state === "answered" && message.chargedMicro !== null && message.chargedMicro > 0 ? T.charged(t.collective.credits(formatCredits(message.chargedMicro))) : message.state === "queued" || message.state === "processing" ? T.held(t.collective.credits(formatCredits(message.heldMicro))) : null;
  return (
    <div className={cn("flex items-center justify-end gap-1.5 pr-1 text-[11px]", tone)}>
      <Icon className={cn("size-3", spinning && "animate-spin motion-reduce:animate-none")} />
      <span>{label}</span>
      {money && <span className="text-muted-foreground/80 tabular-nums">· {money}</span>}
      {message.state === "queued" && (
        <button type="button" onClick={() => onCancel(message.id)} className="ml-1 cursor-pointer rounded px-1 font-medium text-foreground/80 underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          {T.cancel}
        </button>
      )}
    </div>
  );
}

function FileCard({ item }: { item: ChatAttachmentRef }) {
  const L = t.chat.composer;
  const saving = useAction();
  const Icon = item.kind === "package" ? Package : item.kind === "file" ? File : FileText;
  const ext = item.name.includes(".") ? item.name.split(".").pop()?.toUpperCase() : null;
  const meta = [ext, item.kind === "document" && item.chars ? L.chars(item.chars) : item.kind === "package" ? L.package : null].filter(Boolean).join(" · ");
  return (
    <div className="flex w-full max-w-md items-center gap-3 rounded-xl bg-background/40 px-3 py-2.5 ring-1 ring-inset ring-border/70">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-violet/10 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium text-foreground/90" title={item.name}>
          {item.name}
        </span>
        {meta && <span className="mt-0.5 block truncate text-[11.5px] text-muted-foreground">{meta}</span>}
      </span>
      <Tip content={t.archive.detail.saveCopy}>
        <button type="button" disabled={saving.busy} onClick={() => void saving.run(() => api.archiveSaveCopy(item.id))} aria-label={t.archive.detail.saveCopy} className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
          {saving.busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
        </button>
      </Tip>
      <Tip content={t.chat.talk.reveal}>
        <button type="button" onClick={() => void api.archiveReveal(item.id).catch(() => undefined)} aria-label={t.chat.talk.reveal} className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <FolderOpen className="size-4" />
        </button>
      </Tip>
    </div>
  );
}

function asVideo(a: ChatAttachmentRef): MediaItem {
  return { id: a.id, kind: "video", ownerKind: "standalone", ownerKey: "", path: a.path, originalName: a.name, mime: "video/mp4", byteSize: 0, caption: null, position: 0, takenOn: null, createdAt: 0, updatedAt: 0 };
}

function FileName({ item, icon: Icon }: { item: ChatAttachmentRef; icon: typeof AudioLines }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 px-0.5 text-[11.5px] text-muted-foreground">
      <Icon className="size-3.5 shrink-0 text-brand-lavender" />
      <span className="min-w-0 truncate">{item.name}</span>
      <button type="button" onClick={() => void api.archiveReveal(item.id).catch(() => undefined)} aria-label={t.chat.talk.reveal} title={t.chat.talk.reveal} className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-md outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        <FolderOpen className="size-3" />
      </button>
    </span>
  );
}

function ReceivedAudio({ item, autoPlay }: { item: ChatAttachmentRef; autoPlay: boolean }) {
  const adapter = useMemo(() => ({ recordingFile: async () => item.path || null, peaks: (bins: number) => api.collectiveFilePeaks(item.id, bins) }), [item.id, item.path]);
  return (
    <div className="w-full max-w-lg space-y-1">
      <FileName item={item} icon={AudioLines} />
      <RecordingPlayer adapter={adapter} version={0} autoPlay={autoPlay} />
    </div>
  );
}

export function ReceivedFiles({ items, autoPlay = false }: { items: ChatAttachmentRef[]; autoPlay?: boolean }) {
  const [video, setVideo] = useState<MediaItem | null>(null);
  const reveal = (id: string) => void api.archiveReveal(id).catch(() => undefined);
  const firstAudio = items.find((a) => a.kind === "audio");
  return (
    <div className="flex flex-col gap-2">
      {items.map((a) =>
        a.kind === "image" ? (
          <button key={a.id} type="button" onClick={() => reveal(a.id)} title={t.chat.talk.reveal} className="block w-fit cursor-pointer overflow-hidden rounded-xl ring-1 ring-inset ring-border/70 outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <img src={fileUrl(a.path)} alt={a.name} loading="lazy" className="max-h-80 max-w-full object-contain" />
          </button>
        ) : a.kind === "audio" ? (
          <ReceivedAudio key={a.id} item={a} autoPlay={autoPlay && a === firstAudio} />
        ) : a.kind === "video" ? (
          <div key={a.id} className="w-fit space-y-1">
            <FileName item={a} icon={Film} />
            <VideoThumb item={asVideo(a)} onOpen={() => setVideo(asVideo(a))} label={a.name} className="aspect-video w-72" />
          </div>
        ) : (
          <FileCard key={a.id} item={a} />
        ),
      )}
      <VideoDialog item={video} onClose={() => setVideo(null)} />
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

export function PeerMessage({ message, peer, name, person, specters }: { message: ChatMessage; peer: string; name: string; person?: TalkPerson; specters: string[] }) {
  const shown = person?.name || name || peer.slice(0, 12);
  const text = typeof message.content.text === "string" ? message.content.text.trim() : "";
  const files = message.content.attachments ?? [];
  return (
    <li className="group flex gap-3">
      {person?.photo ? <img src={`data:image/jpeg;base64,${person.photo}`} alt="" className="mt-0.5 size-7 shrink-0 rounded-full object-cover ring-1 ring-inset ring-white/10" /> : <ShardAvatar seed={peer} initial={initialOf(shown)} className="mt-0.5 size-7 rounded-full text-[11px]" />}
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[13px] font-semibold text-foreground/90">{shown}</span>
          {specters.map((s) => (
            <span key={s} className="flex shrink-0 items-center gap-1 rounded-md bg-brand-violet/10 px-1.5 py-px text-[10.5px] font-medium text-brand-lavender ring-1 ring-inset ring-brand-violet/20">
              <Ghost className="size-3" />
              {s}
            </span>
          ))}
          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{new Date(message.createdAt).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}</span>
        </div>
        {files.length > 0 && <ReceivedFiles items={files} />}
        {text && text !== "…" && <div className="w-fit max-w-[85%] rounded-2xl rounded-tl-md bg-card/70 px-4 py-2.5 text-[14.5px] leading-[1.65] whitespace-pre-wrap text-foreground ring-1 ring-inset ring-border/70 [overflow-wrap:anywhere]">{text}</div>}
      </div>
    </li>
  );
}

export function ReadOnlyNote() {
  return <p className="rounded-xl bg-muted/30 px-4 py-3 text-center text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/50">{t.chat.talk.readOnly}</p>;
}

export function ThreadEmpty({ kind, person, peer, specters, me, chosen = [], onChoose }: { kind: "h2a" | "in"; person: TalkPerson | null; peer: string; specters: InspectedSpecter[] | null; me: { name: string; seed: string }; chosen?: string[]; onChoose?: (ids: string[]) => void }) {
  const T = t.chat.talk.empty;
  const name = person?.name || peer;
  const unreachable = kind === "h2a" && specters !== null && specters.length === 0;
  const online = (specters ?? []).some((s) => s.online);
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 py-6">
      <div className="flex items-center gap-3.5">
        <span className="relative shrink-0">
          {person?.photo ? <img src={`data:image/jpeg;base64,${person.photo}`} alt="" className="size-14 rounded-2xl object-cover ring-1 ring-inset ring-white/10" /> : <ShardAvatar seed={peer} initial={initialOf(name)} className="size-14 rounded-2xl text-[19px]" />}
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
            <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label={t.common.loading} />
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
                    specter={{ ...s, price_per_reply_credits: s.price_micro / 1_000_000, prestige: s.prestige ?? "new" }}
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
