export const OUTBOX = {
  waitMs: 45_000,
};
export const SIGNED_OUT_STATUS = 401;
export const BLACKSHARD_STATUSES: readonly number[] = [502, 503, 504];
export const SERVER_STATUS_FROM = 500;
export const LOCKED_CODE = "blackshard_locked";
export const LOCKED_RETRY_MS = 3_000;
