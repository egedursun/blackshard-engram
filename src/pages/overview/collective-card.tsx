import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Star } from "lucide-react";

import { api, type CollectiveCredits, type CollectiveStatus, type SpecterBook, type Standing } from "@/lib/api";
import { ScoreStars, formatScore } from "@/components/chat/collective/rating";
import { t } from "@/i18n";
import { formatCredits, formatDateTime, formatInteger } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { InlineError } from "@/components/ui/inline-error";
import { Section } from "@/components/ui/section";
import { specterName } from "@/pages/collective/use-specters";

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

  return (
    <Section title={O.title} description={O.description} actions={<SectionLink label={O.link} onClick={onOpen} />}>
      <InlineError message={load.error} onRetry={refresh} className={status ? "mb-3" : undefined} />
      {status && book && (
        <div className="space-y-4">
          <dl className={cn("grid items-stretch gap-3 sm:grid-cols-2", standing ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
            <Stat label={C.sync.label} value={status.started ? C.sync.on : C.sync.off} muted={!status.started} sub={status.started ? (status.lastSyncAt ? C.sync.last(formatDateTime(status.lastSyncAt)) : C.sync.never) : C.sync.offSub} />
            <Stat label={C.credits.label} value={!status.creditKey ? C.credits.noKey : credits ? t.collective.credits(formatCredits(credits.balance.availableMicro)) : "—"} muted={!status.creditKey} sub={!status.creditKey ? C.credits.noKeySub : credits ? C.credits.reserved(formatCredits(credits.balance.reservedMicro)) : "—"} />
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
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {book.specters.map((s) => {
                const prestige = standing?.specters.find((x) => x.id === s.id)?.detail.prestige ?? null;
                const live = s.on && !book.paused;
                return (
                  <li key={s.id} className={cn("flex min-w-0 flex-col gap-1.5 rounded-xl px-3.5 py-2.5 ring-1 ring-inset", live ? "bg-brand-violet/[0.08] ring-brand-violet/30" : "bg-background/30 ring-border/60")}>
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={cn("size-1.5 shrink-0 rounded-full", live ? "bg-success" : s.on ? "bg-warning" : "bg-muted-foreground/50")} aria-hidden="true" />
                      <span className="truncate text-[13px] font-medium text-foreground">{specterName(s)}</span>
                      <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{s.on ? (book.paused ? C.specters.paused : t.collective.specters.on) : t.collective.specters.off}</span>
                    </span>
                    {standing && (
                      <span className="flex min-w-0 items-center gap-1.5 text-[12px] tabular-nums" title={prestige ? t.chat.collective.prestigeHint(formatInteger(prestige.raters)) : undefined}>
                        {prestige ? (
                          <>
                            <Star className="size-3.5 fill-warning text-warning" aria-hidden="true" />
                            <span className="font-semibold text-foreground">{formatScore(prestige.score)}</span>
                            <span className="truncate text-muted-foreground">· {t.collective.standing.people(formatInteger(prestige.raters))}</span>
                          </>
                        ) : (
                          <>
                            <Star className="size-3.5 text-muted-foreground/50" aria-hidden="true" />
                            <span className="text-brand-cyan">{t.chat.collective.isNew}</span>
                          </>
                        )}
                      </span>
                    )}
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
