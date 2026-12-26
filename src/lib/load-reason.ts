import { t } from "@/i18n";
import { toBackendError } from "@/lib/api/core";

export function reasonOf(err: unknown, failed: string): string {
  const e = toBackendError(err);
  if (e.code === "validation") return e.message;
  if (e.code === "network") return t.collective.loadFailed.network;
  return failed;
}
