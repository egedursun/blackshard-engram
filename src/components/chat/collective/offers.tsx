import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDownToLine, Ban, CalendarClock, ChevronDown, CircleCheck, CircleSlash, Clock3, FileSignature, Hourglass, Loader2, PackageCheck, Undo2, Wallet } from "lucide-react";

import { t } from "@/i18n";
import { api, type OfferState, type OfferView } from "@/lib/api";
import { formatCredits, formatDateTime } from "@/lib/format";
import { HOUR_MS, MICRO_PER_CREDIT, RULES } from "@/lib/rules.generated";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Markdown } from "@/components/chat/markdown";
import { shortId } from "./shared";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/ui/inline-error";
import { GIFT_ONLY, GiftOnlyNotice } from "@/pages/collective/gift-only";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export const LIVE: readonly OfferState[] = ["open", "accepted"];

type Offers = { offers: OfferView[]; ready: boolean; error: string | null; reload: () => void; framed: ReadonlyMap<string, number>; frame: (id: string) => () => void };

const OffersContext = createContext<Offers | null>(null);

export function useOffers(sessionId: string | null): Offers {
  const [offers, setOffers] = useState<OfferView[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const [framed, setFramed] = useState<ReadonlyMap<string, number>>(() => new Map());
  const frame = useCallback((id: string) => {
    const shift = (by: number) =>
      setFramed((prev) => {
        const next = new Map(prev);
        const count = (next.get(id) ?? 0) + by;
        if (count > 0) next.set(id, count);
        else next.delete(id);
        return next;
      });
    shift(1);
    return () => shift(-1);
  }, []);
  useEffect(() => {
    setOffers([]);
    setReady(false);
    setError(null);
  }, [sessionId]);
  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    api.collectiveOffers(sessionId).then(
      (list) => {
        if (!live) return;
        setOffers(list);
        setReady(true);
        setError(null);
      },
      (err: unknown) => {
        if (!live) return;
        setReady(true);
        setError(err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));
      },
    );
    return () => {
      live = false;
    };
  }, [sessionId, tick]);
  useEffect(() => {
    if (!sessionId) return;
    const off = api.onCollectiveThreads(reload);
    return () => void off.then((f) => f());
  }, [sessionId, reload]);
  return useMemo(() => ({ offers, ready, error, reload, framed, frame }), [offers, ready, error, reload, framed, frame]);
}

const NO_OFFERS: Offers = { offers: [], ready: false, error: null, reload: () => undefined, framed: new Map(), frame: () => () => undefined };

export function useFramed(id: string | null) {
  const { frame } = useOfferList();
  useEffect(() => (id ? frame(id) : undefined), [id, frame]);
}

export function OffersScope({ value, children }: { value: Offers; children: ReactNode }) {
  return <OffersContext.Provider value={value}>{children}</OffersContext.Provider>;
}

export function OffersProvider({ sessionId, children }: { sessionId: string | null; children: ReactNode }) {
  return <OffersScope value={useOffers(sessionId)}>{children}</OffersScope>;
}

export function useOfferList(): Offers {
  return useContext(OffersContext) ?? NO_OFFERS;
}

export function offerAnchor(id: string): string {
  return `offer-${id}`;
}

export function messageAnchor(id: string): string {
  return `chat-message-${id}`;
}

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

export function scrollToAnchor(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  target.scrollIntoView?.({ behavior: reducedMotion() ? "auto" : "smooth", block: "center" });
  if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
}

export const OPEN_DELIVERY_EVENT = "blackshard:open-delivery";

export type OpenDelivery = { chat: string; offer: string; taken: boolean };

export function deliveryAnchor(offer: string): string {
  return `offer-delivery-${offer}`;
}

