import { useMemo } from "react";
import { Loader2, WifiOff } from "lucide-react";

import { Composer as ComposerView, type ComposerFile, type ComposerHint, type ComposerLabels } from "../ui/chat/composer";
import { extOf } from "../ui/chat/media";
import { size, type Pending } from "./controller";
import { useController, usePanel, useTr } from "./hooks";
import { modKey, shiftKey } from "./keys";
import { say, type Key, type Lang } from "./strings";
import { rememberPreview } from "./work";

const PACKAGES = ["zip", "gz", "tar", "7z", "rar", "tgz"];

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
  const note = p.error ? say(lang, p.error) || tr("chipFailed") : `${tr(kindKey(p.name, p.mime))} · ${size(p.size)}`;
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
  if (offline)
    return (
      <span data-composer-offline className="inline-flex min-w-0 items-center gap-1.5 text-warning">
        <WifiOff className="size-3 shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate" title={tr("composerOffline")}>
          {tr("composerOffline")}
        </span>
      </span>
    );
  const line = uploading
    ? tr("statusUploading")
    : sending
      ? tr("statusSending")
      : answering?.stopping
        ? tr("stopping")
        : answering
          ? `${here ? tr("answering") : tr("answeringElsewhere")}${queued ? ` · ${tr("statusQueued", { n: queued })}` : ""}`
          : "";
  if (!line) return null;
  return (
    <span data-composer-status className="inline-flex items-center gap-1.5 text-foreground/75">
      {(sending || uploading || answering) && <Loader2 className="size-3 shrink-0 animate-spin text-brand-cyan" aria-hidden="true" />}
      {line}
    </span>
  );
}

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
  const running = answering !== null;
  const labels: ComposerLabels = useMemo(
    () => ({
      placeholder: block ? tr(block) : tr("placeholder"),
      label: tr("placeholder"),
      attach: tr("attach"),
      send: tr("send"),
      queue: tr("queueAdd"),
      sendNow: tr("sendNow"),
      sendNowHint: tr("sendNowHint"),
      stop: tr("stop"),
      stopping: tr("stopping"),
      removeFile: tr("removeFile"),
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
            { keys: ["Esc"], label: tr("hintStop") },
          ]
        : [
            { keys: ["↵"], label: tr("hintSend") },
            { keys: [shiftKey(), "↵"], label: tr("hintLine") },
          ],
    [running, tr],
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
      onFiles={(f) => void c.attach(f)}
      onRemove={(key) => c.unpick(Number(key))}
      files={files}
      running={answering}
      canSend={ready}
      labels={labels}
      focusKey={selected}
      hints={hints}
      status={<Status />}
      inputRef={c.setComposer}
      attachOff={attachOff}
    />
  );
}
