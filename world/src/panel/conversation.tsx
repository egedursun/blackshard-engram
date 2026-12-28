import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Check, ChevronDown, Library, ListChecks, PanelLeftClose, PanelLeftOpen, Paperclip, Pencil, Settings2, SquarePen, Trash2, UserRound, X } from "lucide-react";

import { Alert } from "../ui/alert";
import { Button } from "../ui/button";
import { IconButton, JumpToLatest, OlderButton } from "../ui/chat/controls";
import { MediaProvider } from "../ui/chat/media";
import { filesOf } from "../ui/chat/files";
import { ArtifactAskProvider, ArtifactSourceProvider, type ArtifactSource } from "../ui/chat/artifact";
import { useArtifactAsk } from "./artifact-ask";
import { madeWhere } from "./library-api";
import { AskProvider, SelectionAsk } from "../ui/chat/selection-ask";
import { artifactUrl } from "./client";
import { Suggestions } from "../ui/chat/suggestions";
import { Input } from "../ui/input";
import { useStickToBottom } from "../ui/chat/use-stick-to-bottom";
import { ErrorValue, LoadNotice } from "../ui/load-error";
import { NavBadge } from "../ui/nav-badge";
import { RowMenu } from "../ui/row-menu";
import { KeyPersonNote, SpeakerField, SpeakerPending } from "../ui/chat/speaker-field";
import { useUi } from "../ui/i18n";
import { Delayed, ListSkeleton, ValueSkeleton } from "../ui/skeleton";
import { EngramAvatar } from "../ui/engram-avatar";
import { cn } from "../ui/utils";
import { useNarrow } from "../ui/use-narrow";
import { Composer } from "./composer";
import type { Row } from "./controller";
import type { SpeakerSource } from "../protocol";
import { useController, usePanel, useTr } from "./hooks";
import { aboutEngram, nameOf, useEngram } from "./engram";
import { MessageRow } from "./message-row";
import { Approvals } from "./approvals";
import { editing } from "./controls-api";
import { Questions } from "./questions";
import { LibraryButton, TasksButton, TasksHost } from "./made-buttons";
import { ArtifactPanelContext, useArtifactPanel, useArtifactPanelState } from "../ui/chat/artifacts/panel-state";
import { useVoice } from "./voice";
import { AutoSpeakMenuItem, AutoSpeakToggle } from "../ui/chat/auto-speak-toggle";
import { LiveWork } from "./live-work";
import { BlackShardNotice, blackshardOf, CLOSED_BY_BLACKSHARD } from "./blackshard";
import { keysOf } from "./shortcuts";
import { relative, say, type Key, type Lang } from "./strings";

const ArtifactPanelHost = lazy(() => import("../ui/chat/artifacts/artifact-panel").then((m) => ({ default: m.ArtifactPanelHost })));

function TitleEdit({ id, title }: { id: number; title: string }) {
  const c = useController();
  const tr = useTr();
  const [draft, setDraft] = useState(title);
  return (
    <form
      data-rename
      className="flex min-w-0 flex-1 items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        void c.rename(id, draft);
      }}
    >
      <Input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            c.cancelRename();
          }
        }}
        maxLength={200}
        aria-label={tr("rename")}
        className="h-8 min-w-0 flex-1 px-2.5 text-[13px] ring-brand-violet/50"
      />
      <IconButton label={tr("save")} onClick={() => void c.rename(id, draft)}>
        <Check className="size-4" />
      </IconButton>
      <IconButton label={tr("cancel")} onClick={() => c.cancelRename()}>
        <X className="size-4" />
      </IconButton>
    </form>
  );
}

function useSpeaker(): { name: string; source: SpeakerSource } | null {
  const name = usePanel((p) => (p.ui.keyPerson ? null : (p.speakerOf(p.state.selected)?.name ?? null)));
  const source = usePanel((p) => p.speakerOf(p.state.selected)?.source ?? "agent");
  return useMemo(() => (name ? { name, source } : null), [name, source]);
}

