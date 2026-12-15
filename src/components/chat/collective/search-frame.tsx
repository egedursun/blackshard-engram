import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Loader2, MessageCircle, Radar, Search } from "lucide-react";

import { t } from "@/i18n";
import { api, type ChatToolBlock, type SearchPerson, type SearchView } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { parseJson } from "@/components/chat/trace/tool-results";
import { ShardAvatar } from "@/components/icons";
import { InlineError } from "@/components/ui/inline-error";
import { Pagination } from "@/components/ui/pagination";
import { useProfiles } from "@/pages/collective/use-specters";
import { Highlighted, PrestigeBadge, shortId, specterTitle, termsOf, useLive, useTypewriter } from "./shared";

type Input = { criteria?: unknown; rank?: unknown; online?: unknown };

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

function QueryBar({ query, typing, running, count }: { query: string; typing: boolean; running: boolean; count: string | null }) {
  const P = t.chat.collective;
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
      <p className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground" aria-label={P.query}>
        {query || <span className="text-muted-foreground">…</span>}
        {(typing || running) && <span aria-hidden="true" className="ml-px inline-block h-[1.05em] w-[2px] translate-y-[2px] animate-caret bg-brand-lavender motion-reduce:animate-none" />}
      </p>
      <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{count ?? P.running}</span>
    </div>
  );
}

export const OPEN_THREAD_EVENT = "blackshard:open-thread";

function TalkInPerson({ peer }: { peer: string }) {
  const T = t.chat.talk;
  const opening = useAction();
  return (
    <button
      type="button"
      title={T.talkInPersonHint}
      disabled={opening.busy}
      onClick={() =>
        void opening.run(async () => {
          const session = await api.collectiveOpenThread(peer);
          window.dispatchEvent(new CustomEvent(OPEN_THREAD_EVENT, { detail: session.id }));
        })
      }
      className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-brand-lavender outline-none ring-1 ring-inset ring-brand-violet/30 transition-colors hover:bg-brand-violet/10 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
    >
      {opening.busy ? <Loader2 className="size-3 animate-spin" /> : <MessageCircle className="size-3" />}
      {T.talkInPerson}
    </button>
  );
}

