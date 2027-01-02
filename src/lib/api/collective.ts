import { call, subscribe } from "./core";
import type { Profile } from "./profiles";

export type CollectiveNote = "remoteDeleted" | "ancestorDeleted" | "expired" | "keyNotEntered" | "removed" | "balanceOut" | "reservationShort" | "keyRotated";

export interface CollectiveStatus {
  configured: boolean;
  started: boolean;
  running: boolean;
  lastSyncAt: number | null;
  bytes: number;
  note: CollectiveNote | null;
  lastError: string | null;
  creditKey: string | null;
  passwordWaiting: boolean;
  waitingKey: string | null;
  engineLimit: CollectiveEngineLimit | null;
}

/** The model this copy answers with reached its usage limit; Collective messages wait until `until`. */
export interface CollectiveEngineLimit {
  until: number;
  resetKnown: boolean;
  engine: string;
  since: number;
}

export interface CollectiveKeyOutcome {
  key: string;
  waiting: boolean;
}

export interface CollectiveBalance {
  balanceMicro: number;
  reservedMicro: number;
  availableMicro: number;
  copies: number;
  bytes: number;
  indexBytes: number;
  purchasedMicro: number;
  withdrawableMicro: number;
  blockedMicro: number;
  nextReleaseAt: number | null;
  nextReleaseMicro: number;
  giftMicro: number;
  giftReservedMicro: number;
}

export type CollectiveLedgerKind =
  | "purchase"
  | "storage"
  | "server_share"
  | "download"
  | "refund"
  | "reservation"
  | "transfer"
  | "message"
  | "traffic"
  | "earning"
  | "commission"
  | "withdrawal"
  | "withdrawal_returned"
  | "chargeback"
  | "clawback"
  | "chargeback_recovered"
  | "mobile_traffic"
  | "correction"
  | "offer"
  | "gift"
  | "unknown";

export type CollectivePayoutProvider = "simulated" | "hosted" | "unavailable" | "internal" | "unknown";
export type CollectivePayoutAccountStatus = "missing" | "pending" | "ready" | "declined";
export type CollectivePayoutStatus = "requested" | "rejected" | "pending" | "paid" | "failed" | "unknown";

export interface CollectivePayout {
  id: string;
  creditsMicro: number;
  grossCents: number;
  feeCents: number;
  netCents: number;
  status: CollectivePayoutStatus;
  createdAt: number;
  completedAt: number | null;
  reason?: string | null;
}

export interface CollectivePayouts {
  provider: CollectivePayoutProvider;
  account: CollectivePayoutAccountStatus;
  onboardingUrl: string | null;
  rateMicroUsd: number;
  items: CollectivePayout[];
  total: number;
  nextOffset: number | null;
  pageSize: number;
}

export interface CollectivePayoutAccount {
  status: CollectivePayoutAccountStatus;
  onboardingUrl: string | null;
}

export interface CollectivePayoutQuote {
  creditsMicro: number;
  rateMicroUsd: number;
  grossCents: number;
  feeCents: number;
  netCents: number;
  expiresAt: number;
}

export interface CollectiveLedgerItem {
  at: number;
  kind: CollectiveLedgerKind;
  amountMicro: number;
  copy: string | null;
  offer?: string | null;
  person?: string | null;
}

export interface CollectiveGift {
  creditsMicro: number;
  balance: CollectiveBalance;
}

export interface CollectivePackage {
  id: string;
  credits: number;
  priceCents: number;
  currency: string;
}

export type CollectiveCheckout = "simulated" | "hosted" | "unavailable" | "internal" | "unknown";

export interface CollectivePackages {
  packages: CollectivePackage[];
  checkout: CollectiveCheckout;
  customAmounts: boolean;
}

export interface CollectivePurchase {
  id: string;
  status: "pending" | "paid" | "failed" | "unknown";
  package: CollectivePackage;
  checkoutUrl: string | null;
  declined: "card" | "three_d_secure" | "unknown" | null;
}

export interface CollectiveCredits {
  balance: CollectiveBalance;
  ledger: { items: CollectiveLedgerItem[]; nextOffset: number | null; total: number; pageSize: number };
}

export interface CollectiveSyncProgress {
  profileId: string;
  phase: "scan" | "upload" | "index" | "commit" | "done";
  done: number;
  total: number;
}

export type CollectiveLocalized = { tr: string; en: string };

