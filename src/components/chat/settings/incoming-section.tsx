import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type TalkActivity, type TalkLimits, type TalkPerson } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import { initialOf } from "@/lib/people";
import { ErrorNote } from "@/components/chat/shared";
import { ShardAvatar } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ActivityGroup, MeterTile } from "./activity";
import { LIST_PAGE, ListFooter } from "./list-footer";
import { usePaged } from "@/lib/use-paged";
import { Field, Stepper } from "./fields";
import { Delayed, PanelSkeleton } from "@/components/ui/skeleton";

function compact(n: number): string {
  if (n >= 1_000_000) return `${formatInteger(Math.round(n / 100_000) / 10)}M`;
  if (n >= 1_000) return `${formatInteger(Math.round(n / 100) / 10)}K`;
  return formatInteger(n);
}

export function useTalkActivity() {
  const [activity, setActivity] = useState<TalkActivity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.collectiveActivity().then(
      (a) => {
        setActivity(a);
        setError(null);
      },
      (err) => setError(toBackendError(err).message),
    );
  }, []);
  useEffect(() => {
    load();
    const off = api.onCollectiveThreads(load);
    const timer = window.setInterval(load, 30_000);
    return () => {
      window.clearInterval(timer);
      void off.then((f) => f());
    };
  }, [load]);
  return { activity, error, setActivity, reload: load };
}

export function IncomingActivity({ activity }: { activity: TalkActivity | null }) {
  const I = t.chat.settings.server.incoming;
  if (!activity) return null;
  return (
    <ActivityGroup title={I.title}>
      <MeterTile label={I.workingLabel} used={activity.working} limit={activity.concurrent} shown={[formatInteger(activity.working), formatInteger(activity.concurrent)]} />
      <MeterTile label={I.queuedLabel} used={activity.queued} limit={activity.limits.total} shown={[activity.queued === null ? "—" : formatInteger(activity.queued), formatInteger(activity.limits.total)]} />
      <MeterTile label={I.tokensLabel} used={activity.tokens} limit={activity.limits.totalTokens} shown={[compact(activity.tokens), compact(activity.limits.totalTokens)]} />
    </ActivityGroup>
  );
}

export function IncomingSection({ activity, onLimits }: { activity: TalkActivity | null; onLimits: (limits: TalkLimits) => void }) {
  const I = t.chat.settings.server.incoming;
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<TalkPerson[] | null>(null);
  const [lifting, setLifting] = useState<string | null>(null);
  const blockedPages = usePaged(blocked ?? [], LIST_PAGE);
  const loadBlocked = useCallback(() => {
    api.collectivePeople().then(
      (people) => setBlocked(people.filter((p) => p.blocked)),
      (err) => setError(toBackendError(err).message),
    );
  }, []);
  useEffect(() => {
    loadBlocked();
    const off = api.onCollectiveThreads(loadBlocked);
    return () => void off.then((f) => f());
  }, [loadBlocked]);

  const change = (patch: Partial<TalkLimits>) => {
    if (!activity) return;
    const next = { ...activity.limits, ...patch };
    if (next.perEngram > next.total) next.total = next.perEngram;
    if (next.engramTokens > next.totalTokens) next.totalTokens = next.engramTokens;
    setError(null);
    api.collectiveSetLimits(next).then(onLimits, (err) => setError(toBackendError(err).message));
  };

  return (
    <>
      <Field title={I.title} description={I.hint}>
        {activity ? (
          <div className="space-y-2">
            <Stepper label={I.engramTokens} hint={I.engramTokensHint} value={activity.limits.engramTokens} min={10_000} max={100_000_000} step={10_000} onChange={(engramTokens) => change({ engramTokens })} />
            <Stepper label={I.totalTokens} hint={I.totalTokensHint} value={activity.limits.totalTokens} min={10_000} max={500_000_000} step={10_000} onChange={(totalTokens) => change({ totalTokens })} />
            <Stepper label={I.perEngram} hint={I.perEngramHint} value={activity.limits.perEngram} min={1} max={1000} onChange={(perEngram) => change({ perEngram })} />
            <Stepper label={I.total} hint={I.totalHint} value={activity.limits.total} min={1} max={1000} onChange={(total) => change({ total })} />
            <Stepper label={I.ttl} hint={I.ttlHint} value={activity.limits.ttlHours} min={1} max={720} onChange={(ttlHours) => change({ ttlHours })} />
            <p className="px-1 pt-1 text-[12px] leading-5 text-muted-foreground">{I.fixed}</p>
          </div>
        ) : (
          <Delayed>
            <PanelSkeleton lines={3} />
          </Delayed>
        )}
      </Field>
      <Field title={I.blockedTitle} description={I.blockedHint}>
        {blocked === null ? null : blocked.length === 0 ? (
          <p className="rounded-xl bg-background/40 px-3.5 py-3 text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/60">{I.noBlocked}</p>
        ) : (
          <div className="overflow-hidden rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
          <ul className="divide-y divide-border/60">
            {blockedPages.visible.map((person) => (
              <li key={person.peer} className="flex items-center gap-3 px-3.5 py-2.5">
                {person.photo ? <img src={`data:image/jpeg;base64,${person.photo}`} alt="" className="size-8 shrink-0 rounded-lg object-cover" /> : <ShardAvatar seed={person.peer} initial={initialOf(person.name || "?")} className="size-8 rounded-lg text-[11.5px]" />}
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="truncate text-[13px] font-medium text-foreground">{person.name || person.peer}</p>
                  <p className="truncate font-mono text-[11px] text-muted-foreground">{person.peer}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8"
                  disabled={lifting === person.peer}
                  onClick={() => {
                    setLifting(person.peer);
                    api
                      .collectiveBlock(person.peer, false)
                      .then(loadBlocked, (err) => setError(toBackendError(err).message))
                      .finally(() => setLifting(null));
                  }}
                >
                  {lifting === person.peer ? <Loader2 className="animate-spin" /> : I.unblock}
                </Button>
              </li>
            ))}
          </ul>
          <ListFooter count={blocked.length} page={blockedPages.page} pageCount={blockedPages.pageCount} onPageChange={blockedPages.setPage} />
          </div>
        )}
        {error && <ErrorNote>{error}</ErrorNote>}
      </Field>
    </>
  );
}
