import { useCallback, useEffect, useRef, useState } from "react";
import {
  BadgeCheck,
  Banknote,
  CircleX,
  ExternalLink,
  Gift,
  HandCoins,
  Hourglass,
  Landmark,
  Loader2,
  LockKeyhole,
  ShieldCheck,
  Undo2,
  UserRoundCheck,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import {
  api,
  MICRO_PER_CREDIT,
  type CollectiveBalance,
  type CollectivePayout,
  type CollectivePayoutQuote,
  type CollectivePayouts,
  type CollectivePayoutStatus,
} from "@/lib/api";
import { locale, t } from "@/i18n";
import { formatCredits, formatDateTime, formatInteger, formatShortDate, formatTime } from "@/lib/format";
import { errorText, useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Delayed, ListSkeleton, PanelSkeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Section } from "@/components/ui/section";
import { formatUsd } from "./credit-chip";
import { paidMicro } from "./use-collective";
import { LoadError } from "@/components/ui/load-error";
import { InlineError } from "@/components/ui/inline-error";

const QUOTE_DELAY_MS = 350;
const POLL_MS = 2500;

const rateText = (rateMicroUsd: number) =>
  formatUsd(rateMicroUsd / 10_000, "USD", 3);

const STATUS_STYLE: Record<
  CollectivePayoutStatus,
  { icon: LucideIcon; tone: string }
> = {
  requested: {
    icon: Hourglass,
    tone: "bg-warning/10 text-warning ring-warning/25",
  },
  rejected: {
    icon: Undo2,
    tone: "bg-destructive/10 text-destructive ring-destructive/25",
  },
  pending: {
    icon: Hourglass,
    tone: "bg-warning/10 text-warning ring-warning/25",
  },
  paid: {
    icon: BadgeCheck,
    tone: "bg-success/10 text-success ring-success/25",
  },
  failed: {
    icon: Undo2,
    tone: "bg-destructive/10 text-destructive ring-destructive/25",
  },
  unknown: {
    icon: Hourglass,
    tone: "bg-accent/70 text-muted-foreground ring-border/60",
  },
};

function Figure({
  icon: Icon,
  label,
  micro,
  sub,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  micro: number;
  sub: string;
  tone: "gain" | "held" | "plain" | "gift";
}) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl bg-background/40 px-4 py-3 ring-1 ring-inset ring-border/60">
      <span
        className={cn(
          "mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg ring-1 ring-inset",
          tone === "gain"
            ? "bg-success/12 text-success ring-success/25"
            : tone === "held"
              ? "bg-warning/10 text-warning ring-warning/25"
              : tone === "gift"
                ? "bg-brand-pink/12 text-brand-pink ring-brand-pink/25"
                : "bg-accent/60 text-muted-foreground ring-border/60",
        )}
      >
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <span className="block text-[12px] text-muted-foreground">{label}</span>
        <span
          className={cn(
            "block text-[20px] leading-7 font-semibold tabular-nums",
            tone === "gain" ? "text-foreground" : "text-foreground/85",
          )}
        >
          {t.collective.credits(formatCredits(micro))}
        </span>
        <span className="block text-[11.5px] leading-4 text-muted-foreground tabular-nums">
          {sub}
        </span>
      </div>
    </div>
  );
}

function PayoutRow({ payout }: { payout: CollectivePayout }) {
  const E = t.collective.earnings;
  const style = STATUS_STYLE[payout.status] ?? STATUS_STYLE.unknown;
  const Icon = style.icon;
  return (
    <li className="flex items-center gap-3.5 px-4 py-3">
      <span
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-xl ring-1 ring-inset",
          style.tone,
        )}
      >
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-medium text-foreground tabular-nums">
          {formatUsd(payout.netCents)}
        </span>
        <span className="block truncate text-[11.5px] text-muted-foreground tabular-nums">
          {formatDateTime(payout.createdAt)} ·{" "}
          {E.row(
            formatCredits(payout.creditsMicro),
            formatUsd(payout.feeCents),
          )}
        </span>
        {payout.status === "rejected" && payout.reason && (
          <span className="mt-0.5 block text-[12px] leading-5 text-foreground/80">
            {E.reason(payout.reason)}
          </span>
        )}
      </span>
      <span
        className={cn(
          "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset",
          style.tone,
        )}
      >
        {E.status[payout.status] ?? E.status.unknown}
      </span>
    </li>
  );
}

