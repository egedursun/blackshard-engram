import { useEffect, useMemo, useState, type FormEvent } from "react";
import { BadgeCheck, Check, ChevronDown, CircleX, Coins, CreditCard, ExternalLink, Loader2, LockKeyhole, Plus, ShieldCheck, Wrench } from "lucide-react";

import { api, MICRO_PER_CREDIT, type CollectivePackage, type CollectivePackages, type CollectivePrices, type CollectivePurchase } from "@/lib/api";
import { t } from "@/i18n";
import { formatInteger } from "@/lib/format";
import { errorText, useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { ConsentCheck } from "@/components/clone/consent-check";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CreditChip, Price, formatUsd } from "./credit-chip";

type Step = { kind: "choose" } | { kind: "checkout"; purchase: CollectivePurchase } | { kind: "paid"; credits: number } | { kind: "failed" };

export interface BuyTarget {
  start: (pkg: string, waive: boolean) => Promise<CollectivePurchase>;
  custom: (credits: number) => Promise<unknown>;
}

const GB = 1024 ** 3;

const SELECTED_BORDER = {
  background: "linear-gradient(color-mix(in oklab, var(--card) 88%, var(--brand-violet)), var(--card)) padding-box, linear-gradient(135deg, var(--brand-violet), var(--brand-cyan) 55%, var(--brand-pink)) border-box",
};

function PackageCard({ pkg, best, saving, lasts, selected, onSelect }: { pkg: CollectivePackage; best: boolean; saving: number | null; lasts: string | null; selected: boolean; onSelect: () => void }) {
  const B = t.collective.buy;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      style={selected ? SELECTED_BORDER : undefined}
      className={cn(
        "group relative flex cursor-pointer flex-col items-stretch overflow-hidden rounded-2xl border text-left outline-none transition-[background-color,border-color,box-shadow,transform] focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-transparent shadow-[0_18px_40px_-24px_var(--brand-violet)]" : "border-border/70 bg-card/40 hover:-translate-y-px hover:border-brand-violet/35 hover:bg-card/70",
      )}
    >
      {selected && <span aria-hidden="true" className="pointer-events-none absolute -top-16 -right-12 size-40 rounded-full bg-brand-violet/20 blur-3xl" />}
      <div className="relative flex h-5 items-center justify-between gap-2 px-5 mt-5">
        {best ? <span className="rounded-full bg-gradient-to-r from-brand-violet to-brand-cyan px-2.5 py-[3px] text-[10.5px] leading-none font-semibold whitespace-nowrap text-white shadow-[0_4px_14px_-6px_var(--brand-cyan)]">{B.best}</span> : <span />}
        <span className={cn("grid size-5 place-items-center rounded-full ring-1 ring-inset transition-colors", selected ? "bg-gradient-to-br from-brand-violet to-brand-cyan text-white ring-transparent" : "ring-border")}>
          {selected && <Check className="size-3" strokeWidth={3} />}
        </span>
      </div>
      <div className="relative px-5 pt-3">
        <p className="flex items-baseline gap-1.5">
          <span className="text-[28px] leading-none font-semibold tracking-tight text-foreground tabular-nums">{formatInteger(pkg.credits)}</span>
          <span className="text-[13px] text-muted-foreground">{t.collective.credit.unit}</span>
        </p>
        <p className="mt-2 min-h-4 text-[11.5px] leading-4 text-muted-foreground">{lasts}</p>
      </div>
      <div className="relative mt-4 border-t border-border/60 px-5 pt-3.5 pb-4">
        <Price cents={pkg.priceCents} currency={pkg.currency} className="text-[30px] text-foreground" />
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted-foreground tabular-nums">
          {B.perCredit(formatUsd(pkg.priceCents / pkg.credits, pkg.currency, 3))}
          {saving !== null && saving > 0 && <span className="rounded-full bg-success/12 px-1.5 py-0.5 text-[10.5px] font-semibold text-success ring-1 ring-inset ring-success/25">{B.save(saving)}</span>}
        </p>
      </div>
    </button>
  );
}