export type CollectiveNotices = {
  maintenance: { message: CollectiveLocalized; until: number | null } | null;
  announcements: { id: number; title: CollectiveLocalized; body: CollectiveLocalized; starts_at: number; ends_at: number | null }[];
  supportAddress: string | null;
};

export interface CollectivePrices {
  storageMonthMicroPerGb: number;
  serverShareMonthMicro: number;
  trafficMicroPerGb: number;
  reservationMicroPerGb: number;
  indexMonthMicroPerGb: number;
  indexReservationMicroPerGb: number;
  indexDiskPpm: number;
}

export type CollectiveServerSource = "env" | "user" | "default" | "none";

export interface CollectiveServer {
  url: string | null;
  source: CollectiveServerSource;
  defaultUrl: string | null;
  lockedBySync: string[];
}

export type CollectiveServerError = "insecure" | "unreachable" | "certificate" | "not_collective" | "server_old" | "app_old";

export interface CollectiveServerTest {
  ok: boolean;
  checkout: CollectiveCheckout | null;
  error: CollectiveServerError | null;
}

export interface CollectiveCard {
  id: string;
  deleted: boolean;
  name: string | null;
  lastSyncAt: number | null;
  bytes: number;
  balance: CollectiveBalance | null;
}

export interface CollectiveDownload {
  id: string;
  done: number;
  total: number;
}

export interface CollectiveRecoveredKey {
  keyId: string;
  creditKey: string | null;
  balance: CollectiveBalance;
  inThisProfile: boolean;
}

export interface CollectiveRecoveredCopy {
  id: string;
  bytes: number;
  lastSyncAt: number | null;
}

export interface CollectiveRevealed {
  id: string;
  card: CollectiveCard | null;
  error: string | null;
}

export interface CollectiveRenewed {
  key: string;
  adopted: boolean;
  adoptError: string | null;
  balance: CollectiveBalance;
}

export { MICRO_PER_CREDIT } from "@/lib/rules.generated";

export type SearchPrestige = "new" | { score: number; raters: number };

export interface SearchPerson {
  id: string;
  name: string;
  prestige: SearchPrestige;
  specters: (string | { id: string; kind: string; name: string | null })[];
  matched_fields: { id: number; name: string | null }[];
  card_quotes: { specter: string; field: string | null; text: string }[];
  criteria_met: number;
}

export interface SearchView {
  total: number;
  partial: boolean;
  criteria: number;
  page: number;
  pages: number;
  languages: string[];
  people: SearchPerson[];
}

export interface SearchQuery {
  criteria: string[];
  rank: { text: string; weight: number }[];
  online: boolean;
  page: number;
}

