import { useMemo, useState } from "react";
import { BookOpen, ChevronDown, Cpu, Radio, ScanSearch, UserX, Wallet, Wrench } from "lucide-react";

import { t } from "@/i18n";
import type { ChatToolBlock, SearchPrestige, SpecterKind } from "@/lib/api";
import { formatCredits } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Markdown } from "@/components/chat/markdown";
import { parseJson } from "@/components/chat/trace/tool-results";
import { ShardAvatar } from "@/components/icons";
import { SpecterArt } from "@/pages/collective/specter-art";
import { useProfiles } from "@/pages/collective/use-specters";
import { PrestigeBadge, shortId, specterTitle, useLive } from "./shared";

interface Seen {
  id: string;
  kind: string;
  name: string | null;
  price_per_reply_credits: number;
  model: string | null;
  workspace: boolean;
  prestige: SearchPrestige;
  online: boolean;
  card: string;
}

interface Person {
  id: string;
  found: boolean;
  name: string | null;
  specters: Seen[];
}

const KINDS = new Set<SpecterKind>(["legacy", "bond", "expert", "probe", "custom"]);

function peopleOf(value: unknown): Person[] | null {
  const people = (value as { people?: unknown } | null)?.people;
  return Array.isArray(people) ? (people as Person[]) : null;
}

function idsOf(input: unknown): string[] {
  const ids = (input as { ids?: unknown } | null)?.ids;
  return Array.isArray(ids) ? ids.filter((i): i is string => typeof i === "string") : [];
}

function outline(card: string): string[] {
  return card
    .split("\n")
    .filter((l) => l.startsWith("## "))
    .map((l) => l.slice(3).trim())
    .filter(Boolean);
}