function Subline({ count }: { count: number }) {
  const c = useController();
  const tr = useTr();
  const S = useUi().speaker;
  const lang = usePanel((p) => p.ui.lang);
  const speaker = useSpeaker();
  const updated = usePanel((p) => p.state.conversations.find((x) => x.conversation_id === p.state.selected)?.updated_at ?? null);
  const loading = usePanel((p) => p.ui.loadingMessages && p.state.selected !== null);
  const failed = usePanel((p) => p.ui.messagesFailed && p.state.selected !== null);
  const messages = count === 0 ? tr("noMessages") : count === 1 ? tr("messageOne") : tr("messageCount", { n: count });
  return (
    <p className="truncate text-[11.5px] text-muted-foreground tabular-nums">
      {count === 0 && loading ? <ValueSkeleton className="w-16" /> : count === 0 && failed ? <ErrorValue /> : messages}
      {updated !== null && count > 0 && <span> · {tr("updated", { when: relative(lang, updated, c.now()) })}</span>}
      {speaker && (
        <span data-speaker data-speaker-source={speaker.source} title={speaker.source === "agent" ? S.byAgent(speaker.name) : S.byUser(speaker.name)}>
          {" · "}
          <UserRound className={cn("mb-px inline size-3", speaker.source === "agent" ? "text-muted-foreground/70" : "text-brand-lavender")} aria-hidden="true" /> {speaker.name}
        </span>
      )}
    </p>
  );
}

