import { useMemo, useState } from "react";
import { ChevronDown, ScanSearch, UserX } from "lucide-react";

import { useLang } from "../../i18n";
import { cn } from "../../utils";
import { Markdown } from "../markdown";
import { CopyId, creditsText, describeSpecter, onTabKeys, PersonAvatar, PrestigeBadge, usePhoto, shortId, specterTitle, useEngramWords, useLive, type SearchPrestige } from "./shared";
import { parseJson } from "../tool-results";
import { personPhotoUrl, useCollectiveApi } from "../collective/api";
import { Delayed, PanelSkeleton } from "../../skeleton";
import { SpecterArt, type SpecterKind } from "./specter-art";
import type { FrameStep } from "./search-frame";

type Seen = {
  id: string;
  kind: string;
  name: string | null;
  price_per_reply_credits: number;
  model: string | null;
  workspace: boolean;
  prestige: SearchPrestige;
  online: boolean;
  card?: string;
  description?: string | null;
  card_sections?: { title: string; words: number }[];
  card_words?: number;
};

type Person = { id: string; found: boolean; name: string | null; specters: Seen[] };

const KINDS = new Set<SpecterKind>(["legacy", "bond", "expert", "probe", "custom"]);
const SHOWN = 2;

function peopleOf(value: unknown): Person[] | null {
  const people = (value as { people?: unknown } | null)?.people;
  if (!Array.isArray(people)) return null;
  return people
    .filter((p): p is Person => Boolean(p) && typeof (p as Person).id === "string")
    .map((p) => ({ ...p, found: p.found !== false, name: typeof p.name === "string" ? p.name : null, specters: Array.isArray(p.specters) ? p.specters.filter((s) => s && typeof s.id === "string") : [] }));
}

function outline(card: string): string[] {
  return card
    .split("\n")
    .filter((l) => l.startsWith("## "))
    .map((l) => l.slice(3).trim())
    .filter(Boolean);
}

function usePrice() {
  const lang = useLang();
  const I = useEngramWords().collective.inspect;
  return (credits: number) => (!(credits > 0) ? I.free : creditsText(credits, lang));
}

function Stat({ label, value, hint, muted = false }: { label: string; value: string; hint?: string; muted?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className={cn("truncate text-[13px] font-medium", muted ? "text-muted-foreground" : "text-foreground")} title={hint ? `${value} · ${hint}` : value}>
        {value}
        {hint && <span className="font-normal text-muted-foreground"> · {hint}</span>}
      </dd>
    </div>
  );
}

