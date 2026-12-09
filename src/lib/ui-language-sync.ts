import { useSyncExternalStore } from "react";

import { api } from "@/lib/api";
import { errorText } from "@/lib/use-action";

let error: string | null = null;
let last: string | null = null;
const listeners = new Set<() => void>();

function set(next: string | null) {
  error = next;
  listeners.forEach((fn) => fn());
}

export function syncUiLanguage(lang: string) {
  last = lang;
  api.setUiLanguage(lang).then(
    () => last === lang && set(null),
    (err) => last === lang && set(errorText(err)),
  );
}

export function retryUiLanguage() {
  if (last) syncUiLanguage(last);
}

export function useUiLanguageError(): string | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => error,
    () => error,
  );
}
