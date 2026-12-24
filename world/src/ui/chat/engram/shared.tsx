import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Star, UserRound } from "lucide-react";

import { useLang, type Lang } from "../../i18n";
import { initialOf } from "../../engram-avatar";
import { ShardAvatar } from "../../icons";
import { cn } from "../../utils";
import { useCopy } from "../use-copy";
import { ENGRAM_WORDS, MICRO_PER_CREDIT, type EngramWords } from "./words";

export type SearchPrestige = "new" | { score: number; raters: number } | null | undefined;

const OPERATORS = new Set(["AND", "OR", "NOT", "VE", "VEYA", "DEĞİL", "DEGIL", "&&", "||", "!"]);
const PRESET_KINDS = ["legacy", "bond", "expert", "probe"] as const;

export function useEngramWords(): EngramWords {
  return ENGRAM_WORDS[useLang()];
}

export function localeOf(lang: Lang): string {
  return lang === "tr" ? "tr-TR" : "en-GB";
}

export function formatCount(n: number, lang: Lang): string {
  return new Intl.NumberFormat(localeOf(lang)).format(n);
}

export function formatScore(score: number, lang: Lang): string {
  return score.toLocaleString(localeOf(lang), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export function creditsText(credits: number, lang: Lang): string {
  const micro = Math.round(credits * MICRO_PER_CREDIT);
  const shown = new Intl.NumberFormat(localeOf(lang), { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(micro / MICRO_PER_CREDIT);
  return ENGRAM_WORDS[lang].credits(shown);
}

export function specterTitle(W: EngramWords, kind: string, name?: string | null): string {
  if (name && name.trim()) return name;
  const kinds = W.specters.kinds as Record<string, { name: string } | undefined>;
  return kinds[kind]?.name ?? kind;
}

export function describeSpecter(W: EngramWords, kind: string, description?: string | null): string | null {
  const preset = PRESET_KINDS.find((k) => k === kind);
  if (preset) return W.specters.kinds[preset].about;
  return description?.trim() || null;
}

export function shortId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id;
}

export function PersonAvatar({ seed, name, className }: { seed: string; name: string | null | undefined; className?: string }) {
  if (!name?.trim()) {
    return (
      <span aria-hidden="true" className={cn("grid size-11 shrink-0 place-items-center rounded-xl border border-dashed border-border bg-muted/40 text-muted-foreground", className)}>
        <UserRound className="size-[45%]" strokeWidth={1.5} />
      </span>
    );
  }
  return <ShardAvatar seed={seed} initial={initialOf(name)} className={className} />;
}

export function CopyId({ id, className }: { id: string; className?: string }) {
  const P = useEngramWords().collective;
  const [copied, copy] = useCopy();
  return (
    <button
      type="button"
      title={`${id} · ${P.copyId}`}
      aria-label={P.copyIdOf(id)}
      onClick={(e) => {
        e.stopPropagation();
        copy(id);
      }}
      className={cn("group/id inline-flex max-w-full cursor-pointer items-center gap-1 rounded font-mono outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", className)}
    >
      <span className="truncate">{copied ? P.copied : shortId(id)}</span>
      {copied ? <Check className="size-3 shrink-0 text-success" aria-hidden="true" /> : <Copy className="hidden size-3 shrink-0 group-hover/id:inline-block group-focus-visible/id:inline-block" aria-hidden="true" />}
    </button>
  );
}

function foldInPlace(text: string, lang: Lang): string {
  const tag = localeOf(lang);
  let out = "";
  for (const ch of text) {
    const lowered = ch.toLocaleLowerCase(tag);
    out += lowered.length === ch.length ? lowered : lowered.slice(0, ch.length);
  }
  return out;
}

export function termsOf(criteria: string[], lang: Lang): string[] {
  const out = new Set<string>();
  for (const criterion of criteria) {
    for (const match of criterion.matchAll(/"([^"]+)"|([^\s()[\]"]+)/g)) {
      const raw = (match[1] ?? match[2] ?? "").trim();
      const word = raw.replace(/^-/, "");
      if (!word || OPERATORS.has(word) || word === "*" || /\.\.|^[<>]/.test(word) || /^\d+$/.test(word)) continue;
      if (word.length >= 2) out.add(foldInPlace(word, lang));
    }
  }
  return [...out].sort((a, b) => b.length - a.length);
}

export function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  const lang = useLang();
  if (terms.length === 0) return <>{text}</>;
  const lower = foldInPlace(text, lang);
  const marks: [number, number][] = [];
  for (const term of terms) {
    let from = 0;
    while (from < lower.length) {
      const at = lower.indexOf(term, from);
      if (at === -1) break;
      if (!marks.some(([s, e]) => at < e && at + term.length > s)) marks.push([at, at + term.length]);
      from = at + term.length;
    }
  }
  marks.sort((a, b) => a[0] - b[0]);
  const parts: ReactNode[] = [];
  let cursor = 0;
  marks.forEach(([s, e], i) => {
    if (s > cursor) parts.push(<Fragment key={`t${i}`}>{text.slice(cursor, s)}</Fragment>);
    parts.push(
      <mark key={`m${i}`} className="rounded-[3px] bg-brand-violet/20 px-0.5 text-foreground">
        {text.slice(s, e)}
      </mark>,
    );
    cursor = e;
  });
  if (cursor < text.length) parts.push(<Fragment key="end">{text.slice(cursor)}</Fragment>);
  return <>{parts}</>;
}

export function PrestigeBadge({ prestige, className }: { prestige: SearchPrestige; className?: string }) {
  const lang = useLang();
  const P = ENGRAM_WORDS[lang].collective;
  if (!prestige || prestige === "new") return <span className={cn("rounded-md bg-brand-cyan/10 px-1.5 py-px text-[10.5px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25", className)}>{P.isNew}</span>;
  return (
    <span title={P.prestigeHint(formatCount(prestige.raters, lang))} className={cn("inline-flex items-center gap-1 text-[11.5px] text-muted-foreground tabular-nums", className)}>
      <Star className="size-3 fill-warning text-warning" aria-hidden="true" />
      {P.prestige(formatScore(prestige.score, lang), formatCount(prestige.raters, lang))}
    </span>
  );
}

function reduced(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

export function useTypewriter(text: string, active: boolean): { shown: string; done: boolean } {
  const [count, setCount] = useState(active && !reduced() ? 0 : text.length);
  const started = useRef(active);
  useEffect(() => {
    if (!started.current || reduced()) {
      setCount(text.length);
      return;
    }
    const step = Math.min(35, Math.max(10, 900 / Math.max(1, text.length)));
    const timer = window.setInterval(() => {
      setCount((c) => {
        if (c >= text.length) {
          window.clearInterval(timer);
          return c;
        }
        return c + 1;
      });
    }, step);
    return () => window.clearInterval(timer);
  }, [text]);
  return { shown: text.slice(0, count), done: count >= text.length };
}

export function useLive(running: boolean): boolean {
  const seen = useRef(running);
  if (running) seen.current = true;
  return seen.current;
}

export function parseJson(text: string | null | undefined): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
