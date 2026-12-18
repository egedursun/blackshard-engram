import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Mail, Search, SearchX, X } from "lucide-react";

import { language, locale, messagesFor, t, type Language, type Messages } from "@/i18n";
import { localeOf } from "@/i18n/languages";
import { cn } from "@/lib/utils";
import { LinkFailed, useOpenLink } from "@/components/chat/use-open-link";

type Category = Exclude<keyof Messages["about"]["faq"]["categories"], "all">;

const CATEGORIES: (Category | "all")[] = ["all", "general", "privacy", "engram", "collective", "mobile", "voiceFace", "dna", "chat", "brain", "legal"];

type Item = Messages["about"]["faq"]["items"][number];

function fold(text: string, loc: string): string {
  return text
    .toLocaleLowerCase(loc)
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9\s]/g, " ");
}

function tokens(text: string, loc: string): string[] {
  return fold(text, loc).split(/\s+/).filter((w) => w.length > 1);
}

type Entry = { item: Item; q: string[]; a: string[]; tags: string[] };

const INDEX = new Map<Language, Entry[]>();

function indexFor(lang: Language): Entry[] {
  let entries = INDEX.get(lang);
  if (!entries) {
    const loc = localeOf(lang);
    entries = messagesFor(lang).about.faq.items.map((item) => ({ item, q: tokens(item.q, loc), a: tokens(item.a, loc), tags: tokens(item.tags, loc) }));
    INDEX.set(lang, entries);
  }
  return entries;
}

function score(query: string[], entry: Entry): number {
  let total = 0;
  for (const term of query) {
    const hit = (words: string[], weight: number) => {
      let best = 0;
      for (const w of words) {
        if (w === term) best = Math.max(best, weight);
        else if (w.startsWith(term) || (term.length >= 4 && term.startsWith(w) && w.length >= 4)) best = Math.max(best, weight * 0.7);
        else if (term.length >= 4 && w.includes(term)) best = Math.max(best, weight * 0.4);
      }
      return best;
    };
    const s = hit(entry.q, 5) + hit(entry.tags, 3) + hit(entry.a, 1.2);
    total += s;
  }
  return total;
}

function Highlight({ text, terms }: { text: string; terms: string[] }) {
  if (terms.length === 0) return <>{text}</>;
  const out: ReactNode[] = [];
  const re = /[\p{L}\p{N}]+|[^\p{L}\p{N}]+/gu;
  let key = 0;
  for (const part of text.match(re) ?? []) {
    const f = fold(part, locale()).trim();
    const match = f.length > 1 && terms.some((term) => f.startsWith(term) || (term.length >= 4 && f.includes(term)));
    out.push(match ? <mark key={key++} className="rounded-[3px] bg-brand-violet/30 px-0.5 text-foreground">{part}</mark> : <span key={key++}>{part}</span>);
  }
  return <>{out}</>;
}

