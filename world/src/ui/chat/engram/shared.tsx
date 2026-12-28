import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, Copy, Star, UserRound } from "lucide-react";

import { useLang, type Lang } from "../../i18n";
import { ShardAvatar } from "../../icons";
import { cn } from "../../utils";
import { useCopy } from "../use-copy";
import { locale as localeOf } from "../tool-words";
import { ENGRAM_WORDS, MICRO_PER_CREDIT, type EngramWords } from "./words";

export type SearchPrestige = "new" | { score: number; raters: number } | null | undefined;

const OPERATORS = new Set(["AND", "OR", "NOT", "VE", "VEYA", "DEĞİL", "DEGIL", "&&", "||", "!"]);
const PRESET_KINDS = ["legacy", "bond", "expert", "probe"] as const;

export function useEngramWords(): EngramWords {
  return ENGRAM_WORDS[useLang()];
}

export { localeOf };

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

export function specterTitle(W: { specters: { kinds: object } }, kind: string, name?: string | null): string {
  if (name && name.trim()) return name;
  const kinds = W.specters.kinds as Record<string, { name: string } | undefined>;
  return kinds[kind]?.name ?? kind;
}

export function describeSpecter(W: EngramWords, kind: string, description?: string | null): string | null {
  const preset = PRESET_KINDS.find((k) => k === kind);
  if (preset) return W.specters.kinds[preset].about;
  return description?.trim() || null;
}

import { shortId } from "./ids";

export { shortId };

export function PersonAvatar({ seed, name, photo, className }: { seed: string; name: string | null | undefined; photo?: string | null; className?: string }) {
  const lang = useLang();
  const [broken, setBroken] = useState<string | null>(null);
  if (photo && broken !== photo) return <img data-engram-photo src={photo} alt="" aria-hidden="true" onError={() => setBroken(photo)} className={cn("size-11 shrink-0 rounded-xl bg-muted object-cover ring-1 ring-inset ring-white/10", className)} />;
  if (!name?.trim()) {
    return (
      <span aria-hidden="true" className={cn("grid size-11 shrink-0 place-items-center rounded-xl border border-dashed border-border bg-muted/40 text-muted-foreground", className)}>
        <UserRound className="size-[45%]" strokeWidth={1.5} />
      </span>
    );
  }
  return <ShardAvatar seed={seed} initial={Array.from(name.trim())[0].toLocaleUpperCase(localeOf(lang))} className={className} />;
}

export function usePhoto(photo: string | null): [string | null, () => void] {
  const [broken, setBroken] = useState<string | null>(null);
  return [photo && broken !== photo ? photo : null, () => setBroken(photo)];
}

const TAB_STEP: Record<string, number | "first" | "last"> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: "first", End: "last" };

export function onTabKeys(e: KeyboardEvent<HTMLElement>, at: number, count: number, select: (index: number) => void) {
  const step = TAB_STEP[e.key];
  if (step === undefined || count === 0) return;
  const next = step === "first" ? 0 : step === "last" ? count - 1 : (((at + step) % count) + count) % count;
  e.preventDefault();
  select(next);
  e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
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
      {copied ? <Check className="size-3 shrink-0 text-success" /> : <Copy className="hidden size-3 shrink-0 group-hover/id:inline-block group-focus-visible/id:inline-block" />}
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
      <Star className="size-3 fill-warning text-warning" />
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
