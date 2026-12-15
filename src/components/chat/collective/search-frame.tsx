import { useEffect, useMemo, useState } from "react";
import { Radar, Search } from "lucide-react";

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

function QueryBar({ query, typing, running }: { query: string; typing: boolean; running: boolean }) {
  const P = t.chat.collective;
  return (
    <div className="flex items-center gap-3 rounded-xl bg-background/70 px-3.5 py-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] ring-1 ring-inset ring-brand-violet/30">
      <span className="relative grid size-6 shrink-0 place-items-center text-brand-lavender">
        {running ? (
          <>
            <Radar className="size-4 opacity-40" />
            <span aria-hidden="true" className="absolute inset-0 animate-sweep rounded-full bg-[conic-gradient(from_0deg,transparent_0deg,color-mix(in_oklab,var(--brand-violet),transparent_40%)_60deg,transparent_90deg)] motion-reduce:animate-none" />
          </>
        ) : (
          <Search className="size-4" />
        )}
      </span>
      <p className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-foreground" aria-label={P.query}>
        {query || <span className="text-muted-foreground">…</span>}
        {(typing || running) && <span aria-hidden="true" className="ml-px inline-block h-[1.05em] w-[2px] translate-y-[2px] animate-caret bg-brand-lavender motion-reduce:animate-none" />}
      </p>
      <span className="shrink-0 rounded-md bg-brand-violet/10 px-1.5 py-0.5 text-[10.5px] font-medium tracking-wide text-brand-lavender ring-1 ring-inset ring-brand-violet/25">Collective</span>
    </div>
  );
}

function Result({ person, photo, terms, partialOf, order, animate }: { person: SearchPerson; photo: string | null; terms: string[]; partialOf: number | null; order: number; animate: boolean }) {
  const P = t.chat.collective;
  const initial = person.name.trim().charAt(0).toLocaleUpperCase() || "?";
  const specters = person.specters.map((s) => (typeof s === "string" ? { id: s, kind: s, name: null } : s));
  return (
    <li className={cn("group flex gap-3.5 px-1 py-3.5", animate && "animate-result-in motion-reduce:animate-none")} style={animate ? { animationDelay: `${order * 70}ms` } : undefined}>
      {photo ? <img src={photo} alt="" className="mt-0.5 size-9 shrink-0 rounded-xl object-cover ring-1 ring-inset ring-white/10" /> : <ShardAvatar seed={person.id} initial={initial} className="mt-0.5 size-9 text-[12px]" />}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[11px] text-brand-cyan/85">
          <span>collective</span>
          <span className="text-muted-foreground/50">›</span>
          <span title={person.id}>{shortId(person.id)}</span>
          {specters.map((s) => (
            <span key={s.id} className="inline-flex items-center gap-1.5">
              <span className="text-muted-foreground/50">›</span>
              <span className="font-sans text-[11px] text-muted-foreground">{specterTitle(s.kind, s.name)}</span>
            </span>
          ))}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <h4 className="min-w-0 truncate text-[15px] font-semibold text-[color-mix(in_oklab,var(--brand-violet),white_45%)]">{person.name || shortId(person.id)}</h4>
          <PrestigeBadge prestige={person.prestige} />
          {partialOf !== null && <span className="rounded-md bg-warning/10 px-1.5 py-px text-[10.5px] font-medium text-warning ring-1 ring-inset ring-warning/25 tabular-nums">{P.met(person.criteria_met, partialOf)}</span>}
        </div>
        {person.card_quotes.length > 0 ? (
          <div className="mt-1.5 space-y-1">
            {person.card_quotes.map((q, i) => (
              <p key={i} className="text-[13px] leading-[1.55] text-foreground/80">
                {q.field && <span className="mr-1.5 text-[12px] font-medium text-muted-foreground">{q.field} —</span>}
                <Highlighted text={q.text} terms={terms} />
              </p>
            ))}
          </div>
        ) : (
          <p className="mt-1.5 text-[12.5px] text-muted-foreground italic">{P.noQuote}</p>
        )}
        {person.matched_fields.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1" aria-label={P.fields}>
            {person.matched_fields.slice(0, 6).map((f) => (
              <span key={f.id} className="rounded-md bg-muted/50 px-1.5 py-px text-[11px] text-muted-foreground ring-1 ring-inset ring-border/60">
                {f.name ?? f.id}
              </span>
            ))}
          </div>
        )}
      </div>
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
  const paging = useAction();
  useEffect(() => setView(first), [first]);
  const terms = useMemo(() => termsOf(criteria), [criteria]);
  const ids = useMemo(() => (view?.people ?? []).map((p) => p.id), [view]);
  const profiles = useProfiles(ids, ids.length > 0);
  if (!running && !view) return null;
  const showResults = view && typed.done;
  const go = (page: number) => {
    setTurned(true);
    void paging.run(async () => {
      setView(await api.collectiveSearch({ criteria, rank, online, page: page - 1 }));
    });
  };
  return (
    <section aria-label={P.title} className="max-w-2xl overflow-hidden rounded-2xl bg-[radial-gradient(120%_80%_at_0%_0%,color-mix(in_oklab,var(--brand-violet),transparent_88%),transparent_60%)] bg-background/30 ring-1 ring-inset ring-border/60">
      <div className="space-y-2.5 px-4 pt-4">
        <QueryBar query={typed.shown} typing={!typed.done} running={running || paging.busy} />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-0.5 text-[12px] text-muted-foreground">
          {view ? <span className="tabular-nums">{P.results(formatInteger(view.total))}</span> : <span>{P.running}</span>}
          {online && (
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-success shadow-[0_0_8px] shadow-success/70" />
              {P.onlineOnly}
            </span>
          )}
          {rank.length > 0 && (
            <span className="truncate font-mono text-[11px]" title={rank.map((r) => r.text).join(", ")}>
              {P.rankedBy(rank.map((r) => r.text).join(", "))}
            </span>
          )}
        </div>
      </div>
      <div className="px-4 pb-3">
        {showResults && view.partial && <p className="mt-3 rounded-lg bg-warning/[0.06] px-3 py-2 text-[12px] text-warning ring-1 ring-inset ring-warning/20">{P.partial}</p>}
        {showResults && view.people.length === 0 && <p className="mt-3 px-0.5 text-[12.5px] text-muted-foreground">{P.empty}</p>}
        {showResults && view.people.length > 0 && (
          <ul className={cn("mt-1 divide-y divide-border/40 transition-opacity", paging.busy && "opacity-60")}>
            {view.people.map((p, i) => {
              const known = profiles[p.id];
              return <Result key={p.id} person={p} photo={known && known !== "failed" ? (known.photo ?? null) : null} terms={terms} partialOf={view.partial ? view.criteria : null} order={i} animate={live || turned} />;
            })}
          </ul>
        )}
        {paging.error && <InlineError message={paging.error} className="mt-2" />}
        {showResults && view.pages > 1 && (
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-border/40 pt-3">
            <p className="text-[11px] text-muted-foreground">{P.pageCounts}</p>
            <Pagination page={view.page} pageCount={view.pages} onPageChange={go} />
          </div>
        )}
      </div>
    </section>
  );
}
