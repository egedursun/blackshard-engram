import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, FileSignature, Ghost, Loader2, PackagePlus, Plus, Star, UserMinus, UserPlus, Users, X } from "lucide-react";
import * as Menu from "@radix-ui/react-dropdown-menu";

import { t } from "@/i18n";
import { api, toBackendError, type ChatMessage, type ChatSession, type InRoom, type InspectedSpecter, type OfferView, type RoomPersonInput, type RoomRefusal, type RoomView, type TalkMessage, type TalkPerson } from "@/lib/api";
import { formatCredits, formatDateTime, formatInteger } from "@/lib/format";
import { displayName } from "@/lib/human-text";
import { cn } from "@/lib/utils";
import { RULES } from "@/lib/rules.generated";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tip";
import { Avatar, photoSrc } from "@/components/ui/avatar";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useFloatingContainer } from "@/components/ui/floating-layer";
import { PersonPicker } from "@/components/chat/collective/person-picker";
import { shortId, specterTitle } from "@/components/chat/collective/shared";
import { formatScore, RatingPicker, rateable } from "@/components/chat/collective/rating";
import { DeliveryChip, ReplyOffer, latestLive } from "@/components/chat/collective/offers";
import { updateDraft } from "@/components/chat/composer-drafts";
import { DeliveryNote, PeerMessage, priceText } from "@/pages/chat/talk/talk-parts";
import { FaceStack, RoomRefused, type RoomFace } from "./room-parts";

export type RoomState = {
  view: RoomView | null;
  specters: Map<string, InspectedSpecter[]>;
  present: RoomView["people"];
  faces: Map<string, RoomFace>;
  to: string[];
  setTo: (ids: string[]) => void;
  total: number;
  error: string | null;
  setError: (e: string | null) => void;
  busy: boolean;
  change: (add: RoomPersonInput[], remove: string[]) => Promise<RoomRefusal[]>;
  reload: () => void;
  byChat: Map<string, TalkMessage[]>;
};

export function isRoomOut(session: ChatSession | null): boolean {
  return session?.room?.side === "out";
}

export function isRoomIn(session: ChatSession | null): boolean {
  return session?.room?.side === "in";
}