function SpecterPanel({ specter, seed }: { specter: Seen; seed: string }) {
  const W = useEngramWords();
  const I = W.collective.inspect;
  const price = usePrice();
  const api = useCollectiveApi();
  const [reading, setReading] = useState(false);
  const given = typeof specter.card === "string" ? specter.card : null;
  const [card, setCard] = useState<string | null>(given);
  const [loading, setLoading] = useState(false);
  const kind: SpecterKind = KINDS.has(specter.kind as SpecterKind) ? (specter.kind as SpecterKind) : "custom";
  const parts = useMemo(() => specter.card_sections?.map((s) => s.title).filter(Boolean) ?? outline(given ?? ""), [specter.card_sections, given]);
  const blank = specter.card_words !== undefined ? specter.card_words === 0 : (given ?? "").trim() === "";
  const about = describeSpecter(W, specter.kind, specter.description);
  const toggle = () => {
    const next = !reading;
    setReading(next);
    if (!next || card !== null || loading) return;
    setLoading(true);
    api
      .inspect([seed])
      .then(
        (r) => {
          const person = r.people[0] as { specters?: { id?: string; card?: string | null }[] } | undefined;
          setCard(person?.specters?.find((x) => x.id === specter.id)?.card ?? "");
        },
        () => setCard(""),
      )
      .finally(() => setLoading(false));
  };
  return (
    <div data-specter-panel className={cn("rounded-xl ring-1 ring-inset transition-colors", "bg-background/40 ring-border/50")}>
      <div className="flex gap-3 p-2.5 max-sm:flex-col">
        <SpecterArt kind={kind} seed={`${seed}:${specter.id}`} label={W.specters.art[kind]} className="block aspect-[16/9] w-24 shrink-0 self-start rounded-lg max-sm:aspect-[21/8] max-sm:w-full" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-[14px] font-semibold text-foreground">{specterTitle(W, specter.kind, specter.name)}</p>
            <PrestigeBadge prestige={specter.prestige} className="shrink-0" />
          </div>
          {about && <p className="mt-1 text-[12.5px] leading-[1.5] text-foreground/80">{about}</p>}
          <dl className="mt-1.5 grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-5 gap-y-1 max-sm:grid-cols-1">
            <Stat label={I.price} value={price(specter.price_per_reply_credits)} />
            <Stat label={I.model} value={specter.model ?? I.unknownModel} muted={!specter.model} />
            <Stat label={I.workspace} value={specter.workspace ? I.workspaceOn : I.workspaceOff} hint={specter.workspace ? I.workspaceOnHint : I.workspaceOffHint} />
          </dl>
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-border/40 py-1.5 pr-1.5 pl-3">
        {blank ? (
          <p className="min-w-0 flex-1 truncate py-1 text-[12px] text-muted-foreground">{I.blank}</p>
        ) : (
          <p className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground" title={parts.join(" · ")}>
            <span className="text-foreground/80">{I.knows}:</span> {parts.length > 0 ? parts.join(" · ") : "—"}
          </p>
        )}
        {!blank && (
          <button type="button" aria-expanded={reading} onClick={toggle} className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-brand-lavender outline-none transition-colors hover:bg-brand-violet/10 focus-visible:ring-2 focus-visible:ring-ring">
            {reading ? I.hide : I.read}
            <ChevronDown className={cn("size-3.5 transition-transform", reading && "rotate-180")} />
          </button>
        )}
      </div>
      {reading && !blank && (
        <div className="border-t border-border/40 px-3 pt-2 pb-3">
          <p className="mb-2 text-[11.5px] leading-4 text-muted-foreground">{I.cardNote}</p>
          <div className="max-h-[26rem] overflow-y-auto pr-1 scrollbar-thin">
            {card === null ? (
              <Delayed>
                <PanelSkeleton lines={6} />
              </Delayed>
            ) : (
              <Markdown text={card} className="text-[12.5px] [&_h2]:mt-3 [&_h2]:mb-1.5 [&_h2]:text-[13.5px] [&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3]:text-[13.5px] [&_h3]:text-foreground [&_h4]:mt-2 [&_h4]:mb-1 [&_h4]:text-[12.5px] [&_h4]:text-muted-foreground [&_li]:my-0.5 [&>*:first-child]:mt-0" />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SpecterChip({ specter, active = false }: { specter: Seen; active?: boolean }) {
  const W = useEngramWords();
  const price = usePrice();
  const free = !(specter.price_per_reply_credits > 0);
  return (
    <span className={cn("inline-flex h-6 shrink-0 items-stretch overflow-hidden rounded-md text-[11.5px] ring-1 ring-inset transition-colors", active ? "bg-brand-violet/12 ring-brand-violet/45" : "ring-border/60")}>
      <span className={cn("flex items-center px-2 font-medium", active ? "text-foreground" : "text-foreground/80")}>{specterTitle(W, specter.kind, specter.name)}</span>
      <span className={cn("flex items-center border-l px-2 tabular-nums", active ? "border-brand-violet/30" : "border-border/60", free ? "text-success" : "text-muted-foreground")}>{price(specter.price_per_reply_credits)}</span>
    </span>
  );
}

function PersonView({ person, order, animate, open, onToggle }: { person: Person; order: number; animate: boolean; open: boolean; onToggle: () => void }) {
  const I = useEngramWords().collective.inspect;
  const [active, setActive] = useState(0);
  const named = person.name?.trim() || null;
  const reachable = person.found && person.specters.length > 0;
  const online = person.specters.some((s) => s.online);
  const current = person.specters[Math.min(active, person.specters.length - 1)];
  const hidden = person.specters.length - SHOWN;
  const [photo, dropPhoto] = usePhoto(person.found ? personPhotoUrl(person.id) : null);
  return (
    <li data-inspect-person className={cn("space-y-2 py-2.5", animate && "animate-result-in motion-reduce:animate-none")} style={animate ? { animationDelay: `${order * 90}ms` } : undefined}>
      <div onClick={reachable ? onToggle : undefined} className={cn("flex w-full items-center gap-2.5 rounded-lg text-left", reachable && "-mx-1.5 w-[calc(100%+0.75rem)] cursor-pointer px-1.5 py-1 transition-colors hover:bg-muted/30")}>
        <span className="relative shrink-0">
          {photo ? (
            <img data-engram-photo src={photo} alt="" onError={dropPhoto} className="size-8 rounded-lg object-cover ring-1 ring-inset ring-white/10" />
          ) : named ? (
            <PersonAvatar seed={person.id} name={named} className="size-8 rounded-lg text-[11.5px]" />
          ) : (
            <span className="grid size-8 place-items-center rounded-lg bg-muted/40 text-muted-foreground ring-1 ring-inset ring-border/60">
              <UserX className="size-4" />
            </span>
          )}
          {reachable && <span role="img" aria-label={online ? I.online : I.offline} title={online ? I.online : I.offline} className={cn("absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-background", online ? "bg-success" : "bg-destructive")} />}
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <p className={cn("truncate text-[13.5px]", named ? "font-semibold text-foreground" : "font-mono text-foreground/70")} title={person.id}>
            {named ?? shortId(person.id)}
          </p>
          <p className="truncate text-[11px] text-muted-foreground" title={reachable ? person.id : I.unreachableBody}>
            {reachable ? <CopyId id={person.id} /> : I.unreachable}
          </p>
        </div>
        {reachable && !open && (
          <span className="flex shrink-0 items-center gap-1" aria-label={I.specters}>
            {person.specters.slice(0, SHOWN).map((s) => (
              <SpecterChip key={s.id} specter={s} />
            ))}
            {hidden > 0 && <span className="px-1 text-[11.5px] text-muted-foreground tabular-nums">+{hidden}</span>}
          </span>
        )}
        {reachable && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={named ?? person.id}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
            className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
          </button>
        )}
      </div>
      {reachable && open ? (
        <div className="space-y-2">
          {person.specters.length > 1 && (
            <div role="tablist" aria-label={I.specters} className="flex flex-wrap gap-1" onKeyDown={(e) => onTabKeys(e, active, person.specters.length, setActive)}>
              {person.specters.map((s, i) => (
                <button key={s.id} type="button" role="tab" aria-selected={i === active} tabIndex={i === active ? 0 : -1} onClick={() => setActive(i)} className="cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <SpecterChip specter={s} active={i === active} />
                </button>
              ))}
            </div>
          )}
          {current && <SpecterPanel key={current.id} specter={current} seed={person.id} />}
        </div>
      ) : null}
    </li>
  );
}

export function InspectFrame({ step }: { step: FrameStep }) {
  const I = useEngramWords().collective.inspect;
  const running = step.status === "running";
  const live = useLive(running);
  const people = useMemo(() => peopleOf(parseJson(step.result)), [step.result]);
  const firstOpen = useMemo(() => (people ?? []).find((p) => p.found && p.specters.length > 0)?.id ?? null, [people]);
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const openId = chosen === undefined ? firstOpen : chosen;
  if (!running && !people) return null;
  return (
    <section data-engram-frame="inspect" aria-label={I.title} className="max-w-2xl rounded-2xl bg-background/30 px-3 pt-2.5 pb-0.5 ring-1 ring-inset ring-border/60">
      <p className="flex items-center gap-2 px-0.5 text-[12px] text-muted-foreground">
        <ScanSearch className={cn("size-3.5 text-brand-lavender", running && "animate-pulse motion-reduce:animate-none")} />
        <span className="font-medium text-foreground/90">{I.title}</span>
        <span className="tabular-nums">{running ? I.running : I.people((people ?? []).length)}</span>
      </p>
      {people && (
        <ul className="divide-y divide-border/40">
          {people.map((p, i) => {
            const open = p.id === openId;
            return <PersonView key={p.id} person={p} order={i} animate={live} open={open} onToggle={() => setChosen(open ? null : p.id)} />;
          })}
        </ul>
      )}
    </section>
  );
}
