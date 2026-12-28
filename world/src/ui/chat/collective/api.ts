import { createContext, useContext } from "react";

import type { MessageView, Text } from "../../../protocol";
import { t } from "../../../panel/strings";

export type TalkState = "sending" | "queued" | "processing" | "answered" | "dropped" | "cancelled";

export type TalkMessage = {
  id: string;
  direction: "in" | "out";
  peer: string;
  conversation: string;
  sessionId: string;
  chatMessage: string | null;
  specters: string[];
  priceMicro: number;
  heldMicro: number;
  chargedMicro: number | null;
  state: TalkState;
  reason: string | null;
  createdAt: number;
  updatedAt: number;
  rating: number | null;
  ratingState: "pending" | "sent" | "refused" | "closed" | null;
  ratingBy: "owner" | "agent" | "clone" | null;
  ratingUntil: number | null;
};

export type TalkThread = { direction: "in" | "out"; peer: string; conversation: string; kind: "h2a" | "a2a" | "in"; sessionId: string; specters: string[]; createdAt: number };

export type TalkPerson = { peer: string; name: string; photo: string | null; saved: boolean; blocked: boolean; updatedAt: number };

export type AgentConversation = { thread: TalkThread; person: TalkPerson | null; messages: TalkMessage[] };

export type OfferState = "open" | "accepted" | "delivered" | "declined" | "withdrawn" | "expired" | "refunded" | "abandoned" | "unknown";

export type OfferView = {
  id: string;
  conversation: string;
  direction: "in" | "out";
  peer: string;
  peerName: string | null;
  specters: string[];
  priceMicro: number;
  deliveryHours: number;
  state: OfferState;
  createdAt: number;
  expiresAt: number;
  acceptedAt: number | null;
  deadlineAt: number | null;
  closedAt: number | null;
  acceptedBy: "human" | "agent" | null;
  declinedBy: "human" | "agent" | null;
  spec: string | null;
  sessionId: string | null;
  deliveryChat: string | null;
  earnedMicro: number | null;
  refundedMicro: number | null;
  cause: string | null;
  updatedAt: number;
};

export type SpecterName = { kind: string; name: string | null };

export type CollectiveState = { chat_id: string; conversation_id: number; conversations: AgentConversation[]; offers: OfferView[]; owner: boolean; specters?: Record<string, SpecterName>; pay_limit_micro: number | null };

export type ComplaintCategory = "illegal" | "impersonation" | "harassment" | "fraud" | "copyright" | "other";

export type KeptLetter = { id: string; text: string; files: { name: string; size: number; sha256: string }[]; signed: boolean; receivedAt: number };

export type Report = { peer: string; category: ComplaintCategory; email: string; text: string; letters: string[]; language: string };

export type RoomRecord = { id: string; kind: string; createdAt: number; updatedAt: number };

export type RoomPerson = { peer: string; name: string; conversation: string; specters: string[]; names: string[]; priceMicro: number; removed: boolean; joinedAt: number };

export type RoomLine = { seq: number; speaker: string | null; to: string[]; text: string; files: number; kind: string; message: string | null; hidden: boolean; at: number; asked: string[]; world: MessageView | null };

export type RoomPage = { room: RoomRecord; people: RoomPerson[]; messages: TalkMessage[]; said: RoomLine[]; notes: MessageView[]; moreBefore: boolean; moreAfter: boolean; spentMicro: number };

export type RoomsPage = { chat_id: string; conversation_id: number; rooms: RoomPage[]; changedAt: number };

export type RoomQuery = { limit?: number; before_seq?: number; after_seq?: number; changed_after?: number };

export class CollectiveError extends Error {
  status: number;
  text: Text | null;
  detail: string | null;
  constructor(status: number, text: Text | null, detail: string | null) {
    super(detail ?? text?.en ?? `HTTP ${status}`);
    this.status = status;
    this.text = text;
    this.detail = detail;
  }
}

