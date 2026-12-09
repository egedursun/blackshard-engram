import { useCallback, useEffect, useState } from "react";
import { AlarmClock, ArrowRight } from "lucide-react";

import { t } from "@/i18n";
import { api, type AutomationStats } from "@/lib/api";
import { formatDateTime, formatInteger } from "@/lib/format";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { useAction } from "@/lib/use-action";
import { InlineError } from "@/components/ui/inline-error";

function Stat({ label, value, sub, muted }: { label: string; value: string; sub?: string; muted?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg bg-background/40 px-3 py-2.5 ring-1 ring-inset ring-border/60">
      <dt className="truncate text-[11.5px] text-muted-foreground">{label}</dt>
      <dd className={muted ? "text-[17px] leading-6 font-semibold text-muted-foreground" : "text-[17px] leading-6 font-semibold tabular-nums text-foreground"}>{value}</dd>
      {sub && <dd className="truncate text-[11px] text-muted-foreground tabular-nums">{sub}</dd>}
    </div>
  );
}

export function AutomationCard({ onOpen }: { onOpen: () => void }) {
  const L = t.overview.automation;
  const [stats, setStats] = useState<AutomationStats | null>(null);

  const load = useAction();
  const { run } = load;
  const refresh = useCallback(() => {
    void run(() => api.automationStats().then(setStats));
  }, [run]);

  useEffect(() => {
    refresh();
    let cancelled = false;
    const offs: (() => void)[] = [];
    for (const subscribe of [() => api.onTasksChanged(refresh), () => api.onTriggersChanged(refresh), () => api.onProactiveChanged(refresh)]) {
      subscribe()
        .then((fn) => (cancelled ? fn() : offs.push(fn)))
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
      offs.forEach((fn) => fn());
    };
  }, [refresh]);

  return (
    <Section
      title={L.title}
      description={L.description}
      actions={
        <button type="button" onClick={onOpen} className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] text-muted-foreground outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {t.common.open} <ArrowRight className="size-3.5" />
        </button>
      }
    >
      <InlineError message={load.error} onRetry={refresh} className={stats ? "mb-3" : undefined} />
      {stats && (
        <div className="space-y-3">
          <dl className="grid grid-cols-3 gap-2">
            <Stat label={L.openTasks} value={formatInteger(stats.openTasks)} />
            <Stat label={L.activeTriggers} value={formatInteger(stats.activeTriggers)} />
            <Stat label={L.proactive} value={stats.proactive ? L.on : L.off} muted={!stats.proactive} sub={stats.reached > 0 ? L.reached(formatInteger(stats.reached)) : undefined} />
          </dl>
          {stats.openTasks === 0 && stats.activeTriggers === 0 && !stats.proactive ? (
            <Text variant="caption">{L.empty}</Text>
          ) : (
            <p className="flex items-center gap-1.5 text-[12.5px] text-foreground/80 tabular-nums">
              <AlarmClock className="size-3.5 text-brand-pink" /> {stats.nextRunAt ? L.nextRun(formatDateTime(stats.nextRunAt)) : L.noRun}
            </p>
          )}
        </div>
      )}
    </Section>
  );
}