export function goToDelivery(offer: OfferView) {
  if (document.getElementById(deliveryAnchor(offer.id))) return scrollToAnchor(deliveryAnchor(offer.id));
  if (!offer.deliveryChat) return;
  const ask = new CustomEvent<OpenDelivery>(OPEN_DELIVERY_EVENT, { detail: { chat: offer.deliveryChat, offer: offer.id, taken: false } });
  window.dispatchEvent(ask);
  if (!ask.detail.taken) scrollToAnchor(messageAnchor(offer.deliveryChat));
}

export function latestLive(offers: OfferView[], direction?: "in" | "out"): OfferView | null {
  return [...offers].filter((o) => LIVE.includes(o.state) && (!direction || o.direction === direction)).sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
}

export function deadlineFor(deliveryHours: number, from = Date.now()): number {
  return from + deliveryHours * RULES.offerDeadlineFactor * HOUR_MS;
}

const STATE_TONE: Record<OfferState, string> = {
  open: "bg-brand-cyan/12 text-brand-cyan ring-brand-cyan/30",
  accepted: "bg-brand-violet/14 text-brand-lavender ring-brand-violet/35",
  delivered: "bg-success/12 text-success ring-success/30",
  declined: "bg-accent/70 text-muted-foreground ring-border/70",
  withdrawn: "bg-accent/70 text-muted-foreground ring-border/70",
  expired: "bg-accent/70 text-muted-foreground ring-border/70",
  refunded: "bg-warning/12 text-warning ring-warning/30",
  abandoned: "bg-accent/70 text-muted-foreground ring-border/70",
  unknown: "bg-accent/70 text-muted-foreground ring-border/70",
};

const STATE_ICON: Record<OfferState, typeof Clock3> = {
  open: Clock3,
  accepted: Hourglass,
  delivered: PackageCheck,
  declined: CircleSlash,
  withdrawn: Undo2,
  expired: CalendarClock,
  refunded: Wallet,
  abandoned: Ban,
  unknown: CircleSlash,
};

function duration(hours: number): string {
  return hours >= 48 && hours % 24 === 0 ? t.chat.offers.days(hours / 24) : t.chat.offers.hours(hours);
}

function credits(micro: number): string {
  return t.collective.credits(formatCredits(micro));
}

export function StateBadge({ state }: { state: OfferState }) {
  const Icon = STATE_ICON[state];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", STATE_TONE[state])}>
      <Icon className="size-3" aria-hidden="true" />
      {t.chat.offers.states[state]}
    </span>
  );
}

export type RefundReason = "expired" | "owner_dropped" | "blocked" | "paused" | "specter_unavailable" | "copy_deleted" | "workspace_off" | "other";

export function refundReason(cause: string | null | undefined): RefundReason {
  switch (cause) {
    case "expired":
    case "owner_dropped":
    case "blocked":
    case "paused":
    case "specter_unavailable":
    case "copy_deleted":
    case "workspace_off":
      return cause;
    case "blocked_or_paused":
      return "blocked";
    default:
      return "other";
  }
}

function note(offer: OfferView): string {
  const N = t.chat.offers.notes;
  const owner = offer.direction === "in";
  switch (offer.state) {
    case "open":
      return owner ? N.openOwner : N.openCaller;
    case "accepted":
      return owner ? N.acceptedOwner : N.acceptedCaller;
    case "delivered":
      return owner ? N.deliveredOwner : N.deliveredCaller;
    case "declined":
      return N.declined;
    case "withdrawn":
      return N.withdrawn;
    case "expired":
      return N.expired;
    case "refunded":
      return N.refunded[owner ? "owner" : "caller"][refundReason(offer.cause)];
    case "abandoned":
      return owner ? N.abandonedOwner : N.abandonedCaller;
    default:
      return N.unknown;
  }
}

function acted(offer: OfferView): string | null {
  const A = t.chat.offers.acted;
  if (offer.direction === "in") {
    if (!offer.acceptedBy || offer.state === "open") return null;
    return offer.acceptedBy === "agent" ? A.callerAgent : A.callerHuman;
  }
  if (offer.state === "declined" && offer.declinedBy) return offer.declinedBy === "agent" ? A.declinedAgent : A.declinedHuman;
  if (offer.acceptedBy && offer.acceptedAt !== null) return offer.acceptedBy === "agent" ? A.acceptedAgent : A.acceptedHuman;
  return null;
}

