import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { AlertTriangle, ArrowUp, Check, ListPlus, Loader2, Mic, Paperclip, Square, X, Zap } from "lucide-react";

import { cn } from "../utils";
import { Keys } from "../kbd";
import { iconOf } from "./media";
import { filesOf } from "./files";
import { Tip } from "../tip";
import { InlineError } from "../inline-error";
import { formatClock } from "./blackshard/format";

const iconButton = "grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";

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
  removeFileNamed: (name: string) => string;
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

function Recording({ mic }: { mic: Dictation }) {
  const r = mic.recording!;
  return (
    <div data-recording className="flex items-center gap-3 px-2 py-1.5">
      <span className="relative flex size-2.5">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-destructive/60" />
        <span className="relative inline-flex size-2.5 rounded-full bg-destructive" />
      </span>
      <span data-recording-clock className="text-[13px] tabular-nums text-foreground/90">
        {formatClock(r.elapsedMs)}
      </span>
      <div className="flex h-8 min-w-0 flex-1 items-center gap-[2px] overflow-hidden" aria-hidden="true">
        {r.levels.map((v, i) => (
          <span key={i} className="w-[3px] shrink-0 rounded-full bg-brand-cyan/70" style={{ height: `${Math.max(12, Math.min(100, v * 160))}%` }} />
        ))}
      </div>
      <button type="button" data-action="discard-recording" onClick={mic.onDiscard} aria-label={mic.labels.discard} title={mic.labels.discard} className="grid size-9 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none ring-1 ring-inset ring-border transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring">
        <X className="size-4" />
      </button>
      <button type="button" data-action="send-recording" onClick={mic.onSend} aria-label={mic.labels.send} title={mic.labels.send} className="grid size-9 cursor-pointer place-items-center rounded-full bg-gradient-to-br from-primary-from to-primary-to text-primary-foreground outline-none transition-[filter] hover:from-primary-hover-from hover:to-primary-hover-to focus-visible:ring-2 focus-visible:ring-ring">
        <Check className="size-4" />
      </button>
    </div>
  );
}

function Chip({ file, labels, onRemove }: { file: ComposerFile; labels: ComposerLabels; onRemove: (key: ComposerFile["key"]) => void }) {
  const Icon = iconOf(file.name, file.mime ?? "");
  const uploading = !file.ready && !file.failed;
  return (
    <div data-chip data-chip-failed={file.failed || undefined} className={cn("group relative flex items-center gap-2 rounded-xl bg-background/60 py-1.5 pr-2 pl-1.5 ring-1 ring-inset", file.failed ? "max-w-[300px] ring-destructive/40" : "max-w-[240px] ring-border/70")} title={file.failed ? `${file.name} · ${file.note}` : file.name}>
      {file.preview && !file.failed ? (
        <img src={file.preview} alt="" className="size-9 shrink-0 rounded-lg object-cover" />
      ) : (
        <span data-chip-icon className={cn("grid size-9 shrink-0 place-items-center rounded-lg", file.failed ? "bg-destructive/10 text-destructive" : "bg-brand-violet/12 text-brand-lavender")}>
          {file.failed ? <AlertTriangle className="size-4" /> : <Icon className="size-4" />}
        </span>
      )}
      <span className="min-w-0">
        <span data-chip-name className="block truncate text-[12.5px] text-foreground/90">
          {file.name}
        </span>
        <span data-chip-note className={cn("block truncate text-[11px]", file.failed ? "text-destructive" : "text-muted-foreground")}>
          {uploading ? labels.preparing : file.note}
        </span>
      </span>
      {uploading ? (
        <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-label={labels.preparing} />
      ) : (
        <button type="button" onClick={() => onRemove(file.key)} aria-label={labels.removeFileNamed(file.name)} title={labels.removeFileNamed(file.name)} className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <X className="size-3.5" />
        </button>
      )}
    </div>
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
        className="@container/composer rounded-2xl bg-card/70 p-2 ring-1 ring-inset ring-border/80 backdrop-blur-xl transition-shadow focus-within:ring-brand-violet/50 focus-within:shadow-[0_0_0_4px_color-mix(in_oklab,var(--brand-violet)_12%,transparent)]"
      >
        {files.length > 0 && (
          <div className="flex flex-wrap gap-2 px-1 pt-1 pb-2">
            {files.map((p) => (
              <Chip key={p.key} file={p} labels={labels} onRemove={onRemove} />
            ))}
          </div>
        )}
        {mic?.recording ? (
          <Recording mic={mic} />
        ) : (
        <div className="flex items-end gap-1.5">
          <button type="button" onClick={() => picker.current?.click()} disabled={attachOff !== null} aria-label={attachOff ?? labels.attach} title={attachOff ?? labels.attach} className={iconButton}>
            <Paperclip className="size-[18px]" />
          </button>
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
            className="max-h-60 min-h-9 flex-1 resize-none bg-transparent px-1.5 py-2 text-[14.5px] leading-6 text-foreground outline-none placeholder:text-muted-foreground/80 disabled:cursor-not-allowed"
          />
          {mic?.available && !running && (
            <button type="button" data-action="dictate" onClick={mic.onStart} disabled={mic.sending || attachOff !== null} aria-label={mic.sending ? mic.labels.sending : mic.labels.start} title={mic.sending ? mic.labels.sending : mic.labels.start} className={iconButton}>
              {mic.sending ? <Loader2 className="size-[18px] animate-spin" /> : <Mic className="size-[18px]" />}
            </button>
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
            type="button"
            onClick={() => send(false)}
            data-action="send"
            disabled={!canSend}
            aria-label={running ? labels.queue : labels.send}
            title={running ? labels.queue : labels.send}
            className={cn(
              running
                ? "grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-xl bg-secondary text-secondary-foreground ring-1 ring-inset ring-border outline-none transition-all hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-none disabled:bg-accent disabled:text-muted-foreground"
                : "h-9 shrink-0 cursor-pointer place-items-center rounded-xl bg-gradient-to-br from-primary-from to-primary-to text-primary-foreground outline-none transition-all hover:from-primary-hover-from hover:to-primary-hover-to focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-none disabled:bg-accent disabled:text-muted-foreground",
              !running && "grid w-9",
            )}
          >
            {running ? <ListPlus className="size-[18px]" /> : <ArrowUp className="size-[18px]" />}
          </button>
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