function Header({ docked, listOpen, onToggleList }: { docked: boolean; listOpen: boolean; onToggleList: () => void }) {
  const c = useController();
  const tr = useTr();
  const selected = usePanel((p) => p.state.selected);
  const title = usePanel((p) => p.state.conversations.find((x) => x.conversation_id === p.state.selected)?.title ?? "");
  const count = usePanel((p) => p.messageIds().length);
  const renaming = usePanel((p) => p.ui.renaming);
  const speaker = useSpeaker();
  const keyPerson = usePanel((p) => p.ui.keyPerson);
  const engramChat = usePanel((p) => p.state.conversations.find((x) => x.conversation_id === p.state.selected)?.engram === true);
  const editingSpeaker = usePanel((p) => p.ui.editingSpeaker && !p.ui.keyPerson);
  const ui = useUi();
  const S = ui.speaker;
  const unread = usePanel((p) => p.state.unread);
  const engram = useEngram();
  const engramName = usePanel(nameOf);
  const avatarName = engramName || "Engram";
  const shown = title || tr("fresh");
  const [made, setMade] = useState<"tasks" | null>(null);
  const panel = useArtifactPanel();
  const [measure, narrow] = useNarrow();
  const { voice, ready: voiceReady, autoSpeak } = useVoice(c);
  const menu = useMemo(
    () =>
      selected === null
        ? []
        : [
            { icon: Pencil, label: tr("rename"), onSelect: () => c.startRename(selected) },
            ...(keyPerson || engramChat ? [] : [{ icon: UserRound, label: speaker ? (speaker.source === "agent" ? S.byAgent(speaker.name) : S.byUser(speaker.name)) : S.button, onSelect: () => c.editSpeaker(true) }]),
            { icon: Trash2, label: tr("remove"), danger: true, onSelect: () => c.askRemove(selected) },
          ],
    [c, selected, tr, speaker, keyPerson, engramChat, S],
  );
  const narrowMenu = useMemo(() => [{ icon: ListChecks, label: tr("tasksTitle"), onSelect: () => setMade("tasks") }, { icon: Library, label: tr("libraryButton"), onSelect: () => panel?.library() }, ...menu], [menu, tr, panel]);
  return (
    <header ref={measure} data-conversation-header data-narrow={narrow || undefined} className="flex h-14 shrink-0 items-center gap-2 border-b border-border/60 px-3">
      {!docked && (
        <span className="relative">
          <IconButton label={`${listOpen ? tr("hideList") : tr("showList")}${unread > 0 ? ` · ${unread === 1 ? tr("unreadOne") : tr("unreadMany", { n: unread })}` : ""}`} onClick={onToggleList} active={listOpen} className="size-8">
            {listOpen ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
          </IconButton>
          <NavBadge count={unread} />
        </span>
      )}
      {editingSpeaker ? (
        <SpeakerField speaker={speaker?.name ?? null} name={engramName} onSave={c.setSpeaker} onDone={() => c.editSpeaker(false)} compact autoFocus className="min-w-0 flex-1" />
      ) : renaming !== null && renaming === selected ? (
        <TitleEdit key={renaming} id={renaming} title={shown} />
      ) : (
        <>
          <EngramAvatar name={avatarName} photo={engram?.photo} enlarge={ui.media.enlarge(avatarName)} className="ml-1 size-8 rounded-full text-[12px]" />
          <div className="min-w-0 flex-1 pl-1" onDoubleClick={() => selected !== null && c.startRename(selected)}>
            <h2 data-conversation-title title={shown} className="truncate text-[14px] leading-5 font-semibold tracking-[-0.005em] text-foreground">
              {shown}
            </h2>
            <Subline count={selected === null ? 0 : count} />
          </div>
          {narrow ? (
            <RowMenu label={tr("options")} items={narrowMenu} className="size-8" lead={voiceReady ? <AutoSpeakMenuItem on={autoSpeak} onToggle={() => void voice.setAutoSpeak(!autoSpeak)} /> : undefined} />
          ) : (
            <>
              {voiceReady && <AutoSpeakToggle on={autoSpeak} onToggle={() => void voice.setAutoSpeak(!autoSpeak)} />}
              <TasksButton />
              <LibraryButton />
              {selected !== null && <RowMenu label={tr("options")} items={menu} className="size-8" />}
            </>
          )}
          <TasksHost open={made === "tasks"} onClose={() => setMade(null)} />
          {!docked && (
            <IconButton label={tr("newChat")} keys={keysOf("newChat")} onClick={() => void c.select(null)} className="size-8">
              <SquarePen className="size-4" />
            </IconButton>
          )}
        </>
      )}
    </header>
  );
}

const STARTERS: Key[] = ["starter1", "starter2", "starter3", "starter4"];

function Fresh() {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const engram = useEngram();
  const name = usePanel(nameOf);
  const ui = useUi();
  const speaker = usePanel((p) => p.speakerOf(p.state.selected)?.name ?? null);
  const keyPerson = usePanel((p) => p.ui.keyPerson);
  return (
    <div data-fresh className="mx-auto flex max-w-[440px] flex-col items-center pt-[10vh] text-center">
      <span className="relative grid size-20 place-items-center">
        <span className="absolute inset-0 rounded-[22px] bg-gradient-to-br from-brand-violet/45 to-brand-cyan/35 blur-xl" />
        <EngramAvatar name={name || "Engram"} photo={engram?.photo} enlarge={ui.media.enlarge(name || "Engram")} className="relative size-20 rounded-[22px] text-[26px]" />
      </span>
      <h2 data-fresh-greeting className="mt-5 text-[20px] font-semibold tracking-tight text-foreground">
        {name ? (
          <>
            {tr("freshGreetingLead")}
            <span data-fresh-name>{name}</span>
          </>
        ) : (
          tr("freshTitle")
        )}
      </h2>
      {name && <p className="mt-1 text-[12.5px] font-medium text-brand-lavender">{aboutEngram(engram, lang)}</p>}
      <p className="mt-3 max-w-[360px] text-[13px] leading-6 text-muted-foreground text-balance">{name ? tr("freshWrite") : tr("freshHint")}</p>
      {name && <p className="mt-1 max-w-[360px] text-[12px] leading-5 text-muted-foreground/80 text-balance">{tr("freshHint")}</p>}
      {keyPerson === null ? <SpeakerPending className="mt-6" /> : keyPerson ? <KeyPersonNote name={name} className="mt-6" /> : <SpeakerField speaker={speaker} name={name} onSave={c.setSpeaker} className="mt-6" />}
      <Suggestions items={STARTERS.map((k) => tr(k))} onPick={(text) => c.startWith(text)} />
    </div>
  );
}

function dayLabel(lang: Lang, at: number, now: number, tr: (k: Key) => string): string {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (at >= start.getTime()) return tr("today");
  if (at >= start.getTime() - 86_400_000) return tr("yesterday");
  const d = new Date(at);
  const sameYear = d.getFullYear() === start.getFullYear();
  return d.toLocaleDateString(lang === "tr" ? "tr-TR" : "en-GB", sameYear ? { weekday: "long", day: "numeric", month: "long" } : { day: "numeric", month: "long", year: "numeric" });
}

function DaySeparator({ at }: { at: number }) {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  return (
    <li data-day aria-label={dayLabel(lang, at, c.now(), tr)} className="pt-7 pb-1 first:pt-0">
      <div role="separator" aria-label={dayLabel(lang, at, c.now(), tr)} className="flex items-center gap-3">
        <span className="h-px flex-1 bg-gradient-to-r from-transparent to-border" aria-hidden="true" />
        <span className="text-[11px] font-medium text-muted-foreground" aria-hidden="true">
          {dayLabel(lang, at, c.now(), tr)}
        </span>
        <span className="h-px flex-1 bg-gradient-to-l from-transparent to-border" aria-hidden="true" />
      </div>
    </li>
  );
}

function Messages() {
  const c = useController();
  const tr = useTr();
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const ask = useCallback((text: string, from?: string) => c.quote(text, from), [c]);
  const lang = usePanel((p) => p.ui.lang);
  const source = useMemo<ArtifactSource>(() => ({ latest: (id, format) => c.api.artifact(id, format), exportUrl: (id, format) => artifactUrl(id, format, true), ...editing(lang) }), [c, lang]);
  const artifactAsk = useArtifactAsk();
  const rows = usePanel((p) => p.messageRows());
  const ids = usePanel((p) => p.messageIds());
  const selected = usePanel((p) => p.state.selected);
  const older = usePanel((p) => p.state.olderOffset !== null);
  const loading = usePanel((p) => p.ui.loadingMessages);
  const unwritten = usePanel((p) => p.state.selected !== null && !p.ui.messagesFailed && p.state.conversations.find((x) => x.conversation_id === p.state.selected)?.preview === null);
  const restoring = usePanel((p) => !p.ui.listReady && !p.ui.listError && p.state.selected === null && !p.state.waitingFresh && !p.state.query);
  const live = usePanel((p) => p.state.chat.answering !== null || p.ui.sending);
  const lastRole = usePanel((p) => {
    const list = p.messageIds();
    return list.length ? (p.message(list[list.length - 1])?.role ?? null) : null;
  });
  const scroll = useStickToBottom(live);
  const pin = scroll.pin;
  const pinned = useRef<number | null | undefined>(undefined);
  const lastId = useRef<number | undefined>(undefined);
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (pinned.current === selected) return;
    pinned.current = selected;
    lastId.current = undefined;
    setUnread(0);
    pin();
  }, [selected, pin]);
  useEffect(() => {
    if (ids.length) pin();
  }, [ids.length === 0, pin]);
  useEffect(() => {
    const last = ids[ids.length - 1];
    const before = lastId.current;
    lastId.current = last;
    if (before === undefined || last === undefined || last === before) return;
    const from = ids.indexOf(before);
    if (from < 0) return;
    if (lastRole === "person" || scroll.atBottom) {
      pin();
      return;
    }
    setUnread((n) => n + (ids.length - 1 - from));
  }, [ids, scroll.atBottom, lastRole, pin]);
  useEffect(() => {
    if (scroll.atBottom) setUnread(0);
  }, [scroll.atBottom]);

  const jumping = !scroll.atBottom && ids.length > 0;
  const jumpLabel = unread === 1 ? tr("newMessageOne") : unread > 1 ? tr("newMessages", { n: unread }) : tr("jump");
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scroll.scrollRef} data-messages className={cn("min-h-0 flex-1 overflow-y-auto scrollbar-thin [overflow-anchor:none]", jumping && "mb-12")} role="log" aria-label={tr("conversation")} aria-live="polite" aria-relevant="additions" tabIndex={0}>
        <div
          ref={(el) => {
            scroll.contentRef(el);
            setBox(el);
          }}
          className="mx-auto w-full max-w-[760px] px-5 pt-5 pb-6"
        >
          {older && (
            <div className="mb-5 flex justify-center">
              <OlderButton label={tr("older")} onClick={() => void c.loadOlder()} />
            </div>
          )}
          {(loading || restoring) && ids.length === 0 ? (
            <div data-loading-messages>
              <span className="sr-only">{tr("restoring")}</span>
              <Delayed ms={restoring ? 0 : 150}>
                <ListSkeleton rows={4} lines={2} lead className="py-6" />
              </Delayed>
            </div>
          ) : (selected === null || unwritten) && ids.length === 0 ? (
            <Fresh />
          ) : (
            <AskProvider value={ask}>
            <ArtifactSourceProvider value={source}>
            <ArtifactAskProvider value={artifactAsk}>
              <MediaProvider>
                <ol>
                  {rows.map((row: Row) => (row.kind === "day" ? <DaySeparator key={`d${row.key}`} at={row.at} /> : <MessageRow key={row.id} id={row.id} head={row.head} tail={row.tail} />))}
                </ol>
              </MediaProvider>
            </ArtifactAskProvider>
            </ArtifactSourceProvider>
            </AskProvider>
          )}
        </div>
      </div>
      <SelectionAsk root={box} label={tr("askSelection")} onAsk={(text) => ask(text)} />
      {jumping && <JumpToLatest label={jumpLabel} unread={unread > 0} onClick={scroll.scrollToBottom} className="absolute bottom-2 left-1/2 -translate-x-1/2" />}
    </div>
  );
}

