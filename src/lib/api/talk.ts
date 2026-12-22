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
  onCollectiveThreads: (handler: () => void) => subscribe<null>("collective://threads", () => handler()),
};
