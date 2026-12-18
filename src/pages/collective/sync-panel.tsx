import { useState } from "react";
import { CircleCheck, CloudUpload, Coins, Loader2, Lock, PauseCircle, RefreshCw, Square, Trash2 } from "lucide-react";

import { api } from "@/lib/api";
import { locale, t } from "@/i18n";
import { formatBytes, formatCredits, formatDateTime } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { ShardGlowIcon } from "@/components/shard-glow-icon";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Section } from "@/components/ui/section";
import { RemoveCopyDialog } from "./remove-copy-dialog";
import { ServerRow } from "./server-row";
import { SetupWizard } from "./setup-wizard";
import type { CollectiveState } from "./use-collective";
import { LOCAL_RULES, MINUTE_MS } from "@/lib/rules.generated";


const SYNC_EVERY_MS = LOCAL_RULES.syncEveryMinutes * MINUTE_MS;

const formatTime = (ms: number) => new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit" }).format(ms);

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <dt className="text-[11.5px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-[14px] font-medium text-foreground tabular-nums">{value}</dd>
    </div>
  );
}

function Intro({ onStart }: { onStart: () => void }) {
  const H = t.collective.sync.hero;
  const points: { icon: typeof Lock; text: string }[] = [
    { icon: Lock, text: H.points.private },
    { icon: RefreshCw, text: H.points.changes },
    { icon: Coins, text: H.points.credits },
  ];
  return (
    <section className="relative overflow-hidden rounded-2xl bg-card/40 px-6 py-6 ring-1 ring-inset ring-brand-violet/25">
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-violet/70 to-transparent" />
      <span aria-hidden="true" className="pointer-events-none absolute -top-24 -left-16 size-64 rounded-full bg-brand-violet/[0.12] blur-3xl" />
      <span aria-hidden="true" className="pointer-events-none absolute -right-10 -bottom-24 size-56 rounded-full bg-brand-cyan/[0.06] blur-3xl" />
      <div className="relative flex gap-5 max-sm:flex-col">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-violet/25 via-brand-violet/10 to-brand-cyan/15 ring-1 ring-inset ring-brand-violet/35">
          <ShardGlowIcon icon={CloudUpload} className="size-6" lit />
        </span>
        <div className="min-w-0 flex-1 space-y-4">
          <div>
            <h3 className="text-[17px] font-semibold tracking-tight text-foreground">{H.title}</h3>
            <p className="mt-1 max-w-2xl text-[13.5px] leading-6 text-muted-foreground">{H.body}</p>
          </div>
          <ul className="grid gap-2.5 sm:grid-cols-3">
            {points.map(({ icon: Icon, text }) => (
              <li key={text} className="flex gap-2.5 rounded-xl bg-background/40 px-3.5 py-3 ring-1 ring-inset ring-border/60">
                <Icon className="mt-0.5 size-4 shrink-0 text-brand-lavender" aria-hidden="true" />
                <span className="text-[12.5px] leading-5 text-foreground/85">{text}</span>
              </li>
            ))}
          </ul>
          <Button onClick={onStart} className="h-10 px-5">
            <CloudUpload /> {t.collective.sync.start}
          </Button>
        </div>
      </div>
    </section>
  );
}

