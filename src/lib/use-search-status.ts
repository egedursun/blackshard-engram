import { useCallback, useEffect, useState } from "react";

import { api, type SearchStatus } from "@/lib/api";
import { useAction } from "@/lib/use-action";

export function useSearchStatus(): { status: SearchStatus | null; retry: () => void; retryError: string | null; loadError: string | null; reload: () => void } {
  const [status, setStatus] = useState<SearchStatus | null>(null);
  const load = useAction();
  const retrying = useAction();
  const { run: runLoad } = load;
  const { run: runRetry } = retrying;

  const reload = useCallback(() => {
    void runLoad(() => api.searchStatus().then(setStatus));
  }, [runLoad]);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    reload();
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
  }, [reload]);

  const retry = useCallback(() => {
    void runRetry(() => api.searchRetry().then(setStatus));
  }, [runRetry]);

  return { status, retry, retryError: retrying.error, loadError: status ? null : load.error, reload };
}
