import { useCallback, useEffect, useState } from "react";

import { api, type CollectiveCredits, type CollectiveStatus, type SpecterBook, type Standing } from "@/lib/api";
import { PrestigeBadge } from "@/components/chat/collective/shared";
import { t } from "@/i18n";
import { formatCredits, formatDateTime } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { InlineError } from "@/components/ui/inline-error";
import { Section } from "@/components/ui/section";
import { specterName } from "@/pages/collective/use-specters";

import { SectionLink } from "./section-link";

function Stat({ label, value, sub, muted }: { label: string; value: string; sub?: string; muted?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col justify-between gap-1 rounded-xl bg-background/40 px-4 py-3 ring-1 ring-inset ring-border/60">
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
          <dl className="grid items-stretch gap-3 sm:grid-cols-3">
            <Stat label={C.sync.label} value={status.started ? C.sync.on : C.sync.off} muted={!status.started} sub={status.started ? (status.lastSyncAt ? C.sync.last(formatDateTime(status.lastSyncAt)) : C.sync.never) : C.sync.offSub} />
            <Stat label={C.credits.label} value={!status.creditKey ? C.credits.noKey : credits ? t.collective.credits(formatCredits(credits.balance.availableMicro)) : "—"} muted={!status.creditKey} sub={!status.creditKey ? C.credits.noKeySub : credits ? C.credits.reserved(formatCredits(credits.balance.reservedMicro)) : "—"} />
            <Stat label={C.specters.label} value={book.paused ? C.specters.paused : on.length > 0 ? C.specters.on(on.length) : C.specters.off} muted={book.paused || on.length === 0} sub={book.paused ? C.specters.pausedSub : C.specters.sub} />
          </dl>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border/50 pt-4">
            <p className="text-[11.5px] text-muted-foreground">{O.specters}</p>
            <ul className="flex flex-wrap gap-1.5">
              {book.specters.map((s) => (
                <li
                  key={s.id}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-[12px] ring-1 ring-inset",
                    s.on && !book.paused ? "bg-brand-violet/12 text-brand-lavender ring-brand-violet/30" : s.on ? "bg-warning/10 text-warning ring-warning/30" : "text-muted-foreground ring-border/70",
                  )}
                >
                  {specterName(s)} · {s.on ? (book.paused ? C.specters.paused : t.collective.specters.on) : t.collective.specters.off}
                  {standing && (
                    <>
                      {" · "}
                      <PrestigeBadge prestige={standing.specters.find((x) => x.id === s.id)?.detail.prestige ?? "new"} className="align-middle" />
                    </>
                  )}
                </li>
              ))}
            </ul>
            {book.paused && <p className="basis-full text-[12px] text-warning">{O.pausedNote}</p>}
            {standing && (
              <p className="flex basis-full items-center gap-2 text-[12px] text-muted-foreground">
                {O.standing}
                <PrestigeBadge prestige={standing.own.prestige ?? "new"} />
              </p>
            )}
          </div>
        </div>
      )}
    </Section>
  );
}
