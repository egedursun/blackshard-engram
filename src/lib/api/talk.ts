import { call, subscribe } from "./core";
import type { ChatSession } from "./chat";

export type ChatTab = "own" | "out" | "in";

export interface TalkThread {
  direction: "in" | "out";
  peer: string;
  conversation: string;
  kind: "h2a" | "a2a" | "in";
  sessionId: string;
  specters: string[];
  createdAt: number;
}

export interface TalkPerson {
  peer: string;
  name: string;
  photo: string | null;
  saved: boolean;
  blocked: boolean;
  updatedAt: number;
}

export type TalkState = "sending" | "queued" | "processing" | "answered" | "dropped" | "cancelled";

export interface TalkMessage {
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
}

export interface Prestige {
  score: number;
  raters: number;
}

export interface StandingPoint {
  month: string;
  score: number;
  raters: number;
}

export interface StandingDetail {
  prestige: Prestige | null;
  spread: number[];
  history: StandingPoint[];
}

export interface Standing {
  specters: { id: string; detail: StandingDetail }[];
  own: StandingDetail;
}

export interface CallerStanding {
  peer: string;
  standing: Prestige | null;
}

export interface TalkThreadView {
  thread: TalkThread;
  person: TalkPerson | null;
  messages: TalkMessage[];
}

export interface TalkLimits {
  engramTokens: number;
  totalTokens: number;
  perEngram: number;
  total: number;
  ttlHours: number;
}

export interface TalkActivity {
  limits: TalkLimits;
  working: number;
  concurrent: number;
  queued: number | null;
  tokens: number;
}

export interface CloneThreads {
  contacts: AgentConversation[];
  rooms: { sessionId: string; room: string; createdAt: number }[];
}

export interface AgentConversation {
  thread: TalkThread;
  person: TalkPerson | null;
  messages: TalkMessage[];
}

export interface InspectedSpecter {
  id: string;
  kind: string;
  name: string | null;
  description?: string | null;
  card: string;
  price_micro: number;
  model: string | null;
  workspace: boolean;
  prestige: { score: number; raters: number } | null;
  online: boolean;
}

export interface InspectedPerson {
  id: string;
  found: boolean;
  name: string | null;
  photo: string | null;
  specters: InspectedSpecter[];
}

export type ComplaintCategory = "illegal" | "impersonation" | "harassment" | "fraud" | "copyright" | "other";

export interface KeptLetter {
  id: string;
  text: string;
  files: { name: string; size: number; sha256: string }[];
  signed: boolean;
  receivedAt: number;
}

export interface ComplaintReport {
  peer: string;
  category: ComplaintCategory;
  email: string;
  text: string;
  letters: string[];
  language: string;
}

export type OfferState = "open" | "accepted" | "delivered" | "declined" | "withdrawn" | "expired" | "refunded" | "abandoned" | "unknown";

export interface OfferView {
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
}

export interface RoomRecord {
  id: string;
  sessionId: string;
  kind: "h2a" | "a2a";
  createdAt: number;
  updatedAt: number;
}

export interface RoomPersonView {
  peer: string;
  name: string;
  photo: string | null;
  conversation: string;
  specters: string[];
  names: string[];
  priceMicro: number;
  removed: boolean;
  joinedAt: number;
}

export interface RoomSaid {
  seq: number;
  speaker: string;
  to: string[];
  text: string;
  files: string[];
  kind: "said" | "delivered";
  message: string | null;
  hidden: boolean;
  at: number;
}

export interface RoomView {
  room: RoomRecord;
  people: RoomPersonView[];
  messages: TalkMessage[];
  said: RoomSaid[];
}

export type RoomRefusalReason = "balance" | "gift_only" | "price_changed" | "unreachable" | "queue_full" | "room_full" | "blocked" | "rooms_unsupported" | "unknown";

export interface RoomRefusal {
  peer: string | null;
  name: string | null;
  reason: RoomRefusalReason;
  text: string;
  why?: string;
  priceMicro: number | null;
  needMicro: number | null;
}

export interface RoomChange {
  view: RoomView | null;
  refused: RoomRefusal[];
}

export interface RoomPersonInput {
  peer: string;
  specters: string[];
  names: string[];
  priceMicro: number;
  person?: string | null;
}

export interface RoomSent {
  message: import("./chat").ChatMessage;
  sent: TalkMessage[];
  refused: RoomRefusal[];
}

