import { useEffect, useRef, useState } from "react";
import { ArrowDown, Check, ChevronUp, Lock, PanelLeftClose, PanelLeftOpen, Pencil, SquarePen, Trash2, X } from "lucide-react";

import { Alert } from "../ui/alert";
import { IconButton } from "../ui/chat/controls";
import { useStickToBottom } from "../ui/chat/use-stick-to-bottom";
import { LoadNotice } from "../ui/load-error";
import { Delayed, ListSkeleton } from "../ui/skeleton";
import { ShardAvatar } from "../ui/icons";
import { cn } from "../ui/utils";
import { Composer } from "./composer";
import { useController, usePanel, useTr } from "./hooks";
import { MessageRow } from "./message-row";
import { say } from "./strings";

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
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            c.cancelRename();
          }
        }}
        maxLength={200}
        aria-label={tr("rename")}
        className="h-8 min-w-0 flex-1 rounded-lg bg-input px-2.5 text-[13px] text-foreground outline-none ring-1 ring-inset ring-brand-violet/50"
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

function Header({ docked, listOpen, onToggleList }: { docked: boolean; listOpen: boolean; onToggleList: () => void }) {
  const c = useController();
  const tr = useTr();
  const selected = usePanel((p) => p.state.selected);
  const conv = usePanel((p) => p.state.conversations.find((x) => x.conversation_id === p.state.selected) ?? null);
  const count = usePanel((p) => p.messageIds().length);
  const renaming = usePanel((p) => p.ui.renaming);
  const title = conv?.title || tr("fresh");
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border/60 px-3">
      {!docked && (
        <IconButton label={listOpen ? tr("hideList") : tr("showList")} onClick={onToggleList} active={listOpen}>
          {listOpen ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
        </IconButton>
      )}
      {renaming !== null && renaming === selected ? (
        <TitleEdit key={renaming} id={renaming} title={title} />
      ) : (
        <>
          <div className="min-w-0 flex-1 pl-1">
            <p data-conversation-title className="truncate text-[14px] font-semibold text-foreground">
              {title}
            </p>
            <p className="truncate text-[11.5px] text-muted-foreground tabular-nums">{selected === null || count === 0 ? tr("noMessages") : count === 1 ? tr("messageOne") : tr("messageCount", { n: count })}</p>
          </div>
          {selected !== null && (
            <>
              <IconButton label={tr("rename")} onClick={() => c.startRename(selected)}>
                <Pencil className="size-3.5" />
              </IconButton>
              <IconButton label={tr("remove")} tone="danger" onClick={() => c.askRemove(selected)}>
                <Trash2 className="size-3.5" />
              </IconButton>
            </>
          )}
          {!docked && (
            <IconButton label={tr("newChat")} onClick={() => void c.select(null)}>
              <SquarePen className="size-4" />
            </IconButton>
          )}
        </>
      )}
    </header>
  );
}

function Fresh() {
  const tr = useTr();
  const name = usePanel((p) => p.state.world?.name || "Engram");
  return (
    <div data-fresh className="mx-auto flex max-w-[420px] flex-col items-center pt-14 text-center">
      <span className="relative grid size-14 place-items-center">
        <span className="absolute inset-0 rounded-2xl bg-gradient-to-br from-brand-violet/40 to-brand-cyan/30 blur-lg" />
        <ShardAvatar seed="engram-world" initial={name.slice(0, 1).toLocaleUpperCase()} className="relative size-14 rounded-2xl text-[20px]" />
      </span>
      <h2 className="mt-5 text-[19px] font-semibold tracking-tight text-foreground">{tr("freshTitle")}</h2>
      <p className="mt-2 text-[13.5px] leading-6 text-muted-foreground">{tr("freshHint")}</p>
    </div>
  );
}

function Messages() {
  const c = useController();
  const tr = useTr();
  const ids = usePanel((p) => p.messageIds());
  const selected = usePanel((p) => p.state.selected);
  const older = usePanel((p) => p.state.olderOffset !== null);
  const loading = usePanel((p) => p.ui.loadingMessages);
  const live = usePanel((p) => p.state.chat.answering !== null);
  const scroll = useStickToBottom(live);
  const pinned = useRef<number | null | undefined>(undefined);
  useEffect(() => {
    if (pinned.current === selected) return;
    pinned.current = selected;
    scroll.pin();
  }, [selected, scroll]);
  useEffect(() => {
    if (ids.length) scroll.pin();
  }, [ids.length === 0, scroll]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scroll.scrollRef} data-messages className="min-h-0 flex-1 overflow-y-auto scrollbar-thin" role="log" aria-live="polite" tabIndex={0}>
        <div ref={scroll.contentRef} className="mx-auto w-full max-w-[760px] px-5 py-6">
          {older && (
            <div className="mb-5 flex justify-center">
              <button type="button" data-action="older" onClick={() => void c.loadOlder()} className="flex cursor-pointer items-center gap-1.5 rounded-full bg-background/50 px-3 py-1 text-[12px] font-medium text-muted-foreground ring-1 ring-inset ring-border/60 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                <ChevronUp className="size-3.5" /> {tr("older")}
              </button>
            </div>
          )}
          {loading && ids.length === 0 ? (
            <Delayed>
              <ListSkeleton rows={4} lines={2} lead className="py-6" />
            </Delayed>
          ) : selected === null && ids.length === 0 ? (
            <Fresh />
          ) : (
            <ol className="space-y-7">
              {ids.map((id) => (
                <MessageRow key={id} id={id} />
              ))}
            </ol>
          )}
        </div>
      </div>
      {!scroll.atBottom && ids.length > 0 && (
        <button
          type="button"
          onClick={scroll.scrollToBottom}
          className="absolute bottom-3 left-1/2 flex h-8 -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-full bg-popover px-3 text-[12px] whitespace-nowrap text-foreground/90 shadow-lg ring-1 ring-inset ring-border outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowDown className="size-3.5" /> {tr("jump")}
        </button>
      )}
    </div>
  );
}

