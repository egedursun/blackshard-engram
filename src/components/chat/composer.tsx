import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, ArrowUp, AudioLines, Check, File, FileText, Film, Loader2, Mic, MicOff, Package, Paperclip, Square, X } from "lucide-react";

import { locale, t } from "@/i18n";
import { api, fileUrl, toBackendError, type ChatAttachment } from "@/lib/api";
import { formatClock } from "@/lib/format";
import { PcmRecorder } from "@/lib/recorder";
import { cn } from "@/lib/utils";
import { setOrbSource } from "@/brain/live";
import { adoptNewChatDraft, readDraft, updateDraft, useDraft, type Pending } from "./composer-drafts";

const MAX_ATTACHMENTS = 10;
const MAX_FILE_BYTES = 500 * 1024 * 1024;
const LONG_DOCUMENT = 30_000;
const CUT_LIMIT = 300_000;

const iconButton = "grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";

function placeholderHeight(el: HTMLTextAreaElement): number {
  if (el.value || !el.placeholder || el.clientWidth === 0) return 0;
  const style = getComputedStyle(el);
  const probe = document.createElement("div");
  probe.textContent = el.placeholder;
  Object.assign(probe.style, {
    position: "absolute",
    visibility: "hidden",
    pointerEvents: "none",
    boxSizing: "border-box",
    width: `${el.clientWidth}px`,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    letterSpacing: style.letterSpacing,
    lineHeight: style.lineHeight,
    padding: style.padding,
  });
  document.body.appendChild(probe);
  const height = probe.offsetHeight;
  probe.remove();
  return height;
}

function revoke(list: Pending[]) {
  list.forEach((x) => x.preview && URL.revokeObjectURL(x.preview));
}

function discard(sessionId: string | null, list: Pending[]) {
  if (!sessionId) return;
  list.forEach((x) => {
    if (x.status === "ready" && x.attachment) api.discardChatAttachment(sessionId, x.attachment.id).catch(() => undefined);
  });
}

function sizeError(file: File): string | null {
  if (file.size > MAX_FILE_BYTES) return t.chat.composer.fileTooLarge;
  return null;
}

function attachmentNote(p: Pending, clipped: boolean): string {
  const L = t.chat.composer;
  if (p.status === "uploading") return L.preparing;
  if (p.status === "error") return p.error ?? L.attachFailed;
  const a = p.attachment;
  if (!a) return "";
  if (a.kind === "image") return L.image;
  if (a.kind === "video" || a.kind === "audio" || a.kind === "package" || a.kind === "file") return L[a.kind];
  const chars = a.chars ?? 0;
  const extra = clipped ? L.willClip : a.truncated ? L.truncated : chars > LONG_DOCUMENT ? L.readInParts : null;
  return extra ? `${L.chars(chars)} · ${extra}` : L.chars(chars);
}

