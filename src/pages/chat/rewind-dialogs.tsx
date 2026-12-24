import { useEffect, useState } from "react";
import { Check, FileText, Loader2 } from "lucide-react";

import { t } from "@/i18n";
import type { RewindMode, RewindPreview } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

function fileName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

function FileList({ files }: { files: string[] }) {
  const L = t.chat.rewind;
  const shown = files.slice(0, 6);
  return (
    <ul className="space-y-1 rounded-lg bg-background/50 p-2 ring-1 ring-inset ring-border/60">
      {shown.map((path) => (
        <li key={path} className="flex items-center gap-2 px-1.5 py-0.5 text-[12.5px]" title={path}>
          <FileText className="size-3.5 shrink-0 text-brand-lavender" />
          <span className="truncate font-medium text-foreground/90">{fileName(path)}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground">{path}</span>
        </li>
      ))}
      {files.length > shown.length && <li className="px-1.5 text-[11.5px] text-muted-foreground">{L.more(files.length - shown.length)}</li>}
    </ul>
  );
}

function Choice({ selected, title, note, onSelect }: { selected: boolean; title: string; note: string; onSelect: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-3 py-2.5 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "bg-brand-violet/[0.08] ring-brand-violet/40" : "ring-border/60 hover:bg-accent/40",
      )}
    >
      <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full ring-1 ring-inset", selected ? "bg-primary-from text-primary-foreground ring-primary-from" : "ring-border")}>{selected && <Check className="size-3" />}</span>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-foreground">{title}</span>
        <span className="block text-[12px] leading-5 text-muted-foreground">{note}</span>
      </span>
    </button>
  );
}

export function RewindDialog({ preview, onConfirm, onClose }: { preview: RewindPreview | null; onConfirm: (mode: RewindMode) => Promise<void>; onClose: () => void }) {
  const L = t.chat.rewind;
  const files = preview?.files ?? [];
  const [mode, setMode] = useState<RewindMode>("both");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMode(files.length > 0 ? "both" : "chat");
    setBusy(false);
  }, [preview, files.length]);

  return (
    <Dialog open={preview !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-[520px]">
        <div className="space-y-4 p-6">
          <div>
            <DialogTitle>{L.title}</DialogTitle>
            <DialogDescription className="mt-1.5 text-[13px] leading-5">{L.body(preview?.messages ?? 0)}</DialogDescription>
          </div>
          {files.length > 0 && (
            <div role="radiogroup" aria-label={L.title} className="space-y-1.5">
              <Choice selected={mode === "both"} onSelect={() => setMode("both")} title={L.both} note={L.bothNote} />
              <Choice selected={mode === "chat"} onSelect={() => setMode("chat")} title={L.chat} note={L.chatNote} />
              <Choice selected={mode === "files"} onSelect={() => setMode("files")} title={L.files} note={L.filesNote} />
            </div>
          )}
          {files.length > 0 && mode !== "chat" && (
            <div className="space-y-1.5">
              <p className="text-[12px] font-medium text-foreground/85">{L.restoring(files.length)}</p>
              <FileList files={files} />
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              {t.common.cancel}
            </Button>
            <Button
              onClick={() => {
                setBusy(true);
                void onConfirm(mode).finally(() => setBusy(false));
              }}
              disabled={busy}
            >
              {busy && <Loader2 className="animate-spin" />} {mode === "files" ? L.confirmFiles : L.confirm}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RetryDialog({ files, onConfirm, onClose }: { files: string[] | null; onConfirm: (restoreFiles: boolean) => void; onClose: () => void }) {
  const L = t.chat.rewind;
  return (
    <Dialog open={files !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[520px]">
        <div className="space-y-4 p-6">
          <div>
            <DialogTitle>{L.retryTitle}</DialogTitle>
            <DialogDescription className="mt-1.5 text-[13px] leading-5">{L.retryBody(files?.length ?? 0)}</DialogDescription>
          </div>
          {files && <FileList files={files} />}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={onClose}>
              {t.common.cancel}
            </Button>
            <Button variant="outline" onClick={() => onConfirm(false)}>
              {L.keepFiles}
            </Button>
            <Button onClick={() => onConfirm(true)}>{L.restoreFiles}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
