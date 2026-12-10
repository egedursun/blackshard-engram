import { useRef, useState, type DragEvent } from "react";
import { FileUp, Loader2, RefreshCw, Trash2, Upload } from "lucide-react";

import { api, toBackendError, type DnaAnalysisEvent, type DnaFile } from "@/lib/api";
import { formatBytes, formatDateTime, formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { ConfirmDeleteDialog } from "@/components/clone/confirm-delete-dialog";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";

const CHUNK = 8 * 1024 * 1024;

export async function uploadFile(file: File, onProgress: (sent: number) => void): Promise<DnaFile> {
  const token = await api.dnaUploadBegin();
  try {
    for (let offset = 0; offset < file.size; offset += CHUNK) {
      const slice = new Uint8Array(await file.slice(offset, offset + CHUNK).arrayBuffer());
      await api.dnaUploadChunk(token, slice);
      onProgress(Math.min(file.size, offset + CHUNK));
    }
    return await api.dnaUploadFinish(token, file.name);
  } catch (err) {
    void api.dnaUploadAbort(token).catch(() => undefined);
    throw err;
  }
}

function stageText(stage: string | null): string {
  return (stage && (t.dna.files.stages as Record<string, string>)[stage]) || t.dna.files.stageFallback;
}

function statusTone(status: DnaFile["status"]): "success" | "violet" | "outline" | "destructive" {
  return status === "done" ? "success" : status === "running" ? "violet" : status === "failed" ? "destructive" : "outline";
}

interface Props {
  files: DnaFile[];
  best: string | null;
  progress: Record<string, DnaAnalysisEvent>;
  ready: boolean;
  onChanged: () => void;
}

export function FilesSection({ files, best, progress, ready, onChanged }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState<{ name: string; sent: number; total: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<DnaFile | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function addFiles(list: FileList | File[]) {
    setErrors([]);
    const failed: string[] = [];
    for (const file of Array.from(list)) {
      setSending({ name: file.name, sent: 0, total: file.size });
      try {
        await uploadFile(file, (sent) => setSending({ name: file.name, sent, total: file.size }));
      } catch (err) {
        failed.push(`${file.name}: ${toBackendError(err).message}`);
      }
    }
    setSending(null);
    setErrors(failed);
    onChanged();
  }

  async function pick() {
    setErrors([]);
    try {
      const result = await api.dnaPick();
      setErrors(result.errors);
      if (result.added.length > 0) onChanged();
    } catch (err) {
      setErrors([toBackendError(err).message]);
    }
  }

  async function act(id: string, run: () => Promise<void>) {
    setBusy(id);
    setErrors([]);
    try {
      await run();
      onChanged();
    } catch (err) {
      setErrors([toBackendError(err).message]);
    } finally {
      setBusy(null);
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length > 0 && !sending) void addFiles(e.dataTransfer.files);
  }

  return (
    <Section
      title={t.dna.files.title}
      description={t.dna.files.description}
      actions={
        <Button variant="outline" size="sm" onClick={() => void pick()} disabled={sending !== null}>
          <FileUp /> {t.dna.files.add}
        </Button>
      }
    >
      <div className="space-y-4">
        <div
          role="button"
          tabIndex={0}
          onClick={() => !sending && input.current?.click()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !sending && input.current?.click()}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) {
              e.preventDefault();
              setDragging(true);
            }
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed px-6 py-8 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand-violet/60",
            dragging ? "border-brand-violet/70 bg-brand-violet/[0.08]" : "border-border/80 bg-background/30 hover:border-brand-violet/40 hover:bg-brand-violet/[0.04]",
          )}
        >
          {sending ? (
            <>
              <Loader2 className="size-5 animate-spin text-brand-lavender" />
              <Text variant="small" className="max-w-full truncate">{sending.name}</Text>
              <div className="h-1.5 w-56 overflow-hidden rounded-full bg-foreground/[0.08]">
                <div className="h-full rounded-full bg-brand-violet transition-[width]" style={{ width: `${sending.total ? (sending.sent / sending.total) * 100 : 0}%` }} />
              </div>
              <Text variant="caption" className="tabular-nums">{`${formatBytes(sending.sent)} / ${formatBytes(sending.total)}`}</Text>
            </>
          ) : (
            <>
              <Upload className={cn("size-5", dragging ? "text-brand-lavender" : "text-muted-foreground")} />
              <Text variant="small">{dragging ? t.dna.files.dropActive : t.dna.files.dropHint}</Text>
            </>
          )}
          <input
            ref={input}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>

        {errors.length > 0 && (
          <Alert tone="destructive" onDismiss={() => setErrors([])}>
            <span className="whitespace-pre-line">{errors.join("\n")}</span>
          </Alert>
        )}

        {files.length === 0 ? (
          <Text variant="small">{t.dna.files.empty}</Text>
        ) : (
          <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl ring-1 ring-inset ring-border/70">
            {files.map((file) => {
              const live = progress[file.id];
              const running = file.status === "running" || live?.status === "running";
              const share = live?.progress ?? null;
              const details = [file.kind ? t.dna.files.kinds[file.kind] : null, file.vendor, file.sex ? t.dna.files.sexes[file.sex] : null, file.genotypes ? t.dna.files.genotypes(formatInteger(file.genotypes)) : null, formatBytes(file.bytes)].filter(Boolean);
              return (
                <li key={file.id} className="flex items-center gap-4 bg-background/30 px-4 py-3.5">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0 truncate text-[14px] font-medium text-foreground">{file.name}</span>
                      <Badge variant={statusTone(running ? "running" : file.status)}>{t.dna.files.statuses[running ? "running" : file.status]}</Badge>
                      {best === file.id && <Badge variant="cyan">{t.dna.files.best}</Badge>}
                    </div>
                    <Text variant="caption" className="truncate tabular-nums">{details.join(" · ")}</Text>
                    {running && (
                      <div className="flex items-center gap-3 pt-1">
                        <div className="h-1.5 w-48 overflow-hidden rounded-full bg-foreground/[0.08]">
                          <div className="h-full rounded-full bg-brand-violet transition-[width] duration-500" style={{ width: `${Math.round((share ?? 0) * 100)}%` }} />
                        </div>
                        <Text variant="caption">{stageText(live?.stage ?? null)}</Text>
                      </div>
                    )}
                    {file.status === "pending" && !ready && <Text variant="caption">{t.dna.files.waitingData}</Text>}
                    {file.status === "failed" && file.error && <Text variant="caption" className="text-destructive">{file.error}</Text>}
                    {file.status === "done" && file.analyzedAt && (
                      <Text variant="caption" className="tabular-nums">{[formatDateTime(file.analyzedAt), file.seconds ? t.dna.files.analysedIn(Math.round(file.seconds)) : null].filter(Boolean).join(" · ")}</Text>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {(file.status === "done" || file.status === "failed") && (
                      <Button variant="ghost" size="sm" disabled={busy === file.id} onClick={() => void act(file.id, () => api.dnaReanalyze(file.id))}>
                        <RefreshCw /> {t.dna.files.reanalyze}
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" className="hover:text-destructive" disabled={running || busy === file.id} onClick={() => setConfirm(file)}>
                      <Trash2 /> {t.dna.files.delete}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <ConfirmDeleteDialog
        open={confirm !== null}
        title={t.dna.confirm.title}
        body={t.dna.confirm.body}
        cancelLabel={t.dna.confirm.cancel}
        confirmLabel={t.dna.confirm.delete}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const target = confirm;
          setConfirm(null);
          if (target) void act(target.id, () => api.dnaDelete(target.id));
        }}
      />
    </Section>
  );
}
