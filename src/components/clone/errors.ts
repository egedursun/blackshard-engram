import { toBackendError } from "@/lib/api";

export function errorMessage(err: unknown): string | null {
  const message = toBackendError(err).message;
  return /iptal|cancel/i.test(message) ? null : message;
}
