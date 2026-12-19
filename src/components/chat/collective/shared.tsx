import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Loader2, MessageCircle, Star } from "lucide-react";

import { locale, t } from "@/i18n";
import { api, type SearchPrestige } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { formatScore } from "./rating";
import { useCopy } from "@/components/chat/use-copy";

const OPERATORS = new Set(["AND", "OR", "NOT", "VE", "VEYA", "DEĞİL", "DEGIL", "&&", "||", "!"]);

export function specterTitle(kind: string, name?: string | null): string {
  if (name && name.trim()) return name;
  const kinds = t.collective.specters.kinds as Record<string, { name: string } | undefined>;
  return kinds[kind]?.name ?? kind;
}

export function shortId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id;
}

export function CopyId({ id, className }: { id: string; className?: string }) {
  const P = t.chat.collective;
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

export function foldInPlace(text: string): string {
  const tag = locale();
  let out = "";
  for (const ch of text) {
    const lowered = ch.toLocaleLowerCase(tag);
    out += lowered.length === ch.length ? lowered : lowered.slice(0, ch.length);
  }
  return out;
}

export function termsOf(criteria: string[]): string[] {
  const out = new Set<string>();
  for (const criterion of criteria) {
    for (const match of criterion.matchAll(/"([^"]+)"|([^\s()[\]"]+)/g)) {
      const raw = (match[1] ?? match[2] ?? "").trim();
      const word = raw.replace(/^-/, "");
      if (!word || OPERATORS.has(word) || word === "*" || /\.\.|^[<>]/.test(word) || /^\d+$/.test(word)) continue;
      if (word.length >= 2) out.add(foldInPlace(word));
    }
  }
  return [...out].sort((a, b) => b.length - a.length);
}

export function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  if (terms.length === 0) return <>{text}</>;
  const lower = foldInPlace(text);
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

export function PrestigeBadge({ prestige, className }: { prestige: SearchPrestige | null | undefined; className?: string }) {
  const P = t.chat.collective;
  if (!prestige || prestige === "new") return <span className={cn("rounded-md bg-brand-cyan/10 px-1.5 py-px text-[10.5px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25", className)}>{P.isNew}</span>;
  return (
    <span title={P.prestigeHint(formatInteger(prestige.raters))} className={cn("inline-flex items-center gap-1 text-[11.5px] text-muted-foreground tabular-nums", className)}>
      <Star className="size-3 fill-warning text-warning" />
      {P.prestige(formatScore(prestige.score), formatInteger(prestige.raters))}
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

export const OPEN_THREAD_EVENT = "blackshard:open-thread";

export function TalkInPerson({ peer }: { peer: string }) {
  const T = t.chat.talk;
  const opening = useAction();
  return (
    <button
      type="button"
      title={T.talkInPersonHint}
      disabled={opening.busy}
      onClick={(e) => {
        e.stopPropagation();
        void opening.run(async () => {
          const session = await api.collectiveOpenThread(peer);
          window.dispatchEvent(new CustomEvent(OPEN_THREAD_EVENT, { detail: session.id }));
        });
      }}
      className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-brand-lavender outline-none ring-1 ring-inset ring-brand-violet/30 transition-colors hover:bg-brand-violet/10 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
    >
      {opening.busy ? <Loader2 className="size-3 animate-spin" /> : <MessageCircle className="size-3" />}
      {T.talkInPerson}
    </button>
  );
}

const PRESET_KINDS = ["legacy", "bond", "expert", "probe"] as const;

export function describeSpecter(kind: string, description?: string | null): string | null {
  const preset = PRESET_KINDS.find((k) => k === kind);
  if (preset) return t.collective.specters.kinds[preset].about;
  return description?.trim() || null;
}
