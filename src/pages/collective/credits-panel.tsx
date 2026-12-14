import { useMemo, useState } from "react";
import { ArrowLeftRight, CircleDot, CloudDownload, Coins, Eye, EyeOff, HardDrive, Loader2, Plus, ReceiptText, Server, Undo2, type LucideIcon } from "lucide-react";

import { type CollectiveBalance, type CollectiveLedgerItem, type CollectiveLedgerKind } from "@/lib/api";
import { locale, t } from "@/i18n";
import { formatCredits, formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { Section } from "@/components/ui/section";
import { CopyableKey, KeyAddedNotice, KeyForm, maskKey, type KeyAdded } from "./key-form";
import { daysLeft, type CollectiveState } from "./use-collective";

const KIND_STYLE: Record<CollectiveLedgerKind, { icon: LucideIcon; tone: string }> = {
  purchase: { icon: Coins, tone: "bg-success/12 text-success ring-success/25" },
  storage: { icon: HardDrive, tone: "bg-brand-violet/14 text-brand-lavender ring-brand-violet/25" },
  server_share: { icon: Server, tone: "bg-brand-cyan/12 text-brand-cyan ring-brand-cyan/25" },
  download: { icon: CloudDownload, tone: "bg-brand-pink/12 text-brand-pink ring-brand-pink/25" },
  refund: { icon: Undo2, tone: "bg-success/12 text-success ring-success/25" },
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
      <Figure label={C.reserved} value={formatCredits(balance.reservedMicro)} tone="muted" />
      <Figure label={C.balance} value={formatCredits(balance.balanceMicro)} />
    </div>
  );
}

const shortId = (id: string) => `${id.slice(0, 4)}…${id.slice(-4)}`;

function LedgerRow({ item, profileId }: { item: CollectiveLedgerItem; profileId: string }) {
  const C = t.collective.credit;
  const style = KIND_STYLE[item.kind] ?? KIND_STYLE.unknown;
  const Icon = style.icon;
  const time = new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit" }).format(item.at);
  const owner = item.copy ? (item.copy === profileId ? C.thisProfile : C.copyOf(shortId(item.copy))) : null;
  return (
    <li className="flex items-center gap-3.5 px-4 py-3">
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl ring-1 ring-inset", style.tone)}>
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-medium text-foreground">{C.kinds[item.kind] ?? C.kinds.unknown}</span>
        <span className="flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-muted-foreground tabular-nums">
          {time}
          {owner && (
            <>
              <span aria-hidden="true" className="size-0.5 rounded-full bg-muted-foreground/60" />
              <span className={cn(item.copy !== profileId && "font-mono")}>{owner}</span>
            </>
          )}
        </span>
      </span>
      <span className={cn("shrink-0 text-[14px] font-semibold tabular-nums", item.amountMicro >= 0 ? "text-success" : "text-foreground")}>
        {item.amountMicro >= 0 ? "+" : "−"}
        {formatCredits(Math.abs(item.amountMicro))}
      </span>
    </li>
  );
}

function Ledger({ state, profileId }: { state: CollectiveState; profileId: string }) {
  const C = t.collective.credit;
  const { credits, page, setPage, pageCount } = state;
  const ledger = credits?.ledger;
  const groups = useMemo(() => {
    const day = new Intl.DateTimeFormat(locale(), { day: "numeric", month: "long", year: "numeric" });
    const out: { label: string; items: CollectiveLedgerItem[] }[] = [];
    for (const item of ledger?.items ?? []) {
      const label = day.format(item.at);
      if (out.at(-1)?.label === label) out.at(-1)?.items.push(item);
      else out.push({ label, items: [item] });
    }
    return out;
  }, [ledger]);
  const size = ledger?.pageSize || 50;
  const first = ledger && ledger.total > 0 ? (page - 1) * size + 1 : 0;
  const last = ledger ? first + ledger.items.length - 1 : 0;

  return (
    <div className="overflow-hidden rounded-xl bg-background/30 ring-1 ring-inset ring-border/60">
      <div className="flex max-h-[520px] min-h-[160px] flex-col overflow-y-auto scrollbar-thin">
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
          groups.map((group) => (
            <section key={group.label}>
              <h4 className="sticky top-0 z-10 border-b border-border/40 bg-card/95 px-4 py-1.5 text-[11.5px] font-medium text-muted-foreground backdrop-blur">{group.label}</h4>
              <ul className="divide-y divide-border/40">
                {group.items.map((item, i) => (
                  <LedgerRow key={`${item.at}-${i}`} item={item} profileId={profileId} />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
      <div className="flex h-12 items-center justify-between gap-3 border-t border-border/50 px-4">
        <span className="text-[12px] text-muted-foreground tabular-nums">{ledger && ledger.total > 0 ? C.range(formatInteger(first), formatInteger(last), formatInteger(ledger.total)) : ""}</span>
        <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />
      </div>
    </div>
  );
}

export function CreditsPanel({ profileId, state, onBuy }: { profileId: string; state: CollectiveState; onBuy: () => void }) {
  const C = t.collective.credit;
  const { status, credits, prices, refresh } = state;
  const [shown, setShown] = useState(false);
  const [changing, setChanging] = useState(false);
  const [added, setAdded] = useState<KeyAdded | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const key = status?.creditKey ?? null;

  if (!key || changing) {
    return (
      <Section title={C.keyTitle} description={key ? undefined : C.noKey}>
        <KeyForm
          onDone={(created) => {
            setAdded(changing ? "changed" : created ? "created" : "used");
            setMade(created);
            setChanging(false);
            void refresh();
          }}
          onCancel={changing ? () => setChanging(false) : undefined}
        />
      </Section>
    );
  }

  const days = credits && prices && status?.started ? daysLeft(prices, credits.balance.availableMicro, status.bytes) : null;

  return (
    <div className="space-y-6">
      {added && <KeyAddedNotice kind={added} creditKey={key} created={made} onDismiss={() => setAdded(null)} />}
      <Section
        title={C.keyTitle}
        actions={
          <Button variant="outline" size="sm" onClick={() => setChanging(true)}>
            <ArrowLeftRight /> {C.change}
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
          <Button size="sm" onClick={onBuy}>
            <Plus /> {C.topUp}
          </Button>
        }
      >
        {credits ? <BalanceFigures balance={credits.balance} days={days} /> : <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </Section>

      <Section title={C.ledger}>
        <Ledger state={state} profileId={profileId} />
      </Section>
    </div>
  );
}

