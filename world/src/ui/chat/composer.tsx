import { useEffect, useId, useRef } from "react";
import { ArrowUp, FileText, ListPlus, Loader2, Paperclip, Square, X, Zap } from "lucide-react";

import { cn } from "../utils";
import { Tip } from "../tip";

const iconButton =
  "grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";

export type ComposerFile = { key: number | string; name: string; note: string; ready: boolean };

export type ComposerLabels = {
  placeholder: string;
  attach: string;
  send: string;
  queue: string;
  sendNow: string;
  sendNowHint: string;
  stop: string;
  stopping: string;
  removeFile: string;
  preparing: string;
  hint: string;
};

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  onFiles,
  onRemove,
  files,
  running,
  canSend,
  labels,
  focusKey,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: (now: boolean) => boolean;
  onStop: () => void;
  onFiles: (files: File[]) => void;
  onRemove: (key: ComposerFile["key"]) => void;
  files: ComposerFile[];
  running: { stopping: boolean } | null;
  canSend: boolean;
  labels: ComposerLabels;
  focusKey?: unknown;
}) {
  const hintId = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [value]);

  useEffect(() => {
    area.current?.focus({ preventScroll: true });
  }, [focusKey]);

  const send = (now: boolean) => {
    if (onSend(now)) area.current?.focus();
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
        onFiles([...e.dataTransfer.files]);
      }}
    >
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2 px-1 pt-1 pb-2" aria-label={labels.attach}>
          {files.map((p) => (
            <li key={p.key} data-chip className="group relative flex max-w-[240px] items-center gap-2 rounded-xl bg-background/60 py-1.5 pr-2 pl-1.5 ring-1 ring-inset ring-border/70" title={p.name}>
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-violet/12 text-brand-lavender">
                <FileText className="size-4" />
              </span>
              <span className="min-w-0">
                <span data-chip-name className="block truncate text-[12.5px] text-foreground/90">{p.name}</span>
                <span className="block truncate text-[11px] text-muted-foreground">{p.ready ? p.note : labels.preparing}</span>
              </span>
              {p.ready ? (
                <button
                  type="button"
                  onClick={() => onRemove(p.key)}
                  aria-label={`${labels.removeFile}: ${p.name}`}
                  title={`${labels.removeFile}: ${p.name}`}
                  className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3.5" />
                </button>
              ) : (
                <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-label={labels.preparing} />
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-1.5">
        <button type="button" onClick={() => picker.current?.click()} aria-label={labels.attach} title={labels.attach} className={iconButton}>
          <Paperclip className="size-[18px]" />
        </button>
        <input
          ref={picker}
          type="file"
          multiple
          className="hidden"
          tabIndex={-1}
          data-picker
          onChange={(e) => {
            const picked = [...(e.target.files ?? [])];
            e.target.value = "";
            onFiles(picked);
          }}
        />
        <textarea
          ref={area}
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPaste={(e) => {
            const pasted = [...e.clipboardData.files];
            if (pasted.length) {
              e.preventDefault();
              onFiles(pasted);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send(e.metaKey || e.ctrlKey ? running !== null : false);
            } else if (e.key === "Escape" && running) {
              e.preventDefault();
              onStop();
            }
          }}
          placeholder={labels.placeholder}
          aria-label={labels.placeholder}
          aria-describedby={hintId}
          className="max-h-60 min-h-9 flex-1 resize-none bg-transparent px-1.5 py-2 text-[14.5px] leading-6 text-foreground outline-none placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap placeholder:text-muted-foreground/80"
        />
        {running && (
          <Tip content={labels.sendNowHint}>
            <button
              type="button"
              data-action="send-now"
              onClick={() => send(true)}
              disabled={!canSend}
              className="flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-brand-violet/[0.12] px-3 text-[12.5px] font-medium text-[color-mix(in_oklab,var(--brand-violet),white_40%)] ring-1 ring-inset ring-brand-violet/35 outline-none transition-colors hover:bg-brand-violet/[0.2] focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Zap className="size-3.5" /> {labels.sendNow}
            </button>
          </Tip>
        )}
        {running && (
          <button
            type="button"
            data-action="stop"
            onClick={onStop}
            disabled={running.stopping}
            aria-label={running.stopping ? labels.stopping : labels.stop}
            title={running.stopping ? labels.stopping : labels.stop}
            className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl bg-foreground text-background outline-none transition-transform hover:scale-[1.04] focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100"
          >
            {running.stopping ? <Loader2 className="size-4 animate-spin" /> : <Square className="size-3.5 fill-current" />}
          </button>
        )}
        <button
          type="submit"
          data-action="send"
          disabled={!canSend}
          aria-label={running ? labels.queue : labels.send}
          title={running ? labels.queue : labels.send}
          className={cn(
            "grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl text-white outline-none transition-all hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-none disabled:bg-accent disabled:text-muted-foreground disabled:hover:brightness-100",
            running ? "bg-secondary text-secondary-foreground ring-1 ring-inset ring-border hover:bg-accent" : "bg-gradient-to-br from-brand-violet to-brand-cyan",
          )}
        >
          {running ? <ListPlus className="size-[18px]" /> : <ArrowUp className="size-[18px]" />}
        </button>
      </div>
      <span id={hintId} className="sr-only">
        {labels.hint}
      </span>
    </form>
  );
}