function History({
  payouts,
  page,
  onPage,
  loading,
}: {
  payouts: CollectivePayouts | null;
  page: number;
  onPage: (page: number) => void;
  loading: boolean;
}) {
  const E = t.collective.earnings;
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.scrollTo({ top: 0 });
  }, [page]);
  const size = payouts?.pageSize || 1;
  const pageCount = payouts ? Math.max(1, Math.ceil(payouts.total / size)) : 1;
  const first = payouts && payouts.total > 0 ? (page - 1) * size + 1 : 0;
  const last = payouts ? first + payouts.items.length - 1 : 0;
  if (payouts && payouts.total === 0)
    return (
      <p className="rounded-xl bg-background/30 px-4 py-3 text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/60">
        {E.historyEmpty}
      </p>
    );
  return (
    <div className="overflow-hidden rounded-xl bg-background/30 ring-1 ring-inset ring-border/60">
      <ul
        ref={list}
        aria-busy={loading}
        className={cn(
          "max-h-[420px] divide-y divide-border/40 overflow-y-auto transition-opacity scrollbar-thin",
          loading && "opacity-50",
        )}
      >
        {!payouts ? (
          <li>
            <Delayed>
              <ListSkeleton rows={3} lines={2} className="p-2" />
            </Delayed>
          </li>
        ) : (
          payouts.items.map((p) => <PayoutRow key={p.id} payout={p} />)
        )}
      </ul>
      {payouts && payouts.total > size && (
        <div className="flex h-12 items-center justify-between gap-3 border-t border-border/50 px-4 max-md:h-auto max-md:flex-col max-md:items-center max-md:gap-2 max-md:py-2.5">
          <span className="text-[12px] text-muted-foreground tabular-nums">
            {E.range(
              formatInteger(first),
              formatInteger(last),
              formatInteger(payouts.total),
            )}
          </span>
          <Pagination page={page} pageCount={pageCount} onPageChange={onPage} />
        </div>
      )}
    </div>
  );
}

