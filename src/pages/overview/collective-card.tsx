import { useCallback, useEffect, useState, type ReactNode } from "react";

import { api, type CollectiveCredits, type CollectiveStatus, type SpecterBook, type Standing } from "@/lib/api";
import { ScoreStars, formatScore } from "@/components/chat/collective/rating";
import { t } from "@/i18n";
import { formatCredits, formatDateTime, formatInteger } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { InlineError } from "@/components/ui/inline-error";
import { Section } from "@/components/ui/section";
import { specterName } from "@/pages/collective/use-specters";
import { SpecterArt } from "@/pages/collective/specter-art";

import { SectionLink } from "./section-link";

function Stat({ label, value, sub, muted, hint }: { label: string; value: ReactNode; sub?: string; muted?: boolean; hint?: string }) {
  return (
    <div title={hint} className="flex min-w-0 flex-col justify-between gap-1 rounded-xl bg-background/40 px-4 py-3 ring-1 ring-inset ring-border/60">
      <dt className="truncate text-[11.5px] text-muted-foreground">{label}</dt>
      <dd className={cn("truncate text-[18px] leading-6 font-semibold tabular-nums", muted ? "text-muted-foreground" : "text-foreground")}>{value}</dd>
      <dd className="truncate text-[11.5px] leading-4 text-muted-foreground tabular-nums">{sub ?? "\u00a0"}</dd>
    </div>
  );
}