function SimulatedCheckout({ purchase, onDone }: { purchase: CollectivePurchase; onDone: (result: CollectivePurchase) => void }) {
  const C = t.collective.buy.checkout;
  const action = useAction();
  const price = formatUsd(purchase.package.priceCents, purchase.package.currency);
  const decide = (approve: boolean) => void action.run(async () => onDone(await api.collectiveSimulatePayment(purchase.id, approve)));
  return (
    <div className="overflow-hidden rounded-2xl bg-[#f7f7fb] text-[#16161d] shadow-[0_20px_60px_-30px_rgba(0,0,0,.8)] ring-1 ring-black/10">
      <div className="flex items-center justify-between gap-3 border-b border-black/10 px-5 py-3">
        <span className="flex items-center gap-2 text-[13px] font-semibold">
          <LockKeyhole className="size-3.5 text-[#1f7a4d]" /> {C.title}
        </span>
        <span className="rounded-full bg-[#ffe9b8] px-2 py-0.5 text-[10.5px] font-semibold text-[#7a5200]">{C.simulated}</span>
      </div>
      <div className="space-y-4 px-5 py-4">
        <div className="flex items-baseline justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[12px] text-[#5b5b6b]">{C.merchant}</p>
            <p className="text-[14px] font-medium">{C.item(formatInteger(purchase.package.credits))}</p>
          </div>
          <div className="text-right">
            <p className="text-[12px] text-[#5b5b6b]">{C.total}</p>
            <p className="text-[22px] leading-7 font-semibold tabular-nums">{price}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-xl bg-white px-3.5 py-3 ring-1 ring-black/10">
          <CreditCard className="size-5 text-[#5b5b6b]" />
          <span className="font-mono text-[13px] tracking-wider text-[#3b3b48]">•••• •••• •••• ••••</span>
          <span className="ml-auto flex items-center gap-1 text-[11.5px] font-medium text-[#1f7a4d]">
            <ShieldCheck className="size-3.5" /> {C.secure}
          </span>
        </div>
        <p className="text-[11.5px] leading-4 text-[#5b5b6b]">{C.simulatedNote}</p>
        {action.error && <p className="text-[12px] text-[#b42318]">{action.error}</p>}
        <div className="flex gap-2">
          <button type="button" disabled={action.busy} onClick={() => decide(false)} className="h-10 flex-1 cursor-pointer rounded-lg bg-white text-[13.5px] font-medium text-[#3b3b48] ring-1 ring-black/15 transition-colors hover:bg-[#efeff5] disabled:opacity-50">
            {C.decline}
          </button>
          <button type="button" disabled={action.busy} onClick={() => decide(true)} className="flex h-10 flex-[1.6] cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#16161d] text-[13.5px] font-semibold text-white transition-colors hover:bg-[#2a2a36] disabled:opacity-50">
            {action.busy && <Loader2 className="size-4 animate-spin" />} {C.approve} · {price}
          </button>
        </div>
      </div>
    </div>
  );
}

function HostedCheckout({ purchase, onDone }: { purchase: CollectivePurchase; onDone: (result: CollectivePurchase) => void }) {
  const C = t.collective.buy.checkout;
  useEffect(() => {
    if (purchase.checkoutUrl) void api.openExternal(purchase.checkoutUrl);
    const timer = window.setInterval(() => {
      api.collectivePurchaseStatus(purchase.id).then(
        (next) => next.status !== "pending" && onDone(next),
        () => undefined,
      );
    }, 2500);
    return () => window.clearInterval(timer);
  }, [purchase, onDone]);
  return (
    <div className="space-y-3 rounded-2xl bg-background/50 px-5 py-4 ring-1 ring-inset ring-border/70">
      <p className="flex items-center gap-2 text-[13px] text-foreground">
        <Loader2 className="size-4 animate-spin text-brand-lavender" /> {C.hostedWaiting}
      </p>
      {purchase.checkoutUrl && (
        <Button variant="outline" size="sm" onClick={() => void api.openExternal(purchase.checkoutUrl ?? "")}>
          <ExternalLink /> {C.reopen}
        </Button>
      )}
    </div>
  );
}

