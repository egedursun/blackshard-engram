import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, ArrowUpDown, Banknote, CircleAlert, CircleDot, CloudDownload, Coins, Eye, EyeOff, FileSignature, Gift, HandCoins, HardDrive, LifeBuoy, Loader2, Lock, MessagesSquare, Percent, Plus, ReceiptText, RotateCw, Scale, Server, ShieldAlert, ShieldCheck, Smartphone, Undo2, Users, type LucideIcon } from "lucide-react";

import { api, type CollectiveBalance, type CollectiveLedgerItem, type CollectiveLedgerKind } from "@/lib/api";
import { t } from "@/i18n";
import { formatCredits, formatInteger, formatLedgerCredits, formatShortDate, formatTime } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Delayed, ListSkeleton } from "@/components/ui/skeleton";
import { InlineError } from "@/components/ui/inline-error";
import { LoadError } from "@/components/ui/load-error";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { Section } from "@/components/ui/section";
import { CopyableKey, KeyAddedNotice, KeyForm, maskKey, type KeyAdded } from "./key-form";
import { CreditChip } from "./credit-chip";
import { BuyCreditsDialog } from "./buy-credits-dialog";
import { RecoveryEmailRow } from "./email-change";
import { KeyRecoveryDialog } from "./key-recovery";
import { StandingCard, StandingDialog, useStanding } from "@/components/chat/collective/rating";
import { dailyMicro, daysLeft, reservationMicro, type CollectiveState } from "./use-collective";
import { EarningsSection } from "./earnings";
import { InternalBalanceNote } from "./internal-balance-note";

const KIND_STYLE: Record<CollectiveLedgerKind, { icon: LucideIcon; tone: string }> = {
  purchase: { icon: Coins, tone: "bg-success/12 text-success ring-success/25" },
  storage: { icon: HardDrive, tone: "bg-brand-violet/14 text-brand-lavender ring-brand-violet/25" },
  server_share: { icon: Server, tone: "bg-brand-cyan/12 text-brand-cyan ring-brand-cyan/25" },
  download: { icon: CloudDownload, tone: "bg-brand-pink/12 text-brand-pink ring-brand-pink/25" },
  refund: { icon: Undo2, tone: "bg-success/12 text-success ring-success/25" },
  reservation: { icon: Lock, tone: "bg-accent/70 text-muted-foreground ring-border/60" },
  transfer: { icon: ArrowLeftRight, tone: "bg-brand-violet/14 text-brand-lavender ring-brand-violet/25" },
  message: { icon: MessagesSquare, tone: "bg-brand-violet/14 text-brand-lavender ring-brand-violet/25" },
  traffic: { icon: ArrowUpDown, tone: "bg-brand-cyan/12 text-brand-cyan ring-brand-cyan/25" },
  earning: { icon: HandCoins, tone: "bg-success/12 text-success ring-success/25" },
  commission: { icon: Percent, tone: "bg-accent/70 text-muted-foreground ring-border/60" },
  withdrawal: { icon: Banknote, tone: "bg-brand-cyan/12 text-brand-cyan ring-brand-cyan/25" },
  withdrawal_returned: { icon: Undo2, tone: "bg-success/12 text-success ring-success/25" },
  chargeback: { icon: ShieldAlert, tone: "bg-destructive/10 text-destructive ring-destructive/25" },
  clawback: { icon: ShieldAlert, tone: "bg-destructive/10 text-destructive ring-destructive/25" },
  chargeback_recovered: { icon: ShieldCheck, tone: "bg-success/12 text-success ring-success/25" },
  mobile_traffic: { icon: Smartphone, tone: "bg-brand-cyan/12 text-brand-cyan ring-brand-cyan/25" },
  correction: { icon: Scale, tone: "bg-accent/70 text-muted-foreground ring-border/60" },
  offer: { icon: FileSignature, tone: "bg-brand-violet/14 text-brand-lavender ring-brand-violet/25" },
  gift: { icon: Gift, tone: "bg-brand-pink/12 text-brand-pink ring-brand-pink/25" },
  unknown: { icon: CircleDot, tone: "bg-accent/70 text-muted-foreground ring-border/60" },
};

function Figure({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "accent" | "muted" }) {
  return (
    <div className="min-w-0 rounded-xl bg-background/40 px-4 py-3 ring-1 ring-inset ring-border/60">
      <span className="block text-[12px] text-muted-foreground">{label}</span>
      <span className={cn("block text-[20px] leading-8 font-semibold tabular-nums", tone === "accent" ? "text-brand-lavender" : tone === "muted" ? "text-muted-foreground" : "text-foreground")}>{value}</span>
      {sub && <span className="block text-[11.5px] leading-4 text-muted-foreground tabular-nums">{sub}</span>}
    </div>
  );
}

