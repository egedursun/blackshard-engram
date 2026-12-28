import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { UserRound } from "lucide-react";

import { useLang, type Lang } from "../../i18n";
import { ShardAvatar } from "../../icons";
import { cn } from "../../utils";
import { specterTitle } from "../engram/shared";
import { CollectiveError, errorOf, useCollectiveApi, type CollectiveState } from "./api";
import { CollectiveEpoch, CollectiveTick } from "./ticks";
import { COLLECTIVE_WORDS, RULES, type CollectiveWords } from "./words";

export { CollectiveEpoch, CollectiveTick };

export function useWords(): CollectiveWords {
  return COLLECTIVE_WORDS[useLang()];
}

export function specterNameOf(w: CollectiveWords, id: string, known?: Record<string, { kind: string; name: string | null }>): string {
  const found = known?.[id];
  if (found) return specterTitle(w, found.kind, found.name);
  const kinds = w.specters.kinds as Record<string, { name: string } | undefined>;
  return kinds[id]?.name ?? id;
}

export function formatCredits(micro: number, lang: "tr" | "en"): string {
  return new Intl.NumberFormat(RULES.locales[lang], { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(micro / RULES.microPerCredit);
}

export function formatDateTime(ms: number, lang: "tr" | "en"): string {
  if (!Number.isFinite(ms)) return "—";
  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  const hour = lang === "tr" ? "2-digit" : "numeric";
  return new Intl.DateTimeFormat(RULES.locales[lang], sameYear ? { day: "numeric", month: "short", hour, minute: "2-digit" } : { day: "numeric", month: "short", year: "numeric", hour, minute: "2-digit" }).format(date);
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

export type Loaded = { state: CollectiveState | null; error: string | null; failure?: unknown; reload: () => void };

export function useCollective(chat: string | null): Loaded {
  const api = useCollectiveApi();
  const lang = useLang();
  const tick = useContext(CollectiveTick)(chat ?? "") + useContext(CollectiveEpoch);
  const [state, setState] = useState<CollectiveState | null>(null);
  const [failure, setFailure] = useState<{ err: unknown } | null>(null);
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN((x) => x + 1), []);
  useEffect(() => {
    if (!chat) return;
    let live = true;
    (n === 0 ? stateOnce(api, chat, String(tick)) : api.state(chat)).then(
      (s) => {
        if (!live) return;
        setState(s);
        setFailure(null);
      },
      (err: unknown) => live && setFailure({ err }),
    );
    return () => {
      live = false;
    };
  }, [api, chat, tick, n]);
  return { state, error: failure ? errorOf(failure.err, lang) : null, failure: failure?.err, reload };
}

export function reasonOf(err: unknown, lang: Lang, failed: string): string {
  if (err instanceof TypeError || (err instanceof CollectiveError && (err.status === 401 || err.status >= 500))) return errorOf(err, lang);
  if (err instanceof CollectiveError && (err.status === 400 || err.status === 422) && err.detail) return err.detail;
  return failed;
}

export function useCancel(chat: string | null, done: () => void): { cancel: (id: string) => void; error: string | null } {
  const api = useCollectiveApi();
  const lang = useLang();
  const w = useWords();
  const [failure, setFailure] = useState<{ err: unknown } | null>(null);
  const cancel = useCallback(
    (id: string) => {
      if (!chat) return;
      setFailure(null);
      api.cancel(chat, id).then(done, (err: unknown) => setFailure({ err }));
    },
    [api, chat, done],
  );
  return { cancel, error: failure ? reasonOf(failure.err, lang, w.talk.loadFailed.cancel) : null };
}

export function clockText(at: number, lang: Lang): string {
  if (!Number.isFinite(at)) return "—";
  return new Intl.DateTimeFormat(lang === "tr" ? "tr-TR" : "en-GB", { hour: lang === "tr" ? "2-digit" : "numeric", minute: "2-digit" }).format(new Date(at));
}

export function PeerAvatar({ seed, name, src, className }: { seed: string; name: string | null | undefined; src?: string | null; className?: string }) {
  const lang = useLang();
  const [broken, setBroken] = useState<string | null>(null);
  if (src && broken !== src) return <img src={src} alt="" aria-hidden="true" onError={() => setBroken(src)} className={cn("size-11 shrink-0 rounded-xl bg-muted object-cover ring-1 ring-inset ring-white/10", className)} />;
  if (!name?.trim()) {
    return (
      <span aria-hidden="true" className={cn("grid size-11 shrink-0 place-items-center rounded-xl border border-dashed border-border bg-muted/40 text-muted-foreground", className)}>
        <UserRound className="size-[45%]" strokeWidth={1.5} />
      </span>
    );
  }
  const first = Array.from(name.trim())[0];
  return <ShardAvatar seed={seed} initial={first ? first.toLocaleUpperCase(lang === "tr" ? "tr-TR" : "en-GB") : "?"} className={className} />;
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
