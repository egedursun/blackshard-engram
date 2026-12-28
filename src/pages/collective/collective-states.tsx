import { useState, type FormEvent } from "react";
import { Ban, CloudOff, Coins, Gauge, GitBranch, KeyRound, LifeBuoy, Loader2, PauseCircle, Plus, RefreshCw, ShieldAlert, Trash2, Wallet, WifiOff, type LucideIcon } from "lucide-react";

import { api, type CollectiveNote } from "@/lib/api";
import { t } from "@/i18n";
import { formatDateTime } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InlineError } from "@/components/ui/inline-error";
import { DetailFold } from "@/components/ui/load-error";
import { InternalBalanceNote } from "./internal-balance-note";
import { KeyRecoveryDialog } from "./key-recovery";
import { StateCard, type StateTone } from "./state-card";
import type { CollectiveState } from "./use-collective";

const NOTES: Record<CollectiveNote, { tone: StateTone; icon: LucideIcon }> = {
  balanceOut: { tone: "warning", icon: Wallet },
  reservationShort: { tone: "warning", icon: Coins },
  remoteDeleted: { tone: "warning", icon: Trash2 },
  expired: { tone: "warning", icon: CloudOff },
  keyNotEntered: { tone: "warning", icon: CloudOff },
  ancestorDeleted: { tone: "warning", icon: GitBranch },
  removed: { tone: "danger", icon: Ban },
  keyRotated: { tone: "brand", icon: KeyRound },
};

function NewKey({ onDone }: { onDone: () => void }) {
  const S = t.collective.states;
  const [key, setKey] = useState("");
  const [finding, setFinding] = useState(false);
  const action = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!key.trim()) return document.getElementById("collective-renewed-key")?.focus();
    if (await action.run(() => api.collectiveCreditKeyUse(key))) onDone();
  }

  return (
    <div className="space-y-3">
      <form onSubmit={submit} className="flex max-w-2xl gap-2 max-sm:flex-col">
        <Input id="collective-renewed-key" value={key} onChange={(e) => setKey(e.target.value)} placeholder={t.collective.key.keyPlaceholder} autoComplete="off" spellCheck={false} className="h-10 font-mono" disabled={action.busy} aria-label={t.collective.key.keyLabel} />
        <Button type="submit" disabled={action.busy} className="h-10 shrink-0">
          {action.busy ? <Loader2 className="animate-spin" /> : <KeyRound />} {t.collective.key.use}
        </Button>
      </form>
      <InlineError message={action.error} />
      <Button variant="ghost" size="sm" onClick={() => setFinding(true)} className="-ml-2 text-brand-lavender hover:text-foreground">
        <LifeBuoy /> {S.keyRotated.find}
      </Button>
      <KeyRecoveryDialog open={finding} onClose={() => setFinding(false)} onDone={onDone} />
    </div>
  );
}

export function CollectiveStates({ state, onBuy }: { state: CollectiveState; onBuy?: () => void }) {
  const S = t.collective.states;
  const { status, error, refresh, internal } = state;
  const [retrying, setRetrying] = useState(false);

  async function retry() {
    setRetrying(true);
    await refresh();
    setRetrying(false);
  }

  const note = status?.note ?? null;
  const copy = note ? S[note] : null;
  const look = note ? NOTES[note] : null;
  const buy = note === "balanceOut" || note === "reservationShort";

  return (
    <>
      {error && (
        <StateCard
          tone="danger"
          icon={WifiOff}
          title={S.unreachable.title}
          body={S.unreachable.hint}
          actions={
            <Button variant="outline" size="sm" onClick={() => void retry()} disabled={retrying}>
              {retrying ? <Loader2 className="animate-spin" /> : <RefreshCw />} {S.retry}
            </Button>
          }
        >
          <DetailFold detail={error} />
        </StateCard>
      )}
      {note && copy && look && (
        <StateCard
          tone={look.tone}
          icon={look.icon}
          title={copy.title}
          body={copy.body}
          actions={
            buy && !internal && onBuy ? (
              <Button size="sm" onClick={onBuy}>
                <Plus /> {t.collective.credit.topUp}
              </Button>
            ) : undefined
          }
        >
          {note === "keyRotated" && <NewKey onDone={() => void refresh()} />}
          {buy && internal && <InternalBalanceNote layout="compact" />}
        </StateCard>
      )}
      {status?.lastError && !error && (
        <StateCard
          tone="danger"
          icon={ShieldAlert}
          title={S.lastError.title}
          body={status.lastError}
          actions={
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void (async () => {
                  await api.collectiveSyncNow();
                  await refresh();
                })()
              }
            >
              <RefreshCw /> {S.retry}
            </Button>
          }
        />
      )}
      {status?.passwordWaiting && <StateCard tone="info" icon={PauseCircle} title={S.passwordWaiting.title} body={S.passwordWaiting.body} />}
      {status?.engineLimit && <StateCard tone="warning" icon={Gauge} title={S.engineLimit.title} body={(status.engineLimit.resetKnown ? S.engineLimit.reset : S.engineLimit.retry)(formatDateTime(status.engineLimit.until))} />}
    </>
  );
}