export function useRoom(session: ChatSession | null, people: Map<string, TalkPerson>): RoomState | null {
  const sessionId = isRoomOut(session) ? (session?.id ?? null) : null;
  const [view, setView] = useState<RoomView | null>(null);
  const [specters, setSpecters] = useState<Map<string, InspectedSpecter[]>>(new Map());
  const [to, setTo] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    setView(null);
    setSpecters(new Map());
    setTo([]);
    setError(null);
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    api.collectiveRoom(sessionId).then(
      (v) => live && setView(v),
      (err) => live && setError(toBackendError(err).message),
    );
    const off = api.onCollectiveThreads(reload);
    return () => {
      live = false;
      void off.then((f) => f());
    };
  }, [sessionId, tick, reload]);

  const present = useMemo(() => (view?.people ?? []).filter((p) => !p.removed), [view]);
  const ids = present.map((p) => p.peer).join(",");
  useEffect(() => {
    if (!ids) return;
    let live = true;
    api.collectiveInspect(ids.split(",")).then(
      (r) => live && setSpecters(new Map(r.people.map((p) => [p.id, p.found ? p.specters : []]))),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [ids]);

  useEffect(() => {
    setTo((current) => {
      const kept = current.filter((id) => present.some((p) => p.peer === id));
      return kept.length > 0 || present.length === 0 ? kept : present.map((p) => p.peer);
    });
  }, [present]);

  const faces = useMemo(() => {
    const out = new Map<string, RoomFace>();
    for (const p of view?.people ?? []) out.set(p.peer, { name: people.get(p.peer)?.name || p.name, photo: people.get(p.peer)?.photo ?? p.photo });
    return out;
  }, [view, people]);
  const total = present.filter((p) => to.includes(p.peer)).reduce((sum, p) => sum + p.priceMicro, 0);
  const byChat = useMemo(() => {
    const out = new Map<string, TalkMessage[]>();
    for (const m of view?.messages ?? []) if (m.chatMessage) out.set(m.chatMessage, [...(out.get(m.chatMessage) ?? []), m]);
    return out;
  }, [view]);

  const change = useCallback(
    async (add: RoomPersonInput[], remove: string[]) => {
      if (!view) return [];
      setBusy(true);
      setError(null);
      try {
        const done = await api.collectiveRoomChange(view.room.id, add, remove);
        if (done.view) setView(done.view);
        return done.refused;
      } catch (err) {
        setError(toBackendError(err).message);
        return [];
      } finally {
        setBusy(false);
      }
    },
    [view],
  );

  if (!sessionId) return null;
  return { view, specters, present, faces, to, setTo, total, error, setError, busy, change, reload, byChat };
}

function priceOf(list: InspectedSpecter[] | undefined, chosen: string[]): number {
  return Math.max(0, ...(list ?? []).filter((s) => chosen.includes(s.id)).map((s) => s.price_micro));
}

function prestigeOf(list: InspectedSpecter[] | undefined, chosen: string[]): InspectedSpecter["prestige"] {
  return (list ?? []).filter((s) => chosen.includes(s.id)).map((s) => s.prestige).find(Boolean) ?? null;
}

export function inputOf(peer: string, list: InspectedSpecter[] | undefined, chosen: string[]): RoomPersonInput {
  const picked = (list ?? []).filter((s) => chosen.includes(s.id));
  return { peer, specters: chosen, names: picked.map((s) => specterTitle(s.kind, s.name)), priceMicro: priceOf(list, chosen) };
}

export function RoomTitle({ room, faces }: { room: RoomState; faces: Map<string, RoomFace> }) {
  const R = t.chat.talk.room;
  const names = room.present.map((p) => displayName(faces.get(p.peer)?.name, p.name)).join(", ");
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2.5">
      {room.present.length > 0 ? <FaceStack ids={room.present.map((p) => p.peer)} faces={faces} /> : <Users className="size-5 shrink-0 text-muted-foreground" />}
      <div className="min-w-0 leading-tight">
        <p className="truncate text-[14px] font-semibold text-foreground">{room.present.length > 0 ? R.title(names) : R.newTitle}</p>
        <p className="truncate text-[11.5px] text-muted-foreground">{R.sub(room.present.length + 1)}</p>
      </div>
    </div>
  );
}

