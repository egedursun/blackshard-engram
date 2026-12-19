import { useEffect, useState } from "react";
import { ArrowRightToLine, Check, KeyRound, LifeBuoy, Loader2, RefreshCcw, ShieldAlert, Users, type LucideIcon } from "lucide-react";

import { api, type CollectiveKeyOutcome, type CollectiveRecoveredKey, type CollectiveRenewed } from "@/lib/api";
import { t } from "@/i18n";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { usePaged } from "@/lib/use-paged";
import { Pagination } from "@/components/ui/pagination";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { InlineError } from "@/components/ui/inline-error";
import { CreditChip } from "./credit-chip";
import { EmailCodeFlow } from "./email-code";
import { CopyableKey, maskKey } from "./key-form";

type Stage = { kind: "email" } | { kind: "keys"; keys: CollectiveRecoveredKey[] } | { kind: "renew"; keys: CollectiveRecoveredKey[]; target: CollectiveRecoveredKey } | { kind: "renewed"; renewed: CollectiveRenewed };

export function Stepper({ labels, current }: { labels: string[]; current: number }) {
  return (
    <ol className="flex items-center gap-2" aria-label={labels.join(", ")}>
      {labels.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} className="flex min-w-0 items-center gap-2" aria-current={active ? "step" : undefined}>
            <span
              className={cn(
                "grid size-6 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold tabular-nums ring-1 ring-inset transition-colors",
                done ? "bg-success/15 text-success ring-success/30" : active ? "bg-brand-violet/20 text-brand-lavender ring-brand-violet/45" : "bg-accent/40 text-muted-foreground ring-border/60",
              )}
            >
              {done ? <Check className="size-3.5" /> : i + 1}
            </span>
            <span className={cn("truncate text-[12.5px]", active ? "font-medium text-foreground" : "text-muted-foreground")}>{label}</span>
            {i < labels.length - 1 && <span aria-hidden="true" className={cn("mx-1 h-px w-6 shrink-0 sm:w-10", done ? "bg-success/40" : "bg-border")} />}
          </li>
        );
      })}
    </ol>
  );
}

function ActionTile({ icon: Icon, title, body, tone, disabled, onClick }: { icon: LucideIcon; title: string; body: string; tone: "brand" | "plain"; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "group flex min-w-0 items-start gap-3 rounded-xl px-3.5 py-3 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45",
        tone === "brand" ? "bg-brand-violet/[0.07] ring-brand-violet/30 enabled:hover:bg-brand-violet/[0.12]" : "bg-background/40 ring-border/70 enabled:hover:bg-accent/40",
        !disabled && "cursor-pointer",
      )}
    >
      <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg ring-1 ring-inset", tone === "brand" ? "bg-brand-violet/15 text-brand-lavender ring-brand-violet/30" : "bg-accent/60 text-foreground/80 ring-border/60")}>
        <Icon className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="block text-[13.5px] font-medium text-foreground">{title}</span>
        <span className="mt-0.5 block text-[12px] leading-5 text-muted-foreground">{body}</span>
      </span>
    </button>
  );
}