function Queue() {
  const tr = useTr();
  const ids = usePanel((p) => p.queuedIds());
  const queued = usePanel((p) => p.state.chat.queued);
  const [open, setOpen] = useState(false);
  if (!ids.length) return null;
  const label = (i: number) => queued[i].text || queued[i].attachments.map((a) => a.name).join(", ");
  return (
    <div data-queue className="overflow-hidden rounded-xl bg-background/40 ring-1 ring-inset ring-border/70">
      <div className="flex items-center gap-2.5 px-3 py-2">
        <span className="shrink-0 rounded-md bg-brand-cyan/10 px-1.5 py-px text-[10.5px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">{tr("next")}</span>
        <span data-queue-text className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/90">
          {label(0)}
        </span>
        {ids.length > 1 && (
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            title={open ? tr("queueHide") : tr("queueShow")}
            className="-my-1 h-7 shrink-0 gap-1 px-1.5 text-[11.5px] font-normal tabular-nums"
          >
            {tr("andMore", { n: ids.length - 1 })}
            <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden="true" />
          </Button>
        )}
      </div>
      {open && (
        <div className="border-t border-border/60 px-3 pt-2 pb-2.5">
          <p className="mb-1.5 text-[11px] text-muted-foreground">{tr("queueBody")}</p>
          <ol className="space-y-1">
            {queued.slice(1).map((m, i) => (
              <li key={m.message_id} className="flex items-center gap-2 text-[12.5px] text-foreground/85">
                <span className="w-4 shrink-0 text-right text-[11px] text-muted-foreground tabular-nums">{i + 2}</span>
                <span className="min-w-0 flex-1 truncate">{label(i + 1)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

function Notice() {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const notice = usePanel((p) => p.state.notice);
  if (!notice) return null;
  return <LoadNotice title={say(lang, notice) || tr("actionFailed")} onDismiss={() => c.dismissNotice()} className="animate-result-in motion-reduce:animate-none" />;
}

function Warning() {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const local = usePanel((p) => p.ui.local === true);
  const closed = usePanel((p) => (p.state.world && !p.state.world.open ? p.state.world.reason : null));
  const hooks = usePanel((p) => p.state.connection?.warning ?? null);
  const connection = usePanel((p) => p.state.connection?.connection_id ?? null);
  const blackshard = usePanel((p) => (p.state.socket === "open" ? blackshardOf(p.state.connection) : "ready"));
  const told = blackshard !== "ready";
  const shown = [told && closed && CLOSED_BY_BLACKSHARD.includes(closed.code) ? null : closed, blackshard === "setup" ? null : hooks].filter((w): w is NonNullable<typeof w> => w !== null && w !== undefined);
  if (shown.length === 0 && !told) return null;
  return (
    <div className="shrink-0 space-y-1.5 border-b border-border/60 px-4 py-3">
      {told && <BlackShardNotice />}
      {shown.map((w) => (
        <Alert key={w.code} tone="warning" data-warning={w.code} className="px-3.5 py-2.5 [&_[data-slot=alert-icon]]:size-4">
          {say(lang, w)}
        </Alert>
      ))}
      {local && blackshard !== "setup" && shown.length > 0 && (
        <Button variant="ghost" size="sm" className="-mb-1 h-7 gap-1.5 px-2 text-[12px] text-warning hover:bg-warning/10 hover:text-warning" onClick={() => c.openSetup(connection)}>
          <Settings2 className="size-3.5" /> {tr("openSetup")}
        </Button>
      )}
    </div>
  );
}

function DropZone({ onDrop }: { onDrop: () => void }) {
  const tr = useTr();
  const limits = usePanel((p) => p.state.limits);
  return (
    <div data-drop className="pointer-events-none absolute inset-2 z-20 grid place-items-center rounded-2xl border-2 border-dashed border-brand-violet/60 bg-background/80 backdrop-blur-sm animate-result-in motion-reduce:animate-none" onDrop={onDrop}>
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="grid size-12 place-items-center rounded-2xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/35">
          <Paperclip className="size-5" aria-hidden="true" />
        </span>
        <p className="text-[14px] font-semibold text-foreground">{tr("dropTitle")}</p>
        {limits.attachments_max > 0 && <p className="text-[12px] text-muted-foreground">{tr("dropBody", { n: limits.attachments_max, mb: Math.round(limits.attachments_total_bytes / (1024 * 1024)) })}</p>}
      </div>
    </div>
  );
}

const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");

function PanelHost() {
  const c = useController();
  const lang = usePanel((p) => p.ui.lang);
  const panel = useArtifactPanel();
  const source = useMemo<ArtifactSource>(() => ({ latest: (id, format) => c.api.artifact(id, format), exportUrl: (id, format) => artifactUrl(id, format, true), ...editing(lang) }), [c, lang]);
  const artifactAsk = useArtifactAsk();
  const chatOf = useCallback(
    async (id: string) => {
      const where = await madeWhere(id);
      const conversation = where.conversation_id;
      if (conversation === null || conversation === c.state.selected) return null;
      return () => void c.select(conversation);
    },
    [c],
  );
  if (!panel?.view) return null;
  return (
    <ArtifactSourceProvider value={source}>
      <ArtifactAskProvider value={artifactAsk}>
        <Suspense fallback={null}>
          <ArtifactPanelHost panel={panel} docked={roomy()} chatOf={chatOf} />
        </Suspense>
      </ArtifactAskProvider>
    </ArtifactSourceProvider>
  );
}

function roomy(): boolean {
  return typeof window !== "undefined" && (window.matchMedia?.("(min-width: 1024px)").matches ?? true);
}

export function Conversation({ docked, listOpen, onToggleList, inert = false }: { docked: boolean; listOpen: boolean; onToggleList: () => void; inert?: boolean }) {
  const c = useController();
  const tr = useTr();
  const [drag, setDrag] = useState(0);
  const panel = useArtifactPanelState();
  return (
    <ArtifactPanelContext.Provider value={panel}>
    <section
      className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col", inert && "invisible")}
      aria-label={tr("conversation")}
      inert={inert}
      data-inert={inert || undefined}
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDrag((n) => n + 1);
      }}
      onDragOver={(e) => {
        if (hasFiles(e)) e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (hasFiles(e)) setDrag((n) => Math.max(0, n - 1));
      }}
      onDrop={(e) => {
        setDrag(0);
        const files = filesOf(e.dataTransfer);
        if (!files.length) {
          if (!hasFiles(e)) return;
          e.preventDefault();
          c.toast({ tone: "error", title: tr("dropUnreadable") });
          return;
        }
        e.preventDefault();
        void c.attach(files);
        c.focusComposer();
      }}
    >
      <Header docked={docked} listOpen={listOpen} onToggleList={onToggleList} />
      <Warning />
      <Messages />
      <div className="relative shrink-0 space-y-2 border-t border-border/60 bg-gradient-to-b from-background/10 to-background/30 px-4 pt-3 pb-3">
        <Questions />
        <Approvals />
        <Queue />
        <Notice />
        <LiveWork />
        <Composer />
      </div>
      {drag > 0 && <DropZone onDrop={() => setDrag(0)} />}
      <PanelHost />
    </section>
    </ArtifactPanelContext.Provider>
  );
}
