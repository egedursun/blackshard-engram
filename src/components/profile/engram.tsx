import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Check, FileArchive, FolderOpen, Loader2, LockKeyhole, ShieldCheck, Upload } from "lucide-react";

import { api, toBackendError, type EngramEstimate, type Profile } from "@/lib/api";
import { suggestedEngramName, useEngramProgress } from "@/lib/engram";
import { formatBytes, formatRelative } from "@/lib/format";
import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { NewPasswordFields, PasswordInput, newPasswordValid } from "@/components/ui/password-input";
import { Section } from "@/components/ui/section";
import { Toggle } from "@/components/chat/toggle";

import { EngramDialogHeader, EngramTransferProgress, FieldMessage, baseName } from "./engram-shared";
import { useAction } from "@/lib/use-action";
import { InlineError } from "@/components/ui/inline-error";
import { isRemote } from "@/lib/preview-flag";

type ExportStep = { kind: "password" } | { kind: "running"; path: string } | { kind: "done"; path: string } | { kind: "failed"; message: string };

export function EngramExportDialog({ open, profile, estimate, onClose }: { open: boolean; profile: Profile; estimate: EngramEstimate | null; onClose: (exported: boolean) => void }) {
  const [step, setStep] = useState<ExportStep>({ kind: "password" });
  const [password, setPassword] = useState("");
  const [filePassword, setFilePassword] = useState("");
  const [fileConfirm, setFileConfirm] = useState("");
  const [includeAfter, setIncludeAfter] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const canceller = useAction();
  const transfer = useEngramProgress("export", step.kind === "running");
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRequested = useRef(false);

  useEffect(() => {
    if (open) {
      setStep({ kind: "password" });
      setPassword("");
      setFilePassword("");
      setFileConfirm("");
      setError(null);
      setChecking(false);
      setCancelling(false);
    }
  }, [open]);

  const running = step.kind === "running" || checking;
  const ready = password.length > 0 && newPasswordValid(filePassword, fileConfirm);

  function forget() {
    setPassword("");
    setFilePassword("");
    setFileConfirm("");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || running) return;
    setChecking(true);
    setError(null);
    let path: string | null;
    try {
      await api.engramVerify(password, filePassword);
    } catch (err) {
      setError(toBackendError(err).message);
      setPassword("");
      setChecking(false);
      requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    try {
      path = await api.engramPickSave(suggestedEngramName(profile.displayName));
    } catch (err) {
      setError(toBackendError(err).message);
      setChecking(false);
      return;
    }
    setChecking(false);
    if (!path) return;
    cancelRequested.current = false;
    setCancelling(false);
    setStep({ kind: "running", path });
    try {
      await api.engramExport(path, password, filePassword, includeAfter);
      forget();
      setStep({ kind: "done", path });
    } catch (err) {
      const message = toBackendError(err).message;
      setCancelling(false);
      if (cancelRequested.current) setStep({ kind: "password" });
      else setStep({ kind: "failed", message });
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

  async function reveal(path: string) {
    try {
      await api.engramReveal(path);
    } catch (err) {
      setStep({ kind: "failed", message: toBackendError(err).message });
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !running && onClose(step.kind === "done")}>
      <DialogContent className="max-w-[560px]" hideClose={running} onInteractOutside={(e) => running && e.preventDefault()} onEscapeKeyDown={(e) => running && e.preventDefault()}>
        <div className="min-h-0 space-y-6 overflow-y-auto px-8 pt-8 pb-7 scrollbar-thin">
          {step.kind === "done" ? (
            <>
              <EngramDialogHeader icon={Check} title={t.engram.export.doneTitle} description={t.engram.export.doneBody} />
              <div className="flex items-center gap-3 rounded-xl bg-background/50 px-4 py-3 ring-1 ring-inset ring-border/70">
                <FileArchive className="size-5 shrink-0 text-brand-cyan" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium text-foreground" title={step.path}>
                    {baseName(step.path)}
                  </p>
                  <p className="text-[12px] text-muted-foreground tabular-nums">{transfer.total > 0 ? formatBytes(transfer.total) : estimate ? t.engram.approx(formatBytes(estimate.bytes)) : ""}</p>
                </div>
              </div>
              <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
                {!isRemote && (
                  <Button variant="outline" onClick={() => void reveal(step.path)}>
                  <FolderOpen /> {t.engram.export.reveal}
                </Button>
                )}
                <Button onClick={() => onClose(true)}>{t.common.close}</Button>
              </div>
            </>
          ) : step.kind === "failed" ? (
            <>
              <EngramDialogHeader icon={AlertTriangle} tone="danger" title={t.engram.export.failedTitle} description={step.message} />
              <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
                <Button variant="ghost" onClick={() => onClose(false)}>
                  {t.common.close}
                </Button>
                <Button onClick={() => setStep({ kind: "password" })}>{t.common.retry}</Button>
              </div>
            </>
          ) : step.kind === "running" ? (
            <>
              <EngramDialogHeader icon={FileArchive} title={t.engram.export.runningTitle} description={baseName(step.path)} />
              <EngramTransferProgress op="export" transfer={transfer} onCancel={() => void cancel()} cancelling={cancelling} cancelError={canceller.error} />
            </>
          ) : (
            <form onSubmit={submit} className="space-y-6">
              <EngramDialogHeader icon={FileArchive} title={t.engram.export.title} description={t.engram.export.body} />
              <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-[12.5px] text-foreground/85">
                {Object.values(t.engram.export.includes).map((item) => (
                  <li key={item} className="flex items-center gap-2">
                    <Check className="size-3.5 shrink-0 text-success" aria-hidden="true" /> {item}
                  </li>
                ))}
              </ul>
              <Toggle checked={includeAfter} onChange={setIncludeAfter} label={t.engram.export.afterLabel} description={t.engram.export.afterHint} disabled={checking} className="rounded-xl bg-muted/30 p-3 ring-1 ring-inset ring-border/60" />
              <div className="space-y-2">
                <label htmlFor="engram-export-password" className="block text-[12.5px] font-medium text-muted-foreground">
                  {t.engram.export.passwordLabel}
                </label>
                <PasswordInput
                  ref={inputRef}
                  id="engram-export-password"
                  autoFocus
                  placeholder={t.engram.password}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  invalid={error !== null}
                  disabled={checking}
                  autoComplete="current-password"
                  className="h-11"
                />
                <FieldMessage error={error} hint={t.engram.export.passwordHint} />
              </div>
              <div className="space-y-2">
                <NewPasswordFields
                  idPrefix="engram-file-password"
                  label={t.engram.export.filePasswordLabel}
                  value={filePassword}
                  confirm={fileConfirm}
                  onChange={(next) => {
                    setFilePassword(next);
                    if (error) setError(null);
                  }}
                  onConfirmChange={setFileConfirm}
                  disabled={checking}
                />
                <p className="text-[12px] leading-5 text-muted-foreground">{t.engram.export.lockHint}</p>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-4 max-md:flex-col-reverse max-md:items-stretch">
                <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground tabular-nums max-md:justify-center">
                  <ShieldCheck className="size-3.5 shrink-0 text-success" aria-hidden="true" />
                  {estimate ? t.engram.export.estimate(formatBytes(estimate.bytes)) : t.engram.measuring}
                </p>
                <Button type="submit" disabled={!ready || checking} className="shrink-0">
                  {checking ? <Loader2 className="animate-spin" /> : <LockKeyhole />} {t.engram.export.submit}
                </Button>
              </div>
            </form>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function EngramSection({ profile }: { profile: Profile }) {
  const [estimate, setEstimate] = useState<EngramEstimate | null>(null);
  const [open, setOpen] = useState(false);
  const alive = useRef(true);
  const measure = useAction();
  const { run } = measure;

  const refresh = useCallback(() => {
    void run(() => api.engramEstimate().then((next) => alive.current && setEstimate(next)));
  }, [run]);

  useEffect(() => {
    alive.current = true;
    refresh();
    return () => {
      alive.current = false;
    };
  }, [refresh]);

  return (
    <Section title={t.engram.section.title} description={t.engram.section.description}>
      <div className="flex items-center justify-between gap-6 rounded-xl bg-background/30 px-4 py-3.5 ring-1 ring-inset ring-border/60 max-md:flex-col max-md:items-stretch max-md:gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-cyan/10 text-brand-cyan ring-1 ring-inset ring-brand-cyan/20">
            <FileArchive className="size-[18px]" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[14px] font-medium text-foreground">{estimate?.lastExport ? t.engram.section.lastExport(formatRelative(estimate.lastExport)) : t.engram.section.never}</p>
            {estimate ? (
              <p className="text-[12px] text-muted-foreground tabular-nums">{t.engram.section.stats(estimate.files, formatBytes(estimate.bytes))}</p>
            ) : measure.error ? (
              <InlineError message={t.engram.unmeasured} onRetry={refresh} />
            ) : (
              <p className="text-[12px] text-muted-foreground tabular-nums">{t.engram.measuring}</p>
            )}
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)} className="shrink-0 max-md:h-10">
          <Upload /> {t.engram.section.action}
        </Button>
      </div>
      <EngramExportDialog
        open={open}
        profile={profile}
        estimate={estimate}
        onClose={(exported) => {
          setOpen(false);
          if (exported) refresh();
        }}
      />
    </Section>
  );
}
