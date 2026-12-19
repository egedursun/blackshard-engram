import { useState, type DragEvent, type ReactNode } from "react";
import { Check, Dna, FileUp, HardDrive, Loader2, RefreshCw, Trash2, Upload, X } from "lucide-react";

import { api, toBackendError, type DnaAnalysisEvent, type DnaFile, type DnaStatus } from "@/lib/api";
import { formatBytes, formatDateTime, formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { AnalysisSteps } from "./analysis-steps";
import { InfoTip, TopicHeader } from "./topic";

import { ConfirmDeleteDialog } from "@/components/clone/confirm-delete-dialog";
import { ConsentCheck } from "@/components/clone/consent-check";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";

const CHUNK = 8 * 1024 * 1024;
const SOURCES = ["23andMe", "AncestryDNA", "MyHeritage", "FamilyTreeDNA", "LivingDNA"];

async function uploadFile(file: File, onProgress: (sent: number) => void): Promise<DnaFile> {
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

function Wrapper({ bare, title, description, children }: { bare?: boolean; title: string; description: string; children: ReactNode }) {
  if (!bare) {
    return (
      <Section title={title} description={description}>
        {children}
      </Section>
    );
  }
  return (
    <div className="space-y-8">
      <TopicHeader title={title} lead={description} />
      {children}
    </div>
  );
}

function statusTone(status: DnaFile["status"]): "cyan" | "violet" | "outline" | "destructive" {
  return status === "done" ? "cyan" : status === "running" ? "violet" : status === "failed" ? "destructive" : "outline";
}

interface Props {
  files: DnaFile[];
  best: string | null;
  progress: Record<string, DnaAnalysisEvent>;
  started: Record<string, number>;
  ready: boolean;
  status?: DnaStatus | null;
  onStatus?: (status: DnaStatus) => void;
  bare?: boolean;
  onChanged: () => void;
}

export function FilesSection({ files, best, progress, started, ready, status, onStatus, bare, onChanged }: Props) {
  const F = t.dna.files;
  const [consent, setConsent] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState<{ name: string; sent: number; total: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<DnaFile | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const blocked = !consent || sending !== null || picking;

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
    setPicking(true);
    try {
      const result = await api.dnaPick();
      setErrors(result.errors);
      if (result.added.length > 0) onChanged();
    } catch (err) {
      setErrors([toBackendError(err).message]);
    } finally {
      setPicking(false);
    }
  }

  async function removeData() {
    setConfirmRemove(false);
    setRemoving(true);
    setErrors([]);
    try {
      const next = await api.dnaRemove();
      onStatus?.(next);
      onChanged();
    } catch (err) {
      setErrors([toBackendError(err).message]);
    } finally {
      setRemoving(false);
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

  const dropProps = {
    onDragOver: (e: DragEvent<HTMLDivElement>) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop: (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDragging(false);
      if (blocked) {
        if (!consent) setErrors([F.consentFirst]);
        return;
      }
      if (e.dataTransfer.files.length > 0) void addFiles(e.dataTransfer.files);
    },
  };

  const sendingRow = sending && (
    <div className="flex items-center gap-3.5 px-4 py-3.5">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
        <Loader2 className="size-[18px] animate-spin" />
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="truncate text-[14px] font-medium text-foreground">{sending.name}</p>
        <div className="flex items-center gap-3">
          <div className="h-1.5 w-56 overflow-hidden rounded-full bg-foreground/[0.08]">
            <div className="h-full rounded-full bg-brand-violet transition-[width]" style={{ width: `${sending.total ? (sending.sent / sending.total) * 100 : 0}%` }} />
          </div>
          <Text variant="caption" className="tabular-nums">{F.copying(`${formatBytes(sending.sent)} / ${formatBytes(sending.total)}`)}</Text>
        </div>
      </div>
    </div>
  );

  return (
    <Wrapper bare={bare} title={F.title} description={F.description}>
      <div className="space-y-6">
        <div className="relative flex flex-wrap items-center gap-4 overflow-hidden rounded-2xl bg-card/60 px-4 py-3.5 ring-1 ring-inset ring-brand-violet/30">
          <span className="pointer-events-none absolute -top-14 -left-10 size-36 rounded-full bg-brand-violet/20 blur-3xl" aria-hidden="true" />
          <div className="relative min-w-0 flex-1">
            <ConsentCheck checked={consent} onChange={setConsent}>
              {F.consent}
            </ConsentCheck>
          </div>
          <Button onClick={() => void pick()} disabled={blocked} className="relative shrink-0">
            {picking ? <Loader2 className="animate-spin" /> : <FileUp />} {files.length === 0 ? F.choose : F.add}
          </Button>
        </div>

        <div className="grid overflow-hidden rounded-2xl bg-card/50 ring-1 ring-inset ring-border/70 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="space-y-2 px-4 py-3.5">
            <p className="flex items-center gap-1.5 text-[12px] font-medium text-brand-cyan">
              <Check className="size-3.5" aria-hidden="true" />
              {F.guide.readsTitle}
              <InfoTip text={`${F.guide.vendors} ${F.guide.genome} ${F.guide.many}`} />
            </p>
            <p className="text-[13px] leading-6 text-foreground/85">
              {SOURCES.join(" · ")} · <span className="text-brand-lavender">{F.guide.genomeChip}</span>
            </p>
          </div>
          <div className="space-y-2 border-t border-border/60 px-4 py-3.5 md:border-t-0 md:border-l">
            <p className="flex items-center gap-1.5 text-[12px] font-medium text-brand-pink">
              <X className="size-3.5" aria-hidden="true" />
              {F.guide.notTitle}
            </p>
            <ul className="space-y-1 text-[12.5px] leading-5 text-foreground/75">
              <li>{F.guide.reports}</li>
              <li>{F.guide.others}</li>
            </ul>
          </div>
        </div>

        {errors.length > 0 && (
          <Alert tone="destructive" onDismiss={() => setErrors([])}>
            <span className="whitespace-pre-line">{errors.join("\n")}</span>
          </Alert>
        )}

        {files.length === 0 && !sending ? (
          <div
            {...dropProps}
            className={cn(
              "flex flex-wrap items-center gap-4 rounded-2xl border border-dashed px-5 py-5 transition-colors",
              dragging ? "border-brand-violet/70 bg-brand-violet/[0.08]" : "border-border/80 bg-background/20",
            )}
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-background/60 text-brand-lavender ring-1 ring-inset ring-border/70">
              <Dna className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[14.5px] font-medium text-foreground">{dragging ? F.dropActive : F.emptyTitle}</p>
              <Text variant="small">{ready ? F.emptyBody : F.emptyWaiting}</Text>
            </div>
          </div>
        ) : (
          <div {...dropProps} className={cn("overflow-hidden rounded-xl border bg-background/30 transition-colors", dragging ? "border-brand-violet/70 bg-brand-violet/[0.06]" : "border-border/70")}>
            <div className="border-b border-border/70 px-4 py-2.5">
              <Text variant="caption" className="tabular-nums">{dragging ? F.dropActive : F.count(files.length)}</Text>
            </div>
            <ul className="divide-y divide-border/50">
              {sending && <li>{sendingRow}</li>}
              {files.map((file) => {
                const live = progress[file.id];
                const running = file.status === "running" || live?.status === "running";
                const status = running ? "running" : file.status;
                const details = [file.kind ? F.kinds[file.kind] : null, file.vendor, file.sex ? F.sexes[file.sex] : null, file.genotypes ? F.genotypes(formatInteger(file.genotypes)) : null, formatBytes(file.bytes)].filter(Boolean);
                return (
                  <li key={file.id} className="flex flex-wrap items-start gap-3.5 px-4 py-3.5">
                    <span
                      className={cn(
                        "grid size-10 shrink-0 place-items-center rounded-xl ring-1 ring-inset",
                        status === "done" ? "bg-brand-violet/12 text-brand-lavender ring-brand-violet/30" : status === "failed" ? "bg-destructive/10 text-destructive ring-destructive/30" : "bg-muted/60 text-muted-foreground ring-border/70",
                      )}
                    >
                      {running ? <Loader2 className="size-[18px] animate-spin" /> : <Dna className="size-[18px]" />}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1 max-md:basis-[calc(100%-3.5rem)]">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="min-w-0 truncate text-[14px] font-medium text-foreground">{file.name}</span>
                        <Badge variant={statusTone(status)}>{F.statuses[status]}</Badge>
                        {best === file.id && <Badge variant="violet">{F.best}</Badge>}
                      </div>
                      <Text variant="caption" className="tabular-nums md:truncate">{details.join(" · ")}</Text>
                      {running && (
                        <div className="pt-1.5">
                          <AnalysisSteps event={live} startedAt={started[file.id] ?? null} />
                        </div>
                      )}
                      {file.status === "pending" && !running && <Text variant="caption">{ready ? F.queued : F.waitingData}</Text>}
                      {file.status === "failed" && file.error && <Text variant="caption" className="text-destructive">{file.error}</Text>}
                      {file.status === "done" && file.analyzedAt && (
                        <Text variant="caption" className="tabular-nums">{[formatDateTime(file.analyzedAt), file.seconds ? F.analysedIn(Math.round(file.seconds)) : null].filter(Boolean).join(" · ")}</Text>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2 max-md:basis-full max-md:pl-[3.375rem]">
                      {(file.status === "done" || file.status === "failed") && !running && (
                        <Button variant="outline" size="sm" disabled={busy === file.id} onClick={() => void act(file.id, () => api.dnaReanalyze(file.id))}>
                          <RefreshCw /> {F.reanalyze}
                        </Button>
                      )}
                      <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" disabled={running || busy === file.id} onClick={() => setConfirm(file)}>
                        <Trash2 /> {F.delete}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="flex items-center gap-2 border-t border-border/70 px-4 py-2.5 text-[12px] text-muted-foreground">
              <Upload className="size-3.5" /> {F.dropHint}
            </div>
          </div>
        )}

        {status?.dataReady && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-card/40 px-4 py-3 ring-1 ring-inset ring-border/60">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-background/60 text-muted-foreground ring-1 ring-inset ring-border/70">
              <HardDrive className="size-4" />
            </span>
            <div className="min-w-[11rem] flex-1">
              <p className="text-[13px] font-medium text-foreground">{F.data.title}</p>
              <p className="text-[12px] text-muted-foreground">{F.data.body(formatBytes(status.expectedBytes))}</p>
            </div>
            <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" disabled={removing || files.some((f) => f.status === "running" || progress[f.id]?.status === "running")} onClick={() => setConfirmRemove(true)}>
              {removing ? <Loader2 className="animate-spin" /> : <Trash2 />} {F.data.remove}
            </Button>
          </div>
        )}
      </div>
      <ConfirmDeleteDialog
        open={confirmRemove}
        title={F.data.confirmTitle}
        body={F.data.confirmBody(formatBytes(status?.expectedBytes ?? 0))}
        cancelLabel={t.dna.confirm.cancel}
        confirmLabel={F.data.remove}
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() => void removeData()}
      />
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
    </Wrapper>
  );
}