export function Faq() {
  const m = t.about.faq;
  const mail = useOpenLink();
  const lang = language();
  const index = indexFor(lang);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | "all">("all");
  const [open, setOpen] = useState<string | null>(index[0]?.item.q ?? null);
  const terms = useMemo(() => tokens(query, localeOf(lang)), [query, lang]);

  const results = useMemo(() => {
    const pool = index.filter((e) => category === "all" || e.item.category === category);
    if (terms.length === 0) return pool.map((e) => ({ item: e.item, score: 0 }));
    return pool
      .map((e) => ({ item: e.item, score: score(terms, e) }))
      .filter((r) => r.score >= Math.max(1.2, terms.length * 0.9))
      .sort((a, b) => b.score - a.score);
  }, [terms, category, index]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const { item } of index) map.set(item.category, (map.get(item.category) ?? 0) + 1);
    return map;
  }, [index]);

  const searching = terms.length > 0;
  const shownOpen = searching ? open ?? results[0]?.item.q ?? null : open;

  return (
    <div className="grid grid-cols-1 gap-5 pt-4 pb-10 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-10">
      <aside className="contents lg:sticky lg:top-0 lg:block lg:space-y-6 lg:self-start">
        <div className="space-y-2">
          <p className="text-[12.5px] font-medium text-brand-lavender">{m.title}</p>
          <p className="text-[13px] leading-6 text-muted-foreground">{m.lead}</p>
        </div>
        <nav aria-label={m.categoriesLabel} className="-mx-4 flex min-w-0 gap-2 overflow-x-auto px-4 pb-1 scrollbar-none lg:mx-0 lg:block lg:space-y-0.5 lg:overflow-visible lg:px-0 lg:pb-0">
          {CATEGORIES.map((key) => {
            const active = category === key;
            const count = key === "all" ? index.length : counts.get(key) ?? 0;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setCategory(key)}
                aria-pressed={active}
                className={cn(
                  "relative flex shrink-0 cursor-pointer items-center gap-2 rounded-full px-3.5 py-2 text-left text-[13.5px] whitespace-nowrap ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring lg:w-full lg:justify-between lg:rounded-lg lg:px-3 lg:py-2.5",
                  active ? "bg-brand-violet/15 font-medium text-foreground ring-brand-violet/40" : "text-foreground/70 ring-border/70 hover:bg-white/[0.05] hover:text-foreground lg:ring-transparent",
                )}
              >
                {active && <span className="absolute inset-y-2 left-0 hidden w-[3px] rounded-full bg-gradient-to-b from-brand-violet to-brand-cyan lg:block" />}
                {m.categories[key]}
                <span className={cn("rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums", active ? "bg-brand-violet/30 text-white" : "bg-foreground/[0.07] text-foreground/70")}>{count}</span>
              </button>
            );
          })}
        </nav>
        <div className="order-last rounded-2xl bg-card/50 p-4 ring-1 ring-inset ring-border/70 lg:order-none">
          <p className="text-[13.5px] font-medium text-foreground">{m.notFoundTitle}</p>
          <p className="mt-1 text-[12.5px] leading-5 text-muted-foreground">{m.notFoundBody}</p>
          <button type="button" onClick={() => mail.open("mailto:edogandursun@gmail.com", ["mailto:"])} className="mt-3 flex cursor-pointer items-center gap-2 text-[13px] font-medium text-brand-cyan outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <Mail className="size-4" /> edogandursun@gmail.com
          </button>
          <LinkFailed show={mail.failed !== null} className="mt-1 block" />
        </div>
      </aside>

      <div className="min-w-0 space-y-5">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(null);
            }}
            placeholder={m.placeholder}
            aria-label={m.searchLabel}
            className="h-12 w-full rounded-2xl bg-card/60 pr-12 pl-12 text-[15px] lg:h-14 text-foreground ring-1 ring-inset ring-border/80 outline-none transition-shadow placeholder:text-muted-foreground/70 focus:ring-2 focus:ring-brand-violet/60"
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label={m.clearSearch} className="absolute top-1/2 right-3 grid size-8 -translate-y-1/2 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <X className="size-4" />
            </button>
          )}
        </div>
        <p className="text-[12.5px] text-muted-foreground tabular-nums" aria-live="polite">
          {searching ? (results.length > 0 ? m.results(results.length) : m.noResults) : m.count(results.length)}
        </p>

        {results.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl bg-card/40 px-6 py-14 text-center ring-1 ring-inset ring-border/70">
            <SearchX className="size-7 text-muted-foreground" />
            <p className="text-[15px] font-medium text-foreground">{m.emptyTitle}</p>
            <p className="max-w-sm text-[13px] leading-6 text-muted-foreground">{m.emptyBody}</p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {results.map(({ item }, i) => {
              const expanded = shownOpen === item.q;
              const label = m.categories[item.category as Category];
              return (
                <li key={item.q} className={cn("overflow-hidden rounded-2xl ring-1 ring-inset transition-colors", expanded ? "bg-card/80 ring-brand-violet/35" : "bg-card/40 ring-border/70 hover:bg-card/60")}>
                  <button type="button" onClick={() => setOpen(expanded ? "" : item.q)} aria-expanded={expanded} className="flex w-full cursor-pointer items-center gap-4 px-5 py-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        {searching && i === 0 && <span className="rounded-full bg-brand-violet/15 px-2 py-0.5 text-[10.5px] font-medium text-brand-lavender ring-1 ring-inset ring-brand-violet/30">{m.topMatch}</span>}
                        <span className="text-[11.5px] text-muted-foreground">{label}</span>
                      </span>
                      <span className="mt-1 block text-[15px] font-medium text-foreground">
                        <Highlight text={item.q} terms={terms} />
                      </span>
                    </span>
                    <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-200", expanded && "rotate-180")} />
                  </button>
                  {expanded && (
                    <div className="border-t border-border/60 px-5 pt-3.5 pb-5">
                      <p className="text-[14px] leading-7 text-foreground/80">
                        <Highlight text={item.a} terms={terms} />
                      </p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