export function EarningsSection({
  balance,
  onChanged,
  internal = false,
}: {
  balance: CollectiveBalance;
  onChanged: () => void;
  internal?: boolean;
}) {
  const E = t.collective.earnings;
  const [payouts, setPayouts] = useState<CollectivePayouts | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const size = useRef(0);
  const maturing = useAction();

  const load = useCallback(async (target: number) => {
    setLoading(true);
    try {
      const next = await api.collectivePayouts((target - 1) * size.current);
      size.current = next.pageSize;
      setPayouts(next);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(page);
  }, [load, page, balance.withdrawableMicro, balance.blockedMicro]);

  const changed = useCallback(() => {
    onChanged();
    setPage(1);
    void load(1);
  }, [onChanged, load]);

  const rate = payouts?.rateMicroUsd ?? null;
  const usd =
    rate !== null
      ? formatUsd(
          Math.floor(
            (balance.withdrawableMicro * rate) / MICRO_PER_CREDIT / 10_000,
          ),
        )
      : "—";
  const inDebt = paidMicro(balance) < 0;
  const giftHeld = Math.max(balance.giftReservedMicro ?? 0, 0);
  const giftTotal = Math.max(balance.giftMicro, 0) + giftHeld;
  const gifted = giftTotal > 0;
  const reason = inDebt
    ? E.inDebt
    : balance.withdrawableMicro <= 0
      ? E.nothing
      : null;
  const release =
    balance.nextReleaseAt !== null
      ? formatShortDate(balance.nextReleaseAt)
      : null;

  return (
    <Section
      title={E.title}
      description={E.description}
      actions={
        internal ? undefined : (
          <Button
            size="sm"
            onClick={() => setOpen(true)}
            disabled={reason !== null}
            title={reason ?? undefined}
          >
            <Banknote /> {E.withdraw}
          </Button>
        )
      }
    >
      <div className="space-y-3">
        <div data-balance-figures className={cn("grid gap-2.5", gifted ? "sm:grid-cols-2 xl:grid-cols-4" : "sm:grid-cols-3")}>
          <Figure
            icon={HandCoins}
            label={E.withdrawable}
            micro={balance.withdrawableMicro}
            sub={
              balance.withdrawableMicro > 0 ? E.withdrawableSub(usd) : E.nothing
            }
            tone="gain"
          />
          <Figure
            icon={Hourglass}
            label={E.blocked}
            micro={balance.blockedMicro}
            sub={
              release && balance.nextReleaseMicro > 0
                ? E.blockedSub(formatCredits(balance.nextReleaseMicro), release)
                : E.blockedNone
            }
            tone="held"
          />
          <Figure
            icon={Wallet}
            label={E.purchased}
            micro={Math.max(0, balance.purchasedMicro)}
            sub={E.purchasedSub}
            tone="plain"
          />
          {gifted && <Figure icon={Gift} label={E.gift} micro={giftTotal} sub={giftHeld > 0 ? E.giftHeld(formatCredits(giftHeld)) : E.giftSub} tone="gift" />}
        </div>
        <p className="text-[12px] leading-5 text-muted-foreground">{gifted ? `${E.order} ${E.orderGift}` : E.order}</p>
        {inDebt && <p className="text-[12.5px] text-warning">{E.inDebt}</p>}
        {payouts?.provider === "simulated" && balance.blockedMicro > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border/80 px-4 py-2.5">
            <span className="text-[12px] text-muted-foreground">
              {E.matureHint}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={maturing.busy}
              onClick={() =>
                void maturing.run(async () => {
                  await api.collectiveSimulateMature();
                  onChanged();
                })
              }
            >
              {maturing.busy ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Hourglass />
              )}{" "}
              {E.mature}
            </Button>
          </div>
        )}
        {maturing.error && (
          <p className="text-[12.5px] text-destructive">{maturing.error}</p>
        )}
        <div className="space-y-2 pt-1">
          <h4 className="text-[12.5px] font-medium text-foreground">
            {E.history}
          </h4>
          {error && <LoadError compact title={t.collective.loadFailed.payouts} detail={error} onRetry={() => void load(page)} className="py-4" />}
          {(payouts || !error) && (
            <History
              payouts={payouts}
              page={page}
              onPage={setPage}
              loading={loading}
            />
          )}
        </div>
      </div>
      <WithdrawDialog
        open={open}
        balance={balance}
        onClose={() => setOpen(false)}
        onChanged={changed}
      />
    </Section>
  );
}

type Step =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "account"; payouts: CollectivePayouts }
  | { kind: "amount"; payouts: CollectivePayouts }
  | {
      kind: "sent";
      payout: CollectivePayout;
      provider: CollectivePayouts["provider"];
    };

