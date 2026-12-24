import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import { useLang } from "../../i18n";
import { errorOf, useCollectiveApi, type CollectiveState } from "./api";
import { COLLECTIVE_WORDS, RULES, type CollectiveWords } from "./words";

export const CollectiveTick = createContext<(chat: string) => number>(() => 0);

export function useWords(): CollectiveWords {
  return COLLECTIVE_WORDS[useLang()];
}

export function specterTitle(w: CollectiveWords, kind: string, name?: string | null): string {
  if (name && name.trim()) return name;
  const kinds = w.specters.kinds as Record<string, { name: string } | undefined>;
  return kinds[kind]?.name ?? kind;
}

export function specterNameOf(w: CollectiveWords, id: string, known?: Record<string, { kind: string; name: string | null }>): string {
  const found = known?.[id];
  if (found) return specterTitle(w, found.kind, found.name);
  const kinds = w.specters.kinds as Record<string, { name: string } | undefined>;
  return kinds[id]?.name ?? id;
}

export function shortId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id;
}

export function locale(lang: "tr" | "en"): string {
  return lang === "tr" ? "tr-TR" : "en-GB";
}

export function formatCredits(micro: number, lang: "tr" | "en"): string {
  return (micro / RULES.microPerCredit).toLocaleString(locale(lang), { maximumFractionDigits: 2 });
}

export function formatDateTime(ms: number, lang: "tr" | "en"): string {
  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleString(locale(lang), sameYear ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function formatClock(ms: number, lang: "tr" | "en"): string {
  return new Date(ms).toLocaleTimeString(locale(lang), { hour: "2-digit", minute: "2-digit" });
}

const cache = new WeakMap<object, Map<string, Promise<CollectiveState>>>();

function stateOnce(api: ReturnType<typeof useCollectiveApi>, chat: string, key: string): Promise<CollectiveState> {
  const asked = cache.get(api) ?? new Map<string, Promise<CollectiveState>>();
  cache.set(api, asked);
  const id = `${chat}:${key}`;
  const known = asked.get(id);
  if (known) return known;
  for (const k of [...asked.keys()]) if (k.startsWith(`${chat}:`)) asked.delete(k);
  const p = api.state(chat);
  asked.set(id, p);
  p.catch(() => asked.delete(id));
  return p;
}

export type Loaded = { state: CollectiveState | null; error: string | null; reload: () => void };

export function useCollective(chat: string | null): Loaded {
  const api = useCollectiveApi();
  const lang = useLang();
  const tick = useContext(CollectiveTick)(chat ?? "");
  const [state, setState] = useState<CollectiveState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN((x) => x + 1), []);
  useEffect(() => {
    if (!chat) return;
    let live = true;
    (n === 0 ? stateOnce(api, chat, String(tick)) : api.state(chat)).then(
      (s) => {
        if (!live) return;
        setState(s);
        setError(null);
      },
      (err: unknown) => live && setError(errorOf(err, lang)),
    );
    return () => {
      live = false;
    };
  }, [api, chat, tick, n, lang]);
  return { state, error, reload };
}

export function useAction() {
  const lang = useLang();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const going = useRef(false);
  const run = useCallback(
    async (work: () => Promise<void>) => {
      if (going.current) return;
      going.current = true;
      setBusy(true);
      setError(null);
      try {
        await work();
      } catch (err) {
        setError(errorOf(err, lang));
      } finally {
        going.current = false;
        setBusy(false);
      }
    },
    [lang],
  );
  const clear = useCallback(() => setError(null), []);
  return { busy, error, run, clear };
}