function Result({ person, photo, terms, partialOf, order, animate }: { person: SearchPerson; photo: string | null; terms: string[]; partialOf: number | null; order: number; animate: boolean }) {
  const P = t.chat.collective;
  const name = person.name.trim() || shortId(person.id);
  const specters = person.specters.map((s) => (typeof s === "string" ? { id: s, kind: s, name: null } : s));
  const quoted = new Set(person.card_quotes.map((q) => q.field).filter(Boolean));
  const others = person.matched_fields.filter((f) => !quoted.has(f.name ?? String(f.id)));
  return (
    <li className={cn("py-3", animate && "animate-result-in motion-reduce:animate-none")} style={animate ? { animationDelay: `${order * 70}ms` } : undefined}>
      <div className="flex items-center gap-2.5">
        {photo ? <img src={photo} alt="" className="size-7 shrink-0 rounded-lg object-cover ring-1 ring-inset ring-white/10" /> : <ShardAvatar seed={person.id} initial={name.charAt(0).toLocaleUpperCase()} className="size-7 rounded-lg text-[11px]" />}
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-[13.5px] font-semibold text-[color-mix(in_oklab,var(--brand-violet),white_45%)]">{name}</p>
          <p className="truncate font-mono text-[11px] text-brand-cyan/80">
            <span title={person.id}>{shortId(person.id)}</span>
            {specters.map((s) => (
              <span key={s.id}>
                <span className="px-1 text-muted-foreground/50">›</span>
                <span className="font-sans text-muted-foreground">{specterTitle(s.kind, s.name)}</span>
              </span>
            ))}
          </p>
        </div>
        <PrestigeBadge prestige={person.prestige} className="shrink-0" />
        <TalkInPerson peer={person.id} />
        {partialOf !== null && <span className="shrink-0 rounded-md bg-warning/10 px-1.5 py-px text-[10.5px] font-medium text-warning ring-1 ring-inset ring-warning/25 tabular-nums">{P.met(person.criteria_met, partialOf)}</span>}
      </div>
      <div className="mt-1.5 space-y-0.5">
        {person.card_quotes.length > 0 ? (
          person.card_quotes.map((q, i) => (
            <p key={i} className="text-[13px] leading-[1.55] text-foreground/80 [overflow-wrap:anywhere]">
              {q.field && <span className="mr-1 text-[12px] text-muted-foreground">{q.field}:</span>}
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

export function SearchFrame({ block }: { block: ChatToolBlock }) {
  const P = t.chat.collective;
  const input = (block.input ?? {}) as Input;
  const criteria = useMemo(() => strings(input.criteria), [input.criteria]);
  const rank = useMemo(() => ranks(input.rank), [input.rank]);
  const online = input.online === true;
  const running = block.status === "running";
  const live = useLive(running);
  const query = criteria.join("  ·  ");
  const typed = useTypewriter(query, live);
  const first = useMemo(() => {
    const parsed = parseJson(block.result);
    return isView(parsed) ? parsed : null;
  }, [block.result]);
  const [view, setView] = useState<SearchView | null>(first);
  const [turned, setTurned] = useState(false);
  const [open, setOpen] = useState(false);
  const paging = useAction();
  useEffect(() => setView(first), [first]);
  const terms = useMemo(() => termsOf(criteria), [criteria]);
  const ids = useMemo(() => (view?.people ?? []).map((p) => p.id), [view]);
  const profiles = useProfiles(ids, ids.length > 0);
  if (!running && !view) return null;
  const showResults = view && typed.done;
  const go = (page: number) => {
    setTurned(true);
    setOpen(true);
    void paging.run(async () => {
      setView(await api.collectiveSearch({ criteria, rank, online, page: page - 1 }));
    });
  };
  const notes = [online ? P.onlineOnly : null, rank.length > 0 ? P.rankedBy(rank.map((r) => r.text).join(", ")) : null].filter((n): n is string => n !== null);
  return (
    <section aria-label={P.title} className="max-w-2xl rounded-2xl bg-background/30 p-2.5 ring-1 ring-inset ring-border/60">
      <QueryBar query={typed.shown} typing={!typed.done} running={running || paging.busy} count={view ? P.results(formatInteger(view.total)) : null} />
      {notes.length > 0 && <p className="mt-1.5 truncate px-1 text-[11.5px] text-muted-foreground">{notes.join(" · ")}</p>}
      {showResults && view.partial && <p className="mt-2 rounded-lg bg-warning/[0.06] px-3 py-1.5 text-[12px] text-warning ring-1 ring-inset ring-warning/20">{P.partial}</p>}
      {showResults && view.people.length === 0 && <p className="mt-2.5 px-1 text-[12.5px] text-muted-foreground">{P.empty}</p>}
      {showResults && view.people.length > 0 && (
        <ul className={cn("mt-1 divide-y divide-border/40 px-1 transition-opacity", paging.busy && "opacity-60")}>
          {(open ? view.people : view.people.slice(0, FIRST)).map((p, i) => {
            const known = profiles[p.id];
            return <Result key={p.id} person={p} photo={known && known !== "failed" ? (known.photo ?? null) : null} terms={terms} partialOf={view.partial ? view.criteria : null} order={open && i >= FIRST && !turned ? i - FIRST : i} animate={live || turned || (open && i >= FIRST)} />;
          })}
        </ul>
      )}
      {paging.error && <InlineError message={paging.error} className="mt-2" />}
      {showResults && (view.people.length > FIRST || (open && view.pages > 1)) && (
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border/40 px-1 pt-2">
          {view.people.length > FIRST && (
            <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={cn("flex cursor-pointer items-center gap-1.5 rounded-md py-1 text-[12px] font-medium text-brand-lavender outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring", !open && "mx-auto")}>
              {open ? P.showLess : P.showMore(view.people.length - FIRST)}
              <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
            </button>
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