export interface InRoomPerson {
  id: string;
  name: string;
  specters: string[];
}

export interface InRoom {
  room: string;
  caller: string;
  sessionId: string;
  people: InRoomPerson[];
  updatedAt: number;
}

export interface SessionWorking {
  peer: string;
  name: string;
  offer: string;
}

export const talkApi = {
  collectivePayLimit: () => call<number>("collective_pay_limit"),
  collectiveSetPayLimit: (limitMicro: number) => call<number>("collective_set_pay_limit", { limitMicro }),
  collectiveOffers: (sessionId: string) => call<OfferView[]>("collective_offers", { sessionId }),
  collectiveOfferAccept: (offerId: string) => call<OfferView>("collective_offer_accept", { offerId }),
  collectiveOfferDecline: (offerId: string) => call<OfferView>("collective_offer_decline", { offerId }),
  collectiveOfferWithdraw: (offerId: string) => call<OfferView>("collective_offer_withdraw", { offerId }),
  collectiveInspect: (ids: string[]) => call<{ people: InspectedPerson[] }>("collective_inspect", { ids }),
  collectiveOpenThread: (peer: string) => call<ChatSession>("collective_open_thread", { peer }),
  collectiveThread: (sessionId: string) => call<TalkThreadView | null>("collective_thread", { sessionId }),
  collectiveThreadSpecters: (sessionId: string, specters: string[]) => call<void>("collective_thread_specters", { sessionId, specters }),
  collectiveFilePeaks: (id: string, bins: number) => call<number[]>("collective_file_peaks", { id, bins }),
  collectiveSend: (sessionId: string, text: string, attachments: string[], priceMicro: number, voice: boolean, face: boolean) => call<TalkMessage>("collective_send", { sessionId, text, attachments, priceMicro, voice, face }),
  collectiveCancel: (messageId: string) => call<void>("collective_cancel", { messageId }),
  collectivePeople: () => call<TalkPerson[]>("collective_people"),
  collectiveBlock: (peer: string, blocked: boolean) => call<void>("collective_block", { peer, blocked }),
  collectiveLetters: (peer: string) => call<KeptLetter[]>("collective_letters", { peer }),
  collectiveReport: (report: ComplaintReport) => call<{ reference: string; verified: number }>("collective_report", { report }),
  collectiveSavePerson: (peer: string, saved: boolean) => call<void>("collective_save_person", { peer, saved }),
  collectiveActivity: () => call<TalkActivity>("collective_activity"),
  collectiveSetLimits: (limits: TalkLimits) => call<TalkLimits>("collective_set_limits", { limits }),
  collectiveRate: (messageId: string, score: number) => call<TalkMessage>("collective_rate", { messageId, score }),
  collectiveStanding: () => call<Standing>("collective_standing"),
  collectiveCallersStanding: (peers: string[]) => call<CallerStanding[]>("collective_callers_standing", { peers }),
  collectiveAgentConversations: (sessionId: string) => call<AgentConversation[]>("collective_agent_conversations", { sessionId }),
  collectiveCloneThreads: (peer: string) => call<CloneThreads>("collective_clone_threads", { peer }),
  collectiveRoomCreate: (people: RoomPersonInput[]) => call<RoomChange>("collective_room_create", { people }),
  collectiveRoom: (sessionId: string) => call<RoomView | null>("collective_room", { sessionId }),
  collectiveRoomsIn: (sessionId: string) => call<RoomView[]>("collective_rooms_in", { sessionId }),
  collectiveRoomChange: (roomId: string, add: RoomPersonInput[], remove: string[]) => call<RoomChange>("collective_room_change", { roomId, add, remove }),
  collectiveRoomCheck: (people: string[]) => call<RoomRefusal[]>("collective_room_check", { people }),
  collectiveRoomSend: (roomId: string, to: string[], text: string, attachments: string[], voice: boolean, face: boolean) => call<RoomSent>("collective_room_send", { roomId, to, text, attachments, voice, face }),
  collectiveGelenRoom: (sessionId: string) => call<InRoom | null>("collective_gelen_room", { sessionId }),
  collectiveSessionWorking: (sessionId: string) => call<SessionWorking[]>("collective_session_working", { sessionId }),
  onCollectiveThreads: (handler: () => void) => subscribe<null>("collective://threads", () => handler()),
};
