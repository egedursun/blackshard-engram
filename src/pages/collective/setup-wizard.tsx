import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeftRight, Check, CloudUpload, Coins, Loader2, Lock, Plus } from "lucide-react";

import { api } from "@/lib/api";
import { t } from "@/i18n";
import { formatBytes } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PasswordInput } from "@/components/ui/password-input";
import { CreditChip, Emphasis } from "./credit-chip";
import { KeyAddedNotice, KeyForm, maskKey, type KeyAdded } from "./key-form";
import { reservationMicro, type CollectiveState } from "./use-collective";

export type WizardPurpose = "sync";

function Step({ index, title, done, active, summary, children }: { index: number; title: string; done: boolean; active: boolean; summary?: ReactNode; children?: ReactNode }) {
  return (
    <li className="relative flex gap-4 pb-6 last:pb-0">
      <span className="absolute top-9 bottom-0 left-[15px] w-px bg-border/70 [li:last-child>&]:hidden" aria-hidden="true" />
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

function Shortfall({ missing, onBuy }: { missing: number; onBuy: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-violet/[0.06] px-4 py-3 ring-1 ring-inset ring-brand-violet/25">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-pink/12 text-brand-pink ring-1 ring-inset ring-brand-pink/30">
        <Coins className="size-4" />
      </span>
      <p className="min-w-0 flex-1 text-[13px] leading-5 text-foreground">{t.collective.setup.short(<CreditChip key="missing" micro={missing} tone="need" />)}</p>
      <Button onClick={onBuy} className="shrink-0">
        <Plus /> {t.collective.credit.topUp}
      </Button>
    </div>
  );
}

function SyncSteps({ state, onBuy, onStarted }: { state: CollectiveState; onBuy: () => void; onStarted: () => void }) {
  const S = t.collective.setup;
  const { status, credits, prices, refresh } = state;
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
  const funded = hasKey && credits !== null && available > 0;
  const needed = prices && size !== null ? reservationMicro(prices, size) : null;
  const missing = needed !== null ? Math.max(needed - available, 0) : null;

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
              {hasKey && !funded && <Shortfall missing={Math.max(needed ?? 0, 1)} onBuy={onBuy} />}
            </SubStep>
          </div>
        </Step>
        <Step index={2} title={S.steps.sync.title} done={false} active={funded}>
          <form onSubmit={start} className="space-y-3">
            <p className="text-[12.5px] leading-5 text-muted-foreground">{S.steps.sync.body}</p>
            {needed !== null && size !== null && <p className="text-[13px] leading-6 text-muted-foreground">{S.reservation(<CreditChip key="needed" micro={needed} />, <Emphasis key="size">{formatBytes(size)}</Emphasis>)}</p>}
            {missing !== null && missing > 0 && <Shortfall missing={missing} onBuy={onBuy} />}
            <div className="space-y-1.5">
              <label htmlFor="collective-start-password" className="block text-[12.5px] font-medium text-muted-foreground">
                {S.password}
              </label>
              <div className="flex max-w-xl gap-2 max-sm:flex-col [&>*:first-child]:flex-1">
                <PasswordInput id="collective-start-password" value={password} onChange={(e) => setPassword(e.target.value)} invalid={action.error !== null} disabled={action.busy} autoComplete="current-password" />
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
      </ol>
    </>
  );
}


export function SetupWizard({ purpose, open, state, onClose, onBuy, onDone }: { purpose: WizardPurpose; open: boolean; state: CollectiveState; onClose: () => void; onBuy: () => void; onDone: () => void }) {
  const W = t.collective.wizard[purpose];
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-[640px]">
        <div className="relative min-h-0 overflow-y-auto px-7 pt-7 pb-6 scrollbar-thin">
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-violet/70 to-transparent" />
          <div className="flex items-start gap-4 pr-8">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
              <CloudUpload className="size-5" />
            </span>
            <div className="min-w-0 pt-0.5">
              <DialogTitle className="text-[18px]">{W.title}</DialogTitle>
              <DialogDescription className="mt-1">{t.collective.setup.description}</DialogDescription>
            </div>
          </div>
          <div className="mt-6">{open && <SyncSteps state={state} onBuy={onBuy} onStarted={onDone} />}</div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