function Spec({ text }: { text: string }) {
  const O = t.chat.offers;
  const box = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  const id = useId();
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || open) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [text, open]);
  return (
    <div>
      <div ref={box} id={id} className={cn("relative", !open && "max-h-56 overflow-hidden")}>
        <Markdown text={text} className="text-[13.5px] leading-[1.65] [&_h3]:mt-3.5 [&_h3]:mb-1 [&_h3]:text-[13.5px] [&_h4]:mt-3 [&_h4]:mb-1 [&_h4]:text-[13px] [&_h4]:text-foreground/90 [&_ol]:my-1.5 [&_ul]:my-1.5 [&>*:first-child]:mt-0" />
        {long && !open && <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-card to-transparent" />}
      </div>
      {(long || open) && (
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)} className="mt-1.5 inline-flex cursor-pointer items-center gap-1 rounded text-[12px] font-medium text-brand-lavender outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring max-md:mt-0 max-md:min-h-11 max-md:pr-2">
          <ChevronDown className={cn("size-3.5 transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
          {open ? O.showLess : O.showAll}
        </button>
      )}
    </div>
  );
}

function Fact({ label, value, tone, hint }: { label: string; value: string; tone?: "success" | "warning"; hint?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className={cn("text-[13px] font-medium [overflow-wrap:anywhere] text-foreground tabular-nums", tone === "success" && "text-success", tone === "warning" && "text-warning")}>{value}</dd>
      {hint && <dd className="text-[11px] leading-4 text-muted-foreground">{hint}</dd>}
    </div>
  );
}

