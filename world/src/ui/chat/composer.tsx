import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { AlertTriangle, ArrowUp, Check, ListPlus, Loader2, Mic, Paperclip, Square, X, Zap } from "lucide-react";

import { cn } from "../utils";
import { Keys } from "../kbd";
import { ChatImage, iconOf } from "./media";
import { filesOf } from "./files";
import { Tip } from "../tip";
import { InlineError } from "../inline-error";

const iconButton =
  "grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl text-muted-foreground outline-none transition-[color,background-color,scale] duration-150 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";

export const MAX_HEIGHT = 240;
export const NARROW_REM = 26;

export function placeholderOf(labels: Pick<ComposerLabels, "placeholder" | "placeholderNarrow">, running: boolean, narrow: boolean): string {
  return running && narrow && labels.placeholderNarrow ? labels.placeholderNarrow : labels.placeholder;
}

function useNarrow(box: RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    const Observer = el?.ownerDocument.defaultView?.ResizeObserver;
    if (!el || !Observer) return;
    const rem = () => parseFloat(getComputedStyle(el.ownerDocument.documentElement).fontSize) || 16;
    const observer = new Observer((entries) => {
      const width = entries[entries.length - 1]?.contentRect.width ?? 0;
      setNarrow(width > 0 && width < NARROW_REM * rem());
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [box]);
  return narrow;
}

export type ComposerFile = { key: number | string; name: string; note: string; ready: boolean; preview?: string | null; mime?: string; failed?: boolean };

export type ComposerLabels = {
  placeholder: string;
  placeholderNarrow?: string;
  label?: string;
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
  files: string;
};

export type ComposerHint = { keys: string[]; label: string };

export type Dictation = {
  available: boolean;
  recording: { elapsedMs: number; levels: number[] } | null;
  sending: boolean;
  error: string | null;
  labels: { start: string; discard: string; send: string; recording: string; sending: string };
  onStart: () => void;
  onDiscard: () => void;
  onSend: () => void;
};

function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function Recording({ mic }: { mic: Dictation }) {
  const r = mic.recording!;
  return (
    <div data-recording role="group" aria-label={mic.labels.recording} className="flex items-center gap-3 px-2 py-1.5">
      <span className="relative flex size-2.5 shrink-0" aria-hidden="true">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-destructive/60 motion-reduce:animate-none" />
        <span className="relative inline-flex size-2.5 rounded-full bg-destructive" />
      </span>
      <span data-recording-clock className="text-[13px] text-foreground/90 tabular-nums" role="timer" aria-label={`${mic.labels.recording} ${clock(r.elapsedMs)}`}>
        {clock(r.elapsedMs)}
      </span>
      <div className="flex h-8 min-w-0 flex-1 items-center gap-[2px] overflow-hidden" aria-hidden="true">
        {r.levels.map((v, i) => (
          <span key={i} className="w-[3px] shrink-0 rounded-full bg-brand-cyan/70" style={{ height: `${Math.max(12, Math.min(100, v * 160))}%` }} />
        ))}
      </div>
      <button type="button" data-action="discard-recording" onClick={mic.onDiscard} aria-label={mic.labels.discard} title={mic.labels.discard} className="grid size-9 cursor-pointer place-items-center rounded-full text-muted-foreground ring-1 ring-inset ring-border outline-none transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring">
        <X className="size-4" aria-hidden="true" />
      </button>
      <button type="button" data-action="send-recording" onClick={mic.onSend} aria-label={mic.labels.send} title={mic.labels.send} className="grid size-9 cursor-pointer place-items-center rounded-full bg-gradient-to-br from-primary-from to-primary-to text-primary-foreground outline-none transition-[filter] hover:from-primary-hover-from hover:to-primary-hover-to focus-visible:ring-2 focus-visible:ring-ring">
        <Check className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

function Chip({ file, labels, onRemove }: { file: ComposerFile; labels: ComposerLabels; onRemove: (key: ComposerFile["key"]) => void }) {
  const Icon = iconOf(file.name, file.mime ?? "");
  const removable = file.ready || file.failed;
  return (
    <li
      data-chip
      data-chip-failed={file.failed || undefined}
      className={cn("group relative flex animate-result-in items-center gap-2.5 rounded-xl bg-background/60 py-1.5 pr-1.5 pl-1.5 ring-1 ring-inset motion-reduce:animate-none", file.failed ? "max-w-[300px] ring-destructive/40" : "max-w-[260px] ring-border/70")}
      title={file.failed ? `${file.name} · ${file.note}` : file.name}
    >
      {file.preview && !file.failed ? (
        <ChatImage id={`pending-${file.key}`} url={file.preview} name={file.name} className="size-10 shrink-0 rounded-lg" imageClassName="size-10 object-cover" />
      ) : (
        <span data-chip-icon className={cn("grid size-10 shrink-0 place-items-center rounded-lg ring-1 ring-inset", file.failed ? "bg-destructive/10 text-destructive ring-destructive/25" : "bg-brand-violet/12 text-brand-lavender ring-brand-violet/20")}>
          {file.failed ? <AlertTriangle className="size-4" aria-hidden="true" /> : <Icon className="size-4" aria-hidden="true" />}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span data-chip-name className="text-[12.5px] leading-4 font-medium [overflow-wrap:anywhere] text-foreground/90 line-clamp-2">
          {file.name}
        </span>
        <span data-chip-note className={cn("mt-0.5 flex items-center gap-1 text-[11px] leading-4 tabular-nums", file.failed ? "text-destructive" : "text-muted-foreground")} role={file.failed ? "alert" : undefined}>
          {!file.ready && !file.failed && <Loader2 className="size-3 shrink-0 animate-spin" aria-hidden="true" />}
          <span className="min-w-0 [overflow-wrap:anywhere]">{file.ready || file.failed ? file.note : labels.preparing}</span>
        </span>
      </span>
      <button
        type="button"
        onClick={() => onRemove(file.key)}
        disabled={!removable}
        aria-label={`${labels.removeFile}: ${file.name}`}
        title={`${labels.removeFile}: ${file.name}`}
        className="hit-44 relative grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-40"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </li>
  );
}

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  onEscape,
  onFiles,
  onRemove,
  files,
  running,
  canSend,
  labels,
  focusKey,
  hints,
  status,
  inputRef,
  attachOff = null,
  mic,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: (now: boolean) => boolean;
  onStop: () => void;
  onEscape?: () => boolean;
  onFiles: (files: File[]) => void;
  onRemove: (key: ComposerFile["key"]) => void;
  files: ComposerFile[];
  running: { stopping: boolean } | null;
  canSend: boolean;
  labels: ComposerLabels;
  focusKey?: unknown;
  hints?: ComposerHint[];
  status?: ReactNode;
  inputRef?: (el: HTMLTextAreaElement | null) => void;
  attachOff?: string | null;
  mic?: Dictation;
}) {
  const hintId = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLFormElement>(null);
  const narrow = useNarrow(box);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [value]);

  useEffect(() => {
    area.current?.focus({ preventScroll: true });
  }, [focusKey]);

  const send = (now: boolean) => {
    if (onSend(now)) area.current?.focus();
  };

  return (
    <div className="space-y-2">
      <form
        ref={box}
        data-composer
        data-narrow={narrow || undefined}
        onSubmit={(e) => {
          e.preventDefault();
          send(false);
        }}
        className="@container/composer rounded-2xl bg-card/70 p-2 shadow-[0_12px_32px_-20px_rgb(0_0_0/0.9)] ring-1 ring-inset ring-border/80 backdrop-blur-xl transition-[box-shadow] duration-200 focus-within:ring-brand-violet/50 focus-within:shadow-[0_0_0_4px_color-mix(in_oklab,var(--brand-violet)_12%,transparent)]"
      >
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-2 px-1 pt-1 pb-2" aria-label={labels.files}>
            {files.map((p) => (
              <Chip key={p.key} file={p} labels={labels} onRemove={onRemove} />
            ))}
          </ul>
        )}
        {mic?.recording ? (
          <Recording mic={mic} />
        ) : (
        <div className="flex items-end gap-1.5">
          <Tip content={attachOff ?? labels.attach} align="start">
            <button type="button" onClick={() => picker.current?.click()} disabled={attachOff !== null} aria-label={attachOff ?? labels.attach} title={attachOff ?? undefined} className={iconButton}>
              <Paperclip className="size-[18px]" aria-hidden="true" />
            </button>
          </Tip>
          <input
            ref={picker}
            type="file"
            multiple
            className="hidden"
            tabIndex={-1}
            aria-label={labels.attach}
            data-picker
            onChange={(e) => {
              const picked = [...(e.target.files ?? [])];
              e.target.value = "";
              onFiles(picked);
            }}
          />
          <textarea
            ref={(el) => {
              area.current = el;
              inputRef?.(el);
            }}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onPaste={(e) => {
              const pasted = filesOf(e.clipboardData);
              if (pasted.length) {
                e.preventDefault();
                onFiles(pasted);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(e.metaKey || e.ctrlKey ? running !== null : false);
              } else if (e.key === "Escape" && running && !e.nativeEvent.defaultPrevented) {
                if (onEscape ? onEscape() : (onStop(), true)) e.preventDefault();
              }
            }}
            placeholder={placeholderOf(labels, running !== null, narrow)}
            aria-label={labels.label ?? labels.placeholder}
            aria-describedby={hintId}
            className="max-h-60 min-h-9 flex-1 resize-none bg-transparent px-1.5 py-2 text-[14.5px] leading-6 text-foreground outline-none scrollbar-thin placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap placeholder:text-muted-foreground/80"
          />
          {mic?.available && (
            <Tip content={mic.sending ? mic.labels.sending : mic.labels.start}>
              <button type="button" data-action="dictate" onClick={mic.onStart} disabled={mic.sending || attachOff !== null} aria-label={mic.sending ? mic.labels.sending : mic.labels.start} className={cn(iconButton, running && "@max-[26rem]/composer:hidden")}>
                {mic.sending ? <Loader2 className="size-[18px] animate-spin" aria-hidden="true" /> : <Mic className="size-[18px]" aria-hidden="true" />}
              </button>
            </Tip>
          )}
          {running && (
            <Tip content={labels.sendNowHint}>
              <button
                type="button"
                data-action="send-now"
                onClick={() => send(true)}
                disabled={!canSend}
                aria-label={labels.sendNow}
                className="flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-brand-violet/[0.12] px-3 text-[12.5px] @max-[26rem]/composer:px-2.5 font-medium text-[color-mix(in_oklab,var(--brand-violet),white_40%)] ring-1 ring-inset ring-brand-violet/35 outline-none transition-[background-color,scale] hover:bg-brand-violet/[0.2] focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Zap className="size-3.5" aria-hidden="true" /> <span data-send-now-label className="@max-[26rem]/composer:sr-only">{labels.sendNow}</span>
              </button>
            </Tip>
          )}
          {running && (
            <Tip content={running.stopping ? labels.stopping : labels.stop}>
              <button
                type="button"
                data-action="stop"
                onClick={onStop}
                disabled={running.stopping}
                aria-label={running.stopping ? labels.stopping : labels.stop}
                className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl bg-foreground text-background outline-none transition-transform hover:scale-[1.04] focus-visible:ring-2 focus-visible:ring-ring active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100"
              >
                {running.stopping ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Square className="size-3.5 fill-current" aria-hidden="true" />}
              </button>
            </Tip>
          )}
          <Tip content={running ? labels.queue : labels.send}>
            <button
              type="submit"
              data-action="send"
              disabled={!canSend}
              aria-label={running ? labels.queue : labels.send}
              className={cn(
                "grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl text-primary-foreground outline-none transition-[filter,scale,background-color] duration-150 focus-visible:ring-2 focus-visible:ring-ring active:scale-95 disabled:cursor-not-allowed disabled:bg-none disabled:bg-accent disabled:text-muted-foreground disabled:active:scale-100",
                running ? "bg-secondary text-secondary-foreground ring-1 ring-inset ring-border hover:bg-accent" : "bg-gradient-to-br from-primary-from to-primary-to shadow-[0_8px_20px_-10px_var(--brand-violet)] hover:from-primary-hover-from hover:to-primary-hover-to",
              )}
            >
              {running ? <ListPlus className="size-[18px]" aria-hidden="true" /> : <ArrowUp className="size-[18px]" aria-hidden="true" />}
            </button>
          </Tip>
        </div>
        )}
        <InlineError data-mic-error message={mic?.error} className="px-2 pt-1.5 pb-0.5" />
      </form>
      <div data-composer-foot className="flex min-h-5 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1.5 text-[11.5px] text-muted-foreground">
        <span data-composer-foot-status className="max-w-full min-w-0 shrink-0 [overflow-wrap:anywhere]" aria-live="polite">
          {status}
        </span>
        <span id={hintId} data-hint className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
          <span className="sr-only">{labels.label && labels.placeholder !== labels.label ? `${labels.placeholder}. ${labels.hint}` : labels.hint}</span>
          {hints?.map((h) => (
            <span key={h.label} aria-hidden="true" className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Keys keys={h.keys} /> {h.label}
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}