export function BuyCreditsDialog({ open, target, bytes, onClose, onPaid }: { open: boolean; target: BuyTarget; bytes?: number | null; onClose: () => void; onPaid: () => void }) {
  const B = t.collective.buy;
  const [offer, setOffer] = useState<CollectivePackages | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [waive, setWaive] = useState(false);
  const [nudge, setNudge] = useState(false);
  const [step, setStep] = useState<Step>({ kind: "choose" });
  const [customOpen, setCustomOpen] = useState(false);
  const [amount, setAmount] = useState("100");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [prices, setPrices] = useState<CollectivePrices | null>(null);
  const [size, setSize] = useState<number | null>(bytes ?? null);
  const action = useAction();
  const { clear } = action;

  useEffect(() => {
    if (!open) return;
    setStep({ kind: "choose" });
    setWaive(false);
    setNudge(false);
    setCustomOpen(false);
    setLoadError(null);
    clear();
    let cancelled = false;
    api.collectivePrices().then(
      (next) => !cancelled && setPrices(next),
      () => undefined,
    );
    if (bytes !== undefined && bytes !== null) setSize(bytes);
    else
      api.engramEstimate().then(
        (e) => !cancelled && setSize(e.bytes),
        () => undefined,
      );
    api.collectivePackages().then(
      (next) => {
        if (cancelled) return;
        setOffer(next);
        setSelected((current) => current ?? next.packages[1]?.id ?? next.packages[0]?.id ?? null);
      },
      (err) => !cancelled && setLoadError(errorText(err)),
    );
    return () => {
      cancelled = true;
    };
  }, [open, clear, bytes]);

  const best = useMemo(() => {
    if (!offer?.packages.length) return null;
    return offer.packages.reduce((a, b) => (b.priceCents / b.credits < a.priceCents / a.credits ? b : a)).id;
  }, [offer]);
  const chosen = offer?.packages.find((p) => p.id === selected) ?? null;
  const priciest = offer?.packages.length ? Math.max(...offer.packages.map((p) => p.priceCents / p.credits)) : null;
  const savingOf = (pkg: CollectivePackage) => (priciest ? Math.round((1 - pkg.priceCents / pkg.credits / priciest) * 100) : null);
  const lastsOf = (pkg: CollectivePackage) => {
    if (!prices || size === null) return null;
    const monthly = (size / GB) * prices.storageMonthMicroPerGb + prices.serverShareMonthMicro;
    if (monthly <= 0) return null;
    const months = (pkg.credits * MICRO_PER_CREDIT) / monthly;
    return months >= 1 ? B.lasts(Math.floor(months)) : B.lastsDays(Math.floor(months * 30));
  };

  function settle(result: CollectivePurchase) {
    if (result.status === "paid") {
      setStep({ kind: "paid", credits: result.package.credits });
      onPaid();
    } else if (result.status === "failed") setStep({ kind: "failed" });
  }

  async function pay() {
    if (!chosen) return;
    if (!waive) return setNudge(true);
    await action.run(async () => setStep({ kind: "checkout", purchase: await target.start(chosen.id, true) }));
  }

  async function addCustom(e: FormEvent) {
    e.preventDefault();
    const credits = Math.floor(Number(amount));
    if (!(credits > 0)) return;
    if (await action.run(() => target.custom(credits))) {
      setStep({ kind: "paid", credits });
      onPaid();
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !action.busy && onClose()}>
      <DialogContent className="max-w-[720px]">
        <div className="min-h-0 overflow-y-auto px-7 pt-7 pb-6 scrollbar-thin">
          <div className="flex items-start gap-4 pr-8">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
              <Coins className="size-5" />
            </span>
            <div className="min-w-0">
              <DialogTitle>{B.title}</DialogTitle>
              <DialogDescription className="mt-1">{B.description}</DialogDescription>
            </div>
          </div>

          {step.kind === "choose" && (
            <div className="mt-6 space-y-5">
              {loadError && <p className="text-[12.5px] text-destructive">{loadError}</p>}
              {!offer && !loadError && <Loader2 className="size-5 animate-spin text-muted-foreground" />}
              {offer?.checkout === "unavailable" && <p className="rounded-xl bg-background/50 px-4 py-3 text-[13px] text-muted-foreground ring-1 ring-inset ring-border/70">{B.unavailable}</p>}
              {offer && offer.checkout !== "unavailable" && (
                <>
                  <div role="radiogroup" aria-label={B.title} className="grid gap-3.5 pt-1 sm:grid-cols-3">
                    {offer.packages.map((pkg) => (
                      <PackageCard key={pkg.id} pkg={pkg} best={pkg.id === best} saving={savingOf(pkg)} lasts={lastsOf(pkg)} selected={pkg.id === selected} onSelect={() => setSelected(pkg.id)} />
                    ))}
                  </div>
                  <div className={cn("rounded-xl px-3.5 py-3 ring-1 ring-inset transition-colors", nudge && !waive ? "bg-brand-pink/[0.06] ring-brand-pink/45" : "ring-transparent")}>
                    <ConsentCheck
                      checked={waive}
                      onChange={(next) => {
                        setWaive(next);
                        setNudge(false);
                      }}
                      disabled={action.busy}
                    >
                      {B.waive}
                    </ConsentCheck>
                    {nudge && !waive && <p role="alert" className="mt-1.5 pl-7 text-[12px] text-brand-pink">{B.waiveFirst}</p>}
                  </div>
                  {action.error && <p role="alert" className="text-[12.5px] text-destructive">{action.error}</p>}
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" onClick={onClose} disabled={action.busy}>
                      {t.common.cancel}
                    </Button>
                    <Button onClick={() => void pay()} disabled={!chosen || action.busy} className="h-10 px-5">
                      {action.busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />} {chosen ? B.pay(formatUsd(chosen.priceCents, chosen.currency)) : B.title}
                    </Button>
                  </div>
                </>
              )}
              {offer?.customAmounts && (
                <div className="rounded-xl border border-dashed border-border/80">
                  <button type="button" onClick={() => setCustomOpen((v) => !v)} aria-expanded={customOpen} className="flex w-full cursor-pointer items-center gap-2 px-4 py-2.5 text-left text-[12.5px] text-muted-foreground hover:text-foreground">
                    <Wrench className="size-3.5" /> {B.custom.title}
                    <ChevronDown className={cn("ml-auto size-4 transition-transform", customOpen && "rotate-180")} />
                  </button>
                  {customOpen && (
                    <form onSubmit={addCustom} className="space-y-2 border-t border-dashed border-border/80 px-4 py-3">
                      <p className="text-[12px] text-muted-foreground">{B.custom.hint}</p>
                      <div className="flex gap-2">
                        <Input type="number" min={1} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={t.collective.credit.amount} className="tabular-nums" disabled={action.busy} />
                        <Button type="submit" variant="outline" disabled={!(Number(amount) > 0) || action.busy} className="h-10 shrink-0">
                          <Plus /> {t.collective.credit.add}
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          )}

          {step.kind === "checkout" && <div className="mt-6">{offer?.checkout === "simulated" ? <SimulatedCheckout purchase={step.purchase} onDone={settle} /> : <HostedCheckout purchase={step.purchase} onDone={settle} />}</div>}

          {step.kind === "paid" && (
            <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl bg-success/[0.07] px-6 py-7 text-center ring-1 ring-inset ring-success/25">
              <BadgeCheck className="size-9 text-success" />
              <p className="text-[16px] font-semibold text-foreground">{B.paid.title}</p>
              <p className="text-[13px] text-muted-foreground">{B.paid.body(<CreditChip key="c" micro={step.credits * MICRO_PER_CREDIT} tone="gain" />)}</p>
              <Button onClick={onClose} className="mt-1">
                {B.done}
              </Button>
            </div>
          )}

          {step.kind === "failed" && (
            <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl bg-destructive/[0.06] px-6 py-7 text-center ring-1 ring-inset ring-destructive/25">
              <CircleX className="size-9 text-destructive" />
              <p className="text-[16px] font-semibold text-foreground">{B.failed.title}</p>
              <p className="text-[13px] text-muted-foreground">{B.failed.body}</p>
              <div className="mt-1 flex gap-2">
                <Button variant="ghost" onClick={onClose}>
                  {t.common.close}
                </Button>
                <Button onClick={() => setStep({ kind: "choose" })}>{B.tryAgain}</Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
