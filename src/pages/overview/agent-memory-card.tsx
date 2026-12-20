import { useCallback, useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";

import { t } from "@/i18n";
import { api, type PostCounts, type PostItem } from "@/lib/api";
import { formatDateTime, formatInteger } from "@/lib/format";
import { useTools } from "@/lib/use-tools";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { useAction } from "@/lib/use-action";
import { InlineError } from "@/components/ui/inline-error";
import { headline, rowLead, rowText, rowWho } from "@/components/post/post-meta";
import { PersonAvatar } from "@/components/people/person-avatar";

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-background/40 px-2.5 py-2 ring-1 ring-inset ring-border/60 max-sm:flex max-sm:items-center max-sm:justify-between max-sm:rounded-none max-sm:bg-transparent max-sm:px-3.5 max-sm:py-2.5 max-sm:ring-0">
      <dt className="truncate text-[11.5px] text-muted-foreground">{label}</dt>
      <dd className="text-[17px] leading-6 font-semibold tabular-nums text-foreground">{formatInteger(value)}</dd>
    </div>
  );
}

export function AgentMemoryCard({ onOpen }: { onOpen: () => void }) {
  const L = t.post.overview;
  const K = t.post.kinds;
  const tools = useTools();
  const [counts, setCounts] = useState<PostCounts | null>(null);
  const [latest, setLatest] = useState<PostItem[]>([]);

  const load = useAction();
  const { run } = load;
  const refresh = useCallback(() => {
    void run(() => Promise.all([api.postCounts().then(setCounts), api.postPage(null, "", 0, 3, { sort: "recent" }).then((p) => setLatest(p.items))]));
  }, [run]);

  useEffect(() => {
    refresh();
    const unlisten = api.onPostChanged(refresh);
    return () => {
      void unlisten.then((fn) => fn()).catch(() => undefined);
    };
  }, [refresh]);

  const enabled = tools.servers?.find((s) => s.id === "memory")?.enabled ?? true;
  const total = counts ? counts.memories + counts.writings + counts.experiences + counts.people + counts.anecdotes : 0;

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
      <InlineError message={load.error} onRetry={refresh} className={counts ? "mb-3" : undefined} />
      {counts && (
        <div className="space-y-4">
          <dl className="grid gap-2 max-sm:gap-0 max-sm:divide-y max-sm:divide-border/50 max-sm:rounded-xl max-sm:bg-background/40 max-sm:ring-1 max-sm:ring-inset max-sm:ring-border/60 sm:grid-cols-5">
            <Stat label={K.memory.title} value={counts.memories} />
            <Stat label={K.experience.title} value={counts.experiences} />
            <Stat label={K.writing.title} value={counts.writings} />
            <Stat label={K.person.title} value={counts.people} />
            <Stat label={K.anecdote.title} value={counts.anecdotes} />
          </dl>
          {latest.length > 0 ? (
            <div className="space-y-2">
              <Text variant="overline">{L.latest}</Text>
              <ul className="divide-y divide-border/50 rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
                {latest.map((item) => (
                  <li key={item.key} className="flex items-start gap-3 px-3.5 py-2.5">
                    <PersonAvatar id={item.caller ?? item.speaker ?? item.personId ?? item.id} name={rowWho(item)} className="mt-0.5 size-7 text-[11px]" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2 text-[12px] text-muted-foreground">
                        <span className="min-w-0 truncate text-[13px] font-medium text-foreground/90">{rowWho(item)}</span>
                        <span className="shrink-0">{K[item.kind].one}</span>
                        <span className="ml-auto shrink-0">{item.ownerEditedAt ? L.changed(formatDateTime(item.updatedAt)) : formatDateTime(item.updatedAt)}</span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[13px] leading-5 text-foreground/80 [overflow-wrap:anywhere]">
                        {rowLead(item) && <span className="font-medium">{rowLead(item)} · </span>}
                        {rowText(item) ?? headline(item)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : total === 0 ? (
            <Text variant="caption">{L.empty}</Text>
          ) : null}
          {!enabled && (
            <Text variant="caption" className="text-warning">
              {t.overview.agentMemory.off}
            </Text>
          )}
        </div>
      )}
    </Section>
  );
}