export const collectiveApi = {
  collectiveStatus: () => call<CollectiveStatus>("collective_status"),
  collectiveCreditKeyNew: (email: string) => call<void>("collective_credit_key_new", { email }),
  collectiveCreditKeyVerify: (code: string) => call<CollectiveKeyOutcome>("collective_credit_key_verify", { code }),
  collectiveCreditKeyUse: (key: string) => call<CollectiveKeyOutcome>("collective_credit_key_use", { key }),
  collectiveCreditKeyFinish: () => call<CollectiveKeyOutcome>("collective_credit_key_finish"),
  collectiveCreditKeyDrop: () => call<void>("collective_credit_key_drop"),
  collectiveCredits: (offset = 0) => call<CollectiveCredits | null>("collective_credits", { offset }),
  collectiveTopUp: (credits: number, key?: string) => call<CollectiveBalance>("collective_top_up", { credits, key: key ?? null }),
  collectiveGiftRedeem: (code: string, key?: string) => call<CollectiveGift>("collective_gift_redeem", { code, key: key ?? null }),
  collectiveStart: (password: string) => call<CollectiveStatus>("collective_start", { password }),
  collectiveSyncNow: () => call<CollectiveStatus>("collective_sync_now"),
  collectiveCancelSync: () => call<void>("collective_cancel_sync"),
  collectiveOpen: (id: string, password: string, recovered = false) => call<CollectiveCard>("collective_open", { id, password, recovered }),
  collectiveRecoveryStart: (email: string) => call<void>("collective_recovery_start", { email }),
  collectiveRecoveryVerify: (email: string, code: string) => call<void>("collective_recovery_verify", { email, code }),
  collectiveRecoveryFinish: () => call<void>("collective_recovery_finish"),
  collectiveRecoveryCopies: () => call<CollectiveRecoveredCopy[]>("collective_recovery_copies"),
  collectiveRecoveryReveal: (password: string) => call<CollectiveRevealed[]>("collective_recovery_reveal", { password }),
  collectiveRecoveryKeys: () => call<CollectiveRecoveredKey[]>("collective_recovery_keys"),
  collectiveRecoveryUse: (keyId: string) => call<CollectiveKeyOutcome>("collective_recovery_use", { keyId }),
  collectiveRecoveryRotate: (keyId: string) => call<CollectiveRenewed>("collective_recovery_rotate", { keyId }),
  collectiveEmailChangeStart: () => call<void>("collective_email_change_start"),
  collectiveEmailChange: (code: string, email: string) => call<void>("collective_email_change", { code, email }),
  collectiveEmailChangeConfirm: (code: string) => call<string>("collective_email_change_confirm", { code }),
  collectiveRecoveryEmail: () => call<string | null>("collective_recovery_email"),
  collectiveOpenClose: (id: string) => call<void>("collective_open_close", { id }),
  collectiveOpenDescendants: (id: string) => call<number>("collective_open_descendants", { id }),
  collectiveOpenDelete: (id: string) => call<number>("collective_open_delete", { id }),
  collectivePackages: () => call<CollectivePackages>("collective_packages"),
  collectiveServerGet: () => call<CollectiveServer>("collective_server_get"),
  collectiveServerTest: (url: string, versionOnly = false) => call<CollectiveServerTest>("collective_server_test", { url, versionOnly }),
  collectiveServerSet: (url: string | null) => call<CollectiveServer>("collective_server_set", { url }),
  collectivePurchase: (pkg: string, waiveWithdrawal: boolean, key?: string) => call<CollectivePurchase>("collective_purchase", { package: pkg, waiveWithdrawal, key: key ?? null }),
  collectiveOpenPurchase: (id: string, pkg: string, waiveWithdrawal: boolean) => call<CollectivePurchase>("collective_open_purchase", { id, package: pkg, waiveWithdrawal }),
  collectivePurchaseStatus: (id: string) => call<CollectivePurchase>("collective_purchase_status", { id }),
  collectiveSimulatePayment: (id: string, approve: boolean, authenticated: boolean) => call<CollectivePurchase>("collective_simulate_payment", { id, approve, authenticated }),
  collectivePrices: () => call<CollectivePrices>("collective_prices"),
  collectiveNotices: () => call<CollectiveNotices>("collective_notices"),
  collectivePayouts: (offset = 0) => call<CollectivePayouts>("collective_payouts", { offset }),
  collectivePayoutAccount: () => call<CollectivePayoutAccount>("collective_payout_account"),
  collectiveSimulatePayoutAccount: (approve: boolean) => call<CollectivePayoutAccount>("collective_simulate_payout_account", { approve }),
  collectivePayoutQuote: (creditsMicro: number) => call<CollectivePayoutQuote>("collective_payout_quote", { creditsMicro }),
  collectiveWithdraw: (creditsMicro: number, netCents: number) => call<CollectivePayout>("collective_withdraw", { creditsMicro, netCents }),
  collectivePayoutStatus: (id: string) => call<CollectivePayout>("collective_payout_status", { id }),
  collectiveSimulatePayout: (id: string, paid: boolean) => call<void>("collective_simulate_payout", { id, paid }),
  collectiveSimulateMature: () => call<void>("collective_simulate_mature"),
  collectiveSearch: (request: SearchQuery) => call<SearchView>("collective_search", { request }),
  collectiveOpenTopUp: (id: string, credits: number) => call<CollectiveBalance>("collective_open_top_up", { id, credits }),
  collectiveOpenGiftRedeem: (id: string, code: string) => call<CollectiveGift>("collective_open_gift_redeem", { id, code }),
  collectiveOpenDownload: (id: string) => call<Profile>("collective_open_download", { id }),
  collectiveLeaveSync: (all: boolean) => call<string[]>("collective_leave_sync", { all }),
  collectiveRunning: (profiles: string[]) => call<string[]>("collective_running", { profiles }),
  onCollectiveLeave: (handler: (kind: "quit") => void) => subscribe<"quit">("collective://leave", handler),
  onCollectiveSync: (handler: (p: CollectiveSyncProgress) => void) => subscribe<CollectiveSyncProgress>("collective://sync", handler),
  onCollectiveDownload: (handler: (p: CollectiveDownload) => void) => subscribe<CollectiveDownload>("collective://download", handler),
};