function Running({ state }: { state: CollectiveState }) {
  const Y = t.collective.sync;
  const S = Y.state;
  const { status, progress, credits, refresh } = state;
  const action = useAction();
  const [stopping, setStopping] = useState(false);
  if (!status) return null;
  const busy = status.running || progress !== null;
  const halted = !busy && status.note !== null;
  const phase = progress?.phase ?? "scan";
  const pct = progress && progress.total > 0 ? (progress.done / progress.total) * 100 : 0;
  const next = status.lastSyncAt ? Math.max(status.lastSyncAt + SYNC_EVERY_MS, Date.now()) : null;
  const title = busy ? S.syncing : halted ? S.halted : status.lastSyncAt ? S.current : S.waiting;
  const body = busy ? S.syncingBody : halted ? S.haltedBody : status.lastSyncAt ? S.currentBody : S.waitingBody;

  return (
    <section className="overflow-hidden rounded-2xl bg-card/40 ring-1 ring-inset ring-border/70">
      <div className="flex flex-wrap items-center gap-4 px-4 py-4 max-md:[&>button]:w-full md:px-5">
        <span
          className={cn(
            "grid size-11 shrink-0 place-items-center rounded-xl ring-1 ring-inset",
            busy ? "bg-brand-violet/15 text-brand-lavender ring-brand-violet/35" : halted ? "bg-warning/12 text-warning ring-warning/30" : "bg-success/12 text-success ring-success/30",
          )}
        >
          {busy ? <Loader2 className="size-5 animate-spin" /> : halted ? <PauseCircle className="size-5" /> : <CircleCheck className="size-5" />}
        </span>
        <div className="min-w-[12rem] flex-1">
          <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
          <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{body}</p>
        </div>
        {busy ? (
          <Button
            variant="outline"
            onClick={() => {
              setStopping(true);
              void action.run(() => api.collectiveCancelSync()).finally(() => setStopping(false));
            }}
            disabled={stopping}
          >
            {stopping ? <Loader2 className="animate-spin" /> : <Square />} {Y.stop}
          </Button>
        ) : (
          <Button
            variant="outline"
            onClick={() =>
              void action.run(async () => {
                await api.collectiveSyncNow();
                await refresh();
              })
            }
          >
            <RefreshCw /> {Y.syncNow}
          </Button>
        )}
      </div>
      {busy && (
        <div className="space-y-1.5 border-t border-border/50 px-5 py-3.5" aria-live="polite">
          <div className="flex items-center justify-between gap-3 text-[12.5px]">
            <span className="text-foreground">{Y.phases[phase]}</span>
            {progress && phase === "upload" && <span className="text-muted-foreground tabular-nums">{Y.uploaded(progress.done, progress.total)}</span>}
            {progress && phase === "index" && <span className="text-muted-foreground tabular-nums">{Y.indexed(progress.done, progress.total)}</span>}
          </div>
          <Progress value={phase === "upload" || phase === "index" ? pct : phase === "commit" ? 100 : 0} />
          <p className="text-[11.5px] leading-4 text-muted-foreground">{S.resumes}</p>
        </div>
      )}
      <dl className="grid grid-cols-2 divide-border/50 border-t border-border/50 sm:grid-cols-4 sm:divide-x">
        <Fact label={Y.lastSync} value={status.lastSyncAt ? formatDateTime(status.lastSyncAt) : Y.never} />
        <Fact label={Y.size} value={status.lastSyncAt ? formatBytes(status.bytes) : "—"} />
        <Fact label={S.reserved} value={credits ? t.collective.credits(formatCredits(credits.balance.reservedMicro)) : "—"} />
        <Fact label={S.next} value={halted ? S.nextHalted : next ? formatTime(next) : S.nextSoon} />
      </dl>
      {action.error && (
        <p role="alert" className="border-t border-border/50 px-5 py-3 text-[12.5px] leading-5 text-destructive">
          {action.error}
        </p>
      )}
    </section>
  );
}

export function SyncPanel({ profileId, state, onBuy, onPause }: { profileId: string; state: CollectiveState; onBuy?: () => void; onPause: () => void }) {
  const Y = t.collective.sync;
  const { status, refresh } = state;
  const [removing, setRemoving] = useState(false);
  const [wizard, setWizard] = useState(false);
  const [done, setDone] = useState<"started" | "removed" | null>(null);

  if (!status) {
    return (
      <p className="flex items-center gap-2 py-10 text-[12.5px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {t.common.loading}
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <ServerRow configured={status.configured} onChanged={() => void refresh()} />
      {done && !(done === "started" && status.lastSyncAt) && (
        <Alert tone="success" onDismiss={() => setDone(null)} className="animate-panel-in">
          {done === "started" ? t.collective.setup.started : t.collective.remove.done}
        </Alert>
      )}

      {status.configured &&
        (status.started ? (
          <Running state={state} />
        ) : (
          status.note !== "removed" && <Intro onStart={() => setWizard(true)} />
        ))}

      {status.started && (
        <Section title={Y.danger.title} description={Y.danger.description} className="border-t-destructive/50">
          <Button variant="destructive" onClick={() => setRemoving(true)}>
            <Trash2 /> {Y.danger.action}
          </Button>
        </Section>
      )}

      <SetupWizard
        purpose="sync"
        open={wizard}
        state={state}
        onClose={() => setWizard(false)}
        onBuy={onBuy}
        onDone={() => {
          setWizard(false);
          setDone("started");
        }}
      />

      <RemoveCopyDialog
        profileId={profileId}
        open={removing}
        onPause={() => {
          setRemoving(false);
          onPause();
        }}
        onClose={() => setRemoving(false)}
        onRemoved={() => {
          setRemoving(false);
          setDone("removed");
          void refresh();
        }}
      />
    </div>
  );
}