function Approvals() {
  const tr = useTr();
  const approvals = usePanel((p) => p.state.approvals);
  if (!approvals.length) return null;
  return (
    <div role="alert" data-approval className="animate-panel-in overflow-hidden rounded-xl bg-brand-violet/[0.07] ring-1 ring-inset ring-brand-violet/35 motion-reduce:animate-none">
      <div className="flex items-start gap-3 px-3.5 py-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <Lock className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold text-foreground">{tr("approval")}</p>
          <p className="mt-0.5 flex flex-wrap gap-1.5">
            {approvals.map((a) => (
              <code key={`${a.job_id}/${a.call_id ?? a.tool}`} className="rounded-md bg-background/60 px-1.5 py-0.5 font-mono text-[11.5px] text-foreground/90 ring-1 ring-inset ring-border/60">
                {a.tool}
              </code>
            ))}
          </p>
          <p className="mt-1.5 text-[12px] leading-5 text-muted-foreground">{tr("approvalHint")}</p>
        </div>
      </div>
    </div>
  );
}

function Queue() {
  const c = useController();
  const tr = useTr();
  const ids = usePanel((p) => p.queuedIds());
  const first = usePanel((p) => p.state.chat.queued[0] ?? null);
  if (!ids.length || !first) return null;
  const label = first.text || first.attachments.map((a) => a.name).join(", ");
  return (
    <div data-queue className="flex items-center gap-2.5 rounded-xl bg-background/40 px-3 py-2 ring-1 ring-inset ring-border/70">
      <span className="shrink-0 rounded-md bg-brand-cyan/10 px-1.5 py-px text-[10.5px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">{tr("next")}</span>
      <span data-queue-text className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/90">
        {label}
      </span>
      {ids.length > 1 && <span className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums">{tr("andMore", { n: ids.length - 1 })}</span>}
      <span className="sr-only">{c.tr("queued")}</span>
    </div>
  );
}

function Answering() {
  const tr = useTr();
  const answering = usePanel((p) => p.state.chat.answering);
  const here = usePanel((p) => p.state.chat.answering !== null && p.state.chat.answering.conversation_id === p.state.selected);
  if (!answering || here) return null;
  return (
    <div data-answering className="flex items-center gap-2 px-1 text-[12px] text-muted-foreground" role="status">
      <span className="relative flex size-2">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-cyan/60" />
        <span className="relative inline-flex size-2 rounded-full bg-brand-cyan" />
      </span>
      {tr("answeringElsewhere")}
    </div>
  );
}

function Notice() {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const notice = usePanel((p) => p.state.notice);
  if (!notice) return null;
  return <LoadNotice title={say(lang, notice) || tr("actionFailed")} onDismiss={() => c.dismissNotice()} />;
}

function Warning() {
  const lang = usePanel((p) => p.ui.lang);
  const warning = usePanel((p) => p.state.connection?.warning ?? (p.state.world && !p.state.world.open ? p.state.world.reason : null));
  if (!warning) return null;
  return (
    <div className="shrink-0 border-b border-border/60 px-4 py-3">
      <Alert tone="warning" data-warning className="px-3.5 py-2.5 [&_[data-slot=alert-icon]]:size-4">
        {say(lang, warning)}
      </Alert>
    </div>
  );
}

export function Conversation({ docked, listOpen, onToggleList }: { docked: boolean; listOpen: boolean; onToggleList: () => void }) {
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="conversation">
      <Header docked={docked} listOpen={listOpen} onToggleList={onToggleList} />
      <Warning />
      <Messages />
      <div className={cn("relative shrink-0 space-y-2 border-t border-border/60 bg-background/20 px-4 pt-3.5 pb-4")}>
        <Approvals />
        <Answering />
        <Queue />
        <Notice />
        <Composer />
      </div>
    </section>
  );
}

