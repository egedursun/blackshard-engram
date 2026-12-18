import { Loader2, Plus, Settings2, UserX, Lock } from "lucide-react";

import type { Specter, SpecterBook, StandingDetail } from "@/lib/api";
import { PrestigeBadgeButton } from "@/components/chat/collective/rating";
import { t } from "@/i18n";
import { describeSpecter } from "@/components/chat/collective/shared";
import { formatCredits } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Toggle } from "@/components/chat/toggle";
import { SpecterArt } from "./specter-art";
import { specterName } from "./use-specters";

export function specterState(specter: Specter, book: SpecterBook, writing = false): "on" | "off" | "paused" | "noCard" | "writing" | "unreachable" {
  if (specter.on) return book.paused ? "paused" : !specter.everyone && specter.people.length === 0 ? "unreachable" : "on";
  if (writing && !specter.card) return "writing";
  return specter.card ? "off" : "noCard";
}

const DOT = { on: "bg-success shadow-[0_0_10px] shadow-success/70", paused: "bg-warning", unreachable: "bg-warning shadow-[0_0_10px] shadow-warning/60", off: "bg-muted-foreground/50", noCard: "bg-muted-foreground/30", writing: "bg-brand-cyan animate-pulse motion-reduce:animate-none" };

function Fact({ label, value, warn = false }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className={cn("truncate text-[13px] font-medium tabular-nums", warn ? "text-warning" : "text-foreground")}>{value}</dd>
    </div>
  );
}