function Fact({ icon: Icon, label, value, hint, tone }: { icon: typeof Wallet; label: string; value: string; hint?: string; tone?: "good" | "muted" }) {
  return (
    <div className="min-w-0 rounded-xl bg-background/50 px-3 py-2.5 ring-1 ring-inset ring-border/50">
      <dt className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Icon className="size-3.5 shrink-0" />
        {label}
      </dt>
      <dd className={cn("mt-1 truncate text-[13.5px] font-semibold tabular-nums", tone === "good" ? "text-success" : tone === "muted" ? "text-muted-foreground" : "text-foreground")} title={value}>
        {value}
      </dd>
      {hint && <p className="mt-0.5 text-[11px] leading-[1.35] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function SpecterPanel({ specter, seed }: { specter: Seen; seed: string }) {
  const I = t.chat.collective.inspect;
  const [reading, setReading] = useState(false);
  const kind: SpecterKind = KINDS.has(specter.kind as SpecterKind) ? (specter.kind as SpecterKind) : "custom";
  const parts = useMemo(() => outline(specter.card), [specter.card]);
  const price = specter.price_per_reply_credits <= 0 ? I.free : t.collective.credits(formatCredits(Math.round(specter.price_per_reply_credits * 1_000_000)));
  return (
    <div className="overflow-hidden rounded-xl ring-1 ring-inset ring-border/60">
      <div className="relative">
        <SpecterArt kind={kind} seed={`${seed}:${specter.id}`} className="block aspect-[16/4] w-full" />
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#06070f] via-[#06070f]/60 to-transparent" />
        <div className="absolute inset-y-0 left-4 flex flex-col justify-center">
          <p className="text-[17px] font-semibold tracking-tight text-white">{specterTitle(specter.kind, specter.name)}</p>
          <p className="mt-0.5 flex items-center gap-2 text-[12px] text-white/75">
            <span className={cn("size-1.5 rounded-full", specter.online ? "bg-success shadow-[0_0_8px] shadow-success/70" : "bg-white/35")} aria-hidden="true" />
            {specter.online ? I.online : I.offline}
            <PrestigeBadge prestige={specter.prestige} />
          </p>
        </div>
      </div>
      <div className="space-y-3 p-3">
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Fact icon={Wallet} label={I.price} value={price} />
          <Fact icon={Cpu} label={I.model} value={specter.model ?? I.unknownModel} tone={specter.model ? undefined : "muted"} />
          <Fact icon={Wrench} label={I.workspace} value={specter.workspace ? I.workspaceOn : I.workspaceOff} hint={specter.workspace ? I.workspaceOnHint : I.workspaceOffHint} />
          <Fact icon={Radio} label={I.status} value={specter.online ? I.online : I.offline} tone={specter.online ? "good" : "muted"} />
        </dl>
        {parts.length > 0 && (
          <div>
            <p className="mb-1.5 flex items-baseline gap-2 text-[12px] font-medium text-foreground/85">
              {I.knows}
              <span className="text-[11px] font-normal text-muted-foreground tabular-nums">{I.sections(parts.length)}</span>
            </p>
            <div className="flex flex-wrap gap-1">
              {parts.map((p) => (
                <span key={p} className="rounded-md bg-brand-violet/[0.07] px-1.5 py-0.5 text-[11.5px] text-[color-mix(in_oklab,var(--brand-violet),white_40%)] ring-1 ring-inset ring-brand-violet/20">
                  {p}
                </span>
              ))}
            </div>
          </div>
        )}
        <div className="rounded-xl bg-background/40 ring-1 ring-inset ring-border/50">
          <button
            type="button"
            aria-expanded={reading}
            onClick={() => setReading((r) => !r)}
            className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-left text-[12.5px] font-medium text-foreground/85 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BookOpen className="size-3.5 text-muted-foreground" />
            <span className="flex-1">{reading ? I.hide : I.read}</span>
            <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", reading && "rotate-180")} />
          </button>
          {reading && (
            <div className="border-t border-border/50 px-3 pt-2 pb-3">
              <p className="mb-2 text-[11.5px] leading-4 text-muted-foreground">{I.cardNote}</p>
              <div className="max-h-[28rem] overflow-y-auto pr-1 scrollbar-thin">
                <Markdown text={specter.card} className="text-[13px]" />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PersonView({ person, photo, order, animate }: { person: Person; photo: string | null; order: number; animate: boolean }) {
  const I = t.chat.collective.inspect;
  const [active, setActive] = useState(0);
  const named = person.name?.trim() || null;
  const name = named ?? shortId(person.id);
  const reachable = person.found && person.specters.length > 0;
  const online = person.specters.some((s) => s.online);
  const current = person.specters[Math.min(active, person.specters.length - 1)];
  return (
    <li className={cn("space-y-3 py-4 first:pt-1", animate && "animate-result-in motion-reduce:animate-none")} style={animate ? { animationDelay: `${order * 90}ms` } : undefined}>
      <div className="flex items-center gap-3">
        <span className="relative shrink-0">
          {photo ? <img src={photo} alt="" className="size-11 rounded-xl object-cover ring-1 ring-inset ring-white/10" /> : <ShardAvatar seed={person.id} initial={name.charAt(0).toLocaleUpperCase()} className="size-11 text-[13px]" />}
          {online && <span aria-hidden="true" className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full bg-success ring-2 ring-background" />}
        </span>
        <div className="min-w-0 flex-1">
          {named ? (
            <>
              <p className="truncate text-[15px] font-semibold text-foreground">{named}</p>
              <p className="truncate font-mono text-[11px] text-muted-foreground" title={person.id}>
                {shortId(person.id)}
              </p>
            </>
          ) : (
            <p className="truncate font-mono text-[13px] text-foreground/85" title={person.id}>
              {person.id}
            </p>
          )}
        </div>
      </div>
      {!reachable ? (
        <div className="flex items-start gap-2.5 rounded-xl bg-muted/30 px-3 py-2.5 ring-1 ring-inset ring-border/50">
          <UserX className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div>
            <p className="text-[12.5px] font-medium text-foreground/85">{I.unreachable}</p>
            <p className="mt-0.5 text-[12px] leading-[1.45] text-muted-foreground">{I.unreachableBody}</p>
          </div>
        </div>
      ) : (
        <>
          {person.specters.length > 1 && (
            <div role="tablist" aria-label={I.specters} className="flex flex-wrap gap-1.5">
              {person.specters.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={i === active}
                  onClick={() => setActive(i)}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium outline-none ring-1 ring-inset transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    i === active ? "bg-brand-violet/12 text-foreground ring-brand-violet/40" : "text-muted-foreground ring-border/60 hover:text-foreground",
                  )}
                >
                  <span className={cn("size-1.5 rounded-full", s.online ? "bg-success" : "bg-muted-foreground/40")} aria-hidden="true" />
                  {specterTitle(s.kind, s.name)}
                  <span className="text-[11px] font-normal text-muted-foreground tabular-nums">{s.price_per_reply_credits <= 0 ? I.free : t.collective.credits(formatCredits(Math.round(s.price_per_reply_credits * 1_000_000)))}</span>
                </button>
              ))}
            </div>
          )}
          {current && <SpecterPanel key={current.id} specter={current} seed={person.id} />}
        </>
      )}
    </li>
  );
}

export function InspectFrame({ block }: { block: ChatToolBlock }) {
  const P = t.chat.collective;
  const I = P.inspect;
  const running = block.status === "running";
  const live = useLive(running);
  const people = useMemo(() => peopleOf(parseJson(block.result)), [block.result]);
  const asked = idsOf(block.input);
  const ids = useMemo(() => (people ?? []).map((p) => p.id), [people]);
  const profiles = useProfiles(ids, ids.length > 0);
  if (!running && !people) return null;
  return (
    <section aria-label={I.title} className="max-w-2xl overflow-hidden rounded-2xl bg-[radial-gradient(120%_80%_at_100%_0%,color-mix(in_oklab,var(--brand-cyan),transparent_90%),transparent_60%)] bg-background/30 ring-1 ring-inset ring-border/60">
      <div className="flex items-center gap-2.5 px-4 pt-3.5 pb-2">
        <span className="relative grid size-7 shrink-0 place-items-center rounded-lg bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
          <ScanSearch className="size-3.5" />
          {running && <span aria-hidden="true" className="absolute inset-0 animate-ping rounded-lg ring-1 ring-brand-violet/40 motion-reduce:animate-none" />}
        </span>
        <p className="text-[13px] font-semibold text-foreground">{I.title}</p>
        <span className="text-[12px] text-muted-foreground tabular-nums">{running ? I.running : I.people((people ?? []).length || asked.length)}</span>
      </div>
      {people && (
        <ul className="divide-y divide-border/40 px-4 pb-1">
          {people.map((p, i) => {
            const known = profiles[p.id];
            return <PersonView key={p.id} person={p} photo={known && known !== "failed" ? (known.photo ?? null) : null} order={i} animate={live} />;
          })}
        </ul>
      )}
    </section>
  );
}
