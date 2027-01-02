import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, ArrowLeft, Check, ChevronRight, CloudDownload, Coins, Fingerprint, HardDrive, History, KeyRound, LifeBuoy, Loader2, LockKeyhole, MailCheck, Plus, Server, ShieldCheck, Trash2, type LucideIcon } from "lucide-react";

import { api, toBackendError, type CollectiveCard, type CollectivePrices, type CollectiveRecoveredCopy, type Profile } from "@/lib/api";
import { formatBytes, formatCredits, formatDateTime } from "@/lib/format";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ShardGlowIcon } from "@/components/shard-glow-icon";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Progress } from "@/components/ui/progress";
import { BuyCreditsDialog } from "@/pages/collective/buy-credits-dialog";
import { CreditChip } from "@/pages/collective/credit-chip";
import { RemoveCopyDialog } from "@/pages/collective/remove-copy-dialog";
import { EmailCodeFlow } from "@/pages/collective/email-code";
import { CollectiveServerDialog } from "@/pages/collective/collective-server-dialog";
import { InternalBalanceNote } from "@/pages/collective/internal-balance-note";
import { hostOf, useCheckout, useCollectiveServer } from "@/pages/collective/use-server";

import { EngramDialogHeader, FieldMessage } from "./engram-shared";

type Step = { kind: "form" } | { kind: "find" } | { kind: "pick"; copies: CollectiveRecoveredCopy[] } | { kind: "card"; card: CollectiveCard } | { kind: "running"; card: CollectiveCard } | { kind: "downloaded"; card: CollectiveCard; profile: Profile; sourceRemoved: boolean } | { kind: "failed"; card: CollectiveCard; message: string };

const GB = 1024 ** 3;

function CollectiveHeader({ title, description }: { title: string; description: string }) {
  return (
    <div className="relative flex items-start gap-4">
      <span className="group grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-violet/25 via-brand-violet/10 to-brand-cyan/15 ring-1 ring-inset ring-brand-violet/35 shadow-[0_10px_30px_-14px_var(--brand-violet)]">
        <ShardGlowIcon icon={CloudDownload} className="size-[22px]" lit />
      </span>
      <div className="min-w-0 pr-8 pt-0.5">
        <DialogTitle className="text-[18px]">{title}</DialogTitle>
        <DialogDescription className="mt-1 break-words">{description}</DialogDescription>
      </div>
    </div>
  );
}

function ServerLine({ url, onChange }: { url: string; onChange: () => void }) {
  const S = t.collective.server;
  return (
    <p className="relative -mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 pl-16 text-[12.5px] leading-5 text-muted-foreground max-sm:pl-0">
      <Server className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{S.row}:</span>
      <span className="min-w-0 truncate text-foreground" title={url}>
        {hostOf(url)}
      </span>
      <span aria-hidden="true">·</span>
      <Button type="button" variant="link" size="sm" onClick={onChange} className="h-auto p-0 text-[12.5px]">
        {S.change}
      </Button>
    </p>
  );
}

function Fact({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3 px-5 py-3 [&+&]:border-l [&+&]:border-border/60">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent/60 text-muted-foreground ring-1 ring-inset ring-border/60">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <dt className="text-[11.5px] text-muted-foreground">{label}</dt>
        <dd className="text-[13.5px] font-medium text-foreground tabular-nums">{value}</dd>
      </div>
    </div>
  );
}

