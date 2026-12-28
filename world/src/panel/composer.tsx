import { useEffect, useMemo, useRef, useState } from "react";
import { Hand, Loader2, MessageCircleQuestion, WifiOff } from "lucide-react";
import { cn } from "../ui/utils";

import { Composer as ComposerView, type ComposerFile, type ComposerHint, type ComposerLabels, type Dictation } from "../ui/chat/composer";
import { canRecord, Recorder, RecorderError, type RecorderFailure } from "../ui/chat/recorder";
import { extOf } from "../ui/chat/media";
import { size, type Pending } from "./controller";
import { useController, usePanel, useTr } from "./hooks";
import { modKey, shiftKey } from "./keys";
import { say, type Key, type Lang } from "./strings";
import { rememberPreview } from "./previews";

const PACKAGES = ["zip", "gz", "tar", "7z", "rar", "tgz"];

export const LONG_DOCUMENT = 30_000;

export function kindKey(name: string, mime: string): Key {
  const ext = (extOf(name) ?? "").toLowerCase();
  if (mime.startsWith("image/")) return "chipImage";
  if (mime.startsWith("video/") || ["mp4", "mov", "webm", "mkv", "m4v"].includes(ext)) return "chipVideo";
  if (mime.startsWith("audio/") || ["mp3", "wav", "ogg", "m4a", "aac", "flac", "opus"].includes(ext)) return "chipAudio";
  if (PACKAGES.includes(ext)) return "chipPackage";
  if (mime.startsWith("text/") || mime === "application/pdf" || ["pdf", "doc", "docx", "md", "txt", "rtf", "odt", "csv", "xlsx", "pptx", "html", "json"].includes(ext)) return "chipDocument";
  return "chipFile";
}

export function chipOf(p: Pending, lang: Lang, tr: (k: Key, v?: Record<string, string | number>) => string): ComposerFile {
  const chars = p.view?.chars;
  const counted = chars != null ? (chars === 1 ? tr("charsOne") : tr("charsMany", { n: chars.toLocaleString(lang === "tr" ? "tr-TR" : "en-GB") })) : size(p.size);
  const long = chars != null && chars > LONG_DOCUMENT ? ` · ${tr("readInParts")}` : "";
  const note = p.error ? say(lang, p.error) || tr("chipFailed") : `${tr(kindKey(p.name, p.mime))} · ${counted}${long}`;
  return { key: p.key, name: p.name, note, ready: p.view !== null, preview: p.preview, mime: p.mime, failed: p.error !== null };
}

function Status() {
  const tr = useTr();
  const sending = usePanel((p) => p.ui.sending);
  const answering = usePanel((p) => p.state.chat.answering);
  const here = usePanel((p) => p.state.chat.answering?.conversation_id === p.state.selected);
  const queued = usePanel((p) => p.state.chat.queued.length);
  const uploading = usePanel((p) => p.ui.pending.some((x) => !x.view && !x.error));
  const offline = usePanel((p) => p.state.socket === "closed");
  const asked = usePanel((p) => p.state.questions.some((q) => q.conversation_id == null || q.conversation_id === p.state.selected));
  const waitingHere = usePanel((p) => (p.state.selected === null ? 0 : p.waitingIn(p.state.selected)));
  const waitingThere = usePanel((p) => p.state.approvals.some((a) => a.conversation_id != null && a.conversation_id === p.state.chat.answering?.conversation_id));
  const closed = usePanel((p) => p.state.world !== null && !p.state.world.open);
  if (offline)
    return (
      <span data-composer-offline className="inline-flex min-w-0 items-center gap-1.5 text-warning">
        <WifiOff className="size-3 shrink-0" aria-hidden="true" />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {tr("composerOffline")}
        </span>
      </span>
    );
  const waits = Boolean(answering && here && asked && !answering.stopping && !sending && !uploading);
  const approval = !waits && !uploading && !sending && answering !== null && !answering.stopping && (here ? waitingHere > 0 : waitingThere);
  const line = uploading
    ? tr("statusUploading")
    : sending
      ? tr("statusSending")
      : answering?.stopping
        ? tr("stopping")
        : waits
          ? tr("waitingAnswer")
          : approval
            ? `${here ? (waitingHere === 1 ? tr("approvalWaitOne") : tr("approvalWaitMany", { n: waitingHere })) : tr("approvalWaitElsewhere")}${queued ? ` · ${tr("statusQueued", { n: queued })}` : ""}`
            : answering
              ? `${here ? tr("answering") : tr("answeringElsewhere")}${queued ? ` · ${tr("statusQueued", { n: queued })}` : ""}`
              : closed
                ? tr("blockClosed")
                : "";
  if (!line) return null;
  return (
    <span data-composer-status data-approval-wait={approval || undefined} className={cn("inline-flex max-w-full items-center gap-1.5", approval || waits ? "text-brand-lavender" : "text-foreground/75")}>
      {waits ? (
        <MessageCircleQuestion data-composer-asked className="size-3 shrink-0" aria-hidden="true" />
      ) : approval ? (
        <Hand className="size-3 shrink-0" aria-hidden="true" />
      ) : (
        (sending || uploading || answering) && <Loader2 className="size-3 shrink-0 animate-spin text-brand-cyan" aria-hidden="true" />
      )}
      {line}
    </span>
  );
}

const MIC_ERRORS: Record<RecorderFailure, Key> = { denied: "micDenied", missing: "micMissing", busy: "micBusy", unsupported: "micUnsupported" };

