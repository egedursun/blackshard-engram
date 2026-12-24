import { useEffect, useState } from "react";
import { FileText, Loader2, Undo2 } from "lucide-react";

import type { MessageView } from "../protocol";
import { Button } from "../ui/button";
import { ShowMoreButton } from "../ui/show-more";
import { Choice } from "../ui/fields";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { InlineError } from "../ui/inline-error";
import { IconButton } from "../ui/chat/controls";
import { changed, controls, type RewindMode, type RewindPreview } from "./controls-api";
import { useControlWords } from "./controls-words";
import { useController, usePanel } from "./hooks";
import { problemOf, sayProblem } from "./library-api";

export const SHOWN_FILES = 6;

function fileName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

function FileList({ files }: { files: string[] }) {
  const w = useControlWords().rewind;
  const [all, setAll] = useState(false);
  const shown = all ? files : files.slice(0, SHOWN_FILES);
  return (
    <ul data-rewind-files className="space-y-1 rounded-lg bg-background/50 p-2 ring-1 ring-inset ring-border/60">
      {shown.map((path) => (
        <li key={path} className="flex items-start gap-2 px-1.5 py-0.5 text-[12.5px]">
          <FileText className="mt-0.5 size-3.5 shrink-0 text-brand-lavender" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block font-medium [overflow-wrap:anywhere] text-foreground/90">{fileName(path)}</span>
            <span className="block font-mono text-[11px] [overflow-wrap:anywhere] text-muted-foreground">{path}</span>
          </span>
        </li>
      ))}
      {files.length > shown.length && (
        <li>
          <ShowMoreButton data-rewind-more expanded={false} onClick={() => setAll(true)} className="px-1.5">
            {w.more(files.length - shown.length)}
          </ShowMoreButton>
        </li>
      )}
    </ul>
  );
}

export function RewindDialog({ preview, onConfirm, onClose }: { preview: RewindPreview | null; onConfirm: (mode: RewindMode) => Promise<void>; onClose: () => void }) {
  const w = useControlWords().rewind;
  const lang = usePanel((p) => p.ui.lang);
  const files = preview?.files ?? [];
  const [mode, setMode] = useState<RewindMode>("both");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setMode(files.length > 0 ? "both" : "chat");
    setBusy(false);
    setError(null);
  }, [preview, files.length]);
  return (
    <Dialog open={preview !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-[520px]">
        <div data-rewind-dialog className="space-y-4 p-6">
          <div className="pr-8">
            <DialogTitle>{w.title}</DialogTitle>
            <DialogDescription className="mt-1.5 text-[13px] leading-5">{w.body(preview?.messages ?? 0)}</DialogDescription>
          </div>
          {files.length > 0 && (
            <div role="radiogroup" aria-label={w.modes} data-rewind-modes className="grid gap-1.5">
              <Choice selected={mode === "both"} onSelect={() => setMode("both")} title={w.both} note={w.bothNote} />
              <Choice selected={mode === "chat"} onSelect={() => setMode("chat")} title={w.chat} note={w.chatNote} />
              <Choice selected={mode === "files"} onSelect={() => setMode("files")} title={w.files} note={w.filesNote} />
            </div>
          )}
          {files.length > 0 && mode !== "chat" && (
            <div className="space-y-1.5">
              <p className="text-[12px] font-medium text-foreground/85">{w.restoring(files.length)}</p>
              <FileList files={files} />
            </div>
          )}
          <InlineError message={error} />
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              {w.cancel}
            </Button>
            <Button
              data-rewind-confirm
              onClick={() => {
                setBusy(true);
                setError(null);
                onConfirm(mode).catch((err) => {
                  setBusy(false);
                  setError(sayProblem(problemOf(err), lang));
                });
              }}
              disabled={busy}
            >
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />} {mode === "files" ? w.confirmFiles : w.confirm}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RewindButton({ m }: { m: MessageView }) {
  const c = useController();
  const w = useControlWords().rewind;
  const lang = usePanel((p) => p.ui.lang);
  const answering = usePanel((p) => p.state.chat.answering !== null);
  const [preview, setPreview] = useState<RewindPreview | null>(null);
  const [asking, setAsking] = useState(false);
  if (m.role !== "person" || m.status === "queued") return null;
  const ask = () => {
    if (asking) return;
    setAsking(true);
    controls.rewindPreview(m.message_id).then(
      (found) => {
        setAsking(false);
        setPreview(found);
      },
      (err) => {
        setAsking(false);
        c.toast({ tone: "error", title: w.failed, body: sayProblem(problemOf(err), lang) });
      },
    );
  };
  const confirm = async (mode: RewindMode) => {
    const done = await controls.rewind(m.message_id, mode);
    setPreview(null);
    changed("background");
    if (mode !== "files") {
      await c.select(m.conversation_id);
      c.reuse(done.text);
    }
    if (done.restored.length > 0) c.toast({ tone: "success", title: w.restored(done.restored.length) });
  };
  return (
    <>
      <IconButton label={answering ? `${w.here} · ${w.busy}` : w.here} onClick={ask} disabled={answering || asking}>
        <Undo2 className="size-3.5" aria-hidden="true" />
      </IconButton>
      <RewindDialog preview={preview} onConfirm={confirm} onClose={() => setPreview(null)} />
    </>
  );
}