export function BalanceFigures({ balance, days }: { balance: CollectiveBalance; days?: number | null }) {
  const C = t.collective.credit;
  return (
    <div className="grid gap-2.5 sm:grid-cols-3">
      <Figure label={C.available} value={formatCredits(balance.availableMicro)} sub={days !== undefined && days !== null ? t.collective.tiles.credits.days(days) : undefined} tone="accent" />
      <Figure label={C.reserved} value={formatCredits(balance.reservedMicro)} sub={C.reservedSub} tone="muted" />
      <Figure label={C.balance} value={formatCredits(balance.balanceMicro)} sub={C.balanceSub} />
    </div>
  );
}

function LedgerRow({ item, profileId, names }: { item: CollectiveLedgerItem; profileId: string; names: Map<string, string> }) {
  const C = t.collective.credit;
  const style = KIND_STYLE[item.kind] ?? KIND_STYLE.unknown;
  const Icon = style.icon;
  const time = formatTime(item.at);
  const named = item.copy ? names.get(item.copy) : undefined;
  const owner = item.copy ? (item.copy === profileId ? C.thisProfile : named ? C.copyOf(named) : C.otherCopy) : null;
  const kind = item.kind === "reservation" ? (item.amountMicro < 0 ? C.reservationHeld : C.reservationReleased) : (C.kinds[item.kind] ?? C.kinds.unknown);
  const offer = item.offer && item.person ? C.offerWith(item.person) : null;
  return (
    <li className="flex items-center gap-3.5 px-4 py-3">
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl ring-1 ring-inset", style.tone)}>
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-medium text-foreground">{offer ?? kind}</span>
        <span className="flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-muted-foreground tabular-nums">
          {time}
          {offer && (
            <>
              <span aria-hidden="true" className="size-0.5 rounded-full bg-muted-foreground/60" />
              <span>{kind}</span>
            </>
          )}
          {owner && (
            <>
              <span aria-hidden="true" className="size-0.5 rounded-full bg-muted-foreground/60" />
              <span data-ledger-copy className="[overflow-wrap:anywhere]">{owner}</span>
            </>
          )}
        </span>
      </span>
      <span className={cn("shrink-0 text-[14px] font-semibold tabular-nums", item.amountMicro > 0 ? "text-success" : item.amountMicro < 0 ? "text-destructive" : "text-muted-foreground")}>
        {item.amountMicro > 0 ? "+" : item.amountMicro < 0 ? "−" : ""}
        {formatLedgerCredits(item.amountMicro)}
      </span>
    </li>
  );
}