function SpecterChoice({ peer, list, chosen, onChoose, container }: { peer: string; list: InspectedSpecter[] | undefined; chosen: string[]; onChoose: (ids: string[]) => void; container: HTMLElement | null }) {
  const T = t.chat.talk;
  if (!list) return <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-label={T.loadingSpecters} />;
  if (list.length === 0) return <span className="text-[11.5px] text-warning">{T.noSpecter}</span>;
  const picked = list.filter((s) => chosen.includes(s.id));
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <button type="button" aria-label={t.chat.talk.room.specterFor(peer)} className="flex min-w-0 cursor-pointer items-center gap-1 rounded-md bg-brand-violet/10 px-1.5 py-0.5 text-[11.5px] font-medium text-brand-lavender ring-1 ring-inset ring-brand-violet/25 outline-none hover:bg-brand-violet/[0.16] focus-visible:ring-2 focus-visible:ring-ring">
          <Ghost className="size-3 shrink-0" />
          <span className="truncate" title={picked.length > 0 ? picked.map((s) => specterTitle(s.kind, s.name)).join(", ") : undefined}>{picked.length > 0 ? picked.map((s) => specterTitle(s.kind, s.name)).join(", ") : T.pickPrompt}</span>
        </button>
      </Menu.Trigger>
      <Menu.Portal container={container}>
        <Menu.Content align="start" sideOffset={6} collisionPadding={12} className="z-[150] w-[22rem] max-w-[calc(100vw-2rem)] rounded-xl bg-popover p-1.5 shadow-lg ring-1 ring-border/70 outline-none">
          <p className="px-2 pt-1 pb-1.5 text-[11.5px] leading-4 text-muted-foreground">{T.pickHint}</p>
          {list.map((s) => {
            const on = chosen.includes(s.id);
            return (
              <Menu.CheckboxItem
                key={s.id}
                checked={on}
                onSelect={(e) => {
                  e.preventDefault();
                  const next = on ? chosen.filter((c) => c !== s.id) : [...chosen, s.id];
                  if (next.length > 0) onChoose(next);
                }}
                className={cn("flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 outline-none select-none data-[highlighted]:bg-accent/70", on && "bg-brand-violet/[0.08]")}
              >
                <span className={cn("grid size-4 shrink-0 place-items-center rounded-[5px] ring-1 ring-inset", on ? "bg-primary-from text-primary-foreground ring-primary-from" : "ring-foreground/40")}>{on && <Check className="size-3" strokeWidth={3} />}</span>
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">{specterTitle(s.kind, s.name)}</span>
                <span className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums">{priceText(s.price_micro)}</span>
              </Menu.CheckboxItem>
            );
          })}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

function OfferLine({ offer }: { offer: OfferView | null }) {
  if (!offer) return null;
  const H = t.chat.offers.header;
  const text = offer.state === "accepted" ? H.accepted(offer.deadlineAt !== null ? formatDateTime(offer.deadlineAt) : "—") : H.open(t.collective.credits(formatCredits(offer.priceMicro)), formatDateTime(offer.expiresAt));
  return (
    <span title={text} className={cn("flex min-w-0 items-center gap-1 text-[11px] font-medium", offer.state === "accepted" ? "text-brand-lavender" : "text-brand-cyan")}>
      <FileSignature className="size-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{text}</span>
    </span>
  );
}

function useEdges(count: number) {
  const ref = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setEdges({ left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 });
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => {
      el.removeEventListener("scroll", measure);
      seen.disconnect();
    };
  }, [count]);
  const page = (direction: 1 | -1) => ref.current?.scrollBy({ left: direction * ref.current.clientWidth * 0.8, behavior: "smooth" });
  return { ref, edges, page };
}

const FADE = "3rem";

function fadeOf(edges: { left: boolean; right: boolean }): CSSProperties | undefined {
  if (!edges.left && !edges.right) return undefined;
  const mask = `linear-gradient(to right, ${edges.left ? "transparent" : "black"}, black ${edges.left ? FADE : "0"}, black calc(100% - ${edges.right ? FADE : "0px"}), ${edges.right ? "transparent" : "black"})`;
  return { maskImage: mask, WebkitMaskImage: mask };
}

function EdgeArrow({ side, onClick }: { side: "left" | "right"; onClick: () => void }) {
  const R = t.chat.talk.room;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={side === "left" ? R.scrollBack : R.scrollOn}
      className={cn("absolute top-1/2 z-10 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-popover text-foreground shadow-md ring-1 ring-border/70 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:hidden", side === "left" ? "left-1" : "right-1")}
    >
      {side === "left" ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
    </button>
  );
}

