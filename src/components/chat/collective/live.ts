import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "@/lib/api";
import { errorText } from "@/lib/use-action";

export type Live<T> = { value: T; error: string | null; reload: () => void };

export function useCollectiveLive<T>(key: string | null, load: () => Promise<T>, initial: T): Live<T> {
  const [value, setValue] = useState<T>(initial);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const loader = useRef(load);
  loader.current = load;
  const first = useRef(initial);
  const shownKey = useRef(key);
  useEffect(() => {
    if (key === null) return;
    if (shownKey.current !== key) {
      shownKey.current = key;
      setValue(first.current);
      setError(null);
    }
    let live = true;
    const run = () =>
      loader.current().then(
        (next) => {
          if (!live) return;
          setValue(next);
          setError(null);
        },
        (err) => live && setError(errorText(err)),
      );
    void run();
    const off = api.onCollectiveThreads(() => void run());
    return () => {
      live = false;
      void off.then((f) => f());
    };
  }, [key, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { value, error, reload };
}

export function useCancel(): { cancel: (id: string) => void; error: string | null } {
  const [error, setError] = useState<string | null>(null);
  const cancel = useCallback((id: string) => {
    setError(null);
    api.collectiveCancel(id).then(
      () => undefined,
      (err) => setError(errorText(err)),
    );
  }, []);
  return { cancel, error };
}
