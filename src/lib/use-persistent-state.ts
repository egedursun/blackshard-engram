import { useEffect, useState } from "react";

import { prefs } from "@/lib/utils";

export function usePersistentState<T>(key: string, fallback: T, isValid: (value: unknown) => value is T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = prefs.get(key);
      if (raw === null) return fallback;
      const parsed: unknown = JSON.parse(raw);
      return isValid(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  });

  useEffect(() => {
    prefs.set(key, JSON.stringify(value));
  }, [key, value]);

  return [value, setValue];
}
