import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDownToLine, Ban, CalendarClock, ChevronDown, CircleCheck, CircleSlash, Clock3, FileSignature, Hourglass, Loader2, PackageCheck, Undo2, Wallet } from "lucide-react";

import { useLang } from "../../i18n";
import { cn } from "../../utils";
import { Markdown } from "../markdown";
import { Button } from "../../button";
import { InlineError } from "../../inline-error";
import { Delayed } from "../../skeleton";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../../alert-dialog";
import { useCollectiveApi, type OfferState, type OfferView } from "./api";
import { formatCredits, formatDateTime, useAction, useWords, type Loaded } from "./shared";
import { RULES, type CollectiveWords } from "./words";
import { shortId } from "../engram/shared";

export const LIVE: readonly OfferState[] = ["open", "accepted"];

export const WAIT_NOTE_MS = 1200;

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

export const OPEN_DELIVERY_EVENT = "engram-world:open-delivery";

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

type Scope = { chat: string; loaded: Loaded; framed: ReadonlyMap<string, number>; frame: (id: string) => () => void };

const OffersContext = createContext<Scope | null>(null);

export function OffersScope({ chat, loaded, children }: { chat: string; loaded: Loaded; children: ReactNode }) {
  const outer = useContext(OffersContext);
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
  const shared = outer && outer.chat === chat;
  const value = useMemo(() => (shared ? { ...outer, loaded } : { chat, loaded, framed, frame }), [shared, outer, chat, loaded, framed, frame]);
  return <OffersContext.Provider value={value}>{children}</OffersContext.Provider>;
}

export function useOffersScope() {
  return useContext(OffersContext);
}

export function useFramed(id: string | null) {
  const frame = useContext(OffersContext)?.frame;
  useEffect(() => (id && frame ? frame(id) : undefined), [id, frame]);
}

