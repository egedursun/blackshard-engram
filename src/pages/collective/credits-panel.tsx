import { useState, type FormEvent } from "react";
import { Coins, Eye, EyeOff, Loader2, Plus, ReceiptText } from "lucide-react";

import { type CollectiveBalance } from "@/lib/api";
import { t } from "@/i18n";
import { formatCredits, formatDateTime, formatInteger } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Section } from "@/components/ui/section";
import { CopyableKey, KeyForm } from "./key-form";
import type { CollectiveState } from "./use-collective";

export const canTopUp = import.meta.env.DEV;

export function TopUpDialog({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (credits: number) => Promise<unknown> }) {
  const C = t.collective.credit;
  const [amount, setAmount] = useState("20");
  const action = useAction();
  const credits = Math.floor(Number(amount));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canTopUp || !(credits > 0)) return;
    if (await action.run(() => onAdd(credits))) onClose();
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !action.busy && onClose()}>
      <DialogContent className="max-w-[420px]">
        <form onSubmit={submit} className="px-7 pt-7 pb-6">
          <div className="flex items-start gap-4 pr-8">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
              <Coins className="size-5" />
            </span>
            <div className="min-w-0">
              <DialogTitle>{C.topUpTitle}</DialogTitle>
              <DialogDescription className="mt-1">{canTopUp ? C.topUpDev : C.topUpSoon}</DialogDescription>
            </div>
          </div>
          {canTopUp && (
            <div className="mt-5 space-y-1.5">
              <label htmlFor="collective-top-up" className="block text-[12.5px] font-medium text-muted-foreground">
                {C.amount}
              </label>
              <Input id="collective-top-up" type="number" min={1} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} className="tabular-nums" autoFocus disabled={action.busy} />
              <div className="min-h-[20px]" aria-live="assertive">
                {action.error && <p className="text-[12.5px] leading-5 text-destructive">{action.error}</p>}
              </div>
            </div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={action.busy}>
              {canTopUp ? t.common.cancel : t.common.close}
            </Button>
            {canTopUp && (
              <Button type="submit" disabled={!(credits > 0) || action.busy}>
                {action.busy ? <Loader2 className="animate-spin" /> : <Plus />} {C.add}
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function maskKey(key: string): string {
  return key
    .split("-")
    .map((part, i, all) => (i === 0 || i === all.length - 1 ? part : "••••"))
    .join("-");
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: "accent" | "muted" }) {
  return (
    <div className="min-w-0 rounded-xl bg-background/40 px-4 py-3 ring-1 ring-inset ring-border/60">
      <span className="block text-[12px] text-muted-foreground">{label}</span>
      <span className={cn("block text-[20px] leading-8 font-semibold tabular-nums", tone === "accent" ? "text-brand-lavender" : tone === "muted" ? "text-muted-foreground" : "text-foreground")}>{value}</span>
    </div>
  );
}

export function BalanceFigures({ balance }: { balance: CollectiveBalance }) {
  const C = t.collective.credit;
  return (
    <div className="grid gap-2.5 sm:grid-cols-3">
      <Figure label={C.balance} value={formatCredits(balance.balanceMicro)} />
      <Figure label={C.reserved} value={formatCredits(balance.reservedMicro)} tone="muted" />
      <Figure label={C.available} value={formatCredits(balance.availableMicro)} tone="accent" />
    </div>
  );
}

export function CreditsPanel({ state, onTopUp }: { state: CollectiveState; onTopUp: () => void }) {
  const C = t.collective.credit;
  const { status, credits, page, setPage, pageCount, refresh } = state;
  const [shown, setShown] = useState(false);
  const [changing, setChanging] = useState(false);
  const key = status?.creditKey ?? null;

  if (!key || changing) {
    return (
      <Section title={C.keyTitle} description={key ? undefined : C.noKey}>
        <KeyForm
          onDone={() => {
            setChanging(false);
            void refresh();
          }}
        />
        {changing && (
          <div className="mt-3 flex justify-end">
            <Button variant="ghost" onClick={() => setChanging(false)}>
              {t.common.cancel}
            </Button>
          </div>
        )}
      </Section>
    );
  }

  const ledger = credits?.ledger;
  const size = ledger?.pageSize || 50;
  const first = ledger && ledger.total > 0 ? (page - 1) * size + 1 : 0;
  const last = ledger ? first + ledger.items.length - 1 : 0;

  return (
    <div className="space-y-6">
      <Section
        title={C.keyTitle}
        actions={
          <Button variant="outline" size="sm" onClick={() => setChanging(true)}>
            {C.change}
          </Button>
        }
      >
        <div className="flex items-center gap-2 max-sm:flex-col max-sm:items-stretch">
          <div className="min-w-0 flex-1">{shown ? <CopyableKey value={key} /> : <CopyableKey value={maskKey(key)} copyValue={key} />}</div>
          <Button variant="ghost" size="sm" onClick={() => setShown((v) => !v)} aria-pressed={shown} className="shrink-0">
            {shown ? <EyeOff /> : <Eye />} {shown ? C.hide : C.show}
          </Button>
        </div>
      </Section>

      <Section
        title={C.balance}
        actions={
          <Button size="sm" onClick={onTopUp}>
            <Plus /> {C.topUp}
          </Button>
        }
      >
        {credits ? <BalanceFigures balance={credits.balance} /> : <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </Section>

      <Section title={C.ledger}>
        <div className="overflow-hidden rounded-xl bg-background/30 ring-1 ring-inset ring-border/60">
          <div className="flex max-h-[456px] min-h-[160px] flex-col overflow-y-auto scrollbar-thin">
            {!ledger ? (
              <p className="flex flex-1 items-center justify-center gap-2 text-[12.5px] text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> {t.common.loading}
              </p>
            ) : ledger.items.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-8 text-center">
                <ReceiptText className="size-6 text-muted-foreground/60" />
                <p className="text-[13px] text-foreground/80">{C.ledgerEmpty}</p>
              </div>
            ) : (
              <ul className="divide-y divide-border/40">
                {ledger.items.map((item, i) => (
                  <li key={`${item.at}-${i}`} className="flex items-center justify-between gap-4 px-4 py-2.5">
                    <span className="min-w-0">
                      <span className="block text-[13px] text-foreground">{C.kinds[item.kind] ?? C.kinds.unknown}</span>
                      <span className="block text-[11.5px] text-muted-foreground tabular-nums">{formatDateTime(item.at)}</span>
                    </span>
                    <span className={cn("shrink-0 font-mono text-[13px] tabular-nums", item.amountMicro >= 0 ? "text-success" : "text-foreground")}>
                      {item.amountMicro >= 0 ? "+" : "−"}
                      {formatCredits(Math.abs(item.amountMicro))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex h-12 items-center justify-between gap-3 border-t border-border/50 px-4">
            <span className="text-[12px] text-muted-foreground tabular-nums">{ledger && ledger.total > 0 ? C.range(formatInteger(first), formatInteger(last), formatInteger(ledger.total)) : ""}</span>
            <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />
          </div>
        </div>
      </Section>
    </div>
  );
}