function Ledger({ state, profileId }: { state: CollectiveState; profileId: string }) {
  const C = t.collective.credit;
  const { credits, page, setPage, pageCount, paging, ledgerPage } = state;
  const ledger = credits?.ledger;
  const listRef = useRef<HTMLDivElement>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [ledgerPage]);
  useEffect(() => {
    let live = true;
    api.listProfiles().then(
      (list) => live && setNames(new Map(list.map((p) => [p.id, p.displayName]))),
      () => live && setNames(new Map()),
    );
    return () => {
      live = false;
    };
  }, []);
  const groups = useMemo(() => {
    const out: { label: string; items: CollectiveLedgerItem[] }[] = [];
    for (const item of ledger?.items ?? []) {
      const label = formatShortDate(item.at);
      if (out.at(-1)?.label === label) out.at(-1)?.items.push(item);
      else out.push({ label, items: [item] });
    }
    return out;
  }, [ledger]);
  const size = ledger?.pageSize || 50;
  const first = ledger && ledger.total > 0 ? (ledgerPage - 1) * size + 1 : 0;
  const last = ledger ? first + ledger.items.length - 1 : 0;

  return (
    <div className="overflow-hidden rounded-xl bg-background/30 ring-1 ring-inset ring-border/60">
      <div ref={listRef} aria-busy={paging} className={cn("flex max-h-[520px] min-h-[160px] flex-col overflow-y-auto transition-opacity scrollbar-thin", paging && "opacity-50")}>
        {ledger && state.error && <InlineError message={t.collective.loadFailed.ledger} onRetry={() => void state.refresh()} className="border-b border-border/40 px-4 py-2" />}
        {!ledger ? (
          state.error ? (
            <LoadError compact title={t.collective.loadFailed.ledger} detail={state.error} onRetry={() => void state.refresh()} />
          ) : (
            <Delayed>
              <ListSkeleton rows={4} lines={2} lead className="p-2" />
            </Delayed>
          )
        ) : ledger.items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-8 text-center">
            <ReceiptText className="size-6 text-muted-foreground/60" />
            <p className="text-[13px] text-foreground/80">{C.ledgerEmpty}</p>
          </div>
        ) : (
          groups.map((group) => (
            <section key={group.label}>
              <h4 className="sticky top-0 z-10 border-b border-border/40 bg-card/95 px-4 py-1.5 text-[11.5px] font-medium text-muted-foreground backdrop-blur">{group.label}</h4>
              <ul className="divide-y divide-border/40">
                {group.items.map((item, i) => (
                  <LedgerRow key={`${item.at}-${i}`} item={item} profileId={profileId} names={names} />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
      <div className="flex h-12 items-center justify-between gap-3 border-t border-border/50 px-4 max-md:h-auto max-md:flex-col max-md:items-center max-md:gap-2 max-md:py-2.5">
        <span className="flex items-center gap-2 text-[12px] text-muted-foreground tabular-nums">
          {paging && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
          {ledger && ledger.total > 0 ? C.range(formatInteger(first), formatInteger(last), formatInteger(ledger.total)) : ""}
        </span>
        <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />
      </div>
    </div>
  );
}

function WaitingKey({ state, creditKey, created, onMoved }: { state: CollectiveState; creditKey: string; created: boolean; onMoved: () => void }) {
  const W = t.collective.key.waiting;
  const { status, prices, refresh, internal } = state;
  const [buying, setBuying] = useState(false);
  const [short, setShort] = useState(false);
  const action = useAction();
  const need = prices && status ? reservationMicro(prices, status.bytes) : null;

  async function finish() {
    setShort(false);
    let moved = false;
    if (await action.run(async () => void (moved = !(await api.collectiveCreditKeyFinish()).waiting))) {
      await refresh();
      if (moved) onMoved();
      else setShort(true);
    }
  }

  return (
    <div className="animate-panel-in space-y-4 rounded-2xl bg-brand-violet/[0.06] px-5 py-4 ring-1 ring-inset ring-brand-violet/30">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <ArrowLeftRight className="size-4" />
        </span>
        <div className="min-w-0" role="status">
          <p className="text-[14px] font-semibold text-foreground">{W.title}</p>
          <p className="mt-1 text-[13px] leading-6 text-muted-foreground">{W.body(need !== null ? <CreditChip key="need" micro={need} tone="need" /> : "—")}</p>
        </div>
      </div>
      {created && <p className="text-[12.5px] leading-5 text-muted-foreground">{t.collective.key.created}</p>}
      <CopyableKey value={creditKey} />
      {short && (
        <p role="alert" className="animate-panel-in rounded-xl bg-warning/[0.07] px-3.5 py-2.5 text-[12.5px] leading-5 text-foreground ring-1 ring-inset ring-warning/30">
          {W.stillShort(need !== null ? <CreditChip key="need" micro={need} tone="need" /> : "—")}
        </p>
      )}
      {action.error && (
        <p role="alert" className="text-[12.5px] leading-5 text-destructive">
          {action.error}
        </p>
      )}
      {internal && <InternalBalanceNote layout="compact" />}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" onClick={() => void action.run(async () => { await api.collectiveCreditKeyDrop(); await refresh(); })} disabled={action.busy}>
          {W.drop}
        </Button>
        <Button variant="outline" onClick={() => void finish()} disabled={action.busy}>
          {action.busy ? <Loader2 className="animate-spin" /> : <RotateCw />} {W.finish}
        </Button>
        {!internal && (
          <Button onClick={() => setBuying(true)} disabled={action.busy}>
            <Plus /> {W.buy}
          </Button>
        )}
      </div>
      {!internal && (
        <BuyCreditsDialog
          open={buying}
          target={{ start: (pkg, waive) => api.collectivePurchase(pkg, waive, creditKey), custom: (n) => api.collectiveTopUp(n, creditKey), redeem: (code) => api.collectiveGiftRedeem(code, creditKey) }}
          balance={null}
          joining={false}
          onClose={() => setBuying(false)}
          onPaid={() => void finish()}
        />
      )}
    </div>
  );
}

function OwnStanding() {
  const S = t.collective.standing;
  const { standing } = useStanding();
  const [open, setOpen] = useState(false);
  const detail = standing === undefined ? undefined : standing === null ? null : standing.own;
  return (
    <Section title={S.ownTitle} description={S.ownBody}>
      <StandingCard detail={detail} onOpen={() => setOpen(true)} />
      <StandingDialog open={open} onClose={() => setOpen(false)} title={S.ownTitle} body={S.ownBody} detail={detail ?? null} raters={S.providerCount} />
    </Section>
  );
}

export function CreditsPanel({ profileId, state, onBuy }: { profileId: string; state: CollectiveState; onBuy?: () => void }) {
  const C = t.collective.credit;
  const { status, credits, prices, refresh, internal } = state;
  const [shown, setShown] = useState(false);
  const [changing, setChanging] = useState(false);
  const [added, setAdded] = useState<KeyAdded | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const [recovering, setRecovering] = useState(false);
  const key = status?.creditKey ?? null;

  if (!key || changing) {
    return (
      <Section title={C.keyTitle} description={key ? undefined : C.noKey}>
        <KeyForm
          onDone={(result) => {
            if (!result.waiting) setAdded(changing ? (status?.started ? "moved" : "changed") : result.created ? "created" : "used");
            setMade(result.created ? result.key : null);
            setChanging(false);
            void refresh();
          }}
          onCancel={changing ? () => setChanging(false) : undefined}
        />
      </Section>
    );
  }

  if (status?.note === "keyRotated") return null;

  const days = credits && prices ? daysLeft(prices, credits.balance) : null;
  const daily = credits && prices ? dailyMicro(prices, credits.balance, null) : 0;

  return (
    <div className="space-y-6">
      {status?.waitingKey && <WaitingKey state={state} creditKey={status.waitingKey} created={made === status.waitingKey} onMoved={() => setAdded("moved")} />}
      {added && <KeyAddedNotice kind={added} creditKey={key} created={made} onDismiss={() => setAdded(null)} />}
      <Section
        title={C.keyTitle}
        actions={
          <Button size="sm" onClick={() => setChanging(true)}>
            <ArrowLeftRight /> {C.change}
          </Button>
        }
      >
        <div className="space-y-4">
          <div className="flex items-center gap-2 max-sm:flex-col max-sm:items-stretch">
            <div className="min-w-0 flex-1">{shown ? <CopyableKey value={key} /> : <CopyableKey value={maskKey(key)} copyValue={key} />}</div>
            <Button variant="ghost" size="sm" onClick={() => setShown((v) => !v)} aria-pressed={shown} className="shrink-0">
              {shown ? <EyeOff /> : <Eye />} {shown ? C.hide : C.show}
            </Button>
          </div>
          <div className="divide-y divide-border/50 rounded-xl bg-background/30 ring-1 ring-inset ring-border/60 [&>*]:px-4 [&>*]:py-3">
            <RecoveryEmailRow key={key} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent/60 text-muted-foreground ring-1 ring-inset ring-border/60">
                  <LifeBuoy className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] text-foreground">{t.collective.recovery.rowTitle}</p>
                  <p className="text-[12px] leading-5 text-muted-foreground">{t.collective.recovery.rowBody}</p>
                </div>
              </div>
              <Button variant="tinted" size="sm" onClick={() => setRecovering(true)}>
                <LifeBuoy /> {t.collective.recovery.open}
              </Button>
            </div>
          </div>
        </div>
      </Section>
      <KeyRecoveryDialog
        open={recovering}
        onClose={() => setRecovering(false)}
        onDone={() => {
          void refresh();
        }}
      />

      <Section
        title={C.balance}
        actions={
          internal || !onBuy ? undefined : (
            <Button size="sm" onClick={onBuy}>
              <Plus /> {C.topUp}
            </Button>
          )
        }
      >
        {credits ? (
          <div className="space-y-3">
            <BalanceFigures balance={credits.balance} days={days} />
            {credits.balance.balanceMicro < 0 && (
              <div role="status" className="flex items-start gap-3 rounded-xl bg-warning/[0.07] px-4 py-3 ring-1 ring-inset ring-warning/30">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-foreground">{C.debt.title}</p>
                  <p className="mt-0.5 text-[12.5px] leading-6 text-muted-foreground">{C.debt.body(<CreditChip key="owed" micro={-credits.balance.balanceMicro} tone="need" />)}</p>
                </div>
              </div>
            )}
            {internal && <InternalBalanceNote />}
            <p className="text-[12.5px] leading-6 text-muted-foreground">
              <Users className="mr-1.5 inline size-3.5 -translate-y-px align-middle" aria-hidden="true" />
              {credits.balance.copies > 0 ? C.payingFor(credits.balance.copies, <CreditChip key="daily" micro={Math.ceil(daily)} tone="plain" />) : C.payingNone}
            </p>
          </div>
        ) : state.error ? null : (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        )}
      </Section>

      {credits && <EarningsSection balance={credits.balance} onChanged={refresh} internal={internal} />}

      {status?.started && <OwnStanding />}

      <Section title={C.ledger}>
        <Ledger state={state} profileId={profileId} />
      </Section>
    </div>
  );
}