function useDictation(): Dictation {
  const c = useController();
  const tr = useTr();
  const selected = usePanel((p) => p.state.selected);
  const off = usePanel((p) => p.ui.dictationOff);
  const failed = usePanel((p) => p.ui.dictationError);
  const answeringHere = usePanel((p) => p.state.chat.answering !== null && p.state.chat.answering.conversation_id === p.state.selected);
  const recorder = useRef<Recorder | null>(null);
  const [recording, setRecording] = useState<Dictation["recording"]>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [supported] = useState(() => canRecord());
  const finish = useRef<() => void>(() => undefined);
  useEffect(
    () => () => {
      recorder.current?.cancel();
      recorder.current = null;
    },
    [],
  );
  useEffect(() => {
    recorder.current?.cancel();
    setRecording(null);
    setError(null);
  }, [selected]);
  finish.current = () => {
    const r = recorder.current;
    if (!r?.recording) return;
    setRecording(null);
    setSending(true);
    void r
      .stop()
      .then((clip) => (clip ? c.dictate(clip) : undefined))
      .finally(() => setSending(false));
  };
  return {
    available: supported && off === null && !answeringHere,
    recording,
    sending,
    error: error ?? failed ?? off,
    labels: { start: tr("micStart"), discard: tr("micDiscard"), send: tr("micSend"), recording: tr("micRecording"), sending: tr("micSending") },
    onStart: () => {
      setError(null);
      c.clearDictationError();
      const r = recorder.current ?? new Recorder();
      recorder.current = r;
      if (r.busy) return;
      r.start(
        (tick) => setRecording({ elapsedMs: tick.elapsedMs, levels: tick.levels }),
        () => finish.current(),
      ).then(
        (started) => started && setRecording((x) => x ?? { elapsedMs: 0, levels: [] }),
        (e) => setError(tr(e instanceof RecorderError ? MIC_ERRORS[e.reason] : "micBusy")),
      );
    },
    onDiscard: () => {
      recorder.current?.cancel();
      setRecording(null);
    },
    onSend: () => finish.current(),
  };
}

const SHORT_BLOCK: Partial<Record<Key, Key>> = { blockConnecting: "placeholderConnecting", blockOffline: "placeholderOffline", blockClosed: "placeholderClosed", blockUploading: "placeholderUploading" };

export function Composer() {
  const c = useController();
  const tr = useTr();
  const draft = usePanel((p) => p.ui.draft);
  const ready = usePanel((p) => p.canSend());
  const attachOff = usePanel((p) => (p.canAttach() ? null : p.tr("attachWait")));
  const answering = usePanel((p) => p.state.chat.answering);
  const selected = usePanel((p) => p.state.selected);
  const pending = usePanel((p) => p.ui.pending);
  const lang = usePanel((p) => p.ui.lang);
  const block = usePanel((p) => p.sendBlock());
  const files = useMemo(() => pending.map((p) => chipOf(p, lang, tr)), [pending, lang, tr]);
  const here = answering !== null && answering.conversation_id === selected;
  const running = here;
  const waiting = usePanel((p) => (p.state.chat.answering ? p.waitingIn(p.state.chat.answering.conversation_id) : 0));
  const mic = useDictation();
  const labels: ComposerLabels = useMemo(
    () => ({
      placeholder: block ? tr(SHORT_BLOCK[block] ?? block) : tr("placeholder"),
      placeholderNarrow: block ? undefined : tr("placeholderNarrow"),
      label: tr("placeholder"),
      attach: tr("attach"),
      send: tr("send"),
      queue: tr("queueAdd"),
      sendNow: tr("sendNow"),
      sendNowHint: tr("sendNowHint"),
      stop: tr("stop"),
      stopping: tr("stopping"),
      removeFile: tr("removeFile"),
      removeFileNamed: (name: string) => tr("removeFileNamed", { name }),
      preparing: tr("preparing"),
      hint: tr("newLineHint"),
      files: tr("attachedFiles"),
    }),
    [tr, block],
  );
  const hints: ComposerHint[] = useMemo(
    () =>
      running
        ? [
            { keys: ["↵"], label: tr("hintQueue") },
            { keys: [modKey(), "↵"], label: tr("hintNow") },
            ...(waiting ? [] : [{ keys: ["Esc"], label: tr("hintStop") }]),
          ]
        : [
            { keys: ["↵"], label: tr("hintSend") },
            { keys: [shiftKey(), "↵"], label: tr("hintLine") },
          ],
    [running, waiting, tr],
  );
  return (
    <ComposerView
      value={draft}
      onChange={(v) => c.setDraft(v)}
      onSend={(now) => {
        for (const p of c.ui.pending) if (p.view && p.preview) rememberPreview(p.view.attachment_id, p.preview);
        const sent = c.send(now);
        if (!sent && c.state.socket !== "open" && c.ui.draft.trim()) c.toast({ tone: "error", title: tr("sendOffline"), body: tr("sendOfflineBody") });
        return sent;
      }}
      onStop={() => c.stop()}
      onEscape={() => c.escapeStop()}
      onFiles={(f) => void c.attach(f)}
      onRemove={(key) => c.unpick(Number(key))}
      files={files}
      running={here ? answering : null}
      canSend={ready}
      labels={labels}
      focusKey={selected}
      hints={hints}
      status={<Status />}
      inputRef={c.setComposer}
      attachOff={attachOff}
      mic={mic}
    />
  );
}
