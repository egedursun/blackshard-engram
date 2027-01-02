import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeftRight, ArrowRight, Check, CloudUpload, Coins, Download, Gem, Ghost, Loader2, Lock, Pause, Plus, RefreshCw, Server } from "lucide-react";

import { api, type EngraveStatus, type ModelStatus, type SpecterReadiness } from "@/lib/api";
import { useModelDownload } from "@/lib/use-model-download";
import { Progress } from "@/components/ui/progress";
import { t } from "@/i18n";
import { formatBytes } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { requestSettings } from "@/lib/settings-request";
import type { PageKey } from "@/shell/app-shell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PasswordInput } from "@/components/ui/password-input";
import { CreditChip, Emphasis } from "./credit-chip";
import { InternalBalanceNote } from "./internal-balance-note";
import { KeyAddedNotice, KeyForm, maskKey, type KeyAdded } from "./key-form";
import { reservationMicro, type CollectiveState } from "./use-collective";
import { hostOf, useCollectiveServer } from "./use-server";

export type WizardPurpose = "sync" | "specter";

export interface WizardCards {
  status: EngraveStatus | null;
  onWrite: () => void;
}

function Step({ index, title, done, active, summary, last = false, children }: { index: number; title: string; done: boolean; active: boolean; summary?: ReactNode; last?: boolean; children?: ReactNode }) {
  return (
    <li className="relative flex gap-4 pb-6 last:pb-0">
      {!last && <span className="absolute top-9 bottom-0 left-[15px] w-px bg-border/70 [li:last-child>&]:hidden" aria-hidden="true" />}
      <span
        className={cn(
          "relative grid size-8 shrink-0 place-items-center rounded-full text-[13px] font-semibold tabular-nums ring-1 ring-inset",
          done ? "bg-success/15 text-success ring-success/30" : active ? "bg-brand-violet/15 text-brand-lavender ring-brand-violet/40" : "bg-accent/50 text-muted-foreground ring-border/60",
        )}
      >
        {done ? <Check className="size-4" /> : index}
      </span>
      <div className="min-w-0 flex-1 pt-1">
        <p className={cn("text-[14px] font-medium", active || done ? "text-foreground" : "text-muted-foreground")}>{title}</p>
        {summary && <p className="mt-1 text-[12.5px] leading-5 text-muted-foreground tabular-nums">{summary}</p>}
        {active && children && <div className="mt-3">{children}</div>}
      </div>
    </li>
  );
}

function SubStep({ done, locked = false, title, summary, children }: { done: boolean; locked?: boolean; title: string; summary?: ReactNode; children?: ReactNode }) {
  return (
    <div className={cn("rounded-xl px-3.5 py-3 ring-1 ring-inset", done ? "bg-success/[0.04] ring-success/20" : locked ? "bg-transparent ring-border/50" : "bg-card/30 ring-border/70")}>
      <div className="flex items-center gap-2.5">
        <span className={cn("grid size-5 shrink-0 place-items-center rounded-full ring-1 ring-inset", done ? "bg-success/15 text-success ring-success/30" : locked ? "text-muted-foreground/60 ring-border/60" : "bg-brand-violet/15 text-brand-lavender ring-brand-violet/35")}>
          {done ? <Check className="size-3" /> : locked ? <Lock className="size-2.5" /> : <span className="size-1.5 rounded-full bg-current" />}
        </span>
        <span className={cn("text-[13px] font-medium", locked ? "text-muted-foreground" : "text-foreground")}>{title}</span>
        {summary && <span className="ml-auto min-w-0 truncate">{summary}</span>}
      </div>
      {children && <div className="mt-3">{children}</div>}
    </div>
  );
}

export function Shortfall({ missing, onBuy }: { missing: number; onBuy?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-violet/[0.06] px-4 py-3 ring-1 ring-inset ring-brand-violet/25">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-pink/12 text-brand-pink ring-1 ring-inset ring-brand-pink/30">
        <Coins className="size-4" />
      </span>
      <p className="min-w-[11rem] flex-1 text-[13px] leading-5 text-foreground">{t.collective.setup.short(<CreditChip key="missing" micro={missing} tone="need" />)}</p>
      {onBuy ? (
        <Button onClick={onBuy} className="shrink-0">
          <Plus /> {t.collective.credit.topUp}
        </Button>
      ) : (
        <InternalBalanceNote layout="compact" className="basis-full pl-12" />
      )}
    </div>
  );
}

