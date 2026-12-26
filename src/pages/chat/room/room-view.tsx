import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Loader2, PackagePlus, UserMinus, UserPlus, Users, X } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type ChatMessage, type ChatSession, type InRoom, type InspectedSpecter, type OfferView, type RoomPersonInput, type RoomRefusal, type RoomView, type TalkMessage, type TalkPerson } from "@/lib/api";
import { displayName } from "@/lib/human-text";
import { cn } from "@/lib/utils";
import { RULES } from "@/lib/rules.generated";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { InlineError } from "@/components/ui/inline-error";
import { LoadNotice } from "@/components/ui/load-error";
import { reasonOf } from "@/lib/load-reason";
import { errorText } from "@/lib/use-action";
import { useCollectiveLive, type Live } from "@/components/chat/collective/live";
import { Tip } from "@/components/ui/tip";
import { Avatar, photoSrc } from "@/components/ui/avatar";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { PersonPicker } from "@/components/chat/collective/person-picker";
import { shortId, specterTitle } from "@/components/chat/collective/shared";
import { RatingPicker, rateable } from "@/components/chat/collective/rating";
import { OfferHeaderLine } from "@/components/chat/collective/offers";
import { updateDraft } from "@/components/chat/composer-drafts";
import { BlockButton, DeliveryNote, PersonAvatar, SpecterMeta, SpecterPicker, ThreadTitle, priceText } from "@/pages/chat/talk/talk-parts";
import { ReportButton } from "@/pages/chat/talk/report-dialog";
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
  specterError: string | null;
  specterDetail: string | null;
  retrySpecters: () => void;
  busy: boolean;
  change: (add: RoomPersonInput[], remove: string[]) => Promise<RoomRefusal[]>;
  reload: () => void;
  byChat: Map<string, TalkMessage[]>;
  people: Map<string, TalkPerson>;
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
  const [specterFailure, setSpecterFailure] = useState<unknown>(null);
  const [specterTick, setSpecterTick] = useState(0);
  const retrySpecters = useCallback(() => setSpecterTick((n) => n + 1), []);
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
    setSpecterFailure(null);
    api.collectiveInspect(ids.split(",")).then(
      (r) => live && setSpecters(new Map(r.people.map((p) => [p.id, p.found ? p.specters : []]))),
      (err) => live && setSpecterFailure(err ?? new Error("inspect")),
    );
    return () => {
      live = false;
    };
  }, [ids, specterTick]);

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
  const specterError = specterFailure ? reasonOf(specterFailure, t.collective.loadFailed.specterList) : null;
  const specterDetail = specterFailure ? errorText(specterFailure) : null;
  return { view, specters, present, faces, to, setTo, total, error, setError, specterError, specterDetail, retrySpecters, busy, change, reload, byChat, people };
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
  return <ThreadTitle kind="h2a" person={null} peer="" avatar={room.present.length > 0 ? <FaceStack ids={room.present.map((p) => p.peer)} faces={faces} /> : <Users className="size-5 shrink-0 text-muted-foreground" />} title={room.present.length > 0 ? R.title(names) : R.newTitle} sub={R.sub(room.present.length + 1)} />;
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
      <ul ref={strip.ref} style={fadeOf(strip.edges)} className="flex min-w-0 snap-x items-start gap-2 overflow-x-auto pb-1 scrollbar-thin" aria-label={R.people}>
        {room.present.map((p) => {
          const face = room.faces.get(p.peer);
          const list = room.specters.get(p.peer);
          const prestige = prestigeOf(list, p.specters);
          const online = (list ?? []).some((s) => s.online);
          const mine = offers.filter((o) => o.peer === p.peer);
          return (
            <li key={p.peer} className="w-[15rem] shrink-0 snap-start space-y-1 rounded-xl bg-card/50 px-2.5 py-2 ring-1 ring-inset ring-border/60 max-md:w-[14rem]">
              <div className="flex items-start gap-2">
                <PersonAvatar person={{ peer: p.peer, name: displayName(face?.name, p.name), photo: face?.photo ?? null, saved: false, blocked: false, updatedAt: 0 }} peer={p.peer} online={list ? online : undefined} />
                <div className="min-w-0 flex-1 leading-tight">
                  <p title={displayName(face?.name, p.name)} className="truncate text-[12.5px] font-semibold text-foreground">{displayName(face?.name, p.name)}</p>
                  {list && list.length > 0 && <SpecterMeta specter={{ ...(list.find((s) => p.specters.includes(s.id)) ?? list[0]), prestige: prestige ?? null, price_micro: p.priceMicro }} />}
                  <OfferHeaderLine offers={mine} compact />
                </div>
                <Tip content={R.remove}>
                  <button type="button" aria-label={R.removeOf(displayName(face?.name, p.name))} onClick={() => setRemoving(p.peer)} className="-mt-0.5 -mr-1 grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent/60 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring max-md:size-11">
                    <UserMinus className="size-3.5" />
                  </button>
                </Tip>
              </div>
              {list && priceOf(list, p.specters) > p.priceMicro && (
                <button type="button" title={R.newPrice(priceText(priceOf(list, p.specters)))} onClick={() => void run([{ ...inputOf(p.peer, list, p.specters), person: p.name }], [])} className="block w-full cursor-pointer truncate text-left text-[11px] font-medium text-warning underline-offset-2 hover:underline">
                  {R.newPrice(priceText(priceOf(list, p.specters)))}
                </button>
              )}
              <div className="-ml-1 flex items-center gap-0.5">
                {(list || !room.specterError) && <SpecterPicker compact specters={list ?? null} chosen={p.specters} onChoose={(ids) => ids.length > 0 && void run([{ ...inputOf(p.peer, list, ids), person: p.name }], [])} />}
                <ReportButton name={displayName(face?.name, p.name)} peer={p.peer} className="w-8 px-0 max-md:size-11 [&>span]:sr-only" />
                <BlockButton
                  name={displayName(face?.name, p.name)}
                  blocked={room.people.get(p.peer)?.blocked ?? false}
                  className="w-8 px-0 max-md:size-11 [&>span]:sr-only"
                  onBlock={async (blocked) => {
                    await api.collectiveBlock(p.peer, blocked);
                    room.reload();
                  }}
                />
              </div>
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
      {room.error && <LoadNotice title={R.loadFailed} detail={room.error} onRetry={room.reload} onDismiss={() => room.setError(null)} className="mt-1.5" />}
      {room.specterError && <LoadNotice title={room.specterError} detail={room.specterDetail} onRetry={room.retrySpecters} className="mt-1.5" />}
      {refused.length > 0 && (
        <div className="mt-1 flex justify-end">
          <RoomRefused refused={refused} onDismiss={() => setRefused([])} />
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

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" aria-label={t.common.close} onClick={onClose} className="absolute top-2 right-2 grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-11">
      <X className="size-3.5" />
    </button>
  );
}

export function AddPerson({ exclude, onAdd, onClose, action }: { exclude: Set<string>; onAdd: (input: RoomPersonInput) => Promise<void>; onClose?: () => void; action?: string }) {
  const R = t.chat.talk.room;
  const [peer, setPeer] = useState<string | null>(null);
  const [list, setList] = useState<InspectedSpecter[] | undefined>(undefined);
  const [listFailure, setListFailure] = useState<unknown>(null);
  const [listTick, setListTick] = useState(0);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  useEffect(() => {
    if (!peer) return;
    let live = true;
    setList(undefined);
    setListFailure(null);
    setChosen([]);
    api.collectiveInspect([peer]).then(
      (r) => {
        if (!live) return;
        setList(r.people[0]?.found ? r.people[0].specters : []);
        setName(r.people[0]?.name ?? "");
      },
      (err) => live && setListFailure(err ?? new Error("inspect")),
    );
    return () => {
      live = false;
    };
  }, [peer, listTick]);
  return (
    <div className="relative mt-2 space-y-2 rounded-xl bg-background/40 p-2.5 ring-1 ring-inset ring-border/60">
      {onClose && <CloseButton onClose={onClose} />}
      {peer === null ? (
        <PersonPicker inputId="room-add-id" label={R.addTitle} action={R.choosePerson} autoFocus include={(p) => !exclude.has(p.peer) && !p.blocked} onPick={async (id) => setPeer(id)} />
      ) : (
        <div className="space-y-2">
          <p className="text-[12.5px] font-medium text-foreground">{R.chooseSpecters(displayName(name) || shortId(peer))}</p>
          {listFailure ? <LoadNotice title={reasonOf(listFailure, t.collective.loadFailed.personSpecters)} detail={errorText(listFailure)} onRetry={() => setListTick((n) => n + 1)} /> : <SpecterPicker specters={list ?? null} chosen={chosen} onChoose={setChosen} />}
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
      <CloseButton onClose={onClose} />
      <p className="flex items-center gap-1.5 pr-6 text-[12.5px] font-semibold text-foreground">
        <Users className="size-3.5 text-brand-lavender" /> {R.newTitle}
      </p>
      <p className="text-[11.5px] leading-4 text-muted-foreground">{R.newHint}</p>
      {people.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={R.people}>
          {people.map((p) => (
            <li key={p.peer} className="flex items-center gap-1.5 rounded-lg bg-card/60 py-0.5 pr-1 pl-2 text-[12px] ring-1 ring-inset ring-border/60">
              <Avatar seed={p.peer} name={displayName(p.person)} className="size-5 rounded-full text-[9px]" />
              <span className="truncate">{displayName(p.person) || shortId(p.peer)}</span>
              <span className="truncate text-muted-foreground">· {p.names.join(", ")}</span>
              <button type="button" aria-label={t.common.remove} onClick={() => setPeople(people.filter((x) => x.peer !== p.peer))} className="grid size-5 cursor-pointer place-items-center rounded text-muted-foreground hover:text-foreground max-md:size-11">
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!full && <AddPerson exclude={new Set([...people.map((p) => p.peer), me])} action={R.addToList} onAdd={async (input) => setPeople([...people.filter((p) => p.peer !== input.peer), input])} />}
      {refused.length > 0 && <RoomRefused refused={refused} onDismiss={() => setRefused([])} />}
      <InlineError message={error} />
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
      <button type="button" aria-pressed={everyone} onClick={() => room.setTo(everyone ? [] : room.present.map((p) => p.peer))} className={cn("cursor-pointer rounded-full px-2.5 py-1 text-[11.5px] font-medium ring-1 ring-inset outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11", everyone ? "bg-brand-violet/15 text-foreground ring-brand-violet/40" : "text-muted-foreground ring-border/70 hover:bg-accent/50")}>
        {R.everyone}
      </button>
      {room.present.map((p) => {
        const on = room.to.includes(p.peer);
        const face = faces.get(p.peer);
        return (
          <button key={p.peer} type="button" aria-pressed={on} onClick={() => toggle(p.peer)} className={cn("flex cursor-pointer items-center gap-1.5 rounded-full py-0.5 pr-2.5 pl-0.5 text-[11.5px] ring-1 ring-inset outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11", on ? "bg-brand-violet/15 text-foreground ring-brand-violet/40" : "text-muted-foreground ring-border/70 hover:bg-accent/50")}>
            <Avatar seed={p.peer} name={displayName(face?.name, p.name)} src={photoSrc(face?.photo)} className="size-5 rounded-full text-[9px]" />
            {displayName(face?.name, p.name)}
          </button>
        );
      })}
      <span className="ml-auto text-[11.5px] text-muted-foreground tabular-nums">{room.to.length > 0 ? R.total(priceText(room.total)) : R.pick}</span>
    </div>
  );
}

export function roomAuthor(message: ChatMessage, room: RoomState): { author: { name: string; photo: string | null; seed: string }; specterName: string | null } {
  const origin = message.content.origin;
  const peer = origin && "peer" in origin ? origin.peer : "";
  const face = room.faces.get(peer);
  const person = room.view?.people.find((p) => p.peer === peer);
  const shown = displayName(face?.name, person?.name ?? (origin && "name" in origin ? origin.name : "")) || shortId(peer);
  return { author: { name: shown, photo: face?.photo ?? null, seed: peer }, specterName: person && person.names.length > 0 ? person.names.join(", ") : null };
}

export function RoomReplyExtras({ message, rating }: { message: ChatMessage; rating?: ReactNode }) {
  const R = t.chat.talk.room;
  const origin = message.content.origin;
  const files = message.content.attachments ?? [];
  const outside = origin?.kind === "collective_reply" && origin.outside;
  const share = Boolean(message.content.delivers) && files.length > 0;
  if (!outside && !share && !rating) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {outside && <Badge variant="outline" className="px-2 py-px text-[11px] font-normal">{R.outside}</Badge>}
      {share && (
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
      {rating}
    </div>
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
    <ThreadTitle
      kind="in"
      person={{ peer: caller.peer, name: caller.name, photo: caller.photo, saved: false, blocked: false, updatedAt: 0 }}
      peer={caller.peer}
      title={R.inTitle(displayName(caller.name), count)}
      sub={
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
          <span className="truncate">{t.chat.talk.incoming}</span>
        </span>
      }
    />
  );
}

export function useInRoom(session: ChatSession | null): Live<InRoom | null> {
  const sessionId = isRoomIn(session) ? (session?.id ?? null) : null;
  const live = useCollectiveLive<InRoom | null>(sessionId, () => api.collectiveGelenRoom(sessionId as string), null, t.collective.loadFailed.roomPeople);
  return sessionId ? live : { value: null, error: null, detail: null, reload: live.reload };
}
