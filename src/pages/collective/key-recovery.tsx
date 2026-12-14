import { useEffect, useState } from "react";
import { ArrowRightToLine, KeyRound, Loader2, RefreshCcw, ShieldAlert, Users } from "lucide-react";

import { api, type CollectiveKeyOutcome, type CollectiveRecoveredKey, type CollectiveRenewed } from "@/lib/api";
import { t } from "@/i18n";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/ui/inline-error";
import { CreditChip } from "./credit-chip";
import { EmailCodeFlow } from "./email-code";
import { CopyableKey, maskKey } from "./key-form";

type Stage = { kind: "email" } | { kind: "keys"; keys: CollectiveRecoveredKey[] } | { kind: "renew"; keys: CollectiveRecoveredKey[]; target: CollectiveRecoveredKey } | { kind: "renewed"; renewed: CollectiveRenewed };

function KeyRow({ item, busy, onUse, onRenew }: { item: CollectiveRecoveredKey; busy: boolean; onUse: () => void; onRenew: () => void }) {
  const R = t.collective.recovery;
  return (
    <li className={cn("rounded-xl px-4 py-3.5 ring-1 ring-inset", item.inThisProfile ? "bg-brand-violet/[0.06] ring-brand-violet/30" : "bg-background/40 ring-border/60")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
          <KeyRound className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <code className="font-mono text-[13px] text-foreground">{item.creditKey ? maskKey(item.creditKey) : R.unreadable}</code>
            {item.inThisProfile && <span className="rounded-full bg-brand-violet/15 px-2 py-0.5 text-[11px] font-medium text-brand-lavender ring-1 ring-inset ring-brand-violet/30">{R.inThisProfile}</span>}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-muted-foreground">
            <CreditChip micro={item.balance.availableMicro} tone="plain" />
            <span className="flex items-center gap-1">
              <Users className="size-3" aria-hidden="true" /> {R.copies(item.balance.copies)}
            </span>
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" size="sm" onClick={onRenew} disabled={busy}>
            <RefreshCcw /> {R.renew}
          </Button>
          <Button size="sm" onClick={onUse} disabled={busy || item.inThisProfile || !item.creditKey}>
            <ArrowRightToLine /> {R.use}
          </Button>
        </div>
      </div>
    </li>
  );
}

export function KeyRecovery({ embedded = false, onDone, onRenewed, onClose }: { embedded?: boolean; onDone: (outcome: CollectiveKeyOutcome) => void; onRenewed?: (renewed: CollectiveRenewed) => void; onClose?: () => void }) {
  const R = t.collective.recovery;
  const [stage, setStage] = useState<Stage>({ kind: "email" });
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

  return (
    <div className="space-y-4">
      {stage.kind === "email" && (
        <>
          {!embedded && <p className="text-[12.5px] leading-5 text-muted-foreground">{R.sectionBody}</p>}
          <EmailCodeFlow
            idPrefix="collective-recovery"
            emailLabel={R.email}
            emailHint={R.emailHint}
            codeHint={R.codeHint}
            onSend={(email) => api.collectiveRecoveryStart(email)}
            onVerify={async (email, code) => {
              await api.collectiveRecoveryVerify(email, code);
              setStage({ kind: "keys", keys: await api.collectiveRecoveryKeys() });
            }}
          />
        </>
      )}

      {stage.kind === "keys" && (
        <div className="space-y-3 animate-panel-in">
          <p className="text-[13px] font-medium text-foreground">{R.keysTitle}</p>
          {stage.keys.length === 0 ? (
            <p className="text-[12.5px] leading-5 text-muted-foreground">{R.none}</p>
          ) : (
            <ul className="space-y-2">
              {stage.keys.map((item) => (
                <KeyRow key={item.keyId} item={item} busy={action.busy} onUse={() => void use(item)} onRenew={() => setStage({ kind: "renew", keys: stage.keys, target: item })} />
              ))}
            </ul>
          )}
          <InlineError message={action.error} />
        </div>
      )}

      {stage.kind === "renew" && (
        <div className="space-y-3 animate-panel-in rounded-xl bg-warning/[0.05] px-4 py-4 ring-1 ring-inset ring-warning/30">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              <p className="text-[13.5px] font-semibold text-foreground">{R.renewTitle}</p>
              {stage.target.creditKey && <code className="block font-mono text-[12.5px] text-muted-foreground">{maskKey(stage.target.creditKey)}</code>}
              <p className="text-[12.5px] leading-5 text-muted-foreground">{R.renewBody}</p>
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
        <Alert tone="success" title={R.renewed} className="animate-panel-in">
          <div className="space-y-2.5 pt-0.5">
            <p className="text-[12.5px] leading-5 text-muted-foreground">{stage.renewed.adopted ? R.renewedHere : R.renewedElsewhere}</p>
            <CopyableKey value={stage.renewed.key} />
            <p className="text-[12.5px] leading-5 text-muted-foreground">{R.renewedOthers}</p>
            <div className="flex justify-end">
              <Button size="sm" onClick={() => (onRenewed ? onRenewed(stage.renewed) : onClose?.())}>
                {R.done}
              </Button>
            </div>
          </div>
        </Alert>
      )}

      {onClose && stage.kind !== "renewed" && (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={action.busy}>
            {R.close}
          </Button>
        </div>
      )}
    </div>
  );
}