export function SyncSteps({ state, onBuy, onStarted, children }: { state: CollectiveState; onBuy?: () => void; onStarted: () => void; children?: ReactNode }) {
  const S = t.collective.setup;
  const { status, credits, prices, refresh, internal } = state;
  const buy = internal ? undefined : onBuy;
  const [size, setSize] = useState<number | null>(null);
  const [password, setPassword] = useState("");
  const [changingKey, setChangingKey] = useState(false);
  const [added, setAdded] = useState<KeyAdded | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const action = useAction();

  useEffect(() => {
    let cancelled = false;
    api.engramEstimate().then(
      (e) => !cancelled && setSize(e.bytes),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const hasKey = Boolean(status?.creditKey);
  const available = credits?.balance.availableMicro ?? 0;
  const holdable = available - Math.max(credits?.balance.giftMicro ?? 0, 0);
  const funded = hasKey && credits !== null && available > 0;
  const needed = prices && size !== null ? reservationMicro(prices, size) : null;
  const missing = needed !== null ? Math.max(needed - holdable, 0) : null;

  async function start(e: FormEvent) {
    e.preventDefault();
    if (!password) return document.getElementById("collective-start-password")?.focus();
    if (!funded || missing === null || missing > 0) return;
    if (await action.run(() => api.collectiveStart(password))) {
      setPassword("");
      onStarted();
      void refresh();
    }
  }

  return (
    <>
      {added && <KeyAddedNotice kind={added} creditKey={status?.creditKey ?? null} created={made} onDismiss={() => setAdded(null)} />}
      <ol className={added ? "mt-4" : "mt-1"}>
        <Step
          index={1}
          title={S.steps.key.title}
          done={funded && !changingKey}
          active={!funded || changingKey}
          summary={
            funded && !changingKey ? (
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {S.steps.key.done} <CreditChip micro={available} />
                <Button variant="ghost" size="sm" onClick={() => setChangingKey(true)} className="h-7 px-2 text-[12px]">
                  <ArrowLeftRight /> {t.collective.key.change}
                </Button>
              </span>
            ) : undefined
          }
        >
          <div className="space-y-2.5">
            <SubStep
              done={hasKey && !changingKey}
              title={t.collective.key.keyLabel}
              summary={
                status?.creditKey && !changingKey ? (
                  <span className="flex items-center gap-2">
                    <code className="font-mono text-[12px] text-muted-foreground">{maskKey(status.creditKey)}</code>
                    <Button variant="ghost" size="sm" onClick={() => setChangingKey(true)} className="h-7 px-2 text-[12px]">
                      <ArrowLeftRight /> {t.collective.key.change}
                    </Button>
                  </span>
                ) : null
              }
            >
              {(!hasKey || changingKey) && (
                <KeyForm
                  onCancel={changingKey ? () => setChangingKey(false) : undefined}
                  onDone={(result) => {
                    if (!result.waiting) setAdded(changingKey ? (status?.started ? "moved" : "changed") : result.created ? "created" : "used");
                    setMade(result.created ? result.key : null);
                    setChangingKey(false);
                    void refresh();
                  }}
                />
              )}
            </SubStep>
            <SubStep done={funded} locked={!hasKey} title={t.collective.credit.balance} summary={hasKey && credits ? <CreditChip micro={available} tone={available > 0 ? "brand" : "need"} /> : null}>
              {hasKey && !funded && <Shortfall missing={Math.max(needed ?? 0, 1)} onBuy={buy} />}
            </SubStep>
          </div>
        </Step>
        <Step index={2} title={S.steps.sync.title} done={Boolean(status?.started)} active={funded && !status?.started}>
          <form onSubmit={start} className="space-y-3">
            <p className="text-[12.5px] leading-5 text-muted-foreground">{S.steps.sync.body}</p>
            {needed !== null && size !== null && <p className="text-[13px] leading-6 text-muted-foreground">{S.reservation(<CreditChip key="needed" micro={needed} />, <Emphasis key="size">{formatBytes(size)}</Emphasis>)}</p>}
            {missing !== null && missing > 0 && <Shortfall missing={missing} onBuy={buy} />}
            <div className="space-y-1.5">
              <label htmlFor="collective-start-password" className="block text-[12.5px] font-medium text-muted-foreground">
                {S.password}
              </label>
              <div className="flex max-w-xl gap-2 max-sm:flex-col [&>*:first-child]:flex-1">
                <PasswordInput id="collective-start-password" value={password} onChange={(e) => setPassword(e.target.value)} invalid={action.error !== null} disabled={action.busy} autoComplete="current-password" placeholder={S.passwordPlaceholder} />
                <Button type="submit" disabled={action.busy || missing === null || missing > 0} className="h-10 shrink-0 px-5">
                  {action.busy ? <Loader2 className="animate-spin" /> : <CloudUpload />} {S.start}
                </Button>
              </div>
            </div>
            {action.error && (
              <p role="alert" className="text-[12.5px] leading-5 text-destructive">
                {action.error}
              </p>
            )}
          </form>
        </Step>
        {children}
      </ol>
    </>
  );
}

function TaggingDownload({ onReady }: { onReady: () => void }) {
  const [status, setStatus] = useState<ModelStatus | null>(null);
  const download = useModelDownload(status, setStatus);
  useEffect(() => {
    let cancelled = false;
    api.modelStatus().then(
      (s) => !cancelled && setStatus(s),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);
  const ready = Boolean(status?.taggingReady);
  useEffect(() => {
    if (ready) onReady();
  }, [ready, onReady]);
  if (!status || ready) return null;
  const M = t.overview.model;
  const from = status.complete ? status.expectedBytes - status.taggingBytes : 0;
  const total = status.complete ? status.taggingBytes : download.progress?.totalBytes || status.expectedBytes;
  const done = Math.max(0, (download.progress?.downloadedBytes ?? status.downloadedBytes) - from);
  const started = done > 0;
  return (
    <div className="space-y-2.5 rounded-xl bg-background/40 px-4 py-3.5 ring-1 ring-inset ring-border/70">
      {download.active ? (
        <>
          <div className="flex items-center justify-between gap-3 text-[12.5px]">
            <span className="text-foreground">{download.progress ? M.downloading : M.connecting}</span>
            <span className="text-muted-foreground tabular-nums">
              {formatBytes(done)} / {formatBytes(total)}
            </span>
          </div>
          <Progress value={total > 0 ? Math.min(100, (done / total) * 100) : 0} />
          <Button variant="ghost" size="sm" onClick={download.pause} disabled={download.stopping !== null}>
            <Pause /> {t.collective.specters.readiness.pause}
          </Button>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={download.start}>
            <Download /> {started ? M.resume : M.downloadOne}
          </Button>
          <span className="text-[12px] text-muted-foreground tabular-nums">{formatBytes(Math.max(0, total - done))}</span>
        </div>
      )}
      {download.error && (
        <p role="alert" className="text-[12.5px] leading-5 text-destructive">
          {download.error}
        </p>
      )}
    </div>
  );
}

function SpecterSteps({ state, specter, cards, onNavigate, onDone }: { state: CollectiveState; specter: { id: string; name: string }; cards?: WizardCards; onNavigate: (page: PageKey) => void; onDone: () => void }) {
  const R = t.collective.specters.readiness;
  const { status, credits } = state;
  const [ready, setReady] = useState<SpecterReadiness | null>(null);
  const [checking, setChecking] = useState(false);
  const action = useAction();
  const started = Boolean(status?.started);
  const funded = Boolean(status?.creditKey) && (credits?.balance.availableMicro ?? 0) > 0;

  const check = useCallback(async () => {
    setChecking(true);
    try {
      setReady(await api.spectersReadiness(specter.id));
    } catch {
      setReady(null);
    } finally {
      setChecking(false);
    }
  }, [specter.id]);

  const cardsPhase = cards?.status?.phase;
  useEffect(() => {
    void check();
  }, [check, started, cardsPhase]);

  const tagging = Boolean(ready?.tagging);
  const connected = ready !== null && ready.connection === null;
  const carded = Boolean(ready?.card);
  const all = funded && started && tagging && connected && carded;
  const go = (label: string, run: () => void) => (
    <Button variant="outline" size="sm" onClick={run} className="mt-2.5">
      {label} <ArrowRight />
    </Button>
  );

  return (
    <>
      <Step index={3} title={R.steps.tagging.title} done={tagging} active={started && ready !== null && !tagging} summary={tagging ? R.steps.tagging.done : undefined}>
        <p className="mb-3 text-[12.5px] leading-5 text-muted-foreground">{R.steps.tagging.body}</p>
        <TaggingDownload onReady={check} />
      </Step>
      <Step index={4} title={R.steps.connection.title} done={connected} active={started && tagging && !connected} summary={connected ? R.steps.connection.done : undefined}>
        <p className="text-[12.5px] leading-5 text-muted-foreground">{R.steps.connection.body}</p>
        {ready?.connection && <p className="mt-1.5 text-[12.5px] leading-5 text-warning">{ready.connection}</p>}
        {go(R.steps.connection.go, () => {
          requestSettings("connection");
          onNavigate("chat");
        })}
      </Step>
      <Step index={5} last title={R.steps.cards.title} done={carded} active={started && tagging && connected && !carded} summary={carded ? R.steps.cards.done : undefined}>
        {cards?.status && (cards.status.phase === "running" || cards.status.phase === "paused") ? (
          <p className="text-[12.5px] leading-5 text-muted-foreground">{t.collective.specters.engrave.runningBody(cards.status.done, cards.status.total)}</p>
        ) : (
          <>
            <p className="text-[12.5px] leading-5 text-muted-foreground">{ready?.engraved ? R.steps.cards.card : R.steps.cards.engrave}</p>
            {cards ? (
              <Button size="sm" onClick={cards.onWrite} className="mt-2.5">
                <Gem /> {ready?.engraved ? t.collective.specters.engrave.write : t.collective.specters.engrave.create}
              </Button>
            ) : (
              go(R.steps.cards.go, () => onNavigate("chat"))
            )}
          </>
        )}
      </Step>
      <li className="flex flex-wrap items-center gap-3 pt-2">
        <Button
          disabled={!all || action.busy}
          onClick={() =>
            void action.run(async () => {
              await api.spectersSetOn(specter.id, true);
              onDone();
            })
          }
        >
          {action.busy ? <Loader2 className="animate-spin" /> : <Ghost />} {R.turnOn}
        </Button>
        <Button variant="ghost" onClick={() => void check()} disabled={checking}>
          {checking ? <Loader2 className="animate-spin" /> : <RefreshCw />} {checking ? R.checking : R.recheck}
        </Button>
        {action.error && (
          <p role="alert" className="basis-full text-[12.5px] leading-5 text-destructive">
            {action.error}
          </p>
        )}
      </li>
    </>
  );
}


function ServerLine() {
  const { server } = useCollectiveServer();
  if (!server?.url) return null;
  return (
    <p className="mb-5 flex items-start gap-2 rounded-lg bg-brand-cyan/[0.06] px-3 py-2 text-[12.5px] leading-5 text-muted-foreground ring-1 ring-inset ring-brand-cyan/20">
      <Server className="mt-[3px] size-3.5 shrink-0 text-brand-cyan" aria-hidden="true" />
      <span className="min-w-0 break-words">
        {t.collective.server.wizardLine(
          <span key="host" className="font-medium text-foreground" title={server.url}>
            {hostOf(server.url)}
          </span>,
        )}
      </span>
    </p>
  );
}

export function SetupWizard({
  purpose,
  open,
  state,
  specter,
  cards,
  onClose,
  onBuy,
  onDone,
  onNavigate,
}: {
  purpose: WizardPurpose;
  open: boolean;
  state: CollectiveState;
  specter?: { id: string; name: string };
  cards?: WizardCards;
  onClose: () => void;
  onBuy?: () => void;
  onDone: () => void;
  onNavigate?: (page: PageKey) => void;
}) {
  const title = purpose === "specter" && specter ? t.collective.wizard.specter.title(specter.name) : t.collective.wizard.sync.title;
  const Icon = purpose === "specter" ? Ghost : CloudUpload;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-[640px]">
        <div className="relative min-h-0 overflow-y-auto px-7 pt-7 pb-6 scrollbar-thin">
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-violet/70 to-transparent" />
          <div className="flex items-start gap-4 pr-8">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
              <Icon className="size-5" />
            </span>
            <div className="min-w-0 pt-0.5">
              <DialogTitle className="text-[18px]">{title}</DialogTitle>
              <DialogDescription className="mt-1">{t.collective.setup.description}</DialogDescription>
            </div>
          </div>
          <div className="mt-6">
            {open && <ServerLine />}
            {open &&
              (purpose === "specter" && specter && onNavigate ? (
                <SyncSteps state={state} onBuy={onBuy} onStarted={() => undefined}>
                  <SpecterSteps
                    state={state}
                    specter={specter}
                    cards={cards}
                    onDone={onDone}
                    onNavigate={(page) => {
                      onClose();
                      onNavigate(page);
                    }}
                  />
                </SyncSteps>
              ) : (
                <SyncSteps state={state} onBuy={onBuy} onStarted={onDone} />
              ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