export function deadlineFor(deliveryHours: number, from = Date.now()): number {
  return from + deliveryHours * RULES.offerDeadlineFactor * RULES.hourMs;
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

function duration(w: CollectiveWords, hours: number): string {
  return hours >= 48 && hours % 24 === 0 ? w.offers.days(hours / 24) : w.offers.hours(hours);
}

export function StateBadge({ state }: { state: OfferState }) {
  const w = useWords();
  const Icon = STATE_ICON[state] ?? CircleSlash;
  return (
    <span data-offer-state={state} className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", STATE_TONE[state] ?? STATE_TONE.unknown)}>
      <Icon className="size-3" aria-hidden="true" />
      {w.offers.states[state] ?? w.offers.states.unknown}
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

function note(w: CollectiveWords, offer: OfferView): string {
  const N = w.offers.notes;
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

function acted(w: CollectiveWords, offer: OfferView): string | null {
  const A = w.offers.acted;
  if (offer.direction === "in") {
    if (!offer.acceptedBy || offer.state === "open") return null;
    return offer.acceptedBy === "agent" ? A.callerAgent : A.callerHuman;
  }
  if (offer.state === "declined" && offer.declinedBy) return offer.declinedBy === "agent" ? A.declinedAgent : A.declinedHuman;
  if (offer.acceptedBy && offer.acceptedAt !== null) return offer.acceptedBy === "agent" ? A.acceptedAgent : A.acceptedHuman;
  return null;
}

function Spec({ text }: { text: string }) {
  const w = useWords();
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
          {open ? w.offers.showLess : w.offers.showAll}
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

export function AcceptDialog({ chat, offer, open, onOpenChange, onAccepted }: { chat: string; offer: OfferView; open: boolean; onOpenChange: (open: boolean) => void; onAccepted?: (offer: OfferView) => void }) {
  const w = useWords();
  const lang = useLang();
  const api = useCollectiveApi();
  const C = w.offers.confirm;
  const action = useAction();
  const [at, setAt] = useState(() => Date.now());
  useEffect(() => {
    if (open) {
      setAt(Date.now());
      action.clear();
    }
  }, [open, action.clear]);
  const price = w.credits(formatCredits(offer.priceMicro, lang));
  const name = offer.peerName || shortId(offer.peer);
  const accept = () =>
    void action.run(async () => {
      const done = await api.accept(chat, offer.id);
      onAccepted?.(done);
      onOpenChange(false);
    });
  return (
    <AlertDialog open={open} onOpenChange={(next) => !action.busy && onOpenChange(next)}>
      <AlertDialogContent data-accept-dialog>
        <AlertDialogHeader>
          <AlertDialogTitle>{C.title}</AlertDialogTitle>
          <AlertDialogDescription>{C.body(name)}</AlertDialogDescription>
        </AlertDialogHeader>
        <dl className="grid grid-cols-2 gap-3 rounded-xl bg-background/50 px-4 py-3 ring-1 ring-inset ring-border/60">
          <Fact label={C.price} value={price} />
          <div className="min-w-0">
            <dt className="text-[11px] text-muted-foreground">{C.deadline}</dt>
            <dd className="text-[13px] font-medium text-foreground tabular-nums">{formatDateTime(deadlineFor(offer.deliveryHours, at), lang)}</dd>
            <dd className="text-[11px] text-muted-foreground">{C.deadlineHint(duration(w, offer.deliveryHours * RULES.offerDeadlineFactor))}</dd>
          </div>
        </dl>
        <p className="text-[12.5px] leading-5 text-muted-foreground">{C.held}</p>
        <p role="note" className="rounded-xl bg-warning/[0.08] px-3.5 py-2.5 text-[12.5px] leading-5 font-medium text-foreground ring-1 ring-inset ring-warning/25">
          {C.rule}
        </p>
        {action.busy && (
          <Delayed ms={WAIT_NOTE_MS}>
            <p role="status" data-waiting className="flex items-center gap-2 text-[12px] text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {w.world.waitingApproval}
            </p>
          </Delayed>
        )}
        <InlineError message={action.error} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={action.busy}>{w.world.cancel}</AlertDialogCancel>
          <Button onClick={accept} disabled={action.busy} data-accept-confirm>
            {action.busy && <Loader2 className="animate-spin" />} {C.action(price)}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function WithdrawDialog({ offer, open, onOpenChange, onDone, withdraw }: { offer: OfferView; open: boolean; onOpenChange: (open: boolean) => void; onDone?: (offer: OfferView) => void; withdraw: (id: string) => Promise<OfferView> }) {
  const w = useWords();
  const W = w.offers.withdrawConfirm;
  const action = useAction();
  useEffect(() => {
    if (open) action.clear();
  }, [open, action.clear]);
  return (
    <AlertDialog open={open} onOpenChange={(next) => !action.busy && onOpenChange(next)}>
      <AlertDialogContent data-withdraw-dialog>
        <AlertDialogHeader>
          <AlertDialogTitle>{W.title}</AlertDialogTitle>
          <AlertDialogDescription>{W.body}</AlertDialogDescription>
        </AlertDialogHeader>
        <InlineError message={action.error} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={action.busy}>{w.world.cancel}</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={action.busy}
            data-withdraw-confirm
            onClick={() =>
              void action.run(async () => {
                const done = await withdraw(offer.id);
                onDone?.(done);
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

export function OfferCard({ chat, offer, onChanged, className, withdraw }: { chat: string; offer: OfferView; onChanged?: () => void; className?: string; withdraw?: (id: string) => Promise<OfferView> }) {
  const w = useWords();
  const lang = useLang();
  const api = useCollectiveApi();
  const O = w.offers;
  const owner = offer.direction === "in";
  const [accepting, setAccepting] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [shown, setShown] = useState<OfferView>(offer);
  useEffect(() => setShown(offer), [offer]);
  const decline = useAction();
  const name = shown.peerName || shortId(shown.peer);
  const price = w.credits(formatCredits(shown.priceMicro, lang));
  const by = acted(w, shown);
  const facts: { label: string; value: string; tone?: "success" | "warning"; hint?: string }[] = [
    { label: O.price, value: price },
    { label: O.delivery, value: duration(w, shown.deliveryHours), hint: shown.state === "open" ? O.deadlineRule(duration(w, shown.deliveryHours * RULES.offerDeadlineFactor)) : undefined },
  ];
  if (shown.state === "open") facts.push({ label: O.validUntil, value: formatDateTime(shown.expiresAt, lang) });
  if (shown.state === "accepted" && shown.deadlineAt !== null) facts.push({ label: O.deadline, value: formatDateTime(shown.deadlineAt, lang) });
  if (shown.state === "delivered" && owner && shown.earnedMicro !== null) facts.push({ label: O.earned, value: w.credits(formatCredits(shown.earnedMicro, lang)), tone: "success" });
  if (shown.state === "refunded" && shown.refundedMicro !== null) facts.push({ label: owner ? O.refunded : O.refundedToYou, value: w.credits(formatCredits(shown.refundedMicro, lang)), tone: "warning" });
  if (!LIVE.includes(shown.state) && shown.state !== "delivered" && shown.state !== "refunded" && shown.closedAt !== null) facts.push({ label: O.closed, value: formatDateTime(shown.closedAt, lang) });
  const changed = (next: OfferView) => {
    setShown(next);
    onChanged?.();
  };
  return (
    <section id={offerAnchor(shown.id)} data-offer={shown.id} aria-label={`${O.title} · ${O.states[shown.state]}`} className={cn("w-full max-w-2xl overflow-hidden rounded-2xl bg-card/70 ring-1 ring-inset ring-brand-violet/25 outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}>
      <header className="flex items-center gap-2.5 border-b border-border/50 bg-brand-violet/[0.06] px-3.5 py-2.5">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <FileSignature className="size-3.5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block text-[13.5px] font-semibold text-foreground">{O.title}</span>
          <span className="block text-[11.5px] [overflow-wrap:anywhere] text-muted-foreground">{owner ? O.mine : name}</span>
        </span>
        <StateBadge state={shown.state} />
      </header>
      <div className="space-y-3 px-3.5 py-3">
        {shown.spec ? <Spec text={shown.spec} /> : <p className="text-[12.5px] text-muted-foreground italic">{O.noSpec}</p>}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-border/50 pt-2.5 sm:grid-cols-3">
          {facts.map((f) => (
            <Fact key={f.label + f.value} label={f.label} value={f.value} tone={f.tone} hint={f.hint} />
          ))}
        </dl>
        <div className="space-y-0.5 text-[12px] leading-5">
          <p className="text-muted-foreground">{note(w, shown)}</p>
          {by && <p className="font-medium text-foreground/80">{by}</p>}
        </div>
      </div>
      {((shown.state === "open" && (!owner || withdraw)) || (shown.state === "delivered" && !owner)) && (
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border/50 px-3.5 py-2.5 max-md:flex-col-reverse max-md:items-stretch">
          <InlineError message={decline.error} className="mr-auto" />
          {shown.state === "open" && !owner && (
          <>
          <Button
            size="sm"
            variant="ghost"
            data-offer-decline
            disabled={decline.busy}
            onClick={() =>
              void decline.run(async () => {
                changed(await api.decline(chat, shown.id));
              })
            }
          >
            {decline.busy && <Loader2 className="animate-spin" />} {O.decline}
          </Button>
          <Button size="sm" data-offer-accept disabled={decline.busy} onClick={() => setAccepting(true)}>
            <CircleCheck /> {O.accept(price)}
          </Button>
          </>
          )}
          {shown.state === "open" && owner && (
            <Button size="sm" variant="outline" data-offer-withdraw onClick={() => setWithdrawing(true)}>
              <Undo2 /> {O.withdraw}
            </Button>
          )}
          {shown.state === "delivered" &&
            !owner &&
            (shown.deliveryChat ? (
              <Button size="sm" variant="ghost" data-offer-delivery-link className="text-brand-lavender" onClick={() => goToDelivery(shown)}>
                <ArrowDownToLine /> {O.deliveredLink}
              </Button>
            ) : (
              <span className="text-[12px] text-muted-foreground">{O.deliveredWaiting}</span>
            ))}
        </footer>
      )}
      {!owner && <AcceptDialog chat={chat} offer={shown} open={accepting} onOpenChange={setAccepting} onAccepted={changed} />}
      {owner && withdraw && <WithdrawDialog offer={shown} open={withdrawing} onOpenChange={setWithdrawing} onDone={changed} withdraw={withdraw} />}
    </section>
  );
}

export function OfferSlot({ id, className }: { id: string; className?: string }) {
  const w = useWords();
  const scope = useOffersScope();
  const offer = scope?.loaded.state?.offers.find((o) => o.id === id);
  if (scope && offer) return <OfferCard chat={scope.chat} offer={offer} onChanged={scope.loaded.reload} className={className} />;
  if (scope?.loaded.error) return <InlineError data-offer-error message={scope.loaded.error} onRetry={scope.loaded.reload} className={cn("max-w-2xl rounded-2xl bg-destructive/[0.06] px-3.5 py-3 ring-1 ring-inset ring-destructive/25", className)} />;
  const ready = Boolean(scope?.loaded.state);
  return (
    <p data-offer-slot={ready ? "missing" : "loading"} role="status" className={cn("flex max-w-2xl items-center gap-2 rounded-2xl bg-card/50 px-3.5 py-3 text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/60", className)}>
      {ready ? <FileSignature className="size-4 shrink-0" aria-hidden="true" /> : <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />}
      {ready ? w.offers.missing : w.offers.loading}
    </p>
  );
}

export function ReplyOffer({ id }: { id: string }) {
  const w = useWords();
  const O = w.offers;
  const scope = useOffersScope();
  const offer = scope?.loaded.state?.offers.find((o) => o.id === id);
  if (!offer || !scope?.framed.has(id)) return <OfferSlot id={id} />;
  return (
    <Pill tone="violet" icon={FileSignature} onClick={() => scrollToAnchor(offerAnchor(id))} title={O.header.show}>
      {`${O.title} · ${O.states[offer.state]}`}
    </Pill>
  );
}

export function Pill({ tone, icon: Icon, children, onClick, title }: { tone: "violet" | "success" | "warning" | "muted"; icon: typeof Clock3; children: ReactNode; onClick?: () => void; title?: string }) {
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

export function OfferStateNote({ messageId, name, state, cause }: { messageId?: string; name: string; state: string; cause?: string | null }) {
  const w = useWords();
  const M = w.offers.marker;
  if (state === "accepted" || state === "declined") {
    return (
      <li id={messageId ? messageAnchor(messageId) : undefined} data-offer-note={state} className="flex justify-center outline-none">
        <Pill tone={state === "accepted" ? "violet" : "muted"} icon={state === "accepted" ? CircleCheck : CircleSlash}>
          {state === "accepted" ? w.world.decided.accepted(name) : w.world.decided.declined(name)}
        </Pill>
      </li>
    );
  }
  const text = state === "withdrawn" ? M.withdrawn(name) : state === "expired" ? M.expired(name) : M.refunded[refundReason(cause)](name);
  return (
    <li id={messageId ? messageAnchor(messageId) : undefined} data-offer-note={state} className="flex justify-center outline-none">
      <Pill tone={state === "refunded" ? "warning" : "muted"} icon={state === "refunded" ? Wallet : state === "expired" ? CalendarClock : Undo2}>
        {text}
      </Pill>
    </li>
  );
}

export function DeliveredStamp({ offerId, earnedMicro }: { offerId: string; earnedMicro: number | null }) {
  const w = useWords();
  const lang = useLang();
  const M = w.offers.marker;
  return (
    <Pill tone="success" icon={PackageCheck} onClick={() => scrollToAnchor(offerAnchor(offerId))} title={w.offers.header.show}>
      {earnedMicro !== null ? M.delivered(w.credits(formatCredits(earnedMicro, lang))) : M.deliveredPlain}
    </Pill>
  );
}

export function DeliveryChip() {
  const w = useWords();
  return (
    <Pill tone="success" icon={PackageCheck}>
      {w.offers.marker.delivery}
    </Pill>
  );
}