export function SpecterCard({ specter, book, busy, turning, writing = false, size = "lg", standing, lock = null, onStanding, onToggle, onOpen }: { specter: Specter; book: SpecterBook; busy: boolean; turning: boolean; writing?: boolean; size?: "lg" | "sm"; standing?: StandingDetail | null; lock?: { reason: string } | null; onStanding?: () => void; onToggle: (on: boolean) => void; onOpen: () => void }) {
  const L = t.collective.specters;
  const name = specterName(specter);
  const state = specterState(specter, book, writing);
  const lit = state === "on" || state === "unreachable";
  const total = book.specters.find((s) => s.kind === "legacy")?.fields.length ?? specter.fields.length;

  return (
    <article
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-2xl transition-[box-shadow,background-color] duration-300",
        lit ? "bg-brand-violet/[0.06] shadow-[0_24px_60px_-30px] shadow-brand-violet/60" : "bg-card/40",
      )}
    >
      <span aria-hidden="true" className={cn("pointer-events-none absolute inset-0 z-10 rounded-2xl ring-1 ring-inset transition-colors", lit ? "ring-brand-violet/45" : "ring-border/70 group-hover:ring-border")} />
      <button type="button" onClick={onOpen} aria-label={L.open(name)} className="relative block w-full cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <SpecterArt kind={specter.kind} seed={specter.id} className={cn("block w-full transition-[filter,opacity] duration-300", size === "lg" ? "aspect-[16/8]" : "aspect-[16/7]", lit ? "" : "opacity-80 saturate-[0.85] group-hover:opacity-100 group-hover:saturate-100")} />
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#06070f] to-transparent" />
        <span className="absolute bottom-3 left-4 right-4 flex items-end justify-between gap-3">
          <span className="min-w-0">
            <span className={cn("block truncate font-semibold tracking-tight text-white", size === "lg" ? "text-[20px]" : "text-[16px]")}>{name}</span>
            <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-white/75">
              <span className={cn("size-1.5 shrink-0 rounded-full", DOT[state])} aria-hidden="true" />
              <span className="truncate">{L.state[state]}</span>
            </span>
          </span>
        </span>
      </button>
      {onStanding && <PrestigeBadgeButton detail={standing} onOpen={onStanding} className="absolute top-3 right-3 z-20" />}

      <div className="flex flex-1 flex-col gap-3.5 px-4 pt-3.5 pb-4">
        {size === "lg" && <p className="line-clamp-2 min-h-[2.5rem] text-[12.5px] leading-5 text-muted-foreground" title={describeSpecter(specter.kind, specter.description) ?? undefined}>{describeSpecter(specter.kind, specter.description) ?? L.kinds[specter.kind].who}</p>}
        <dl className="grid grid-cols-4 gap-3 border-t border-border/50 pt-3">
          <Fact label={L.facts.fields} value={specter.kind === "legacy" ? L.facts.all : `${specter.fields.length}/${total}`} />
          <Fact label={L.facts.mode} value={specter.mode ? L.mode[specter.mode] : L.facts.unfiltered} />
          <Fact label={L.facts.price} value={specter.priceMicro === 0 ? L.price.free : t.collective.credits(formatCredits(specter.priceMicro))} />
          <Fact label={L.facts.access} value={specter.everyone ? L.facts.everyone : L.facts.people(specter.people.length)} warn={state === "unreachable"} />
        </dl>
        {state === "unreachable" && (
          <div role="status" className="flex items-start gap-2.5 rounded-xl bg-warning/[0.07] px-3 py-2.5 ring-1 ring-inset ring-warning/25">
            <UserX className="mt-0.5 size-4 shrink-0 text-warning" />
            <div className="min-w-0 flex-1">
              <p className="text-[12px] leading-[1.45] text-foreground/85">{L.nobody.body}</p>
              <button type="button" onClick={onOpen} className="mt-1 cursor-pointer rounded text-[12px] font-medium text-warning underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                {L.nobody.action}
              </button>
            </div>
          </div>
        )}
        {lock && (
          <div role="status" className="flex items-start gap-2.5 rounded-xl bg-destructive/[0.07] px-3 py-2.5 ring-1 ring-inset ring-destructive/25">
            <Lock className="mt-0.5 size-4 shrink-0 text-destructive" />
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-[12px] font-medium text-foreground/90">{L.adminLock.label}</p>
              <p className="text-[12px] leading-[1.45] text-foreground/80">{L.adminLock.body}</p>
              <p className="text-[12px] leading-[1.45] text-destructive">{L.adminLock.reason(lock.reason)}</p>
            </div>
          </div>
        )}
        <div className="mt-auto flex items-center justify-between gap-3">
          <button type="button" onClick={onOpen} className="flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 -ml-1.5 text-[12.5px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <Settings2 className="size-3.5" /> {L.settings}
          </button>
          {turning ? <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label={t.common.loading} /> : <Toggle hideLabel checked={specter.on && !lock} disabled={busy || !!lock} onChange={onToggle} label={lock ? L.adminLock.label : specter.on ? L.turnOff(name) : L.turnOn(name)} />}
        </div>
      </div>
    </article>
  );
}

export function NewCustomCard({ disabled, reason, onCreate }: { disabled: boolean; reason?: string; onCreate: () => void }) {
  const N = t.collective.specters.newCustom;
  return (
    <button
      type="button"
      onClick={onCreate}
      disabled={disabled}
      title={reason}
      className="group relative flex min-h-[14rem] cursor-pointer flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl border border-dashed border-brand-violet/35 bg-brand-violet/[0.03] px-6 py-8 text-center outline-none transition-colors hover:border-brand-violet/60 hover:bg-brand-violet/[0.07] focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span className="grid size-12 place-items-center rounded-2xl bg-gradient-to-br from-brand-violet/30 via-brand-violet/10 to-brand-cyan/20 text-brand-lavender ring-1 ring-inset ring-brand-violet/40 transition-transform group-hover:scale-105">
        <Plus className="size-5" />
      </span>
      <span>
        <span className="block text-[14px] font-semibold text-foreground">{N.title}</span>
        <span className="mt-1 block text-[12.5px] leading-5 text-muted-foreground">{reason ?? N.body}</span>
      </span>
    </button>
  );
}
