import { useEffect, useMemo, useState } from "react";
import { Loader2, Quote, Radar, Star } from "lucide-react";

import { t } from "@/i18n";
import { api, type ChatToolBlock, type SearchPerson, type SearchPrestige, type SearchView } from "@/lib/api";
import { formatDecimal, formatInteger } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { parseJson } from "@/components/chat/trace/tool-results";
import { InlineError } from "@/components/ui/inline-error";
import { Pagination } from "@/components/ui/pagination";
import { ShardAvatar } from "@/components/icons";
import { useProfiles } from "@/pages/collective/use-specters";

type Input = { criteria?: unknown; rank?: unknown; online?: unknown };

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function ranks(value: unknown): { text: string; weight: number }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((r) => (r && typeof r === "object" && typeof (r as { text?: unknown }).text === "string" ? [{ text: (r as { text: string }).text, weight: typeof (r as { weight?: unknown }).weight === "number" ? (r as { weight: number }).weight : 1 }] : []));
}

function isView(value: unknown): value is SearchView {
  return Boolean(value) && typeof value === "object" && Array.isArray((value as SearchView).people) && typeof (value as SearchView).total === "number";
}

function PrestigeLine({ prestige }: { prestige: SearchPrestige }) {
  const L = t.chat.collectiveSearch;
  if (prestige === "new") return <span className="rounded-md bg-brand-cyan/10 px-1.5 py-px text-[10.5px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">{L.isNew}</span>;
  return (
    <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground tabular-nums">
      <Star className="size-3 fill-warning text-warning" />
      {L.prestige(formatDecimal(prestige.score), formatInteger(prestige.raters))}
    </span>
  );
}

function Person({ person, photo, partialOf }: { person: SearchPerson; photo: string | null; partialOf: number | null }) {
  const L = t.chat.collectiveSearch;
  const initial = person.name.trim().charAt(0).toLocaleUpperCase() || "?";
  return (
    <li className="flex gap-3 rounded-lg bg-background/40 p-3 ring-1 ring-inset ring-border/50">
      {photo ? <img src={photo} alt="" className="size-10 shrink-0 rounded-xl object-cover ring-1 ring-inset ring-white/10" /> : <ShardAvatar seed={person.id} initial={initial} className="size-10" />}
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 truncate text-[13.5px] font-semibold text-foreground">{person.name}</span>
          <PrestigeLine prestige={person.prestige} />
          {partialOf !== null && <span className="rounded-md bg-warning/10 px-1.5 py-px text-[10.5px] font-medium text-warning ring-1 ring-inset ring-warning/25 tabular-nums">{L.met(person.criteria_met, partialOf)}</span>}
        </div>
        {person.matched_fields.length > 0 && (
          <div className="flex flex-wrap gap-1" aria-label={L.fields}>
            {person.matched_fields.slice(0, 6).map((f) => (
              <span key={f.id} className="rounded-md bg-brand-violet/[0.08] px-1.5 py-px text-[11px] text-[color-mix(in_oklab,var(--brand-violet),white_35%)] ring-1 ring-inset ring-brand-violet/20">
                {f.name ?? f.id}
              </span>
            ))}
          </div>
        )}
        {person.card_quotes.length > 0 && (
          <ul className="space-y-1">
            {person.card_quotes.map((q, i) => (
              <li key={i} className="flex gap-1.5 text-[12.5px] leading-5 text-foreground/80">
                <Quote className="mt-1 size-3 shrink-0 text-muted-foreground/60" />
                <span className="min-w-0">
                  {q.field && <span className="mr-1 font-medium text-muted-foreground">{q.field}:</span>}
                  <span className="[overflow-wrap:anywhere]">{q.text}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

export function CollectiveSearchCard({ block }: { block: ChatToolBlock }) {
  const L = t.chat.collectiveSearch;
  const input = (block.input ?? {}) as Input;
  const criteria = useMemo(() => strings(input.criteria), [input.criteria]);
  const rank = useMemo(() => ranks(input.rank), [input.rank]);
  const online = input.online === true;
  const first = useMemo(() => {
    const parsed = parseJson(block.result);
    return isView(parsed) ? parsed : null;
  }, [block.result]);
  const [view, setView] = useState<SearchView | null>(first);
  const paging = useAction();
  useEffect(() => setView(first), [first]);
  const ids = useMemo(() => (view?.people ?? []).map((p) => p.id), [view]);
  const profiles = useProfiles(ids, ids.length > 0);
  const running = block.status === "running";
  if (!running && !view) return null;
  const go = (page: number) => {
    void paging.run(async () => {
      setView(await api.collectiveSearch({ criteria, rank, online, page: page - 1 }));
    });
  };
  return (
    <div className="max-w-2xl rounded-xl bg-background/30 ring-1 ring-inset ring-border/60">
      <div className="flex items-start gap-2.5 px-3.5 pt-3">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
          {running || paging.busy ? <Loader2 className="size-3.5 animate-spin" /> : <Radar className="size-3.5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-2 text-[13px] font-semibold text-foreground">
            {L.title}
            {view && <span className="text-[12px] font-normal text-muted-foreground tabular-nums">{L.total(formatInteger(view.total))}</span>}
            {online && <span className="rounded-md bg-success/10 px-1.5 py-px text-[10.5px] font-medium text-success ring-1 ring-inset ring-success/25">{L.online}</span>}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1" aria-label={L.criteria}>
            {criteria.map((c, i) => (
              <code key={i} className="max-w-full truncate rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-foreground/80 ring-1 ring-inset ring-border/60" title={c}>
                {c}
              </code>
            ))}
            {rank.map((r, i) => (
              <code key={`r${i}`} className="max-w-full truncate rounded-md px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground ring-1 ring-inset ring-dashed ring-border/60" title={`${L.rank}: ${r.text}`}>
                ↕ {r.text}
              </code>
            ))}
          </div>
        </div>
      </div>
      <div className="space-y-2 p-3">
        {running && !view && <p className="px-0.5 text-[12.5px] text-muted-foreground">{L.running}</p>}
        {view && view.partial && <p className="rounded-lg bg-warning/[0.06] px-3 py-2 text-[12px] text-warning ring-1 ring-inset ring-warning/20">{L.partial}</p>}
        {view && view.people.length === 0 && <p className="px-0.5 text-[12.5px] text-muted-foreground">{L.empty}</p>}
        {view && view.people.length > 0 && (
          <ul className={cn("space-y-2 transition-opacity", paging.busy && "opacity-60")}>
            {view.people.map((p) => {
              const known = profiles[p.id];
              return <Person key={p.id} person={p} photo={known && known !== "failed" ? (known.photo ?? null) : null} partialOf={view.partial ? view.criteria : null} />;
            })}
          </ul>
        )}
        {paging.error && <InlineError message={paging.error} />}
        {view && view.pages > 1 && (
          <div className="space-y-1 pt-1">
            <Pagination page={view.page} pageCount={view.pages} onPageChange={go} />
            <p className="text-center text-[11px] text-muted-foreground">{L.pageCounts}</p>
          </div>
        )}
      </div>
    </div>
  );
}