function KeyCard({ item, busy, onUse, onRenew }: { item: CollectiveRecoveredKey; busy: boolean; onUse: () => void; onRenew: () => void }) {
  const R = t.collective.recovery;
  return (
    <li className={cn("space-y-3 rounded-2xl px-4 py-4 ring-1 ring-inset", item.inThisProfile ? "bg-brand-violet/[0.05] ring-brand-violet/30" : "bg-card/40 ring-border/70")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
          <KeyRound className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <code className="font-mono text-[13px] text-foreground">{item.creditKey ? maskKey(item.creditKey) : R.unreadable}</code>
            {item.inThisProfile && <span className="rounded-full bg-brand-violet/15 px-2 py-0.5 text-[11px] font-medium text-brand-lavender ring-1 ring-inset ring-brand-violet/30">{R.inThisProfile}</span>}
          </p>
          <p className="mt-0.5 flex items-center gap-1 text-[12px] text-muted-foreground">
            <Users className="size-3" aria-hidden="true" /> {R.copies(item.balance.copies)}
          </p>
        </div>
        <CreditChip micro={item.balance.availableMicro} tone="plain" size="lg" />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <ActionTile icon={ArrowRightToLine} tone="brand" title={R.use} body={item.inThisProfile ? R.useAlready : item.creditKey ? R.useBody : R.useUnavailable} disabled={busy || item.inThisProfile || !item.creditKey} onClick={onUse} />
        <ActionTile icon={RefreshCcw} tone="plain" title={R.renew} body={R.renewHint} disabled={busy} onClick={onRenew} />
      </div>
    </li>
  );
}

const KEY_PAGE = 4;

function RecoveredKeys({ keys, busy, onUse, onRenew }: { keys: CollectiveRecoveredKey[]; busy: boolean; onUse: (item: CollectiveRecoveredKey) => void; onRenew: (item: CollectiveRecoveredKey) => void }) {
  const pages = usePaged(keys, KEY_PAGE);
  return (
    <div className="space-y-3">
      <ul className="space-y-3">
        {pages.visible.map((item) => (
          <KeyCard key={item.keyId} item={item} busy={busy} onUse={() => onUse(item)} onRenew={() => onRenew(item)} />
        ))}
      </ul>
      {pages.pageCount > 1 && (
        <div className="flex items-center justify-between gap-3 max-md:h-auto max-md:flex-col max-md:items-center max-md:gap-2 max-md:py-2.5">
          <span className="text-[11.5px] text-muted-foreground tabular-nums">{t.common.range((pages.page - 1) * KEY_PAGE + 1, Math.min(keys.length, pages.page * KEY_PAGE), keys.length)}</span>
          <Pagination page={pages.page} pageCount={pages.pageCount} onPageChange={pages.setPage} className="scale-90" />
        </div>
      )}
    </div>
  );
}

export function KeyRecovery({ onDone, onRenewed }: { onDone: (outcome: CollectiveKeyOutcome) => void; onRenewed: (renewed: CollectiveRenewed) => void }) {
  const R = t.collective.recovery;
  const [stage, setStage] = useState<Stage>({ kind: "email" });
  const [sent, setSent] = useState(false);
  const action = useAction();

  useEffect(() => () => void api.collectiveRecoveryFinish().catch(() => undefined), []);

  async function use(item: CollectiveRecoveredKey) {
    let outcome: CollectiveKeyOutcome | null = null;
    if (await action.run(async () => void (outcome = await api.collectiveRecoveryUse(item.keyId))) && outcome) onDone(outcome);
  }

  async function renew(target: CollectiveRecoveredKey) {
    let renewed: CollectiveRenewed | null = null;
    if (await action.run(async () => void (renewed = await api.collectiveRecoveryRotate(target.keyId))) && renewed) setStage({ kind: "renewed", renewed });
  }

  const step = stage.kind === "email" ? (sent ? 1 : 0) : 2;

  return (
    <div className="space-y-5">
      <Stepper labels={[R.steps.email, R.steps.code, R.steps.keys]} current={step} />

      {stage.kind === "email" && (
        <EmailCodeFlow
          idPrefix="collective-recovery"
          emailLabel={R.email}
          emailHint={R.emailHint}
          codeHint={R.codeHint}
          onSentChange={setSent}
          onSend={(email) => api.collectiveRecoveryStart(email)}
          onVerify={async (email, code) => {
            await api.collectiveRecoveryVerify(email, code);
            setStage({ kind: "keys", keys: await api.collectiveRecoveryKeys() });
          }}
        />
      )}

      {stage.kind === "keys" && (
        <div className="space-y-3 animate-panel-in">
          <p className="text-[13px] leading-5 text-muted-foreground">{stage.keys.length === 0 ? R.none : R.keysBody}</p>
          <RecoveredKeys keys={stage.keys} busy={action.busy} onUse={(item) => void use(item)} onRenew={(item) => setStage({ kind: "renew", keys: stage.keys, target: item })} />
          <InlineError message={action.error} />
        </div>
      )}

      {stage.kind === "renew" && (
        <div className="space-y-4 animate-panel-in">
          <div className="flex items-start gap-3 rounded-2xl bg-warning/[0.05] px-4 py-4 ring-1 ring-inset ring-warning/30">
            <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
            <div className="min-w-0 space-y-1.5">
              <p className="text-[14px] font-semibold text-foreground">{R.renewTitle}</p>
              {stage.target.creditKey && <code className="block font-mono text-[12.5px] text-muted-foreground">{maskKey(stage.target.creditKey)}</code>}
              <p className="text-[13px] leading-6 text-muted-foreground">{R.renewBody}</p>
            </div>
          </div>
          <InlineError message={action.error} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setStage({ kind: "keys", keys: stage.keys })} disabled={action.busy}>
              {t.common.cancel}
            </Button>
            <Button onClick={() => void renew(stage.target)} disabled={action.busy}>
              {action.busy ? <Loader2 className="animate-spin" /> : <RefreshCcw />} {R.renewConfirm}
            </Button>
          </div>
        </div>
      )}

      {stage.kind === "renewed" && (
        <div className="space-y-4 animate-panel-in">
          <div className="flex items-start gap-3 rounded-2xl bg-success/[0.05] px-4 py-4 ring-1 ring-inset ring-success/25">
            <Check className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              <p className="text-[14px] font-semibold text-foreground">{R.renewed}</p>
              <p className="text-[13px] leading-6 text-muted-foreground">{stage.renewed.adoptError ? R.renewedNotEntered(stage.renewed.adoptError) : stage.renewed.adopted ? R.renewedHere : R.renewedElsewhere}</p>
            </div>
          </div>
          <CopyableKey value={stage.renewed.key} />
          <p className="text-[12.5px] leading-5 text-muted-foreground">{R.renewedOthers}</p>
          <div className="flex justify-end">
            <Button onClick={() => onRenewed(stage.renewed)}>{R.done}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function KeyRecoveryDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (key?: string) => void }) {
  const R = t.collective.recovery;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-[640px]">
        <div className="relative min-h-0 space-y-6 overflow-y-auto px-7 pt-7 pb-6 scrollbar-thin">
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-violet/70 to-transparent" />
          <div className="flex items-start gap-4 pr-8">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
              <LifeBuoy className="size-5" />
            </span>
            <div className="min-w-0 pt-0.5">
              <DialogTitle className="text-[18px]">{R.title}</DialogTitle>
              <DialogDescription className="mt-1">{R.sectionBody}</DialogDescription>
            </div>
          </div>
          {open && (
            <KeyRecovery
              onDone={(outcome) => {
                onClose();
                onDone(outcome.key);
              }}
              onRenewed={(renewed) => {
                onClose();
                onDone(renewed.key);
              }}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