export function RoomPeople({ room, offers, me }: { room: RoomState; offers: OfferView[]; me: string }) {
  const R = t.chat.talk.room;
  const container = useFloatingContainer();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [refused, setRefused] = useState<RoomRefusal[]>([]);
  const full = room.present.length + 1 >= RULES.roomMaxPeople;
  const run = async (add: RoomPersonInput[], remove: string[]) => setRefused(await room.change(add, remove));
  const strip = useEdges(room.present.length);
  return (
    <div className="shrink-0 border-b border-border/60 bg-background/30 px-5 py-2 max-md:px-4">
      <div className="relative">
      {strip.edges.left && <EdgeArrow side="left" onClick={() => strip.page(-1)} />}
      {strip.edges.right && <EdgeArrow side="right" onClick={() => strip.page(1)} />}
      <ul ref={strip.ref} style={fadeOf(strip.edges)} className="flex min-w-0 snap-x gap-2 overflow-x-auto pb-1 scrollbar-thin" aria-label={R.people}>
        {room.present.map((p) => {
          const face = room.faces.get(p.peer);
          const list = room.specters.get(p.peer);
          const prestige = prestigeOf(list, p.specters);
          const online = (list ?? []).some((s) => s.online);
          const offer = latestLive(offers.filter((o) => o.peer === p.peer), "out");
          return (
            <li key={p.peer} className="flex w-[15rem] shrink-0 snap-start items-start gap-2 rounded-xl bg-card/50 px-2.5 py-2 ring-1 ring-inset ring-border/60 max-md:w-[13.5rem]">
              <span className="relative shrink-0">
                <Avatar seed={p.peer} name={displayName(face?.name, p.name)} src={photoSrc(face?.photo)} className="size-8 rounded-lg text-[11px]" />
                {list && <span aria-hidden="true" className={cn("absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-background", online ? "bg-success" : "bg-destructive")} />}
              </span>
              <div className="min-w-0 flex-1 space-y-1 leading-tight">
                <p className="flex min-w-0 items-center gap-1.5">
                  <span title={displayName(face?.name, p.name)} className="truncate text-[12.5px] font-semibold text-foreground">{displayName(face?.name, p.name)}</span>
                  <span className="flex shrink-0 items-center gap-0.5 text-[11px] text-muted-foreground tabular-nums" title={prestige ? t.chat.collective.prestigeHint(formatInteger(prestige.raters)) : undefined}>
                    {prestige ? (
                      <>
                        <Star className="size-3 fill-warning text-warning" />
                        {formatScore(prestige.score)}
                      </>
                    ) : (
                      <span className="text-brand-cyan">{t.chat.collective.isNew}</span>
                    )}
                  </span>
                </p>
                <span className="flex min-w-0 items-center gap-1.5">
                  <SpecterChoice peer={displayName(face?.name, p.name)} list={list} chosen={p.specters} container={container} onChoose={(ids) => void run([{ ...inputOf(p.peer, list, ids), person: p.name }], [])} />
                  <span className={cn("shrink-0 text-[11.5px] tabular-nums", p.priceMicro <= 0 ? "text-success" : "text-muted-foreground")}>{priceText(p.priceMicro)}</span>
                </span>
                {list && priceOf(list, p.specters) > p.priceMicro && (
                  <button type="button" title={R.newPrice(priceText(priceOf(list, p.specters)))} onClick={() => void run([{ ...inputOf(p.peer, list, p.specters), person: p.name }], [])} className="block w-full cursor-pointer truncate text-left text-[11px] font-medium text-warning underline-offset-2 hover:underline">
                    {R.newPrice(priceText(priceOf(list, p.specters)))}
                  </button>
                )}
                <OfferLine offer={offer} />
              </div>
              <Tip content={R.remove}>
                <button type="button" aria-label={R.removeOf(displayName(face?.name, p.name))} onClick={() => setRemoving(p.peer)} className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent/60 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring">
                  <UserMinus className="size-3.5" />
                </button>
              </Tip>
            </li>
          );
        })}
        <li className="flex shrink-0 items-center">
          <Button type="button" variant="outline" size="sm" disabled={full || room.busy} onClick={() => setAdding((v) => !v)} className="h-9 gap-1.5 text-[12.5px]" title={full ? R.full : undefined}>
            {room.busy ? <Loader2 className="size-3.5 animate-spin" /> : <UserPlus className="size-3.5" />}
            {R.add}
          </Button>
        </li>
      </ul>
      </div>
      {refused.length > 0 && (
        <div className="mt-1 flex justify-end">
          <RoomRefused refused={refused} />
        </div>
      )}
      {adding && (
        <AddPerson
          exclude={new Set([...room.present.map((p) => p.peer), me])}
          onClose={() => setAdding(false)}
          onAdd={async (input) => {
            const refusals = await room.change([input], []);
            setRefused(refusals);
            if (refusals.length === 0) setAdding(false);
          }}
        />
      )}
      <AlertDialog open={removing !== null} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{R.removeTitle(displayName(removing ? room.faces.get(removing)?.name : null))}</AlertDialogTitle>
            <AlertDialogDescription>{R.removeBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => removing && void run([], [removing]).then(() => setRemoving(null))}>{R.remove}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function AddPerson({ exclude, onAdd, onClose, action }: { exclude: Set<string>; onAdd: (input: RoomPersonInput) => Promise<void>; onClose: () => void; action?: string }) {
  const R = t.chat.talk.room;
  const [peer, setPeer] = useState<string | null>(null);
  const [list, setList] = useState<InspectedSpecter[] | undefined>(undefined);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  useEffect(() => {
    if (!peer) return;
    let live = true;
    setList(undefined);
    setChosen([]);
    api.collectiveInspect([peer]).then(
      (r) => {
        if (!live) return;
        setList(r.people[0]?.found ? r.people[0].specters : []);
        setName(r.people[0]?.name ?? "");
      },
      () => live && setList([]),
    );
    return () => {
      live = false;
    };
  }, [peer]);
  return (
    <div className="relative mt-2 space-y-2 rounded-xl bg-background/40 p-2.5 ring-1 ring-inset ring-border/60">
      <button type="button" aria-label={t.common.close} onClick={onClose} className="absolute top-2 right-2 grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        <X className="size-3.5" />
      </button>
      {peer === null ? (
        <PersonPicker inputId="room-add-id" label={R.addTitle} action={R.choosePerson} autoFocus include={(p) => !exclude.has(p.peer) && !p.blocked} onPick={async (id) => setPeer(id)} />
      ) : (
        <div className="space-y-2">
          <p className="text-[12.5px] font-medium text-foreground">{R.chooseSpecters(displayName(name) || shortId(peer))}</p>
          {list === undefined ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          ) : list.length === 0 ? (
            <p className="text-[12px] text-warning">{t.chat.talk.noSpecter}</p>
          ) : (
            <ul className="flex flex-wrap gap-1.5">
              {list.map((s) => {
                const on = chosen.includes(s.id);
                return (
                  <li key={s.id}>
                    <button type="button" aria-pressed={on} onClick={() => setChosen(on ? chosen.filter((c) => c !== s.id) : [...chosen, s.id])} className={cn("flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] ring-1 ring-inset outline-none focus-visible:ring-2 focus-visible:ring-ring", on ? "bg-brand-violet/15 text-foreground ring-brand-violet/40" : "text-muted-foreground ring-border/70 hover:bg-accent/50")}>
                      {on ? <Check className="size-3" /> : <Plus className="size-3" />}
                      {specterTitle(s.kind, s.name)} · {priceText(s.price_micro)}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setPeer(null)}>
              {t.common.back}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={chosen.length === 0 || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onAdd({ ...inputOf(peer, list, chosen), person: displayName(name) || null });
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy && <Loader2 className="size-3.5 animate-spin" />}
              {action ?? R.addConfirm}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function NewRoom({ me, onClose, onCreated }: { me: string; onClose: () => void; onCreated: (sessionId: string) => void }) {
  const R = t.chat.talk.room;
  const [people, setPeople] = useState<RoomPersonInput[]>([]);
  const [refused, setRefused] = useState<RoomRefusal[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const full = people.length + 1 >= RULES.roomMaxPeople;
  return (
    <div className="relative space-y-2 rounded-xl bg-background/40 p-2.5 ring-1 ring-inset ring-border/60">
      <p className="flex items-center gap-1.5 pr-6 text-[12.5px] font-semibold text-foreground">
        <Users className="size-3.5 text-brand-lavender" /> {R.newTitle}
      </p>
      <p className="text-[11.5px] leading-4 text-muted-foreground">{R.newHint}</p>
      {people.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={R.people}>
          {people.map((p) => (
            <li key={p.peer} className="flex items-center gap-1.5 rounded-lg bg-card/60 py-0.5 pr-1 pl-2 text-[12px] ring-1 ring-inset ring-border/60">
              <span className="truncate">{p.names.join(", ")}</span>
              <span className="text-muted-foreground">· {shortId(p.peer)}</span>
              <button type="button" aria-label={t.common.remove} onClick={() => setPeople(people.filter((x) => x.peer !== p.peer))} className="grid size-5 cursor-pointer place-items-center rounded text-muted-foreground hover:text-foreground">
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!full && <AddPerson exclude={new Set([...people.map((p) => p.peer), me])} onClose={onClose} action={R.addToList} onAdd={async (input) => setPeople([...people.filter((p) => p.peer !== input.peer), input])} />}
      {refused.length > 0 && <RoomRefused refused={refused} />}
      {error && <p className="text-[12px] text-destructive">{error}</p>}
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          disabled={people.length === 0 || busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const made = await api.collectiveRoomCreate(people);
              setRefused(made.refused);
              if (made.view) onCreated(made.view.room.sessionId);
            } catch (err) {
              setError(toBackendError(err).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy && <Loader2 className="size-3.5 animate-spin" />}
          {R.create(people.length + 1)}
        </Button>
      </div>
    </div>
  );
}

export function RecipientPicker({ room, faces }: { room: RoomState; faces: Map<string, RoomFace> }) {
  const R = t.chat.talk.room;
  const everyone = room.present.length > 0 && room.present.every((p) => room.to.includes(p.peer));
  const toggle = (peer: string) => room.setTo(room.to.includes(peer) ? room.to.filter((x) => x !== peer) : [...room.to, peer]);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label={R.to}>
      <span className="text-[11.5px] font-medium text-muted-foreground">{R.to}</span>
      <button type="button" aria-pressed={everyone} onClick={() => room.setTo(everyone ? [] : room.present.map((p) => p.peer))} className={cn("cursor-pointer rounded-full px-2.5 py-1 text-[11.5px] font-medium ring-1 ring-inset outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-9", everyone ? "bg-brand-violet/15 text-foreground ring-brand-violet/40" : "text-muted-foreground ring-border/70 hover:bg-accent/50")}>
        {R.everyone}
      </button>
      {room.present.map((p) => {
        const on = room.to.includes(p.peer);
        const face = faces.get(p.peer);
        return (
          <button key={p.peer} type="button" aria-pressed={on} onClick={() => toggle(p.peer)} className={cn("flex cursor-pointer items-center gap-1.5 rounded-full py-0.5 pr-2.5 pl-0.5 text-[11.5px] ring-1 ring-inset outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-9", on ? "bg-brand-violet/15 text-foreground ring-brand-violet/40" : "text-muted-foreground ring-border/70 hover:bg-accent/50")}>
            <Avatar seed={p.peer} name={displayName(face?.name, p.name)} src={photoSrc(face?.photo)} className="size-5 rounded-full text-[9px]" />
            {displayName(face?.name, p.name)}
          </button>
        );
      })}
      <span className="ml-auto text-[11.5px] text-muted-foreground tabular-nums">{room.to.length > 0 ? R.total(priceText(room.total)) : R.pick}</span>
    </div>
  );
}

export function RoomReply({ message, room, footer }: { message: ChatMessage; room: RoomState; footer?: ReactNode }) {
  const R = t.chat.talk.room;
  const origin = message.content.origin;
  const peer = origin && "peer" in origin ? origin.peer : "";
  const face = room.faces.get(peer);
  const person = room.view?.people.find((p) => p.peer === peer);
  const files = message.content.attachments ?? [];
  const delivers = message.content.delivers;
  const outside = origin?.kind === "collective_reply" && origin.outside;
  const asText: ChatMessage = { ...message, content: { ...message.content, text: (message.content.blocks ?? []).filter((b): b is { type: "text"; text: string } => b.type === "text").map((b) => b.text).join("\n\n") } };
  return (
    <PeerMessage message={asText} peer={peer} name={face?.name ?? person?.name ?? ""} person={{ peer, name: face?.name ?? person?.name ?? "", photo: face?.photo ?? null, saved: false, blocked: false, updatedAt: 0 }} specters={person?.names ?? []} badge={delivers ? <DeliveryChip /> : outside ? <span className="text-[11px] text-muted-foreground">{R.outside}</span> : undefined}>
      {message.content.offer && <ReplyOffer id={message.content.offer} />}
      {delivers && files.length > 0 && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-1.5 text-[12px]"
          onClick={() =>
            updateDraft(message.sessionId, (draft) => ({
              ...draft,
              pending: [...draft.pending.filter((p) => !files.some((f) => f.id === p.key)), ...files.map((f) => ({ key: f.id, name: f.name, status: "ready" as const, attachment: { ...f, mime: "", bytes: f.bytes ?? 0 } }))],
            }))
          }
        >
          <PackagePlus className="size-3.5" />
          {R.addToRoom}
        </Button>
      )}
      {footer}
    </PeerMessage>
  );
}

export function RoomDeliveries({ notes, faces, onCancel }: { notes: TalkMessage[]; faces: Map<string, RoomFace>; onCancel: (id: string) => void }) {
  if (notes.length === 0) return null;
  return (
    <ul className="space-y-0.5">
      {notes.map((n) => (
        <li key={n.id} className="flex items-center justify-end gap-1.5">
          <span className="text-[11px] text-muted-foreground">{displayName(faces.get(n.peer)?.name) || shortId(n.peer)}:</span>
          <DeliveryNote message={n} onCancel={onCancel} />
        </li>
      ))}
    </ul>
  );
}

export function roomRatings(room: RoomState | null, messages: ChatMessage[]): Map<string, ReactNode> {
  const out = new Map<string, ReactNode>();
  if (!room?.view) return out;
  const last = new Map<string, string>();
  for (const m of messages) {
    const origin = m.content.origin;
    if (m.role === "assistant" && origin?.kind === "collective_reply") last.set(origin.message, m.id);
  }
  for (const [tracked, chatId] of last) {
    const found = room.view.messages.find((x) => x.id === tracked);
    if (rateable(found)) out.set(chatId, <RatingPicker message={found} side="caller" />);
  }
  return out;
}

export function RoomTitleIn({ inRoom, caller, faces }: { inRoom: InRoom | null; caller: { peer: string; name: string; photo: string | null }; faces: Map<string, RoomFace> }) {
  const R = t.chat.talk.room;
  const count = (inRoom?.people.length ?? 0) + 1;
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2.5">
      <Avatar seed={caller.peer} name={displayName(caller.name)} src={photoSrc(caller.photo)} className="size-8 rounded-lg text-[11px]" />
      <div className="min-w-0 leading-tight">
        <p className="truncate text-[14px] font-semibold text-foreground">{R.inTitle(displayName(caller.name), count)}</p>
        <span className="flex items-center gap-1.5">
          <span className="flex -space-x-1.5">
            {(inRoom?.people ?? []).map((p) => (
              <Tip key={p.id} content={R.personHint(p.name, p.specters.join(", "))}>
                <span tabIndex={0} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Avatar seed={p.id} name={p.name} src={photoSrc(faces.get(p.id)?.photo)} className="size-5 rounded-full text-[9px] ring-2 ring-background" />
                </span>
              </Tip>
            ))}
          </span>
          <span className="truncate text-[11.5px] text-muted-foreground">{t.chat.talk.incoming}</span>
        </span>
      </div>
    </div>
  );
}

export function useInRoom(session: ChatSession | null): InRoom | null {
  const sessionId = isRoomIn(session) ? (session?.id ?? null) : null;
  const [room, setRoom] = useState<InRoom | null>(null);
  useEffect(() => {
    setRoom(null);
    if (!sessionId) return;
    let live = true;
    const load = () => api.collectiveGelenRoom(sessionId).then((r) => live && setRoom(r), () => undefined);
    void load();
    const off = api.onCollectiveThreads(() => void load());
    return () => {
      live = false;
      void off.then((f) => f());
    };
  }, [sessionId]);
  return room;
}
