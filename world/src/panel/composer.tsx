import { useEffect, useMemo, useRef } from "react";
import { Loader2, WifiOff } from "lucide-react";

import { Composer as ComposerView, type ComposerHint, type ComposerLabels } from "../ui/chat/composer";
import { size } from "./controller";
import { useController, usePanel, useTr } from "./hooks";
import { modKey, shiftKey } from "./keys";
import { rememberPreview } from "./work";

const drafts = new Map<number | null, string>();

export function draftFor(id: number | null): string {
  return drafts.get(id) ?? "";
}

function useDrafts() {
  const c = useController();
  const selected = usePanel((p) => p.state.selected);
  const shown = useRef<number | null>(selected);
  useEffect(() => {
    const before = shown.current;
    if (before === selected) return;
    shown.current = selected;
    const text = c.ui.draft;
    if (text.trim()) drafts.set(before, text);
    else drafts.delete(before);
    c.setDraft(drafts.get(selected) ?? "");
    drafts.delete(selected);
  }, [c, selected]);
}

function Status() {
  const tr = useTr();
  const sending = usePanel((p) => p.ui.sending);
  const answering = usePanel((p) => p.state.chat.answering);
  const here = usePanel((p) => p.state.chat.answering?.conversation_id === p.state.selected);
  const queued = usePanel((p) => p.state.chat.queued.length);
  const uploading = usePanel((p) => p.ui.pending.some((x) => !x.view));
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
  const files = useMemo(() => pending.map((p) => ({ key: p.key, name: p.name, note: size(p.size), ready: p.view !== null, preview: p.preview })), [pending]);
  const running = answering !== null;
  useDrafts();
  const labels: ComposerLabels = useMemo(
    () => ({
      placeholder: tr("placeholder"),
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
    [tr],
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
