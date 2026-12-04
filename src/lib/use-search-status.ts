import { useCallback, useEffect, useState } from "react";

import { api, type SearchStatus } from "@/lib/api";

export function useSearchStatus(): { status: SearchStatus | null; retry: () => void } {
  const [status, setStatus] = useState<SearchStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    api
      .searchStatus()
      .then((s) => {
        if (!cancelled) setStatus(s);
      })
      .catch(() => undefined);
    api
      .onSearchStatus((s) => {
        if (!cancelled) setStatus(s);
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const retry = useCallback(() => {
    api
      .searchRetry()
      .then(setStatus)
      .catch(() => undefined);
  }, []);

  return { status, retry };
}