function SimulatedOnboarding({ onDone }: { onDone: () => void }) {
  const O = t.collective.withdraw.onboarding;
  const action = useAction();
  const decide = (approve: boolean) =>
    void action.run(async () => {
      await api.collectiveSimulatePayoutAccount(approve);
      onDone();
    });
  return (
    <div className="overflow-hidden rounded-2xl bg-[#f7f7fb] text-[#16161d] shadow-[0_20px_60px_-30px_rgba(0,0,0,.8)] ring-1 ring-black/10">
      <div className="flex items-center justify-between gap-3 border-b border-black/10 px-5 py-3">
        <span className="flex items-center gap-2 text-[13px] font-semibold">
          <LockKeyhole className="size-3.5 text-[#1f7a4d]" /> {O.title}
        </span>
        <span className="rounded-full bg-[#ffe9b8] px-2 py-0.5 text-[10.5px] font-semibold text-[#7a5200]">
          {O.simulated}
        </span>
      </div>
      <div className="space-y-3 px-5 py-4">
        <p className="text-[12px] text-[#5b5b6b]">{O.merchant}</p>
        <div className="flex items-center gap-3 rounded-xl bg-white px-3.5 py-3 ring-1 ring-black/10">
          <Landmark className="size-5 text-[#5b5b6b]" />
          <span className="min-w-0 flex-1">
            <span className="block text-[11.5px] text-[#5b5b6b]">{O.bank}</span>
            <span className="font-mono text-[13px] tracking-wider text-[#3b3b48]">
              •••• •••• •••• ••••
            </span>
          </span>
        </div>
        <div className="flex items-center gap-3 rounded-xl bg-white px-3.5 py-3 ring-1 ring-black/10">
          <UserRoundCheck className="size-5 text-[#5b5b6b]" />
          <span className="flex-1 text-[13px] text-[#3b3b48]">
            {O.identity}
          </span>
          <span className="flex items-center gap-1 text-[11.5px] font-medium text-[#1f7a4d]">
            <ShieldCheck className="size-3.5" /> {O.checked}
          </span>
        </div>
        <p className="text-[11.5px] leading-4 text-[#5b5b6b]">{O.note}</p>
        {action.error && (
          <p className="text-[12px] text-[#b42318]">{action.error}</p>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            disabled={action.busy}
            onClick={() => decide(false)}
            className="h-10 flex-1 cursor-pointer rounded-lg bg-white text-[13.5px] font-medium text-[#3b3b48] ring-1 ring-black/15 transition-colors hover:bg-[#efeff5] disabled:opacity-50"
          >
            {O.decline}
          </button>
          <button
            type="button"
            disabled={action.busy}
            onClick={() => decide(true)}
            className="flex h-10 flex-[1.6] cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#16161d] text-[13.5px] font-semibold text-white transition-colors hover:bg-[#2a2a36] disabled:opacity-50"
          >
            {action.busy && <Loader2 className="size-4 animate-spin" />}{" "}
            {O.approve}
          </button>
        </div>
      </div>
    </div>
  );
}

function AccountStep({
  payouts,
  onReady,
}: {
  payouts: CollectivePayouts;
  onReady: () => void;
}) {
  const A = t.collective.withdraw.account;
  const action = useAction();
  const [url, setUrl] = useState<string | null>(null);
  const [started, setStarted] = useState(payouts.account === "pending");

  useEffect(() => {
    if (!started || payouts.provider !== "hosted") return;
    const timer = window.setInterval(() => {
      api.collectivePayouts(0).then(
        (next) => next.account !== "pending" && onReady(),
        () => undefined,
      );
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [started, payouts.provider, onReady]);

  async function start() {
    await action.run(async () => {
      const account = await api.collectivePayoutAccount();
      if (account.status === "ready") return onReady();
      setStarted(true);
      setUrl(account.onboardingUrl);
      if (account.onboardingUrl) await api.openExternal(account.onboardingUrl);
    });
  }

  if (started && payouts.provider === "simulated")
    return <SimulatedOnboarding onDone={onReady} />;

  return (
    <div className="space-y-4 rounded-2xl bg-background/50 px-5 py-4 ring-1 ring-inset ring-border/70">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <Landmark className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-foreground">{A.title}</p>
          <p className="mt-1 text-[13px] leading-6 text-muted-foreground">
            {A.body}
          </p>
        </div>
      </div>
      {payouts.account === "declined" && !started && (
        <p className="text-[12.5px] text-warning">{A.declined}</p>
      )}
      {started && payouts.provider === "hosted" ? (
        <div className="space-y-3">
          <p className="flex items-center gap-2 text-[13px] text-foreground">
            <Loader2 className="size-4 animate-spin text-brand-lavender" />{" "}
            {A.waiting}
          </p>
          {url && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void api.openExternal(url)}
            >
              <ExternalLink /> {A.reopen}
            </Button>
          )}
        </div>
      ) : (
        <div className="flex justify-end">
          <Button onClick={() => void start()} disabled={action.busy}>
            {action.busy ? <Loader2 className="animate-spin" /> : <Landmark />}{" "}
            {A.start}
          </Button>
        </div>
      )}
      {action.error && (
        <p role="alert" className="text-[12.5px] text-destructive">
          {action.error}
        </p>
      )}
    </div>
  );
}

function microFromText(text: string): number | null {
  const value = Number(text.trim().replace(",", "."));
  return Number.isFinite(value) && value > 0
    ? Math.round(value * MICRO_PER_CREDIT)
    : null;
}

function textFromMicro(micro: number): string {
  return new Intl.NumberFormat(locale(), {
    maximumFractionDigits: 6,
    useGrouping: false,
  }).format(micro / MICRO_PER_CREDIT);
}

function AmountStep({
  balance,
  payouts,
  onSent,
}: {
  balance: CollectiveBalance;
  payouts: CollectivePayouts;
  onSent: (payout: CollectivePayout) => void;
}) {
  const W = t.collective.withdraw;
  const [text, setText] = useState(() =>
    textFromMicro(balance.withdrawableMicro),
  );
  const [micro, setMicro] = useState<number | null>(balance.withdrawableMicro);
  const [quote, setQuote] = useState<CollectivePayoutQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const action = useAction();
  const asked = useRef(0);

  const ask = useCallback(async (amount: number) => {
    const id = ++asked.current;
    setQuoting(true);
    try {
      const next = await api.collectivePayoutQuote(amount);
      if (id === asked.current) {
        setQuote(next);
        setProblem(null);
      }
      return next;
    } catch (err) {
      if (id === asked.current) {
        setQuote(null);
        setProblem(errorText(err));
      }
      return null;
    } finally {
      if (id === asked.current) setQuoting(false);
    }
  }, []);

  useEffect(() => {
    if (micro === null) {
      asked.current++;
      setQuote(null);
      setProblem(null);
      return;
    }
    const timer = window.setTimeout(() => void ask(micro), QUOTE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [micro, ask]);

  async function confirm() {
    if (micro === null) return;
    await action.run(async () => {
      const fresh =
        quote &&
        quote.creditsMicro === micro &&
        quote.expiresAt > Date.now() + 5_000
          ? quote
          : await ask(micro);
      if (!fresh) return;
      onSent(await api.collectiveWithdraw(micro, fresh.netCents));
    });
  }

  const expires = quote
    ? formatTime(quote.expiresAt)
    : null;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <label
          htmlFor="collective-withdraw-amount"
          className="text-[12.5px] font-medium text-foreground"
        >
          {W.amount}
        </label>
        <div className="flex items-center gap-2">
          <Input
            id="collective-withdraw-amount"
            inputMode="decimal"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setMicro(microFromText(e.target.value));
            }}
            className="h-10 tabular-nums"
            disabled={action.busy}
          />
          <Button
            variant="outline"
            className="h-10 shrink-0"
            disabled={action.busy}
            onClick={() => {
              setText(textFromMicro(balance.withdrawableMicro));
              setMicro(balance.withdrawableMicro);
            }}
          >
            {W.all}
          </Button>
        </div>
        <p className="text-[11.5px] text-muted-foreground tabular-nums">
          {W.max(formatCredits(balance.withdrawableMicro))} ·{" "}
          {W.rate(rateText(payouts.rateMicroUsd))}
        </p>
      </div>

      <dl className="divide-y divide-border/50 overflow-hidden rounded-xl bg-background/40 ring-1 ring-inset ring-border/60 [&>div]:flex [&>div]:items-center [&>div]:justify-between [&>div]:px-4 [&>div]:py-2.5">
        <div>
          <dt className="text-[12.5px] text-muted-foreground">{W.gross}</dt>
          <dd className="text-[13.5px] text-foreground tabular-nums">
            {quote ? formatUsd(quote.grossCents) : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-[12.5px] text-muted-foreground">{W.fee}</dt>
          <dd className="text-[13.5px] text-foreground tabular-nums">
            {quote ? `− ${formatUsd(quote.feeCents)}` : "—"}
          </dd>
        </div>
        <div className="bg-success/[0.05]">
          <dt className="text-[13px] font-medium text-foreground">{W.net}</dt>
          <dd className="text-[18px] font-semibold text-foreground tabular-nums">
            {quoting ? (
              <Loader2
                className="size-4 animate-spin text-muted-foreground"
                aria-label={W.quoting}
              />
            ) : quote ? (
              formatUsd(quote.netCents)
            ) : (
              "—"
            )}
          </dd>
        </div>
      </dl>
      {expires && !problem && (
        <p className="text-[11.5px] text-muted-foreground">
          {W.expires(expires)}
        </p>
      )}
      {(problem || action.error) && (
        <p role="alert" className="text-[12.5px] text-destructive">
          {action.error ?? problem}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          onClick={() => void confirm()}
          disabled={micro === null || !quote || quoting || action.busy}
          className="h-10 px-5"
        >
          {action.busy ? <Loader2 className="animate-spin" /> : <Banknote />}{" "}
          {quote
            ? W.confirm(formatUsd(quote.netCents))
            : t.collective.earnings.withdraw}
        </Button>
      </div>
    </div>
  );
}

function SentStep({
  payout,
  provider,
  onSettled,
  onClose,
}: {
  payout: CollectivePayout;
  provider: CollectivePayouts["provider"];
  onSettled: () => void;
  onClose: () => void;
}) {
  const W = t.collective.withdraw;
  const [current, setCurrent] = useState(payout);
  const action = useAction();
  const net = formatUsd(current.netCents);

  useEffect(() => {
    const waiting =
      current.status === "requested" ||
      (current.status === "pending" && provider === "hosted");
    if (!waiting) return;
    const timer = window.setInterval(() => {
      api.collectivePayoutStatus(current.id).then(
        (next) => {
          if (next.status === current.status) return;
          setCurrent(next);
          onSettled();
        },
        () => undefined,
      );
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [current, provider, onSettled]);

  const settle = (paid: boolean) =>
    void action.run(async () => {
      await api.collectiveSimulatePayout(current.id, paid);
      setCurrent(await api.collectivePayoutStatus(current.id));
      onSettled();
    });

  const view =
    current.status === "paid"
      ? {
          icon: BadgeCheck,
          tone: "bg-success/[0.07] ring-success/25 text-success",
          title: W.paid.title,
          body: W.paid.body(net),
        }
      : current.status === "failed"
        ? {
            icon: CircleX,
            tone: "bg-destructive/[0.06] ring-destructive/25 text-destructive",
            title: W.failed.title,
            body: W.failed.body,
          }
        : current.status === "rejected"
          ? {
              icon: CircleX,
              tone: "bg-destructive/[0.06] ring-destructive/25 text-destructive",
              title: W.rejected.title,
              body: W.rejected.body(current.reason ?? null),
            }
          : current.status === "requested"
            ? {
                icon: Hourglass,
                tone: "bg-warning/[0.06] ring-warning/25 text-warning",
                title: W.requested.title,
                body: W.requested.body(net),
              }
            : {
            icon: Hourglass,
            tone: "bg-warning/[0.06] ring-warning/25 text-warning",
            title: W.sent.title,
            body: W.sent.body(net),
          };
  const Icon = view.icon;

  return (
    <div className="space-y-4">
      <div
        className={cn(
          "flex flex-col items-center gap-3 rounded-2xl px-6 py-7 text-center ring-1 ring-inset",
          view.tone,
        )}
      >
        <Icon className="size-9" />
        <p className="text-[16px] font-semibold text-foreground">
          {view.title}
        </p>
        <p className="max-w-[440px] text-[13px] leading-6 text-muted-foreground">
          {view.body}
        </p>
      </div>
      {current.status === "pending" && provider === "simulated" && (
        <div className="space-y-3 rounded-2xl border border-dashed border-border/80 px-5 py-4">
          <p className="text-[13px] font-medium text-foreground">
            {W.simulatedSettle.title}
          </p>
          <p className="text-[12px] leading-5 text-muted-foreground">
            {W.simulatedSettle.note}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => settle(false)}
              disabled={action.busy}
            >
              <CircleX /> {W.simulatedSettle.failed}
            </Button>
            <Button
              size="sm"
              onClick={() => settle(true)}
              disabled={action.busy}
            >
              {action.busy ? (
                <Loader2 className="animate-spin" />
              ) : (
                <BadgeCheck />
              )}{" "}
              {W.simulatedSettle.paid}
            </Button>
          </div>
          {action.error && (
            <p role="alert" className="text-[12.5px] text-destructive">
              {action.error}
            </p>
          )}
        </div>
      )}
      <div className="flex justify-end">
        <Button onClick={onClose}>{W.done}</Button>
      </div>
    </div>
  );
}

export function WithdrawDialog({
  open,
  balance,
  onClose,
  onChanged,
}: {
  open: boolean;
  balance: CollectiveBalance;
  onClose: () => void;
  onChanged: () => void;
}) {
  const W = t.collective.withdraw;
  const [step, setStep] = useState<Step>({ kind: "loading" });
  const [error, setError] = useState<string | null>(null);
  const [rateMicro, setRateMicro] = useState<number | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const payouts = await api.collectivePayouts(0);
      setRateMicro(payouts.rateMicroUsd);
      if (payouts.provider === "unavailable") setStep({ kind: "unavailable" });
      else
        setStep(
          payouts.account === "ready"
            ? { kind: "amount", payouts }
            : { kind: "account", payouts },
        );
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setStep({ kind: "loading" });
    void load();
  }, [open, load]);

  const rate = rateMicro !== null ? rateText(rateMicro) : null;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-[560px]">
        <div className="min-h-0 overflow-y-auto px-7 pt-7 pb-6 scrollbar-thin">
          <div className="flex items-start gap-4 pr-8">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-success/12 text-success ring-1 ring-inset ring-success/25">
              <Banknote className="size-5" />
            </span>
            <div className="min-w-0">
              <DialogTitle>{W.title}</DialogTitle>
              <DialogDescription className="mt-1">
                {W.description(rate ?? "—")}
              </DialogDescription>
            </div>
          </div>
          <div className="mt-6">
            {error && step.kind === "loading" && <LoadError compact title={t.collective.loadFailed.payouts} detail={error} onRetry={() => void load()} className="py-4" />}
            {error && step.kind !== "loading" && <InlineError message={t.collective.loadFailed.payouts} onRetry={() => void load()} />}
            {step.kind === "loading" && !error && (
              <Delayed>
                <PanelSkeleton lines={2} />
              </Delayed>
            )}
            {step.kind === "unavailable" && (
              <p className="rounded-xl bg-background/50 px-4 py-3 text-[13px] text-muted-foreground ring-1 ring-inset ring-border/70">
                {W.unavailable}
              </p>
            )}
            {step.kind === "account" && (
              <AccountStep payouts={step.payouts} onReady={load} />
            )}
            {step.kind === "amount" && (
              <AmountStep
                balance={balance}
                payouts={step.payouts}
                onSent={(payout) => {
                  setStep({
                    kind: "sent",
                    payout,
                    provider: step.payouts.provider,
                  });
                  onChanged();
                }}
              />
            )}
            {step.kind === "sent" && (
              <SentStep
                payout={step.payout}
                provider={step.provider}
                onSettled={onChanged}
                onClose={onClose}
              />
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
