import { useCallback, useEffect, useRef, useState } from "react";

import type { HighlightReply, HighlightRequest, Token } from "./protocol";

export type { Token } from "./protocol";

let worker: Worker | null | undefined;
let seq = 0;
const waiting = new Map<number, (lines: Token[][] | null) => void>();
const cache = new Map<string, Token[][] | null>();
const CACHE_ENTRIES = 48;

function connect(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<HighlightReply>) => {
      waiting.get(event.data.id)?.(event.data.lines);
      waiting.delete(event.data.id);
    };
    worker.onerror = () => {
      worker?.terminate();
      worker = null;
      for (const done of waiting.values()) done(null);
      waiting.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
}

function remember(key: string, lines: Token[][] | null) {
  cache.delete(key);
  cache.set(key, lines);
  while (cache.size > CACHE_ENTRIES) cache.delete(cache.keys().next().value as string);
}

export function highlight(code: string, lang: string): Promise<Token[][] | null> {
  const key = `${lang}\u0000${code}`;
  if (cache.has(key)) return Promise.resolve(cache.get(key) ?? null);
  const target = connect();
  if (!target || !lang.trim()) return Promise.resolve(null);
  const id = ++seq;
  return new Promise((resolve) => {
    waiting.set(id, (lines) => {
      remember(key, lines);
      resolve(lines);
    });
    target.postMessage({ id, lang, code } satisfies HighlightRequest);
  });
}

export interface Highlighted {
  code: string;
  lines: Token[][];
}

export function useHighlight(code: string, lang: string | null | undefined): Highlighted | null {
  const [result, setResult] = useState<Highlighted | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  const latest = useRef({ code, lang });
  latest.current = { code, lang };

  const run = useCallback(() => {
    if (busy.current || !mounted.current) return;
    const { code: text, lang: language } = latest.current;
    if (!language) {
      setResult(null);
      return;
    }
    busy.current = true;
    void highlight(text, language).then((lines) => {
      busy.current = false;
      if (!mounted.current) return;
      setResult(lines ? { code: text, lines } : null);
      if (latest.current.code !== text || latest.current.lang !== language) run();
    });
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => run(), [code, lang, run]);

  return result;
}
