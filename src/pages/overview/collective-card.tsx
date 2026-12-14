import { useCallback, useEffect, useState } from "react";

import { api, type CollectiveCredits, type CollectiveStatus, type SpecterBook } from "@/lib/api";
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
    <div className="min-w-0 rounded-lg bg-background/40 px-3 py-2.5 ring-1 ring-inset ring-border/60">
      <dt className="truncate text-[11.5px] text-muted-foreground">{label}</dt>
      <dd className={cn("truncate text-[17px] leading-6 font-semibold tabular-nums", muted ? "text-muted-foreground" : "text-foreground")}>{value}</dd>
      {sub && <dd className="truncate text-[11px] text-muted-foreground tabular-nums">{sub}</dd>}
    </div>
  );
}

export function CollectiveCard({ onOpen }: { onOpen: () => void }) {
  const O = t.overview.collective;
  const C = t.collective.tiles;
  const [status, setStatus] = useState<CollectiveStatus | null>(null);
  const [credits, setCredits] = useState<CollectiveCredits | null>(null);
  const [book, setBook] = useState<SpecterBook | null>(null);
  const load = useAction();
  const { run } = load;

  const refresh = useCallback(() => {
    void run(async () => {
      const [next, specters] = await Promise.all([api.collectiveStatus(), api.spectersGet()]);
      setStatus(next);
      setBook(specters);
      setCredits(next.creditKey ? await api.collectiveCredits(0).catch(() => null) : null);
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
          <dl className="grid gap-2 sm:grid-cols-3">
            <Stat label={C.sync.label} value={status.started ? C.sync.on : C.sync.off} muted={!status.started} sub={status.started ? (status.lastSyncAt ? C.sync.last(formatDateTime(status.lastSyncAt)) : C.sync.never) : C.sync.offSub} />
            <Stat label={C.credits.label} value={!status.creditKey ? C.credits.noKey : credits ? t.collective.credits(formatCredits(credits.balance.availableMicro)) : "—"} muted={!status.creditKey} sub={!status.creditKey ? C.credits.noKeySub : undefined} />
            <Stat label={C.specters.label} value={book.paused ? C.specters.paused : on.length > 0 ? C.specters.on(on.length) : C.specters.off} muted={book.paused || on.length === 0} sub={book.paused ? C.specters.pausedSub : C.specters.sub} />
          </dl>
          <div className="space-y-2">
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
                </li>
              ))}
            </ul>
            {book.paused && <p className="text-[12px] text-warning">{O.pausedNote}</p>}
          </div>
        </div>
      )}
    </Section>
  );
}
