import { useCallback, useEffect, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";

import { t } from "@/i18n";
import { api, type ArchiveItem, type ArchivePage } from "@/lib/api";
import { formatInteger, formatRelative } from "@/lib/format";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { itemIcon, kindName, personName } from "@/pages/archive/archive-card";
import { useAction } from "@/lib/use-action";
import { InlineError } from "@/components/ui/inline-error";

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-background/40 px-2.5 py-2 ring-1 ring-inset ring-border/60">
      <dt className="truncate text-[11.5px] text-muted-foreground">{label}</dt>
      <dd className="text-[17px] leading-6 font-semibold tabular-nums text-foreground">{formatInteger(value)}</dd>
    </div>
  );
}

const QUERY = { category: "all", query: "", sort: "newest", speaker: null, unnamed: false, source: null, offset: 0, limit: 3 } as const;

export function ArchiveCard({ onOpen, onOpenItem }: { onOpen: () => void; onOpenItem: (id: string) => void }) {
  const L = t.overview.archive;
  const C = t.archive.categories;
  const [sent, setSent] = useState<ArchivePage | null>(null);
  const [made, setMade] = useState<ArchivePage | null>(null);

  const load = useAction();
  const { run } = load;
  const refresh = useCallback(() => {
    void run(() => Promise.all([api.archiveList({ ...QUERY, side: "sent" }).then(setSent), api.archiveList({ ...QUERY, side: "made" }).then(setMade)]));
  }, [run]);

  useEffect(() => {
    refresh();
    let cancelled = false;
    let timer: number | undefined;
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, 400);
    };
    const offs: (() => void)[] = [];
    for (const subscribe of [() => api.onAgentMemoryChanged(later), () => api.onArtifactChanged(later)]) {
      subscribe()
        .then((fn) => (cancelled ? fn() : offs.push(fn)))
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      offs.forEach((fn) => fn());
    };
  }, [refresh]);

  const counts = sent?.counts;
  const latest: ArchiveItem[] = [...(sent?.items ?? []), ...(made?.items ?? [])].sort((a, b) => b.createdAt - a.createdAt).slice(0, 3);
  const empty = counts ? counts.sent.all + counts.made.all === 0 : false;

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
          <dl className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            <Stat label={t.archive.sides.sent} value={counts.sent.all} />
            <Stat label={C.documents} value={counts.sent.documents ?? 0} />
            <Stat label={C.images} value={counts.sent.images ?? 0} />
            <Stat label={L.recordings} value={(counts.sent.audio ?? 0) + (counts.sent.videos ?? 0)} />
            <Stat label={L.otherFiles} value={(counts.sent.packages ?? 0) + (counts.sent.other ?? 0)} />
            <Stat label={t.archive.sides.made} value={counts.made.all} />
          </dl>
          {empty ? (
            <Text variant="caption">{L.empty}</Text>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[12px] font-medium text-muted-foreground">{L.latest}</span>
                {sent && sent.listening > 0 && (
                  <span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                    <Loader2 className="size-3 animate-spin text-brand-cyan motion-reduce:animate-none" aria-hidden="true" />
                    {t.archive.listening(sent.listening)}
                  </span>
                )}
              </div>
              <ul className="grid gap-2 md:grid-cols-3">
                {latest.map((item) => {
                  const Icon = itemIcon(item);
                  return (
                    <li key={`${item.side}:${item.id}`}>
                      <button type="button" onClick={() => onOpenItem(item.id)} className="flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-lg bg-background/40 px-3 py-2.5 text-left ring-1 ring-inset ring-border/60 outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring">
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-violet/25 to-brand-cyan/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
                          <Icon className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-foreground" title={item.title}>
                            {item.title}
                          </span>
                          <span className="block truncate text-[11.5px] text-muted-foreground">{[kindName(item), personName(item), formatRelative(item.createdAt)].join(" · ")}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}