export type CollectiveApi = {
  state(chat: string): Promise<CollectiveState>;
  accept(chat: string, offer: string): Promise<OfferView>;
  decline(chat: string, offer: string): Promise<OfferView>;
  rate(chat: string, message: string, score: number): Promise<TalkMessage>;
  cancel(chat: string, message: string): Promise<TalkMessage>;
  letters(chat: string): Promise<KeptLetter[]>;
  report(chat: string, report: Report): Promise<{ reference: string; verified: number }>;
  block(chat: string, peer: string, blocked: boolean): Promise<void>;
  rooms(chat: string, query?: RoomQuery): Promise<RoomsPage>;
  search(request: SearchQuery): Promise<unknown>;
  inspect(ids: string[]): Promise<{ people: unknown[] }>;
};

export type SearchQuery = { criteria: string[]; rank: { text: string; weight: number }[]; online: boolean; page: number };

export const SEARCH_ROUTE = "/api/collective-search";

export const INSPECT_ROUTE = "/api/collective-inspect";

export const COLLECTIVE_ROUTE = "/api/collective/";

export const PHOTO_ROUTE = "/api/collective-photos/";

export function personPhotoUrl(peer: string): string {
  return PHOTO_ROUTE + encodeURIComponent(peer);
}

export function photoOf(photo: string | null | undefined, peer: string | null | undefined): string | null {
  if (photo) return photo.startsWith("data:") ? photo : `data:image/jpeg;base64,${photo}`;
  return peer ? personPhotoUrl(peer) : null;
}

export function engramFileUrl(message: number, index: number): string {
  return `/api/engram-files/${message}/${index}`;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export function httpCollective(fetcher: Fetch = (i, init) => fetch(i, init)): CollectiveApi {
  const call = async <T>(method: string, path: string, body?: unknown, route = COLLECTIVE_ROUTE): Promise<T> => {
    const init: RequestInit = { method, credentials: "same-origin" };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers = { "content-type": "application/json" };
    }
    const r = await fetcher(route + path, init);
    if (!r.ok) {
      let answer: { error?: Text; detail?: string | null } = {};
      try {
        answer = (await r.json()) as typeof answer;
      } catch {
        answer = {};
      }
      throw new CollectiveError(r.status, answer.error ?? null, answer.detail ?? null);
    }
    return (await r.json()) as T;
  };
  const chat = (id: string) => encodeURIComponent(id);
  return {
    state: (c) => call<CollectiveState>("GET", chat(c)),
    accept: async (c, o) => (await call<{ offer: OfferView }>("POST", `${chat(c)}/offers/${encodeURIComponent(o)}/accept`, {})).offer,
    decline: async (c, o) => (await call<{ offer: OfferView }>("POST", `${chat(c)}/offers/${encodeURIComponent(o)}/decline`, {})).offer,
    rate: async (c, m, score) => (await call<{ message: TalkMessage }>("POST", `${chat(c)}/replies/${encodeURIComponent(m)}/rate`, { score })).message,
    cancel: async (c, m) => (await call<{ message: TalkMessage }>("POST", `${chat(c)}/replies/${encodeURIComponent(m)}/cancel`, {})).message,
    letters: async (c) => (await call<{ letters: KeptLetter[] }>("GET", `${chat(c)}/letters`)).letters,
    report: (c, report) => call("POST", `${chat(c)}/report`, report),
    block: async (c, peer, blocked) => {
      await call("POST", `${chat(c)}/block`, { peer, blocked });
    },
    rooms: (c, query = {}) => {
      const asked = new URLSearchParams(Object.entries(query).filter((e): e is [string, number] => typeof e[1] === "number").map(([k, v]) => [k, String(v)])).toString();
      return call<RoomsPage>("GET", `${chat(c)}/rooms${asked ? `?${asked}` : ""}`);
    },
    search: (request) => call<unknown>("POST", "", request, SEARCH_ROUTE),
    inspect: (ids) => call<{ people: unknown[] }>("POST", "", { ids }, INSPECT_ROUTE),
  };
}

export const CollectiveApiContext = createContext<CollectiveApi>(httpCollective());

export function useCollectiveApi(): CollectiveApi {
  return useContext(CollectiveApiContext);
}

export function errorOf(err: unknown, lang: "tr" | "en"): string {
  if (err instanceof CollectiveError) return err.detail ?? err.text?.[lang] ?? t(lang, "somethingWrong");
  return t(lang, err instanceof TypeError ? "reachFailed" : "somethingWrong");
}
