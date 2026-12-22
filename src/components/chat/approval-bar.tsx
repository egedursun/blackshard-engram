import { useCallback, useEffect, useState } from "react";
import { AppWindow, Coins, ExternalLink, FilePen, FileSearch, Infinity as Always, Loader2, MonitorSmartphone, ShieldCheck, SquareTerminal, Users } from "lucide-react";

import { t } from "@/i18n";
import { api, type ApprovalChoice, type ToolApproval } from "@/lib/api";
import { cn } from "@/lib/utils";
import { formatCredits } from "@/lib/format";
import { HighlightedCode } from "@/components/chat/highlighted-code";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/ui/inline-error";
import { useAction } from "@/lib/use-action";

const ICONS = { shell: SquareTerminal, read: FileSearch, write: FilePen, screen: MonitorSmartphone, app: AppWindow, pay: Coins, open: ExternalLink };

export function useApprovals(sessionId: string | null) {
  const [all, setAll] = useState<ToolApproval[]>([]);
  const load = useAction();
  const { run } = load;

  const reload = useCallback(() => {
    void run(() => api.toolApprovals().then(setAll));
  }, [run]);

  useEffect(() => {
    let cancelled = false;
    reload();
    let unlisten: (() => void) | undefined;
    api
      .onToolApproval((a) => setAll((list) => (a.status === "pending" ? [...list.filter((x) => x.id !== a.id), a] : list.filter((x) => x.id !== a.id))))
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [reload]);

  const decide = useCallback(async (id: string, choice: ApprovalChoice, pattern?: string | null) => {
    await api.toolApprovalDecide(id, choice, pattern);
    setAll((list) => list.filter((x) => x.id !== id));
  }, []);

  return { pending: all.filter((a) => a.sessionId === sessionId), others: all.filter((a) => a.sessionId !== sessionId), decide, error: load.error, reload };
}

export function ApprovalBar({ approval, waiting, name, onDecide }: { approval: ToolApproval; waiting: number; name: string; onDecide: (id: string, choice: ApprovalChoice, pattern?: string | null) => Promise<void> }) {
  const L = t.chat.approvals;
  const [busy, setBusy] = useState<ApprovalChoice | null>(null);
  const action = useAction();
  const { clear } = action;
  const Icon = ICONS[approval.scope];

  useEffect(() => {
    setBusy(null);
    clear();
  }, [approval.id, clear]);

  const offer = approval.scope === "pay" && approval.tool === "engram_offer_accept";
  const payMicro = approval.scope === "pay" && approval.suggestion && /^\d+$/.test(approval.suggestion) ? Number(approval.suggestion) : null;
  const payAmount = payMicro !== null ? formatCredits(payMicro) : null;

  const choose = (choice: ApprovalChoice) => {
    setBusy(choice);
    void action.run(() => onDecide(approval.id, choice, choice === "always" ? approval.suggestion : null)).then((ok) => !ok && setBusy(null));
  };

  return (
    <div role="alertdialog" aria-labelledby={`approval-${approval.id}`} className="animate-panel-in overflow-hidden rounded-xl bg-brand-violet/[0.07] ring-1 ring-inset ring-brand-violet/35 motion-reduce:animate-none">
      <div className="flex items-start gap-3 px-3.5 pt-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p id={`approval-${approval.id}`} className="text-[13.5px] font-semibold text-foreground">
            {approval.tool === "file_delete" ? L.deleteTitle(name) : approval.tool === "file_move" ? L.moveTitle(name) : offer ? L.payOfferTitle(name) : L.title[approval.scope](name, approval.detail)}
          </p>
          {(approval.agent || waiting > 1) && (
            <p className="flex flex-wrap items-center gap-x-2 text-[11.5px] text-muted-foreground">
              {approval.agent && (
                <span className="flex min-w-0 items-center gap-1">
                  <Users className="size-3.5 shrink-0" /> <span className="truncate">{L.fromHelper(approval.agent)}</span>
                </span>
              )}
              {waiting > 1 && <span>{L.waiting(waiting)}</span>}
            </p>
          )}
        </div>
      </div>
      <div className="px-3.5 pt-2.5">
        {approval.scope === "screen" || approval.scope === "app" || approval.scope === "pay" ? (
          <p className="text-[12.5px] leading-5 text-foreground/80">{approval.scope === "pay" ? (offer ? L.payOfferNote(approval.detail) : L.payNote(approval.detail)) : approval.scope === "app" ? L.appNote(approval.detail) : L.screenNote}</p>
        ) : null}
        {approval.scope === "pay" && payAmount !== null && <p className="mt-1.5 text-[11.5px] leading-4 text-muted-foreground">{L.payAlwaysHint(payAmount)}</p>}
        {approval.scope === "screen" || approval.scope === "app" || approval.scope === "pay" ? null : (
          <pre className={cn("max-h-48 overflow-auto rounded-lg bg-background/70 px-3 py-2 font-mono text-[12.5px] leading-5 whitespace-pre-wrap text-foreground/90 ring-1 ring-inset ring-border/60 scrollbar-thin [overflow-wrap:anywhere]")}>
            <code>{approval.scope === "shell" ? <HighlightedCode code={approval.detail} lang="bash" /> : approval.detail}</code>
          </pre>
        )}
        {approval.cwd && (
          <p className="mt-1.5 truncate text-[11.5px] text-muted-foreground" title={approval.cwd}>
            {L.folder}: <span className="font-mono">{approval.cwd}</span>
          </p>
        )}
      </div>
      <InlineError message={action.error} className="px-3.5 pt-2.5" />
      <div className="flex flex-wrap items-center justify-end gap-2 px-3.5 py-3">
        {approval.suggestion && (approval.scope !== "pay" || payAmount !== null) && (
          <Button size="sm" variant="ghost" className={cn("mr-auto max-w-full min-w-0 text-muted-foreground", approval.scope === "pay" && "max-md:h-auto max-md:min-h-11 max-md:basis-full max-md:justify-start max-md:px-2 max-md:py-2 max-md:whitespace-normal")} onClick={() => choose("always")} disabled={busy !== null} title={approval.scope === "pay" ? (payAmount !== null ? L.payAlwaysHint(payAmount) : undefined) : L.alwaysHint(approval.suggestion)}>
            {busy === "always" ? <Loader2 className="animate-spin" /> : <Always />}
            {approval.scope === "pay" ? (
              <span className="text-left md:truncate">{L.payAlways(payAmount ?? "")}</span>
            ) : (
              <span className="truncate">
                {L.always}: <span className="font-mono text-foreground/85">{approval.suggestion}</span>
              </span>
            )}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => choose("deny")} disabled={busy !== null}>
          {L.deny}
        </Button>
        {approval.scope !== "pay" && (
          <Button size="sm" variant="outline" onClick={() => choose("session")} disabled={busy !== null}>
            {busy === "session" ? <Loader2 className="animate-spin" /> : <ShieldCheck />} {L.session}
          </Button>
        )}
        <Button size="sm" onClick={() => choose("once")} disabled={busy !== null}>
          {busy === "once" && <Loader2 className="animate-spin" />} {L.allow}
        </Button>
      </div>
    </div>
  );
}
