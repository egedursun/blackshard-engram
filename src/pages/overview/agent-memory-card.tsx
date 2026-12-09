import { useCallback, useEffect, useState } from "react";
import { ArrowRight, BookHeart, UserRound } from "lucide-react";

import { t } from "@/i18n";
import { api, type AgentMemoryStats } from "@/lib/api";
import { formatInteger, formatRelative } from "@/lib/format";
import { useTools } from "@/lib/use-tools";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { useAction } from "@/lib/use-action";
import { InlineError } from "@/components/ui/inline-error";

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-background/40 px-2.5 py-2 ring-1 ring-inset ring-border/60">
      <dt className="text-[11.5px] text-muted-foreground">{label}</dt>
      <dd className="text-[17px] leading-6 font-semibold tabular-nums text-foreground">{formatInteger(value)}</dd>
    </div>
  );
}

export function AgentMemoryCard({ onOpen }: { onOpen: () => void }) {
  const L = t.overview.agentMemory;
  const kinds = t.chat.toolCard.kinds as Record<string, string>;
  const tools = useTools();
  const [stats, setStats] = useState<AgentMemoryStats | null>(null);

  const load = useAction();
  const { run } = load;
  const refresh = useCallback(() => {
    void run(() => api.agentMemoryStats().then(setStats));
  }, [run]);

  useEffect(() => {
    refresh();
    const unlisten = api.onAgentMemoryChanged(refresh);
    return () => {
      void unlisten.then((fn) => fn()).catch(() => undefined);
    };
  }, [refresh]);

  const enabled = tools.servers?.find((s) => s.id === "memory")?.enabled ?? true;
  const total = stats ? stats.summaries + stats.notes + stats.documents + stats.images + stats.artifacts : 0;
  const latest = stats?.latest ?? null;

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
        <div className="space-y-4">
          <dl className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            <Stat label={L.summaries} value={stats.summaries} />
            <Stat label={L.notes} value={stats.notes} />
            <Stat label={L.documents} value={stats.documents} />
            <Stat label={L.images} value={stats.images} />
            <Stat label={L.artifacts} value={stats.artifacts} />
          </dl>
          {latest ? (
            <div className="rounded-xl bg-background/40 px-3.5 py-3 ring-1 ring-inset ring-border/60">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted-foreground">
                <BookHeart className="size-3.5 text-success" aria-hidden="true" />
                <span className="font-medium text-foreground/85">{L.latest}</span>
                <span className="rounded bg-success/12 px-1.5 py-px font-medium text-success">{kinds[latest.kind] ?? latest.kind}</span>
                <span className="tabular-nums">{formatRelative(latest.updatedAt)}</span>
                {latest.speaker && (
                  <span className="flex min-w-0 items-center gap-1">
                    <UserRound className="size-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{L.with(latest.speaker)}</span>
                  </span>
                )}
              </div>
              <p className="mt-1.5 line-clamp-3 text-[13px] leading-5 text-foreground/80 [overflow-wrap:anywhere]">{latest.content}</p>
            </div>
          ) : total === 0 ? (
            <Text variant="caption">{L.empty}</Text>
          ) : null}
          {(stats.people > 0 || !enabled) && (
            <Text variant="caption" className={enabled ? undefined : "text-warning"}>
              {enabled ? L.people(stats.people) : L.off}
            </Text>
          )}
        </div>
      )}
    </Section>
  );
}
