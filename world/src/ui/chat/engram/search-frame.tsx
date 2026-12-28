import { useEffect, useMemo, useRef, useState } from "react";
import { Radar, Search } from "lucide-react";

import { useLang, useUi } from "../../i18n";
import { LoadError } from "../../load-error";
import { Pagination } from "../../pagination";
import { ShowMoreButton } from "../../show-more";
import { cn } from "../../utils";
import { CopyId, formatCount, Highlighted, PersonAvatar, PrestigeBadge, shortId, specterTitle, termsOf, useEngramWords, useLive, useTypewriter, type SearchPrestige } from "./shared";
import { parseJson } from "../tool-results";
import { errorOf, personPhotoUrl, useCollectiveApi } from "../collective/api";

export type FrameStep = { name: string; status: string; input: string | null; result: string | null };

type SearchPerson = {
  id: string;
  name: string;
  prestige: SearchPrestige;
  specters: (string | { id: string; kind: string; name: string | null })[];
  matched_fields: { id: number; name: string | null }[];
  card_quotes: { specter?: string; field: string | null; text: string }[];
  criteria_met: number;
};

type SearchView = { total: number; partial: boolean; criteria: number; page: number; pages: number; people: SearchPerson[] };

const FIRST = 3;

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function ranks(value: unknown): { text: string; weight: number }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((r) => {
    const o = r as { text?: unknown; weight?: unknown } | null;
    return o && typeof o.text === "string" ? [{ text: o.text, weight: typeof o.weight === "number" ? o.weight : 1 }] : [];
  });
}

function isView(value: unknown): value is SearchView {
  return Boolean(value) && typeof value === "object" && Array.isArray((value as SearchView).people) && typeof (value as SearchView).total === "number";
}

function personOf(raw: SearchPerson): SearchPerson {
  return { ...raw, name: typeof raw.name === "string" ? raw.name : "", specters: Array.isArray(raw.specters) ? raw.specters : [], matched_fields: Array.isArray(raw.matched_fields) ? raw.matched_fields : [], card_quotes: Array.isArray(raw.card_quotes) ? raw.card_quotes : [], criteria_met: typeof raw.criteria_met === "number" ? raw.criteria_met : 0 };
}

function QueryBar({ query, typing, running, count }: { query: string; typing: boolean; running: boolean; count: string | null }) {
  const P = useEngramWords().collective;
  return (
    <div className="flex h-8 items-center gap-2 rounded-lg bg-background/70 px-2.5 ring-1 ring-inset ring-brand-violet/30">
      <span className="relative grid size-4 shrink-0 place-items-center text-brand-lavender">
        {running ? (
          <>
            <Radar className="size-3.5 opacity-40" />
            <span aria-hidden="true" className="absolute inset-0 animate-sweep rounded-full bg-[conic-gradient(from_0deg,transparent_0deg,color-mix(in_oklab,var(--brand-violet),transparent_40%)_60deg,transparent_90deg)] motion-reduce:animate-none" />
          </>
        ) : (
          <Search className="size-3.5" />
        )}
      </span>
      <p data-search-query className="min-w-0 flex-1 truncate text-[12.5px] text-foreground" aria-label={P.query}>
        {query || <span className="text-muted-foreground">…</span>}
        {(typing || running) && <span aria-hidden="true" className="ml-px inline-block h-[1.05em] w-[2px] translate-y-[2px] animate-caret bg-brand-lavender motion-reduce:animate-none" />}
      </p>
      <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{count ?? P.running}</span>
    </div>
  );
}

function Result({ person, terms, partialOf, order, animate }: { person: SearchPerson; terms: string[]; partialOf: number | null; order: number; animate: boolean }) {
  const W = useEngramWords();
  const P = W.collective;
  const name = person.name.trim() || shortId(person.id);
  const specters = person.specters.map((s) => (typeof s === "string" ? { id: s, kind: s, name: null } : s));
  const quoted = new Set(person.card_quotes.map((q) => q.field).filter(Boolean));
  const others = person.matched_fields.filter((f) => !quoted.has(f.name ?? String(f.id)));
  return (
    <li data-search-person className={cn("py-3", animate && "animate-result-in motion-reduce:animate-none")} style={animate ? { animationDelay: `${order * 70}ms` } : undefined}>
      <div className="flex items-center gap-2.5">
        <PersonAvatar seed={person.id} name={name} photo={personPhotoUrl(person.id)} className="size-7 rounded-lg text-[11px]" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-[13.5px] font-semibold text-[color-mix(in_oklab,var(--brand-violet),white_45%)]">{name}</p>
          <p className="truncate font-mono text-[11px] text-brand-cyan/80">
            <CopyId id={person.id} />
            {specters.map((s) => (
              <span key={s.id}>
                <span className="px-1 text-muted-foreground/50">›</span>
                <span className="font-sans text-muted-foreground">{specterTitle(W, s.kind, s.name)}</span>
              </span>
            ))}
          </p>
        </div>
        <PrestigeBadge prestige={person.prestige} className="shrink-0" />
        {partialOf !== null && <span className="shrink-0 rounded-md bg-warning/10 px-1.5 py-px text-[10.5px] font-medium text-warning ring-1 ring-inset ring-warning/25 tabular-nums">{P.met(person.criteria_met, partialOf)}</span>}
      </div>
      <div className="mt-1.5 space-y-0.5">
        {person.card_quotes.length > 0 ? (
          person.card_quotes.map((q, i) => (
            <p key={i} className="text-[13px] leading-[1.55] text-foreground/80 [overflow-wrap:anywhere]">
              {q.field && <span className="mr-1 text-[12px] text-muted-foreground">{q.field === "description" ? P.descriptionQuote : q.field}:</span>}
              <Highlighted text={q.text} terms={terms} />
            </p>
          ))
        ) : (
          <p className="text-[12.5px] text-muted-foreground italic">{P.noQuote}</p>
        )}
      </div>
      {others.length > 0 && (
        <p className="mt-1 truncate text-[11.5px] text-muted-foreground" aria-label={P.fields}>
          {P.alsoMatched(others.map((f) => f.name ?? String(f.id)).join(" · "))}
        </p>
      )}
    </li>
  );
}

