import { useEffect, useId, useRef } from "react";
import { ArrowUp, FileText, ListPlus, Loader2, Paperclip, Square, X, Zap } from "lucide-react";

import { Tip } from "../ui/tip";
import { cn } from "../ui/utils";
import { size } from "./controller";
import { useController, usePanel, useTr } from "./hooks";

const iconButton =
  "grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";

function Attachments() {
  const c = useController();
  const tr = useTr();
  const pending = usePanel((p) => p.ui.pending);
  if (!pending.length) return null;
  return (
    <ul className="flex flex-wrap gap-2 px-1 pt-1 pb-2" aria-label={tr("attach")}>
      {pending.map((p) => (
        <li key={p.key} data-chip className="group relative flex max-w-[240px] items-center gap-2 rounded-xl bg-background/60 py-1.5 pr-2 pl-1.5 ring-1 ring-inset ring-border/70" title={p.name}>
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-violet/12 text-brand-lavender">
            <FileText className="size-4" />
          </span>
          <span className="min-w-0">
            <span data-chip-name className="block truncate text-[12.5px] text-foreground/90">{p.name}</span>
            <span className="block truncate text-[11px] text-muted-foreground">{p.view ? size(p.size) : tr("preparing")}</span>
          </span>
          {p.view ? (
            <button
              type="button"
              onClick={() => c.unpick(p.key)}
              aria-label={`${tr("removeFile")}: ${p.name}`}
              title={`${tr("removeFile")}: ${p.name}`}
              className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" />
            </button>
          ) : (
            <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-label={tr("preparing")} />
          )}
        </li>
      ))}
    </ul>
  );
}

export function Composer() {
  const c = useController();
  const tr = useTr();
  const hintId = useId();
  const draft = usePanel((p) => p.ui.draft);
  const ready = usePanel((p) => p.canSend());
  const answering = usePanel((p) => p.state.chat.answering);
  const selected = usePanel((p) => p.state.selected);
  const area = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [draft]);

  useEffect(() => {
    area.current?.focus({ preventScroll: true });
  }, [selected]);

  const send = (now: boolean) => {
    if (c.send(now)) area.current?.focus();
  };

  return (
    <form
      data-composer
      onSubmit={(e) => {
        e.preventDefault();
        send(false);
      }}
      className="rounded-2xl bg-card/70 p-2 ring-1 ring-inset ring-border/80 backdrop-blur-xl transition-shadow focus-within:ring-brand-violet/50 focus-within:shadow-[0_0_0_4px_color-mix(in_oklab,var(--brand-violet)_12%,transparent)]"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        void c.attach([...e.dataTransfer.files]);
      }}
    >
      <Attachments />
      <div className="flex items-end gap-1.5">
        <button type="button" onClick={() => file.current?.click()} aria-label={tr("attach")} title={tr("attach")} className={iconButton}>
          <Paperclip className="size-[18px]" />
        </button>
        <input
          ref={file}
          type="file"
          multiple
          className="hidden"
          tabIndex={-1}
          data-picker
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            void c.attach(files);
          }}
        />
        <textarea
          ref={area}
          rows={1}
          value={draft}
          onChange={(e) => c.setDraft(e.target.value)}
          onPaste={(e) => {
            const files = [...e.clipboardData.files];
            if (files.length) {
              e.preventDefault();
              void c.attach(files);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send(e.metaKey || e.ctrlKey ? answering !== null : false);
            } else if (e.key === "Escape" && answering) {
              e.preventDefault();
              c.stop();
            }
          }}
          placeholder={tr("placeholder")}
          aria-label={tr("placeholder")}
          aria-describedby={hintId}
          className="max-h-60 min-h-9 flex-1 resize-none bg-transparent px-1.5 py-2 text-[14.5px] leading-6 text-foreground outline-none placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap placeholder:text-muted-foreground/80"
        />
        {answering && (
          <Tip content={tr("sendNowHint")}>
            <button
              type="button"
              data-action="send-now"
              onClick={() => send(true)}
              disabled={!ready}
              className="flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-brand-violet/[0.12] px-3 text-[12.5px] font-medium text-[color-mix(in_oklab,var(--brand-violet),white_40%)] ring-1 ring-inset ring-brand-violet/35 outline-none transition-colors hover:bg-brand-violet/[0.2] focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Zap className="size-3.5" /> {tr("sendNow")}
            </button>
          </Tip>
        )}
        {answering && (
          <button
            type="button"
            data-action="stop"
            onClick={() => c.stop()}
            disabled={answering.stopping}
            aria-label={answering.stopping ? tr("stopping") : tr("stop")}
            title={answering.stopping ? tr("stopping") : tr("stop")}
            className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl bg-foreground text-background outline-none transition-transform hover:scale-[1.04] focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100"
          >
            {answering.stopping ? <Loader2 className="size-4 animate-spin" /> : <Square className="size-3.5 fill-current" />}
          </button>
        )}
        <button
          type="submit"
          data-action="send"
          disabled={!ready}
          aria-label={answering ? tr("queueAdd") : tr("send")}
          title={answering ? tr("queueAdd") : tr("send")}
          className={cn(
            "grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl text-white outline-none transition-all hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-none disabled:bg-accent disabled:text-muted-foreground disabled:hover:brightness-100",
            answering ? "bg-secondary text-secondary-foreground ring-1 ring-inset ring-border hover:bg-accent" : "bg-gradient-to-br from-brand-violet to-brand-cyan",
          )}
        >
          {answering ? <ListPlus className="size-[18px]" /> : <ArrowUp className="size-[18px]" />}
        </button>
      </div>
      <span id={hintId} className="sr-only">
        {tr("newLineHint")}
      </span>
    </form>
  );
}
