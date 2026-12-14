import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, ArchiveRestore, Loader2, LockKeyhole } from "lucide-react";

import { api, toBackendError, type EngramPreview, type Profile } from "@/lib/api";
import { useEngramProgress } from "@/lib/engram";
import { formatBytes, formatDateTime, formatInteger, formatMemoryDate } from "@/lib/format";
import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { PasswordInput } from "@/components/ui/password-input";

import { EngramDialogHeader, EngramTransferProgress, FieldMessage, baseName } from "./engram-shared";
import { useAction } from "@/lib/use-action";

type ImportStep =
  | { kind: "password"; path: string }
  | { kind: "preview"; path: string; preview: EngramPreview }
  | { kind: "running"; path: string }
  | { kind: "failed"; path: string; message: string };

function PreviewCard({ preview }: { preview: EngramPreview }) {
  const s = preview.stats;
  const p = t.engram.preview;
  const facts = [
    [formatInteger(s.answers), p.answers(s.answers)],
    [formatInteger(s.memories), p.memories(s.memories)],
    [formatInteger(s.writings), p.writings(s.writings)],
    [formatInteger(s.experiences), p.experiences(s.experiences)],
    [formatInteger(s.photos), p.photos(s.photos)],
    [formatInteger(s.videos ?? 0), p.videos(s.videos ?? 0)],
    [formatInteger(s.audios ?? 0), p.audios(s.audios ?? 0)],
    [formatInteger(s.people ?? 0), p.people(s.people ?? 0)],
    [formatInteger(s.anecdotes ?? 0), p.anecdotes(s.anecdotes ?? 0)],
    [formatInteger(s.chats), p.chats(s.chats)],
    [formatInteger(s.dna ?? 0), p.dna(s.dna ?? 0)],
  ];
  return (
    <div className="space-y-4 rounded-xl bg-background/50 px-5 py-4 ring-1 ring-inset ring-border/70">
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[16px] font-semibold text-foreground" title={preview.name}>
            {preview.name}
          </p>
          <p className="text-[12px] text-muted-foreground">{preview.birthDate ? p.born(formatMemoryDate(preview.birthDate)) : p.noBirth}</p>
        </div>
        <p className="shrink-0 text-right text-[12px] text-muted-foreground">
          {formatDateTime(preview.exportedAt)}
          <br />
          <span className="tabular-nums">{formatBytes(s.bytes)}</span>
        </p>
      </div>
      <dl className="grid grid-cols-3 gap-x-4 gap-y-2.5 border-t border-border/60 pt-3.5">
        {facts.map(([value, label]) => (
          <div key={label}>
            <dt className="sr-only">{label}</dt>
            <dd className="text-[13px] text-foreground tabular-nums">
              <span className="font-semibold">{value}</span> <span className="text-muted-foreground">{label}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border/60 pt-3 text-[12px]">
        <span className={s.voice ? "text-success" : "text-muted-foreground"}>{s.voice ? p.voiceYes : p.voiceNo}</span>
        <span className={s.face ? "text-success" : "text-muted-foreground"}>{s.face ? p.faceYes : p.faceNo}</span>
        <span className={s.body ? "text-success" : "text-muted-foreground"}>{s.body ? p.bodyYes : p.bodyNo}</span>
      </p>
    </div>
  );
}

export function EngramImportDialog({ path, onClose, onImported }: { path: string | null; onClose: () => void; onImported: (profile: Profile) => void }) {
  const [step, setStep] = useState<ImportStep | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const canceller = useAction();
  const transfer = useEngramProgress("import", step?.kind === "running");
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRequested = useRef(false);

  useEffect(() => {
    if (path) {
      setStep({ kind: "password", path });
      setPassword("");
      setError(null);
      setBusy(false);
      setCancelling(false);
    } else setStep(null);
  }, [path]);

  const running = busy || step?.kind === "running";

  async function unlock(e: FormEvent) {
    e.preventDefault();
    if (!step || step.kind !== "password" || !password || busy) return;
    setBusy(true);
    setError(null);
    try {
      const preview = await api.engramInspect(step.path, password);
      setStep({ kind: "preview", path: step.path, preview });
    } catch (err) {
      setError(toBackendError(err).message);
      setPassword("");
      requestAnimationFrame(() => inputRef.current?.focus());
    } finally {
      setBusy(false);
    }
  }

  async function run() {
    if (!step || step.kind !== "preview") return;
    const target = step.path;
    cancelRequested.current = false;
    setCancelling(false);
    setStep({ kind: "running", path: target });
    try {
      const profile = await api.engramImport(target, password);
      const signed = await api.signIn(profile.id, password);
      setPassword("");
      onImported(signed);
    } catch (err) {
      const message = toBackendError(err).message;
      setCancelling(false);
      if (cancelRequested.current) setStep({ kind: "password", path: target });
      else setStep({ kind: "failed", path: target, message });
    }
  }

  async function cancel() {
    cancelRequested.current = true;
    setCancelling(true);
    if (!(await canceller.run(() => api.engramCancel()))) {
      cancelRequested.current = false;
      setCancelling(false);
    }
  }

  return (
    <Dialog open={path !== null} onOpenChange={(next) => !next && !running && onClose()}>
      <DialogContent className="max-w-[580px]" hideClose={running} onInteractOutside={(e) => running && e.preventDefault()} onEscapeKeyDown={(e) => running && e.preventDefault()}>
        <div className="min-h-0 space-y-6 overflow-y-auto px-8 pt-8 pb-7 scrollbar-thin">
          {step?.kind === "password" && (
            <form onSubmit={unlock} className="space-y-6">
              <EngramDialogHeader icon={ArchiveRestore} title={t.engram.import.title} description={baseName(step.path)} />
              <div className="space-y-2">
                <label htmlFor="engram-import-password" className="block text-[12.5px] font-medium text-muted-foreground">
                  {t.engram.import.passwordLabel}
                </label>
                <PasswordInput
                  ref={inputRef}
                  id="engram-import-password"
                  autoFocus
                  placeholder={t.engram.password}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  invalid={error !== null}
                  disabled={busy}
                  autoComplete="off"
                  className="h-11"
                />
                <FieldMessage error={error} hint={t.engram.import.passwordHint} />
              </div>
              <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
                <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
                  {t.common.cancel}
                </Button>
                <Button type="submit" disabled={!password || busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />} {busy ? t.engram.import.unlocking : t.engram.import.unlock}
                </Button>
              </div>
            </form>
          )}
          {step?.kind === "preview" && (
            <>
              <EngramDialogHeader icon={ArchiveRestore} title={t.engram.import.title} description={t.engram.import.verified} />
              <PreviewCard preview={step.preview} />
              <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
                <Button variant="ghost" onClick={onClose}>
                  {t.common.cancel}
                </Button>
                <Button onClick={() => void run()}>
                  <ArchiveRestore /> {t.engram.import.submit}
                </Button>
              </div>
            </>
          )}
          {step?.kind === "running" && (
            <>
              <EngramDialogHeader icon={ArchiveRestore} title={t.engram.import.runningTitle} description={baseName(step.path)} />
              <EngramTransferProgress op="import" transfer={transfer} onCancel={() => void cancel()} cancelling={cancelling} cancelError={canceller.error} />
            </>
          )}
          {step?.kind === "failed" && (
            <>
              <EngramDialogHeader icon={AlertTriangle} tone="danger" title={t.engram.import.failedTitle} description={step.message} />
              <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
                <Button variant="ghost" onClick={onClose}>
                  {t.common.close}
                </Button>
                <Button onClick={() => setStep({ kind: "password", path: step.path })}>{t.common.retry}</Button>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
