import { useContext, useEffect, useMemo, useSyncExternalStore } from "react";

import type { MessageView } from "../../../protocol";
import { useLang } from "../../i18n";
import { CollectiveError, errorOf, useCollectiveApi, type CollectiveApi, type RoomLine, type RoomPage, type RoomPerson, type RoomRecord, type RoomsPage, type TalkMessage } from "./api";
import { CollectiveEpoch, CollectiveTick } from "./shared";
import { ROOM_WORDS } from "./room-words";

export const ROOM_PAGE = 50;

export const ROOM_CATCH_UP = 20;

export type RoomState = {
  room: RoomRecord;
  people: RoomPerson[];
  messages: Map<string, TalkMessage>;
  said: RoomLine[];
  notes: Map<number, MessageView>;
  moreBefore: boolean;
  spentMicro: number;
};

export type RoomSnapshot = { rooms: RoomState[] | null; failure: unknown; older: boolean };

function byId<T>(list: readonly T[], key: (t: T) => string | number, into = new Map<string | number, T>()): Map<string | number, T> {
  for (const item of list) into.set(key(item), item);
  return into;
}

function lines(kept: readonly RoomLine[], fresh: readonly RoomLine[]): RoomLine[] {
  const all = new Map<number, RoomLine>();
  for (const l of kept) all.set(l.seq, l);
  for (const l of fresh) all.set(l.seq, l);
  return [...all.values()].sort((a, b) => a.seq - b.seq);
}

function merged(kept: RoomState | undefined, page: RoomPage, mode: "full" | "after" | "before"): RoomState {
  const fresh = mode === "full" || !kept;
  return {
    room: page.room,
    people: page.people,
    messages: byId(page.messages, (m) => m.id, fresh ? new Map() : new Map(kept.messages)) as Map<string, TalkMessage>,
    said: fresh ? lines([], page.said) : lines(kept.said, page.said),
    notes: byId(page.notes, (n) => n.message_id, fresh ? new Map() : new Map(kept.notes)) as Map<number, MessageView>,
    moreBefore: mode === "after" && kept ? kept.moreBefore : page.moreBefore,
    spentMicro: page.spentMicro,
  };
}

export class RoomStore {
  private rooms: RoomState[] | null = null;
  private failure: unknown = null;
  private older = false;
  private changedAt = 0;
  private snapshot: RoomSnapshot = { rooms: null, failure: null, older: false };
  private listeners = new Set<() => void>();
  private queue: Promise<void> = Promise.resolve();
  private epoch = -1;
  private tick = 0;

  constructor(
    private readonly api: CollectiveApi,
    private readonly chat: string,
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  read = (): RoomSnapshot => this.snapshot;

  private publish(): void {
    this.snapshot = { rooms: this.rooms, failure: this.failure, older: this.older };
    for (const l of this.listeners) l();
  }

  private take(page: RoomsPage, mode: "full" | "after" | "before"): boolean {
    const kept = new Map((this.rooms ?? []).map((r) => [r.room.id, r]));
    const next = page.rooms.map((p) => merged(kept.get(p.room.id), p, mode));
    if (mode !== "full") for (const r of this.rooms ?? []) if (!next.some((n) => n.room.id === r.room.id)) next.push(r);
    this.rooms = next;
    if (mode !== "before") this.changedAt = Math.max(mode === "full" ? 0 : this.changedAt, page.changedAt);
    this.failure = null;
    return page.rooms.some((p) => p.moreAfter);
  }

  private run(work: () => Promise<void>): Promise<void> {
    const next = this.queue.then(work).catch((err: unknown) => {
      this.failure = err;
      this.publish();
    });
    this.queue = next;
    return next;
  }

  sync(epoch: number): Promise<void> {
    if (epoch === this.epoch) return this.queue;
    this.epoch = epoch;
    return this.full();
  }

  follow(tick: number): Promise<void> {
    if (tick <= this.tick) return this.queue;
    this.tick = tick;
    return this.catchUp();
  }

  full(): Promise<void> {
    return this.run(async () => {
      this.take(await this.api.rooms(this.chat, { limit: ROOM_PAGE }), "full");
      this.publish();
    });
  }

  catchUp(): Promise<void> {
    return this.run(async () => {
      if (this.rooms === null) {
        this.take(await this.api.rooms(this.chat, { limit: ROOM_PAGE }), "full");
        this.publish();
        return;
      }
      for (let turn = 0; turn < ROOM_CATCH_UP; turn++) {
        const after = this.rooms.length ? Math.min(...this.rooms.map((r) => r.said[r.said.length - 1]?.seq ?? 0)) : 0;
        const more = this.take(await this.api.rooms(this.chat, { limit: ROOM_PAGE, after_seq: after, changed_after: this.changedAt }), "after");
        this.publish();
        if (!more) return;
      }
    });
  }

  earlier(room: string): Promise<void> {
    const first = this.rooms?.find((r) => r.room.id === room)?.said[0]?.seq;
    if (first === undefined || this.older) return Promise.resolve();
    this.older = true;
    this.publish();
    return this.run(async () => {
      try {
        this.take(await this.api.rooms(this.chat, { limit: ROOM_PAGE, before_seq: first }), "before");
      } finally {
        this.older = false;
        this.publish();
      }
    });
  }
}

const stores = new WeakMap<CollectiveApi, Map<string, RoomStore>>();

export function roomStore(api: CollectiveApi, chat: string): RoomStore {
  const known = stores.get(api) ?? new Map<string, RoomStore>();
  stores.set(api, known);
  const found = known.get(chat);
  if (found) return found;
  const made = new RoomStore(api, chat);
  known.set(chat, made);
  return made;
}

export function roomError(err: unknown, lang: "tr" | "en", fallback: "room" | "cancel" = "room"): string {
  if (err instanceof TypeError || (err instanceof CollectiveError && (err.status === 401 || err.status >= 500))) return errorOf(err, lang);
  return ROOM_WORDS[lang].loadFailed[fallback];
}

export type RoomLive = { rooms: RoomState[] | null; error: string | null; older: boolean; reload: () => void; earlier: (room: string) => void };

export function useRoomLive(chat: string | null): RoomLive {
  const api = useCollectiveApi();
  const lang = useLang();
  const store = useMemo(() => (chat ? roomStore(api, chat) : null), [api, chat]);
  const tick = useContext(CollectiveTick)(chat ?? "");
  const epoch = useContext(CollectiveEpoch);
  const none = useMemo((): RoomSnapshot => ({ rooms: null, failure: null, older: false }), []);
  const snap = useSyncExternalStore(store?.subscribe ?? (() => () => undefined), store?.read ?? (() => none));
  useEffect(() => {
    if (store) void store.sync(epoch);
  }, [store, epoch]);
  useEffect(() => {
    if (store) void store.follow(tick);
  }, [store, tick]);
  return useMemo(
    () => ({
      rooms: snap.rooms,
      error: snap.failure ? roomError(snap.failure, lang) : null,
      older: snap.older,
      reload: () => void store?.catchUp(),
      earlier: (room: string) => void store?.earlier(room),
    }),
    [snap, lang, store],
  );
}