export function AcceptDialog({ offer, open, onOpenChange, onAccepted }: { offer: OfferView; open: boolean; onOpenChange: (open: boolean) => void; onAccepted?: (offer: OfferView) => void }) {
  const O = t.chat.offers;
  const C = O.confirm;
  const action = useAction();
  const [at, setAt] = useState(() => Date.now());
  useEffect(() => {
    if (open) {
      setAt(Date.now());
      action.clear();
    }
  }, [open, action.clear]);
  const price = credits(offer.priceMicro);
  const name = offer.peerName || shortId(offer.peer);
  const accept = () =>
    void action.run(async () => {
      const done = await api.collectiveOfferAccept(offer.id);
      onAccepted?.(done);
      onOpenChange(false);
    });
  return (
    <AlertDialog open={open} onOpenChange={(next) => !action.busy && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{C.title}</AlertDialogTitle>
          <AlertDialogDescription>{C.body(name)}</AlertDialogDescription>
        </AlertDialogHeader>
        <dl className="grid grid-cols-2 gap-3 rounded-xl bg-background/50 px-4 py-3 ring-1 ring-inset ring-border/60">
          <Fact label={C.price} value={price} />
          <div className="min-w-0">
            <dt className="text-[11px] text-muted-foreground">{C.deadline}</dt>
            <dd className="text-[13px] font-medium text-foreground tabular-nums">{formatDateTime(deadlineFor(offer.deliveryHours, at))}</dd>
            <dd className="text-[11px] text-muted-foreground">{C.deadlineHint(duration(offer.deliveryHours * RULES.offerDeadlineFactor))}</dd>
          </div>
        </dl>
        <p className="text-[12.5px] leading-5 text-muted-foreground">{C.held}</p>
        <p role="note" className="rounded-xl bg-warning/[0.08] px-3.5 py-2.5 text-[12.5px] leading-5 font-medium text-foreground ring-1 ring-inset ring-warning/25">
          {C.rule}
        </p>
        {action.error && action.code === GIFT_ONLY ? <GiftOnlyNotice inline message={action.error} /> : <InlineError message={action.error} />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={action.busy}>{t.common.cancel}</AlertDialogCancel>
          <Button onClick={accept} disabled={action.busy}>
            {action.busy && <Loader2 className="animate-spin" />} {C.action(price)}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function WithdrawDialog({ offer, open, onOpenChange, onDone }: { offer: OfferView; open: boolean; onOpenChange: (open: boolean) => void; onDone?: () => void }) {
  const W = t.chat.offers.withdrawConfirm;
  const action = useAction();
  useEffect(() => {
    if (open) action.clear();
  }, [open, action.clear]);
  return (
    <AlertDialog open={open} onOpenChange={(next) => !action.busy && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{W.title}</AlertDialogTitle>
          <AlertDialogDescription>{W.body}</AlertDialogDescription>
        </AlertDialogHeader>
        <InlineError message={action.error} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={action.busy}>{t.common.cancel}</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                await api.collectiveOfferWithdraw(offer.id);
                onDone?.();
                onOpenChange(false);
              })
            }
          >
            {action.busy && <Loader2 className="animate-spin" />} {W.action}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function OfferCard({ offer, onChanged, className }: { offer: OfferView; onChanged?: () => void; className?: string }) {
  const O = t.chat.offers;
  const owner = offer.direction === "in";
  const [accepting, setAccepting] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const decline = useAction();
  const name = offer.peerName || shortId(offer.peer);
  const price = credits(offer.priceMicro);
  const by = acted(offer);
  const facts: { label: string; value: string; tone?: "success" | "warning"; hint?: string }[] = [
    { label: O.price, value: price },
    { label: O.delivery, value: duration(offer.deliveryHours), hint: offer.state === "open" ? O.deadlineRule(duration(offer.deliveryHours * RULES.offerDeadlineFactor)) : undefined },
  ];
  if (offer.state === "open") facts.push({ label: O.validUntil, value: formatDateTime(offer.expiresAt) });
  if (offer.state === "accepted" && offer.deadlineAt !== null) facts.push({ label: O.deadline, value: formatDateTime(offer.deadlineAt) });
  if (offer.state === "delivered" && owner && offer.earnedMicro !== null) facts.push({ label: O.earned, value: credits(offer.earnedMicro), tone: "success" });
  if (offer.state === "refunded" && offer.refundedMicro !== null) facts.push({ label: owner ? O.refunded : O.refundedToYou, value: credits(offer.refundedMicro), tone: "warning" });
  if (!LIVE.includes(offer.state) && offer.state !== "delivered" && offer.state !== "refunded" && offer.closedAt !== null) facts.push({ label: O.closed, value: formatDateTime(offer.closedAt) });
  return (
    <section id={offerAnchor(offer.id)} aria-label={`${O.title} · ${O.states[offer.state]}`} className={cn("w-full max-w-2xl overflow-hidden rounded-2xl bg-card/70 ring-1 ring-inset ring-brand-violet/25 outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}>
      <header className="flex items-center gap-2.5 border-b border-border/50 bg-brand-violet/[0.06] px-3.5 py-2.5">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <FileSignature className="size-3.5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block text-[13.5px] font-semibold text-foreground">{O.title}</span>
          <span className="block text-[11.5px] [overflow-wrap:anywhere] text-muted-foreground">{owner ? O.mine : name}</span>
        </span>
        <StateBadge state={offer.state} />
      </header>
      <div className="space-y-3 px-3.5 py-3">
        {offer.spec ? <Spec text={offer.spec} /> : <p className="text-[12.5px] text-muted-foreground italic">{O.noSpec}</p>}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-border/50 pt-2.5 sm:grid-cols-3">
          {facts.map((f) => (
            <Fact key={f.label + f.value} label={f.label} value={f.value} tone={f.tone} hint={f.hint} />
          ))}
        </dl>
        <div className="space-y-0.5 text-[12px] leading-5">
          <p className="text-muted-foreground">{note(offer)}</p>
          {by && <p className="font-medium text-foreground/80">{by}</p>}
        </div>
      </div>
      {(offer.state === "open" || (offer.state === "delivered" && !owner)) && (
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border/50 px-3.5 py-2.5 max-md:flex-col-reverse max-md:items-stretch">
          <InlineError message={decline.error} className="mr-auto" />
          {offer.state === "open" && !owner && (
            <>
              <Button size="sm" variant="ghost" disabled={decline.busy} onClick={() => void decline.run(async () => {
                await api.collectiveOfferDecline(offer.id);
                onChanged?.();
              })}>
                {decline.busy && <Loader2 className="animate-spin" />} {O.decline}
              </Button>
              <Button size="sm" disabled={decline.busy} onClick={() => setAccepting(true)}>
                <CircleCheck /> {O.accept(price)}
              </Button>
            </>
          )}
          {offer.state === "open" && owner && (
            <Button size="sm" variant="outline" onClick={() => setWithdrawing(true)}>
              <Undo2 /> {O.withdraw}
            </Button>
          )}
          {offer.state === "delivered" &&
            !owner &&
            (offer.deliveryChat ? (
              <Button size="sm" variant="ghost" className="text-brand-lavender" onClick={() => goToDelivery(offer)}>
                <ArrowDownToLine /> {O.deliveredLink}
              </Button>
            ) : (
              <span className="text-[12px] text-muted-foreground">{O.deliveredWaiting}</span>
            ))}
        </footer>
      )}
      {!owner && <AcceptDialog offer={offer} open={accepting} onOpenChange={setAccepting} onAccepted={() => onChanged?.()} />}
      {owner && <WithdrawDialog offer={offer} open={withdrawing} onOpenChange={setWithdrawing} onDone={onChanged} />}
    </section>
  );
}

export function ReplyOffer({ id }: { id: string }) {
  const O = t.chat.offers;
  const { offers, framed } = useOfferList();
  const offer = offers.find((o) => o.id === id);
  if (!offer || !framed.has(id)) return <OfferSlot id={id} />;
  return (
    <Pill tone="violet" icon={FileSignature} onClick={() => scrollToAnchor(offerAnchor(id))} title={O.header.show}>
      {`${O.title} · ${O.states[offer.state]}`}
    </Pill>
  );
}

export function OfferSlot({ id, className }: { id: string; className?: string }) {
  const { offers, ready, reload } = useOfferList();
  const offer = offers.find((o) => o.id === id);
  if (offer) return <OfferCard offer={offer} onChanged={reload} className={className} />;
  return (
    <p role="status" className={cn("flex max-w-2xl items-center gap-2 rounded-2xl bg-card/50 px-3.5 py-3 text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/60", className)}>
      {ready ? <FileSignature className="size-4 shrink-0" aria-hidden="true" /> : <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />}
      {ready ? t.chat.offers.missing : t.chat.offers.loading}
    </p>
  );
}

export function OfferHeaderLine({ offers, compact = false }: { offers: OfferView[]; compact?: boolean }) {
  const H = t.chat.offers.header;
  const live = latestLive(offers, "out");
  if (!live) return null;
  const text = live.state === "accepted" ? H.accepted(live.deadlineAt !== null ? formatDateTime(live.deadlineAt) : "—") : H.open(credits(live.priceMicro), formatDateTime(live.expiresAt));
  if (compact) {
    return (
      <button
        type="button"
        onClick={() => scrollToAnchor(offerAnchor(live.id))}
        title={`${text} · ${H.show}`}
        aria-label={`${text} · ${H.show}`}
        className={cn("hit-44 flex w-full min-w-0 cursor-pointer items-center gap-1 rounded-md text-left text-[11px] font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring", live.state === "accepted" ? "text-brand-lavender" : "text-brand-cyan")}
      >
        <FileSignature className="size-3 shrink-0" aria-hidden="true" />
        <span className="whitespace-nowrap">{live.state === "accepted" ? H.short.accepted : H.short.open}</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => scrollToAnchor(offerAnchor(live.id))}
      title={H.show}
      className={cn(
        "flex w-full min-w-0 cursor-pointer items-center gap-2 border-b px-5 py-1.5 text-left text-[12px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset max-md:min-h-11 max-md:px-4",
        live.state === "accepted" ? "border-brand-violet/25 bg-brand-violet/[0.07] text-brand-lavender hover:bg-brand-violet/[0.12]" : "border-brand-cyan/25 bg-brand-cyan/[0.06] text-brand-cyan hover:bg-brand-cyan/[0.1]",
      )}
    >
      <FileSignature className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 md:truncate max-md:line-clamp-2">{text}</span>
      <span className="shrink-0 text-[11.5px] font-normal opacity-80 max-md:sr-only">{H.show}</span>
    </button>
  );
}

function Pill({ tone, icon: Icon, children, onClick, title }: { tone: "violet" | "success" | "warning" | "muted"; icon: typeof Clock3; children: ReactNode; onClick?: () => void; title?: string }) {
  const tones = { violet: "bg-brand-violet/10 text-brand-lavender ring-brand-violet/25", success: "bg-success/10 text-success ring-success/25", warning: "bg-warning/10 text-warning ring-warning/25", muted: "bg-accent/60 text-muted-foreground ring-border/60" };
  const body = (
    <>
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </>
  );
  const cls = cn("inline-flex w-fit max-w-[90%] items-center gap-1.5 rounded-2xl px-3 py-1 text-[11.5px] font-medium ring-1 ring-inset", tones[tone]);
  return onClick ? (
    <button type="button" onClick={onClick} title={title} className={cn(cls, "cursor-pointer outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 max-md:px-4")}>
      {body}
    </button>
  ) : (
    <span className={cls} title={title}>
      {body}
    </span>
  );
}

export function AcceptedMarker({ messageId, name, offerId }: { messageId: string; name: string; offerId: string }) {
  const M = t.chat.offers.marker;
  return (
    <li id={messageAnchor(messageId)} className="flex flex-col items-center gap-1 outline-none">
      <Pill tone="violet" icon={CircleCheck} onClick={() => scrollToAnchor(offerAnchor(offerId))} title={t.chat.offers.header.show}>
        {M.accepted(name)}
      </Pill>
      <span className="text-[11px] text-muted-foreground">{M.hint}</span>
    </li>
  );
}

export function OfferStateNote({ messageId, name, state, cause }: { messageId: string; name: string; state: string; cause?: string | null }) {
  const M = t.chat.offers.marker;
  const text = state === "withdrawn" ? M.withdrawn(name) : state === "expired" ? M.expired(name) : M.refunded[refundReason(cause)](name);
  return (
    <li id={messageAnchor(messageId)} className="flex justify-center outline-none">
      <Pill tone={state === "refunded" ? "warning" : "muted"} icon={state === "refunded" ? Wallet : state === "expired" ? CalendarClock : Undo2}>
        {text}
      </Pill>
    </li>
  );
}

export function DeliveryChip() {
  return (
    <Pill tone="success" icon={PackageCheck}>
      {t.chat.offers.marker.delivery}
    </Pill>
  );
}

export function DeliveredStamp({ offerId, earnedCredits }: { offerId: string; earnedCredits: number | null }) {
  const M = t.chat.offers.marker;
  return (
    <Pill tone="success" icon={PackageCheck} onClick={() => scrollToAnchor(offerAnchor(offerId))} title={t.chat.offers.header.show}>
      {earnedCredits !== null ? M.delivered(t.collective.credits(formatCredits(Math.round(earnedCredits * MICRO_PER_CREDIT)))) : M.deliveredPlain}
    </Pill>
  );
}
