import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, CloudDownload, Coins, Loader2, LockKeyhole, Plus, Trash2 } from "lucide-react";

import { api, toBackendError, type CollectiveCard, type CollectivePrices, type Profile } from "@/lib/api";
import { formatBytes, formatCredits, formatDateTime } from "@/lib/format";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Progress } from "@/components/ui/progress";
import { BuyCreditsDialog } from "@/pages/collective/buy-credits-dialog";
import { CreditChip } from "@/pages/collective/credit-chip";
import { RemoveCopyDialog } from "@/pages/collective/remove-copy-dialog";

import { EngramDialogHeader, FieldMessage } from "./engram-shared";

type Step = { kind: "form" } | { kind: "card"; card: CollectiveCard } | { kind: "running"; card: CollectiveCard } | { kind: "failed"; card: CollectiveCard; message: string };

const GB = 1024 ** 3;

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-[13.5px] font-medium text-foreground tabular-nums">{value}</dd>
    </div>
  );
}

export function CollectiveOpenDialog({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: (profile: Profile) => void }) {
  const O = t.collective.open;
  const [step, setStep] = useState<Step>({ kind: "form" });
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prices, setPrices] = useState<CollectivePrices | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [buying, setBuying] = useState(false);
  const [removing, setRemoving] = useState(false);
  const running = busy || step.kind === "running";
  const openedId = step.kind === "form" ? null : step.card.id;

  useEffect(() => {
    if (!open) return;
    setStep({ kind: "form" });
    setId("");
    setPassword("");
    setError(null);
    setBusy(false);
    setProgress(null);
    api.collectivePrices().then(setPrices, () => setPrices(null));
  }, [open]);

  useEffect(() => {
    if (step.kind !== "running") return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    const target = step.card.id;
    api
      .onCollectiveDownload((p) => p.id === target && setProgress({ done: p.done, total: p.total }))
      .then((fn) => {
        if (cancelled) fn();
        else stop = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [step]);

  function close() {
    if (running) return;
    if (openedId) void api.collectiveOpenClose(openedId).catch(() => undefined);
    setPassword("");
    onClose();
  }

  async function unlock(e: FormEvent) {
    e.preventDefault();
    if (!id.trim() || !password || busy) return;
    setBusy(true);
    setError(null);
    try {
      setStep({ kind: "card", card: await api.collectiveOpen(id.trim(), password) });
    } catch (err) {
      setError(toBackendError(err).message);
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  async function download(card: CollectiveCard) {
    setProgress(null);
    setError(null);
    setStep({ kind: "running", card });
    try {
      const profile = await api.collectiveOpenDownload(card.id);
      const signed = await api.signIn(profile.id, password);
      setPassword("");
      onImported(signed);
    } catch (err) {
      setStep({ kind: "failed", card, message: toBackendError(err).message });
    }
  }

  async function refreshCard(target: string) {
    try {
      const card = await api.collectiveOpen(target, password);
      setStep((current) => (current.kind === "card" ? { kind: "card", card } : current));
    } catch (err) {
      setError(toBackendError(err).message);
    }
  }

  const cost = (card: CollectiveCard) => (prices ? Math.ceil((card.bytes / GB) * prices.trafficMicroPerGb) : null);
  const short = (card: CollectiveCard) => {
    const needed = cost(card);
    return needed !== null && card.balance !== null && card.balance.availableMicro < needed;
  };
  const pct = progress && progress.total > 0 ? (progress.done / progress.total) * 100 : 0;

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && close()}>
        <DialogContent className="max-w-[560px]" hideClose={running} onInteractOutside={(e) => running && e.preventDefault()} onEscapeKeyDown={(e) => running && e.preventDefault()}>
          <div className="min-h-0 space-y-6 overflow-y-auto px-8 pt-8 pb-7 scrollbar-thin">
            {step.kind === "form" && (
              <form onSubmit={unlock} className="space-y-5">
                <EngramDialogHeader icon={CloudDownload} title={O.title} description={O.description} />
                <div className="space-y-2">
                  <label htmlFor="collective-open-id" className="block text-[12.5px] font-medium text-muted-foreground">
                    {O.id}
                  </label>
                  <Input id="collective-open-id" autoFocus value={id} onChange={(e) => setId(e.target.value)} placeholder={O.idPlaceholder} autoComplete="off" spellCheck={false} className="h-11 font-mono" disabled={busy} />
                </div>
                <div className="space-y-2">
                  <label htmlFor="collective-open-password" className="block text-[12.5px] font-medium text-muted-foreground">
                    {O.password}
                  </label>
                  <PasswordInput
                    id="collective-open-password"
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
                  <FieldMessage error={error} />
                </div>
                <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
                  <Button type="button" variant="ghost" onClick={close} disabled={busy}>
                    {t.common.cancel}
                  </Button>
                  <Button type="submit" disabled={!id.trim() || !password || busy}>
                    {busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />} {O.submit}
                  </Button>
                </div>
              </form>
            )}

            {step.kind === "card" && (
              <>
                <EngramDialogHeader icon={step.card.deleted ? AlertTriangle : CloudDownload} tone={step.card.deleted ? "danger" : "brand"} title={step.card.name ?? O.deleted} description={step.card.deleted ? O.deletedBody : O.downloadBody} />
                <div className="rounded-xl bg-background/50 px-5 py-4 ring-1 ring-inset ring-border/70">
                  <p className="font-mono text-[12px] break-all text-muted-foreground">{step.card.id}</p>
                  {!step.card.deleted && (
                    <dl className="mt-3.5 grid grid-cols-2 gap-4 border-t border-border/60 pt-3.5">
                      <Fact label={O.lastSync} value={step.card.lastSyncAt ? formatDateTime(step.card.lastSyncAt) : "—"} />
                      <Fact label={O.size} value={formatBytes(step.card.bytes)} />
                    </dl>
                  )}
                </div>
                {!step.card.deleted && cost(step.card) !== null && (
                  <div className={cn("space-y-3 rounded-xl px-5 py-4 ring-1 ring-inset", short(step.card) ? "bg-brand-pink/[0.05] ring-brand-pink/30" : "bg-brand-violet/[0.06] ring-brand-violet/25")}>
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-medium text-foreground">{O.cost}</p>
                        <p className="text-[11.5px] leading-4 text-muted-foreground">{O.costHint}</p>
                      </div>
                      <CreditChip micro={cost(step.card) ?? 0} size="lg" tone={short(step.card) ? "need" : "brand"} />
                    </div>
                    <div className="flex items-center justify-between gap-4 border-t border-border/50 pt-3">
                      <p className="text-[13px] text-muted-foreground">{O.balance}</p>
                      <CreditChip micro={step.card.balance?.availableMicro ?? 0} size="lg" tone="plain" />
                    </div>
                    {short(step.card) && (
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/50 pt-3">
                        <p className="text-[12.5px] leading-5 text-foreground">{O.missing(<CreditChip key="missing" micro={(cost(step.card) ?? 0) - (step.card.balance?.availableMicro ?? 0)} tone="need" />)}</p>
                        <Button onClick={() => setBuying(true)} className="shrink-0">
                          <Plus /> {t.collective.credit.topUp}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
                {error && (
                  <p role="alert" className="text-[12.5px] leading-5 text-destructive">
                    {error}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-4">
                  <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setRemoving(true)}>
                    <Trash2 /> {O.remove}
                  </Button>
                  <div className="flex flex-wrap gap-2">
                    {!step.card.deleted && (
                      <>
                        {!short(step.card) && (
                          <Button variant="outline" onClick={() => setBuying(true)}>
                            <Coins /> {t.collective.credit.topUp}
                          </Button>
                        )}
                        <Button onClick={() => void download(step.card)} disabled={short(step.card) || cost(step.card) === null}>
                          <CloudDownload /> {O.downloadFor(t.collective.credits(formatCredits(cost(step.card) ?? 0)))}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </>
            )}

            {step.kind === "running" && (
              <>
                <EngramDialogHeader icon={CloudDownload} title={O.downloading} description={step.card.name ?? step.card.id} />
                <div className="space-y-2" aria-live="polite">
                  <Progress value={pct} />
                  <p className="flex justify-between text-[12px] text-muted-foreground tabular-nums">
                    <span>{progress ? `${formatBytes(progress.done)} / ${formatBytes(progress.total)}` : t.common.loading}</span>
                    <span>{Math.floor(pct)}%</span>
                  </p>
                  <p className="text-[12px] leading-5 text-muted-foreground">{O.resumes}</p>
                </div>
              </>
            )}

            {step.kind === "failed" && (
              <>
                <EngramDialogHeader icon={AlertTriangle} tone="danger" title={O.failed} description={step.message} />
                <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
                  <Button variant="ghost" onClick={close}>
                    {t.common.close}
                  </Button>
                  <Button onClick={() => void download(step.card)}>{t.common.retry}</Button>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {step.kind === "card" && (
        <>
          <BuyCreditsDialog
            open={buying}
            target={{ start: (pkg, waive) => api.collectiveOpenPurchase(step.card.id, pkg, waive), custom: (n) => api.collectiveOpenTopUp(step.card.id, n) }}
            onClose={() => setBuying(false)}
            onPaid={() => void refreshCard(step.card.id)}
          />
          <RemoveCopyDialog
            profileId={step.card.id}
            authenticated
            open={removing}
            onClose={() => setRemoving(false)}
            onRemoved={() => {
              setRemoving(false);
              setPassword("");
              onClose();
            }}
          />
        </>
      )}
    </>
  );
}