export function SearchFrame({ step }: { step: FrameStep }) {
  const lang = useLang();
  const P = useEngramWords().collective;
  const input = useMemo(() => (parseJson(step.input) ?? {}) as { criteria?: unknown; rank?: unknown; online?: unknown }, [step.input]);
  const criteria = useMemo(() => strings(input.criteria), [input.criteria]);
  const rank = useMemo(() => ranks(input.rank), [input.rank]);
  const online = input.online === true;
  const running = step.status === "running";
  const live = useLive(running);
  const query = criteria.join("  ·  ");
  const typed = useTypewriter(query, live);
  const first = useMemo(() => {
    const parsed = parseJson(step.result);
    return isView(parsed) ? { ...parsed, people: parsed.people.map(personOf) } : null;
  }, [step.result]);
  const api = useCollectiveApi();
  const ui = useUi();
  const [view, setView] = useState<SearchView | null>(first);
  const [turned, setTurned] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [lastPage, setLastPage] = useState(1);
  const going = useRef(false);
  useEffect(() => setView(first), [first]);
  const terms = useMemo(() => termsOf(criteria, lang), [criteria, lang]);
  if (!running && !view) return null;
  const showResults = view && typed.done;
  const go = (page: number) => {
    setLastPage(page);
    setTurned(true);
    setOpen(true);
    if (going.current) return;
    going.current = true;
    setBusy(true);
    setFailed(null);
    api
      .search({ criteria, rank, online, page: page - 1 })
      .then(
        (next) => {
          if (isView(next)) setView({ ...next, people: next.people.map(personOf) });
        },
        (err: unknown) => setFailed(errorOf(err, lang)),
      )
      .finally(() => {
        going.current = false;
        setBusy(false);
      });
  };
  const notes = [online ? P.onlineOnly : null, rank.length > 0 ? P.rankedBy(rank.map((r) => r.text).join(", ")) : null].filter((n): n is string => n !== null);
  return (
    <section data-engram-frame="search" aria-label={P.title} className="max-w-2xl rounded-2xl bg-background/30 p-2.5 ring-1 ring-inset ring-border/60">
      <QueryBar query={typed.shown} typing={!typed.done} running={running || busy} count={view ? P.results(formatCount(view.total, lang)) : null} />
      {notes.length > 0 && <p className="mt-1.5 truncate px-1 text-[11.5px] text-muted-foreground">{notes.join(" · ")}</p>}
      {showResults && view.partial && <p className="mt-2 rounded-lg bg-warning/[0.06] px-3 py-1.5 text-[12px] text-warning ring-1 ring-inset ring-warning/20">{P.partial}</p>}
      {showResults && view.people.length === 0 && <p className="mt-2.5 px-1 text-[12.5px] text-muted-foreground">{P.empty}</p>}
      {showResults && view.people.length > 0 && (
        <ul className={cn("mt-1 divide-y divide-border/40 px-1 transition-opacity", busy && "opacity-60")}>
          {(open ? view.people : view.people.slice(0, FIRST)).map((p, i) => (
            <Result key={p.id} person={p} terms={terms} partialOf={view.partial ? view.criteria : null} order={open && i >= FIRST && !turned ? i - FIRST : i} animate={live || turned || (open && i >= FIRST)} />
          ))}
        </ul>
      )}
      {failed && <LoadError compact title={ui.loadError.section} detail={failed} onRetry={() => go(lastPage)} className="py-4" />}
      {showResults && (view.people.length > FIRST || (open && view.pages > 1)) && (
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border/40 px-1 pt-2">
          {view.people.length > FIRST && (
            <ShowMoreButton expanded={open} onClick={() => setOpen((o) => !o)} className={cn(!open && "mx-auto")}>
              {open ? P.showLess : P.showMore(view.people.length - FIRST)}
            </ShowMoreButton>
          )}
          {open && view.pages > 1 && (
            <>
              <p className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground" title={P.pageCounts}>
                {P.pageCounts}
              </p>
              <Pagination page={view.page} pageCount={view.pages} onPageChange={go} />
            </>
          )}
        </div>
      )}
    </section>
  );
}
