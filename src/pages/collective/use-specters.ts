import { useCallback, useEffect, useRef, useState } from "react";

import { api, type PublicProfile, type Specter, type SpecterBook, type SpecterSchema } from "@/lib/api";
import { language, t } from "@/i18n";
import { errorText } from "@/lib/use-action";
import { MICRO_PER_CREDIT } from "@/lib/rules.generated";

export function specterName(specter: Specter): string {
  return specter.kind === "custom" ? (specter.name ?? "") : t.collective.specters.kinds[specter.kind].name;
}

export function useSpecters() {
  const [book, setBook] = useState<SpecterBook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const next = await api.spectersGet();
      if (!alive.current) return;
      setBook(next);
      setError(null);
    } catch (err) {
      if (alive.current) setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void refresh();
    return () => {
      alive.current = false;
    };
  }, [refresh]);

  const apply = useCallback(async (run: () => Promise<SpecterBook>) => {
    const next = await run();
    if (alive.current) setBook(next);
    return next;
  }, []);

  return { book, error, refresh, apply };
}

export type SpectersState = ReturnType<typeof useSpecters>;

let schemaCache: Promise<SpecterSchema> | null = null;

export function useSpecterSchema() {
  const [schema, setSchema] = useState<SpecterSchema | null>(null);
  useEffect(() => {
    let cancelled = false;
    schemaCache ??= api.spectersSchema().catch((err) => {
      schemaCache = null;
      throw err;
    });
    schemaCache.then(
      (s) => !cancelled && setSchema(s),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return schema;
}

export function localized(text: { tr: string; en: string }): string {
  return text[language() === "tr" ? "tr" : "en"];
}

const profiles = new Map<string, Promise<PublicProfile>>();

export function lookupProfile(id: string): Promise<PublicProfile> {
  let found = profiles.get(id);
  if (!found) {
    found = api.spectersLookup(id);
    profiles.set(id, found);
    found.catch(() => profiles.delete(id));
  }
  return found;
}

export function useProfiles(ids: string[], enabled: boolean) {
  const [known, setKnown] = useState<Record<string, PublicProfile | "failed">>({});
  const key = ids.join(",");
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    for (const id of key ? key.split(",") : []) {
      lookupProfile(id).then(
        (p) => !cancelled && setKnown((k) => ({ ...k, [id]: p })),
        () => !cancelled && setKnown((k) => ({ ...k, [id]: "failed" })),
      );
    }
    return () => {
      cancelled = true;
    };
  }, [key, enabled]);
  return known;
}


export function microToInput(micro: number | null): string {
  if (micro === null) return "";
  return new Intl.NumberFormat(language() === "tr" ? "tr-TR" : "en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2, useGrouping: false }).format(micro / MICRO_PER_CREDIT);
}

export function inputToMicro(text: string, step: number): number | null | "bad" {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return "bad";
  const micro = Math.round(Number(normalized) * MICRO_PER_CREDIT);
  return micro % step === 0 ? micro : "bad";
}
