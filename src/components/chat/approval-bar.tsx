import { useCallback, useEffect, useState } from "react";
import { AppWindow, FilePen, FileSearch, Infinity as Always, Loader2, MonitorSmartphone, ShieldCheck, SquareTerminal, Users } from "lucide-react";

import { t } from "@/i18n";
import { api, type ApprovalChoice, type ToolApproval } from "@/lib/api";
import { cn } from "@/lib/utils";
import { HighlightedCode } from "@/components/chat/highlighted-code";
import { Button } from "@/components/ui/button";

const ICONS = { shell: SquareTerminal, read: FileSearch, write: FilePen, screen: MonitorSmartphone, app: AppWindow };

export function useApprovals(sessionId: string | null) {
  const [all, setAll] = useState<ToolApproval[]>([]);

  useEffect(() => {
    let cancelled = false;
    api
      .toolApprovals()
      .then((list) => !cancelled && setAll(list))
      .catch(() => undefined);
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
  }, []);

  const decide = useCallback(async (id: string, choice: ApprovalChoice, pattern?: string | null) => {
    setAll((list) => list.filter((x) => x.id !== id));
    await api.toolApprovalDecide(id, choice, pattern).catch(() => undefined);
  }, []);

  return { pending: all.filter((a) => a.sessionId === sessionId), others: all.filter((a) => a.sessionId !== sessionId), decide };
}

export function ApprovalBar({ approval, waiting, name, onDecide }: { approval: ToolApproval; waiting: number; name: string; onDecide: (id: string, choice: ApprovalChoice, pattern?: string | null) => Promise<void> }) {
  const L = t.chat.approvals;
  const [busy, setBusy] = useState<ApprovalChoice | null>(null);
  const Icon = ICONS[approval.scope];

  useEffect(() => setBusy(null), [approval.id]);

  const choose = (choice: ApprovalChoice) => {
    setBusy(choice);
    void onDecide(approval.id, choice, choice === "always" ? approval.suggestion : null);
  };

  return (
    <div role="alertdialog" aria-labelledby={`approval-${approval.id}`} className="animate-panel-in overflow-hidden rounded-xl bg-brand-violet/[0.07] ring-1 ring-inset ring-brand-violet/35 motion-reduce:animate-none">
      <div className="flex items-start gap-3 px-3.5 pt-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p id={`approval-${approval.id}`} className="text-[13.5px] font-semibold text-foreground">
            {approval.tool === "file_delete" ? L.deleteTitle(name) : approval.tool === "file_move" ? L.moveTitle(name) : L.title[approval.scope](name, approval.detail)}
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
        {approval.scope === "screen" || approval.scope === "app" ? (
          <p className="text-[12.5px] leading-5 text-foreground/80">{approval.scope === "app" ? L.appNote(approval.detail) : L.screenNote}</p>
        ) : (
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
      <div className="flex flex-wrap items-center justify-end gap-2 px-3.5 py-3">
        {approval.suggestion && (
          <Button size="sm" variant="ghost" className="mr-auto max-w-full min-w-0 text-muted-foreground" onClick={() => choose("always")} disabled={busy !== null} title={L.alwaysHint(approval.suggestion)}>
            {busy === "always" ? <Loader2 className="animate-spin" /> : <Always />}
            <span className="truncate">
              {L.always}: <span className="font-mono text-foreground/85">{approval.suggestion}</span>
            </span>
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => choose("deny")} disabled={busy !== null}>
          {L.deny}
        </Button>
        <Button size="sm" variant="outline" onClick={() => choose("session")} disabled={busy !== null}>
          {busy === "session" ? <Loader2 className="animate-spin" /> : <ShieldCheck />} {L.session}
        </Button>
        <Button size="sm" onClick={() => choose("once")} disabled={busy !== null}>
          {busy === "once" && <Loader2 className="animate-spin" />} {L.allow}
        </Button>
      </div>
    </div>
  );
}