export function CopyActions({ card, cost, internal, error, onBuy, onRemove, onDownload }: { card: CollectiveCard; cost: number | null; internal: boolean; error: string | null; onBuy: () => void; onRemove: () => void; onDownload: () => void }) {
  const O = t.collective.open;
  const short = cost !== null && card.balance !== null && card.balance.availableMicro < cost;
  return (
    <>
      {!card.deleted && cost !== null && (
        <div className={cn("space-y-3 rounded-xl px-5 py-4 ring-1 ring-inset", short ? "bg-brand-pink/[0.05] ring-brand-pink/30" : "bg-brand-violet/[0.06] ring-brand-violet/25")}>
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[13.5px] font-medium text-foreground">{O.cost}</p>
              <p className="text-[11.5px] leading-4 text-muted-foreground">{O.costHint}</p>
            </div>
            <CreditChip micro={cost ?? 0} size="lg" tone={short ? "need" : "brand"} />
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-border/50 pt-3">
            <p className="text-[13px] text-muted-foreground">{O.balance}</p>
            <CreditChip micro={card.balance?.availableMicro ?? 0} size="lg" tone="plain" />
          </div>
          {short && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/50 pt-3">
              <p className="text-[12.5px] leading-5 text-foreground">{O.missing(<CreditChip key="missing" micro={(cost ?? 0) - (card.balance?.availableMicro ?? 0)} tone="need" />)}</p>
              {!internal && (
                <Button onClick={onBuy} className="shrink-0">
                  <Plus /> {t.collective.credit.topUp}
                </Button>
              )}
            </div>
          )}
          {internal && <InternalBalanceNote layout="compact" className="border-t border-border/50 pt-3" />}
        </div>
      )}
      {error && (
        <p role="alert" className="text-[12.5px] leading-5 text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-4">
        <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={onRemove}>
          <Trash2 /> {O.remove}
        </Button>
        <div className="flex flex-wrap gap-2">
          {!card.deleted && (
            <>
              {!short && !internal && (
                <Button variant="outline" onClick={onBuy}>
                  <Coins /> {t.collective.credit.topUp}
                </Button>
              )}
              <Button onClick={onDownload} disabled={short || cost === null}>
                <CloudDownload /> {O.downloadFor(t.collective.credits(formatCredits(cost ?? 0)))}
              </Button>
            </>
          )}
        </div>
      </div>
    </>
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
  const [choosing, setChoosing] = useState(false);
  const { server } = useCollectiveServer();
  const serverUrl = server?.url ?? null;
  const checkout = useCheckout(open && serverUrl !== null);
  const internal = checkout === "internal";
  const serverLine = serverUrl ? <ServerLine url={serverUrl} onChange={() => setChoosing(true)} /> : null;
  const [removing, setRemoving] = useState(false);
  const [recovered, setRecovered] = useState(false);
  const [pickPassword, setPickPassword] = useState("");
  const [revealing, setRevealing] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, CollectiveCard | "no">>({});
  const revealedNone = Object.keys(revealed).length > 0 && !Object.values(revealed).some((r) => r !== "no");
  const running = busy || step.kind === "running";
  const openedId = "card" in step ? step.card.id : null;

  useEffect(() => {
    if (!open) return;
    setStep({ kind: "form" });
    setId("");
    setPassword("");
    setError(null);
    setBusy(false);
    setProgress(null);
    setRecovered(false);
    setPickPassword("");
    setRevealed({});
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
    void api.collectiveRecoveryFinish().catch(() => undefined);
    setPassword("");
    onClose();
  }

  async function unlock(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (id.length !== 32) return document.getElementById("collective-open-id")?.focus();
    if (!password) return document.getElementById("collective-open-password")?.focus();
    setBusy(true);
    setError(null);
    try {
      setStep({ kind: "card", card: await api.collectiveOpen(id.trim(), password, recovered) });
    } catch (err) {
      setError(toBackendError(err).message);
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  async function reveal(e: FormEvent) {
    e.preventDefault();
    if (!pickPassword) return document.getElementById("collective-reveal-password")?.focus();
    setRevealing(true);
    setError(null);
    try {
      const found = await api.collectiveRecoveryReveal(pickPassword);
      setRevealed(Object.fromEntries(found.map((r) => [r.id, r.card ?? "no"])));
      setError(found.find((r) => r.error)?.error ?? null);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setRevealing(false);
    }
  }

  function choose(card: CollectiveCard) {
    for (const [other, found] of Object.entries(revealed)) {
      if (other !== card.id && found !== "no") void api.collectiveOpenClose(other).catch(() => undefined);
    }
    setId(card.id);
    setRecovered(true);
    setPassword(pickPassword);
    setPickPassword("");
    setRevealed({});
    setStep({ kind: "card", card });
  }

  function pickManually(target: string) {
    setId(target);
    setRecovered(true);
    setPassword("");
    setStep({ kind: "form" });
    window.setTimeout(() => document.getElementById("collective-open-password")?.focus(), 0);
  }

  async function download(card: CollectiveCard) {
    setProgress(null);
    setError(null);
    setStep({ kind: "running", card });
    try {
      const profile = await api.collectiveOpenDownload(card.id);
      setStep({ kind: "downloaded", card, profile, sourceRemoved: false });
    } catch (err) {
      setStep({ kind: "failed", card, message: toBackendError(err).message });
    }
  }

  async function enter(profile: Profile) {
    setBusy(true);
    setError(null);
    try {
      const signed = await api.signIn(profile.id, password);
      if (openedId) void api.collectiveOpenClose(openedId).catch(() => undefined);
      void api.collectiveRecoveryFinish().catch(() => undefined);
      setPassword("");
      onImported(signed);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setBusy(false);
    }
  }

  async function refreshCard(target: string) {
    try {
      const card = await api.collectiveOpen(target, password, recovered);
      setStep((current) => (current.kind === "card" ? { kind: "card", card } : current));
    } catch (err) {
      setError(toBackendError(err).message);
    }
  }

  const cost = (card: CollectiveCard) => (prices ? Math.ceil((card.bytes / GB) * prices.trafficMicroPerGb) : null);
  const pct = progress && progress.total > 0 ? (progress.done / progress.total) * 100 : 0;

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && close()}>
        <DialogContent className="max-w-[560px]" hideClose={running} onInteractOutside={(e) => running && e.preventDefault()} onEscapeKeyDown={(e) => running && e.preventDefault()}>
          <div className="relative min-h-0 space-y-6 overflow-y-auto px-8 pt-8 pb-7 scrollbar-thin">
            <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-violet/70 to-transparent" />
            <span aria-hidden="true" className="pointer-events-none absolute -top-24 -left-16 size-56 rounded-full bg-brand-violet/[0.13] blur-3xl" />
            <span aria-hidden="true" className="pointer-events-none absolute -top-20 right-0 size-44 rounded-full bg-brand-cyan/[0.07] blur-3xl" />
            {step.kind === "form" && server && !serverUrl && (
              <div className="space-y-5">
                <CollectiveHeader title={O.title} description={O.description} />
                <div className="flex flex-col items-center gap-3 rounded-2xl bg-background/40 px-6 py-8 text-center ring-1 ring-inset ring-border/60">
                  <span className="grid size-12 place-items-center rounded-2xl bg-gradient-to-br from-brand-violet/25 via-brand-violet/10 to-brand-cyan/15 ring-1 ring-inset ring-brand-violet/35">
                    <Server className="size-5 text-brand-lavender" aria-hidden="true" />
                  </span>
                  <p className="text-[13.5px] text-foreground">{t.collective.server.openFirst}</p>
                  <Button onClick={() => setChoosing(true)}>
                    <Server /> {t.collective.server.choose}
                  </Button>
                </div>
              </div>
            )}

            {step.kind === "form" && !(server && !serverUrl) && (
              <form onSubmit={unlock} className="space-y-5">
                <CollectiveHeader title={O.title} description={O.description} />
                {serverLine}
                <div className="space-y-2">
                  <label htmlFor="collective-open-id" className="block text-[12.5px] font-medium text-muted-foreground">
                    {O.id}
                  </label>
                  <div className="relative">
                    <Fingerprint className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-lavender" aria-hidden="true" />
                    <Input
                      id="collective-open-id"
                      autoFocus
                      value={id}
                      onChange={(e) => {
                        setId(e.target.value.toLowerCase().replace(/[^0-9a-f]/g, "").slice(0, 32));
                        setRecovered(false);
                      }}
                      placeholder={O.idPlaceholder}
                      autoComplete="off"
                      spellCheck={false}
                      className="h-11 pr-16 pl-10 font-mono tracking-wide"
                      disabled={busy}
                      aria-describedby="collective-open-id-hint"
                    />
                    <span className={cn("pointer-events-none absolute top-1/2 right-3.5 flex -translate-y-1/2 items-center gap-1 text-[11.5px] tabular-nums", id.length === 32 ? "text-success" : "text-muted-foreground")}>
                      {id.length === 32 ? <Check className="size-3.5" /> : null}
                      {id.length}/32
                    </span>
                  </div>
                  {recovered ? (
                    <p id="collective-open-id-hint" className="flex items-center gap-1.5 text-[12px] leading-5 text-success">
                      <MailCheck className="size-3.5" aria-hidden="true" /> {O.foundByEmail}
                    </p>
                  ) : (
                    <p id="collective-open-id-hint" className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px] leading-5 text-muted-foreground">
                      {O.idHint}
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setStep({ kind: "find" });
                        }}
                        className="flex cursor-pointer items-center gap-1.5 text-brand-lavender underline-offset-2 hover:underline"
                      >
                        <LifeBuoy className="size-3.5" /> {O.dontKnow}
                      </button>
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <label htmlFor="collective-open-password" className="block text-[12.5px] font-medium text-muted-foreground">
                    {O.password}
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute top-[22px] left-3.5 z-10 size-4 -translate-y-1/2 text-brand-lavender" aria-hidden="true" />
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
                      placeholder={O.passwordPlaceholder}
                      className="h-11 pl-10"
                    />
                  </div>
                  {error && <FieldMessage error={error} />}
                </div>
                <div className="flex items-start gap-2.5 rounded-xl bg-brand-cyan/[0.05] px-3.5 py-3 ring-1 ring-inset ring-brand-cyan/20">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-cyan" aria-hidden="true" />
                  <p className="text-[12px] leading-5 text-muted-foreground">{O.trust}</p>
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <Button type="button" variant="ghost" onClick={close} disabled={busy} className="h-10">
                    {t.common.cancel}
                  </Button>
                  <Button type="submit" disabled={busy} className="h-10 px-5">
                    {busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />} {O.submit}
                  </Button>
                </div>
              </form>
            )}

            {step.kind === "find" && (
              <div className="space-y-5">
                <CollectiveHeader title={O.findTitle} description={O.findBody} />
                {serverLine}
                <EmailCodeFlow
                  idPrefix="collective-find"
                  emailLabel={t.collective.recovery.email}
                  emailHint={O.findHint}
                  codeHint={t.collective.recovery.codeHint}
                  onSend={(email) => api.collectiveRecoveryStart(email)}
                  onVerify={async (email, code) => {
                    await api.collectiveRecoveryVerify(email, code);
                    setStep({ kind: "pick", copies: await api.collectiveRecoveryCopies() });
                  }}
                />
                <div className="flex justify-start border-t border-border/60 pt-4">
                  <Button variant="ghost" onClick={() => setStep({ kind: "form" })}>
                    <ArrowLeft /> {O.knowId}
                  </Button>
                </div>
              </div>
            )}

            {step.kind === "pick" && (
              <div className="space-y-5">
                <CollectiveHeader title={O.pickTitle} description={O.pickBody} />
                {serverLine}
                {step.copies.length === 0 ? (
                  <p className="rounded-xl bg-background/50 px-4 py-6 text-center text-[13px] text-muted-foreground ring-1 ring-inset ring-border/70">{O.noCopies}</p>
                ) : (
                  <>
                    <form onSubmit={(e) => void reveal(e)} className="space-y-2">
                      <label htmlFor="collective-reveal-password" className="block text-[12.5px] font-medium text-muted-foreground">
                        {O.revealPassword}
                      </label>
                      <div className="flex gap-2 max-sm:flex-col [&>*:first-child]:flex-1">
                        <PasswordInput id="collective-reveal-password" autoFocus value={pickPassword} onChange={(e) => setPickPassword(e.target.value)} disabled={revealing} autoComplete="off" placeholder={O.passwordPlaceholder} className="h-10" />
                        <Button type="submit" disabled={revealing} className="h-10 shrink-0">
                          {revealing ? <Loader2 className="animate-spin" /> : <KeyRound />} {O.reveal}
                        </Button>
                      </div>
                    </form>
                    {revealedNone && <p className="text-[12.5px] leading-5 text-muted-foreground">{O.revealNone}</p>}
                    <ul className="space-y-2">
                      {step.copies.map((copy) => {
                        const found = revealed[copy.id];
                        const card = found && found !== "no" ? found : null;
                        return (
                          <li key={copy.id}>
                            <button
                              type="button"
                              onClick={() => (card ? choose(card) : pickManually(copy.id))}
                              className={cn(
                                "group flex w-full cursor-pointer items-center gap-3.5 rounded-xl px-4 py-3 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                                card ? "bg-brand-violet/[0.08] ring-brand-violet/40 hover:bg-brand-violet/[0.13]" : found === "no" ? "bg-background/30 ring-border/50 opacity-70 hover:opacity-100" : "bg-background/50 ring-border/70 hover:bg-brand-violet/[0.07] hover:ring-brand-violet/35",
                              )}
                            >
                              <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg ring-1 ring-inset", card ? "bg-brand-violet/20 text-brand-lavender ring-brand-violet/40" : "bg-brand-violet/12 text-brand-lavender ring-brand-violet/25")}>
                                {card ? <Check className="size-4" aria-hidden="true" /> : <History className="size-4" aria-hidden="true" />}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13.5px] font-medium text-foreground">{card?.name ?? (copy.lastSyncAt ? O.syncedAt(formatDateTime(copy.lastSyncAt)) : O.neverSynced)}</span>
                                <span className="flex flex-wrap items-center gap-x-2 text-[11.5px] text-muted-foreground tabular-nums">
                                  {card && copy.lastSyncAt && (
                                    <>
                                      <span>{O.syncedAt(formatDateTime(copy.lastSyncAt))}</span>
                                      <span aria-hidden="true" className="size-0.5 rounded-full bg-muted-foreground/60" />
                                    </>
                                  )}
                                  <span>{formatBytes(copy.bytes)}</span>
                                  <span aria-hidden="true" className="size-0.5 rounded-full bg-muted-foreground/60" />
                                  <code className="font-mono">{copy.id.slice(0, 8)}…</code>
                                  {found === "no" && (
                                    <>
                                      <span aria-hidden="true" className="size-0.5 rounded-full bg-muted-foreground/60" />
                                      <span>{O.notThisPassword}</span>
                                    </>
                                  )}
                                </span>
                              </span>
                              <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
                {error && <FieldMessage error={error} />}
                <div className="flex justify-start border-t border-border/60 pt-4">
                  <Button variant="ghost" onClick={() => setStep({ kind: "find" })}>
                    <ArrowLeft /> {t.collective.key.back}
                  </Button>
                </div>
              </div>
            )}

            {step.kind === "card" && (
              <>
                {step.card.deleted ? <EngramDialogHeader icon={AlertTriangle} tone="danger" title={step.card.name ?? O.deleted} description={O.deletedBody} /> : <CollectiveHeader title={step.card.name ?? O.title} description={O.downloadBody} />}
                {serverLine}
                <div className="rounded-xl bg-background/50 ring-1 ring-inset ring-border/70">
                  <div className="flex items-center gap-3 px-5 py-3.5">
                    <Fingerprint className="size-4 shrink-0 text-brand-lavender" aria-hidden="true" />
                    <span className="sr-only">{O.id}</span>
                    <code className="font-mono text-[13px] tracking-[0.04em] break-all text-foreground/90">{step.card.id.match(/.{1,4}/g)?.join(" ")}</code>
                  </div>
                  {!step.card.deleted && (
                    <dl className="grid grid-cols-2 border-t border-border/60">
                      <Fact icon={History} label={O.lastSync} value={step.card.lastSyncAt ? formatDateTime(step.card.lastSyncAt) : "—"} />
                      <Fact icon={HardDrive} label={O.size} value={formatBytes(step.card.bytes)} />
                    </dl>
                  )}
                </div>
                <CopyActions card={step.card} cost={cost(step.card)} internal={internal} error={error} onBuy={() => setBuying(true)} onRemove={() => setRemoving(true)} onDownload={() => void download(step.card)} />
              </>
            )}

            {step.kind === "running" && (
              <>
                <CollectiveHeader title={O.downloading} description={step.card.name ?? step.card.id} />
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

            {step.kind === "downloaded" && (
              <>
                <EngramDialogHeader icon={Check} title={O.downloaded(step.profile.displayName)} description={O.downloadedBody} />
                <div className={cn("space-y-3 rounded-xl px-5 py-4 ring-1 ring-inset", step.sourceRemoved ? "bg-success/[0.05] ring-success/25" : "bg-background/50 ring-border/70")}>
                  <div className="flex items-center gap-3">
                    <Fingerprint className="size-4 shrink-0 text-brand-lavender" aria-hidden="true" />
                    <code className="min-w-0 font-mono text-[12.5px] tracking-[0.04em] break-all text-foreground/90">{step.card.id.match(/.{1,4}/g)?.join(" ")}</code>
                  </div>
                  <p className="text-[12.5px] leading-5 text-muted-foreground">{step.sourceRemoved ? O.sourceRemoved : O.removeSourceBody}</p>
                </div>
                {error && (
                  <p role="alert" className="text-[12.5px] leading-5 text-destructive">
                    {error}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-4">
                  {!step.sourceRemoved ? (
                    <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setRemoving(true)} disabled={busy}>
                      <Trash2 /> {O.removeSource}
                    </Button>
                  ) : (
                    <span />
                  )}
                  <Button onClick={() => void enter(step.profile)} disabled={busy}>
                    {busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />} {O.enterNew}
                  </Button>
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

      <CollectiveServerDialog open={choosing} onClose={() => setChoosing(false)} />

      {step.kind === "downloaded" && (
        <RemoveCopyDialog
          profileId={step.card.id}
          authenticated
          open={removing}
          onClose={() => setRemoving(false)}
          onRemoved={() => {
            setRemoving(false);
            setStep((current) => (current.kind === "downloaded" ? { ...current, sourceRemoved: true } : current));
          }}
        />
      )}

      {step.kind === "card" && (
        <>
          {!internal && (
            <BuyCreditsDialog
              open={buying}
              balance={step.card.balance}
              joining={false}
              target={{ start: (pkg, waive) => api.collectiveOpenPurchase(step.card.id, pkg, waive), custom: (n) => api.collectiveOpenTopUp(step.card.id, n), redeem: (code) => api.collectiveOpenGiftRedeem(step.card.id, code) }}
              onClose={() => setBuying(false)}
              onPaid={() => void refreshCard(step.card.id)}
            />
          )}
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
