import { useCallback, useRef, useState } from "react";

import { toBackendError } from "@/lib/api/core";

export function errorText(err: unknown): string {
  return toBackendError(err).message;
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const turn = useRef(0);

  const run = useCallback(async (fn: () => Promise<unknown>): Promise<boolean> => {
    const mine = ++turn.current;
    setBusy(true);
    setError(null);
    setCode(null);
    try {
      await fn();
      return true;
    } catch (err) {
      if (mine === turn.current) {
        const failed = toBackendError(err);
        setError(failed.message);
        setCode(failed.code);
      }
      return false;
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }, []);

  const clear = useCallback(() => {
    setError(null);
    setCode(null);
  }, []);

  return { run, busy, error, code, clear, fail: setError };
}