export function Composer({
  sessionId,
  running,
  disabled,
  disabledReason,
  canRecord,
  recordCheckFailed = false,
  onRecordCheck,
  onSend,
  onStop,
  ensureSession,
  documentsEnabled = true,
  onOpenTools,
  prefill,
  placeholder,
  sendLabel,
}: {
  sessionId: string | null;
  running: boolean;
  disabled: boolean;
  disabledReason: string | null;
  canRecord: boolean;
  recordCheckFailed?: boolean;
  onRecordCheck?: () => void;
  onSend: (text: string, attachments: string[]) => Promise<boolean>;
  onStop: () => void;
  ensureSession: () => Promise<string | null>;
  documentsEnabled?: boolean;
  onOpenTools?: () => void;
  prefill?: { text: string; seq: number } | null;
  placeholder?: string;
  sendLabel?: string;
}) {
  const L = t.chat.composer;
  const hintId = useId();
  const { text, pending } = useDraft(sessionId);
  const [recording, setRecording] = useState<null | { elapsed: number; level: number[] }>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<PcmRecorder | null>(null);
  const previousSession = useRef<string | null>(sessionId);
  const sessionRef = useRef<string | null>(sessionId);
  sessionRef.current = sessionId;
  const mounted = useRef(true);
  const pendingRef = useRef<Pending[]>(pending);
  pendingRef.current = pending;
  const textRef = useRef(text);
  textRef.current = text;
  const setText = (value: string) => updateDraft(sessionRef.current, (draft) => ({ ...draft, text: value }));
  const setPending = (session: string | null, change: (list: Pending[]) => Pending[]) => updateDraft(session, (draft) => ({ ...draft, pending: change(draft.pending) }));
  const gate = useRef({ disabled, running, sending: false });
  gate.current = { disabled, running, sending: gate.current.sending };

  useEffect(() => {
    if (!prefill) return;
    setText(prefill.text);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }, [prefill]);

  const listening = recording !== null || transcribing || text.trim().length > 0;
  useEffect(() => {
    setOrbSource("composer", listening ? 1 : 0);
  }, [listening]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      setOrbSource("composer", 0);
      void recorderRef.current?.cancel();
    };
  }, []);

  useEffect(() => {
    const previous = previousSession.current;
    previousSession.current = sessionId;
    if (previous === sessionId) return;
    if (previous === null && sessionId !== null) adoptNewChatDraft(sessionId);
    setError(null);
    if (recorderRef.current?.isRecording) {
      void recorderRef.current.cancel();
      setRecording(null);
    }
  }, [sessionId]);

  const shownPlaceholder = transcribing ? L.transcribing : (disabledReason ?? placeholder ?? L.placeholder);
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "0px";
      el.style.height = `${Math.min(Math.max(el.scrollHeight, placeholderHeight(el)), 240)}px`;
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, shownPlaceholder]);

  const isClipped = (a: ChatAttachment) => a.kind === "document" && !documentsEnabled && (a.chars ?? 0) > CUT_LIMIT;
  const clippedNames = pending.filter((p) => p.status === "ready" && p.attachment && isClipped(p.attachment)).map((p) => p.name);
  const clipNote = L.clipped(CUT_LIMIT.toLocaleString(locale()));
  const uploading = pending.some((p) => p.status === "uploading");
  const ready = pending.filter((p) => p.status === "ready" && p.attachment);
  const canSend = !disabled && !running && !sending && !uploading && !transcribing && (text.trim().length > 0 || ready.length > 0);

  async function addFiles(files: FileList | File[]) {
    setError(null);
    const all = Array.from(files);
    if (all.length === 0) return;
    const room = Math.max(0, MAX_ATTACHMENTS - pendingRef.current.length);
    const list = all.slice(0, room);
    if (list.length < all.length) setError(L.tooMany(MAX_ATTACHMENTS));
    if (list.length === 0) return;
    const sid = sessionId ?? (await ensureSession());
    if (!sid) return;
    for (const file of list) {
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const tooBig = sizeError(file);
      if (tooBig) {
        setPending(sid, (p) => [...p, { key, name: file.name, status: "error", error: tooBig }]);
        continue;
      }
      const preview = file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined;
      setPending(sid, (p) => [...p, { key, name: file.name, status: "uploading", preview }]);
      api
        .chatAttach(sid, file)
        .then((attachment) => {
          if (readDraft(sid).pending.some((x) => x.key === key)) setPending(sid, (p) => p.map((x) => (x.key === key ? { ...x, status: "ready", attachment } : x)));
          else api.discardChatAttachment(sid, attachment.id).catch(() => undefined);
        })
        .catch((err) => setPending(sid, (p) => p.map((x) => (x.key === key ? { ...x, status: "error", error: toBackendError(err).message } : x))));
    }
  }

  function remove(key: string) {
    discard(sessionId, pendingRef.current.filter((x) => x.key === key));
    revoke(pendingRef.current.filter((x) => x.key === key));
    setPending(sessionId, (p) => p.filter((x) => x.key !== key));
  }

  async function submit(override?: string) {
    const body = (override ?? textRef.current).trim();
    const current = pendingRef.current;
    const attached = current.filter((p) => p.status === "ready" && p.attachment);
    const g = gate.current;
    if (g.disabled || g.running || g.sending || current.some((p) => p.status === "uploading")) return;
    if (!body && attached.length === 0) return;
    const origin = sessionRef.current;
    gate.current.sending = true;
    setSending(true);
    setError(null);
    let ok = false;
    try {
      ok = await onSend(body, attached.map((p) => p.attachment!.id));
    } catch (err) {
      if (mounted.current) setError(toBackendError(err).message);
    } finally {
      gate.current.sending = false;
      if (mounted.current) setSending(false);
    }
    if (!ok) return;
    const sent = new Set(attached.map((p) => p.key));
    revoke(attached);
    for (const session of new Set([origin, sessionRef.current])) {
      updateDraft(session, (draft) => ({ text: draft.text.trim() === body ? "" : draft.text, pending: draft.pending.filter((x) => !sent.has(x.key)) }));
    }
    textareaRef.current?.focus();
  }

  async function startRecording() {
    setError(null);
    const recorder = recorderRef.current ?? new PcmRecorder();
    recorderRef.current = recorder;
    try {
      await recorder.start({
        onTick: (tick) => setRecording({ elapsed: tick.elapsedMs, level: tick.history.slice(-48) }),
        onLimitReached: () => void finishRecording(),
      });
      setRecording({ elapsed: 0, level: [] });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setRecording(null);
    }
  }

  async function cancelRecording() {
    setRecording(null);
    await recorderRef.current?.cancel();
  }

  async function finishRecording() {
    const recorder = recorderRef.current;
    if (!recorder?.isRecording) return;
    const session = sessionRef.current;
    setRecording(null);
    setTranscribing(true);
    try {
      const samples = await recorder.stop();
      const transcript = (await api.transcribeClip(samples)).trim();
      if (!transcript) return;
      const combined = [readDraft(session).text.trim(), transcript].filter(Boolean).join(" ");
      updateDraft(session, (draft) => ({ ...draft, text: combined }));
      if (!mounted.current || sessionRef.current !== session) return;
      textRef.current = combined;
      await submit(combined);
    } catch (err) {
      if (mounted.current) setError(toBackendError(err).message);
    } finally {
      if (mounted.current) setTranscribing(false);
    }
  }

  return (
    <div
      className="rounded-2xl bg-card/70 p-2 ring-1 ring-inset ring-border/80 backdrop-blur-xl transition-shadow focus-within:ring-brand-violet/50 focus-within:shadow-[0_0_0_4px_color-mix(in_oklab,var(--brand-violet)_12%,transparent)]"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length === 0) return;
        e.preventDefault();
        if (!disabled) void addFiles(e.dataTransfer.files);
      }}
    >
      {pending.length > 0 && (
        <div className="flex flex-wrap gap-2 px-1 pt-1 pb-2">
          {pending.map((p) => {
            const clipped = Boolean(p.attachment && isClipped(p.attachment));
            return (
              <div key={p.key} className={cn("group relative flex items-center gap-2 rounded-xl bg-background/60 py-1.5 pr-2 pl-1.5 ring-1 ring-inset", p.status === "error" ? "max-w-[300px] ring-destructive/40" : "max-w-[240px] ring-border/70")} title={p.error ? `${p.name} · ${p.error}` : p.name}>
                {p.preview || p.attachment?.kind === "image" ? (
                  <img src={p.preview ?? fileUrl(p.attachment!.path)} alt="" className="size-9 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", p.status === "error" ? "bg-destructive/10 text-destructive" : "bg-brand-violet/12 text-brand-lavender")}>
                    {p.status === "error" ? <AlertTriangle className="size-4" /> : p.attachment?.kind === "video" ? <Film className="size-4" /> : p.attachment?.kind === "audio" ? <AudioLines className="size-4" /> : p.attachment?.kind === "package" ? <Package className="size-4" /> : p.attachment?.kind === "file" ? <File className="size-4" /> : <FileText className="size-4" />}
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate text-[12.5px] text-foreground/90">{p.name}</span>
                  <span className={cn("block truncate text-[11px]", p.status === "error" ? "text-destructive" : clipped ? "text-warning" : "text-muted-foreground")}>{attachmentNote(p, clipped)}</span>
                </span>
                {p.status === "uploading" ? (
                  <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-label={L.preparing} />
                ) : (
                  <button type="button" onClick={() => remove(p.key)} aria-label={L.removeAttachment(p.name)} title={L.removeAttachment(p.name)} className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {clippedNames.length > 0 && (
        <div className="mx-1 mb-2 flex items-start gap-2.5 rounded-lg bg-warning/[0.07] px-3 py-2 ring-1 ring-inset ring-warning/25">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
          <p className="min-w-0 flex-1 text-[12px] leading-5 text-foreground/85">
            {clipNote.before}
            <span className="font-medium">{clippedNames.join(", ")}</span>
            {clipNote.after}
          </p>
          {onOpenTools && (
            <button type="button" onClick={onOpenTools} className="shrink-0 cursor-pointer text-[12px] font-medium text-brand-lavender outline-none hover:underline focus-visible:underline">
              {L.openTools}
            </button>
          )}
        </div>
      )}

      {recording ? (
        <div className="flex items-center gap-3 px-2 py-1.5">
          <span className="relative flex size-2.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-destructive/60" />
            <span className="relative inline-flex size-2.5 rounded-full bg-destructive" />
          </span>
          <span className="text-[13px] tabular-nums text-foreground/90">{formatClock(recording.elapsed)}</span>
          <div className="flex h-8 min-w-0 flex-1 items-center gap-[2px] overflow-hidden" aria-hidden="true">
            {recording.level.map((v, i) => (
              <span key={i} className="w-[3px] shrink-0 rounded-full bg-brand-cyan/70" style={{ height: `${Math.max(12, Math.min(100, v * 160))}%` }} />
            ))}
          </div>
          <button type="button" onClick={() => void cancelRecording()} aria-label={L.discardRecording} title={L.discardRecording} className="grid size-9 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none ring-1 ring-inset ring-border transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring">
            <X className="size-4" />
          </button>
          <button type="button" onClick={() => void finishRecording()} aria-label={L.transcribeAndSend} title={L.transcribeAndSend} className="grid size-9 cursor-pointer place-items-center rounded-full bg-gradient-to-br from-primary-from to-primary-to text-primary-foreground outline-none transition-[filter] hover:from-primary-hover-from hover:to-primary-hover-to focus-visible:ring-2 focus-visible:ring-ring">
            <Check className="size-4" />
          </button>
        </div>
      ) : (
        <div className="flex items-end gap-1.5">
          <button type="button" onClick={() => fileRef.current?.click()} disabled={disabled || pending.length >= MAX_ATTACHMENTS} aria-label={L.attach} title={L.attach} className={iconButton}>
            <Paperclip className="size-[18px]" />
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            className="hidden"
            tabIndex={-1}
            onChange={(e) => {
              if (e.target.files) void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files);
              if (files.length > 0 && !disabled) {
                e.preventDefault();
                void addFiles(files);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              } else if (e.key === "Escape" && running) {
                e.preventDefault();
                onStop();
              }
            }}
            placeholder={shownPlaceholder}
            aria-label={placeholder ?? L.placeholder}
            aria-describedby={hintId}
            disabled={disabled || transcribing}
            className="max-h-60 min-h-9 flex-1 resize-none bg-transparent px-1.5 py-2 text-[14.5px] leading-6 text-foreground outline-none placeholder:text-muted-foreground/80 disabled:cursor-not-allowed"
          />
          {canRecord && !running && (
            <button type="button" onClick={() => void startRecording()} disabled={disabled || transcribing || sending} aria-label={transcribing ? L.transcribing : L.record} title={transcribing ? L.transcribing : L.record} className={iconButton}>
              {transcribing ? <Loader2 className="size-[18px] animate-spin" /> : <Mic className="size-[18px]" />}
            </button>
          )}
          {!canRecord && recordCheckFailed && !running && (
            <button type="button" onClick={onRecordCheck} aria-label={L.recordCheckFailed} title={L.recordCheckFailed} className={cn(iconButton, "text-destructive")}>
              <MicOff className="size-[18px]" />
            </button>
          )}
          {running ? (
            <button type="button" onClick={onStop} aria-label={L.stop} title={L.stop} className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl bg-foreground text-background outline-none transition-transform hover:scale-[1.04] focus-visible:ring-2 focus-visible:ring-ring">
              <Square className="size-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void submit()}
              disabled={!canSend}
              aria-label={sendLabel ?? L.send}
              title={sendLabel ?? L.send}
              className={cn("h-9 shrink-0 cursor-pointer place-items-center rounded-xl bg-gradient-to-br from-primary-from to-primary-to text-primary-foreground outline-none transition-all hover:from-primary-hover-from hover:to-primary-hover-to focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-none disabled:bg-accent disabled:text-muted-foreground", sendLabel ? "flex items-center gap-1.5 px-3 text-[12.5px] font-medium" : "grid w-9")}
            >
              {sending ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-[18px]" />}
              {sendLabel && <span>{sendLabel}</span>}
            </button>
          )}
        </div>
      )}
      <span id={hintId} className="sr-only">
        {disabledReason ?? L.newLineHint}
      </span>
      {error && (
        <p className="px-2 pt-1.5 pb-0.5 text-[12px] text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
