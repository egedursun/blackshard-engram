import { ApiError } from "./client";
import { LibraryError } from "./library-api";
import { BLACKSHARD_STATUSES, SERVER_STATUS_FROM, SIGNED_OUT_STATUS } from "./rules";
import { say, t, type Key, type Lang } from "./strings";

function problemKey(status: number | null): Key {
  if (status === null) return "problemOffline";
  if (status === SIGNED_OUT_STATUS) return "problemSignedOut";
  if (BLACKSHARD_STATUSES.includes(status)) return "problemBlackShard";
  if (status >= SERVER_STATUS_FROM) return "problemServer";
  return "problemOther";
}

export function problemText(lang: Lang, err: unknown): string {
  if (err instanceof ApiError || err instanceof LibraryError) return err.text ? say(lang, err.text) : t(lang, problemKey(err.status));
  return t(lang, problemKey(null));
}