export function CollectiveCard({ onOpen }: { onOpen: () => void }) {
  const O = t.overview.collective;
  const C = t.collective.tiles;
  const [status, setStatus] = useState<CollectiveStatus | null>(null);
  const [credits, setCredits] = useState<CollectiveCredits | null>(null);
  const [book, setBook] = useState<SpecterBook | null>(null);
  const [standing, setStanding] = useState<Standing | null>(null);
  const load = useAction();
  const { run } = load;

  const refresh = useCallback(() => {
    void run(async () => {
      const [next, specters] = await Promise.all([api.collectiveStatus(), api.spectersGet()]);
      setStatus(next);
      setBook(specters);
      setCredits(next.creditKey ? await api.collectiveCredits(0).catch(() => null) : null);
      setStanding(next.started ? await api.collectiveStanding().catch(() => null) : null);
    });
  }, [run]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  if (status && !status.configured) return null;

  const on = book?.specters.filter((s) => s.on) ?? [];
  const balance = credits?.balance ?? null;
  const tiles = 3 + (balance ? 1 : 0) + (standing ? 1 : 0);

  return (
    <Section title={O.title} description={O.description} actions={<SectionLink label={O.link} onClick={onOpen} />}>
      <InlineError message={load.error} onRetry={refresh} className={status ? "mb-3" : undefined} />
      {status && book && (
        <div className="space-y-4">
          <dl className={cn("grid items-stretch gap-3 sm:grid-cols-2", tiles === 5 ? "lg:grid-cols-3 xl:grid-cols-5" : tiles === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
            <Stat label={C.sync.label} value={status.started ? C.sync.on : C.sync.off} muted={!status.started} sub={status.started ? (status.lastSyncAt ? C.sync.last(formatDateTime(status.lastSyncAt)) : C.sync.never) : C.sync.offSub} />
            <Stat label={C.credits.label} value={!status.creditKey ? C.credits.noKey : credits ? t.collective.credits(formatCredits(credits.balance.availableMicro)) : "—"} muted={!status.creditKey} sub={!status.creditKey ? C.credits.noKeySub : credits ? C.credits.reserved(formatCredits(credits.balance.reservedMicro)) : "—"} />
            {balance && (
              <Stat
                label={O.earnings}
                value={t.collective.credits(formatCredits(balance.withdrawableMicro))}
                muted={balance.withdrawableMicro <= 0 && balance.blockedMicro <= 0}
                hint={t.collective.earnings.description}
                sub={balance.blockedMicro > 0 ? O.earningsSub(formatCredits(balance.blockedMicro)) : balance.withdrawableMicro > 0 ? t.collective.earnings.withdrawable : O.earningsNone}
              />
            )}
            <Stat label={C.specters.label} value={book.paused ? C.specters.paused : on.length > 0 ? C.specters.on(on.length) : C.specters.off} muted={book.paused || on.length === 0} sub={book.paused ? C.specters.pausedSub : C.specters.sub} />
            {standing && (
              <Stat
                label={O.standing}
                value={
                  standing.own.prestige ? (
                    <span className="flex items-center gap-2">
                      {formatScore(standing.own.prestige.score)}
                      <ScoreStars score={standing.own.prestige.score} size="size-3.5" />
                    </span>
                  ) : (
                    t.chat.collective.standingNew
                  )
                }
                muted={!standing.own.prestige}
                hint={standing.own.prestige ? t.chat.collective.standingHint(formatScore(standing.own.prestige.score), formatInteger(standing.own.prestige.raters)) : t.chat.collective.standingNewHint}
                sub={standing.own.prestige ? O.standingSub(formatInteger(standing.own.prestige.raters)) : O.standingNewSub}
              />
            )}
          </dl>
          <div className="space-y-2.5 border-t border-border/50 pt-4">
            <p className="text-[11.5px] text-muted-foreground">{O.specters}</p>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {book.specters.map((s) => {
                const prestige = standing?.specters.find((x) => x.id === s.id)?.detail.prestige ?? null;
                const live = s.on && !book.paused;
                const state = s.on ? (book.paused ? C.specters.paused : t.collective.specters.on) : t.collective.specters.off;
                return (
                  <li key={s.id} className={cn("group relative flex min-w-0 overflow-hidden rounded-2xl transition-[box-shadow] duration-300", live ? "bg-brand-violet/[0.06] shadow-[0_18px_40px_-28px] shadow-brand-violet/70" : "bg-card/40")}>
                    <span aria-hidden="true" className={cn("pointer-events-none absolute inset-0 z-10 rounded-2xl ring-1 ring-inset", live ? "ring-brand-violet/40" : "ring-border/70")} />
                    <SpecterArt kind={s.kind} seed={s.id} className={cn("w-[76px] shrink-0 self-stretch border-r border-border/50", !live && "opacity-75 saturate-[0.8]")} />
                    <div className="flex min-w-0 flex-1 flex-col justify-center gap-2 px-3.5 py-3">
                      <div className="flex min-w-0 items-center justify-between gap-2">
                        <span className="truncate text-[14px] font-semibold tracking-tight text-foreground">{specterName(s)}</span>
                        <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-px text-[10.5px] font-medium ring-1 ring-inset", live ? "bg-success/10 text-success ring-success/25" : s.on ? "bg-warning/10 text-warning ring-warning/25" : "bg-background/40 text-muted-foreground ring-border/70")}>
                          <span className={cn("size-1.5 rounded-full", live ? "bg-success" : s.on ? "bg-warning" : "bg-muted-foreground/60")} aria-hidden="true" />
                          {state}
                        </span>
                      </div>
                      {standing &&
                        (prestige ? (
                          <div className="flex min-w-0 items-center gap-2 tabular-nums" title={t.chat.collective.prestigeHint(formatInteger(prestige.raters))}>
                            <span className="text-[17px] leading-none font-semibold text-foreground">{formatScore(prestige.score)}</span>
                            <span className="flex min-w-0 flex-col gap-0.5">
                              <ScoreStars score={prestige.score} size="size-3" />
                              <span className="truncate text-[10.5px] leading-none text-muted-foreground">{t.collective.standing.people(formatInteger(prestige.raters))}</span>
                            </span>
                          </div>
                        ) : (
                          <div className="flex min-w-0 items-center gap-2" title={t.collective.standing.noneBody}>
                            <ScoreStars score={0} size="size-3" />
                            <span className="truncate text-[11px] font-medium text-brand-cyan">{t.chat.collective.isNew}</span>
                          </div>
                        ))}
                    </div>
                  </li>
                );
              })}
            </ul>
            {book.paused && <p className="text-[12px] text-warning">{O.pausedNote}</p>}
          </div>
        </div>
      )}
    </Section>
  );
}
