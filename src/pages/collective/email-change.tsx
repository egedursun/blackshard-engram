import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, AtSign, Check, Loader2, Mail, MailCheck } from "lucide-react";

import { api } from "@/lib/api";
import { t } from "@/i18n";
import { useAction } from "@/lib/use-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InlineError } from "@/components/ui/inline-error";
import { CodeStep, FieldLabel } from "./email-code";
import { Stepper } from "./key-recovery";

type Stage = { kind: "current"; sent: boolean } | { kind: "next"; oldCode: string } | { kind: "confirm"; email: string } | { kind: "done"; masked: string };

function Flow({ current, onChanged, onClose }: { current: string; onChanged: (masked: string) => void; onClose: () => void }) {
  const E = t.collective.emailChange;
  const [stage, setStage] = useState<Stage>({ kind: "current", sent: false });
  const [email, setEmail] = useState("");
  const action = useAction();
  const step = stage.kind === "current" ? 0 : stage.kind === "next" ? 1 : stage.kind === "confirm" ? 2 : 3;

  async function sendCurrent() {
    if (await action.run(() => api.collectiveEmailChangeStart())) setStage({ kind: "current", sent: true });
  }

  async function sendNext(e: FormEvent, oldCode: string) {
    e.preventDefault();
    if (!email.trim()) return document.getElementById("collective-new-email")?.focus();
    if (await action.run(() => api.collectiveEmailChange(oldCode, email.trim()))) setStage({ kind: "confirm", email: email.trim() });
  }

  return (
    <div className="space-y-5">
      <Stepper labels={[E.steps.current, E.steps.next, E.steps.confirm]} current={step} />

      {stage.kind === "current" && !stage.sent && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-xl bg-background/50 px-4 py-3 ring-1 ring-inset ring-border/70">
            <Mail className="size-4 shrink-0 text-brand-lavender" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-[11.5px] text-muted-foreground">{E.currentLabel}</p>
              <p className="text-[13.5px] text-foreground [overflow-wrap:anywhere]">{current}</p>
            </div>
          </div>
          <p className="text-[13px] leading-6 text-muted-foreground">{E.currentBody}</p>
          <InlineError message={action.error} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              {t.common.cancel}
            </Button>
            <Button onClick={() => void sendCurrent()} disabled={action.busy}>
              {action.busy ? <Loader2 className="animate-spin" /> : <Mail />} {E.sendCurrent}
            </Button>
          </div>
        </div>
      )}

      {stage.kind === "current" && stage.sent && (
        <CodeStep
          idPrefix="collective-email-current"
          sentText={{ first: E.sentCurrent(current), again: (time) => E.resentCurrent(current, time) }}
          submitLabel={E.continue}
          submitIcon={<ArrowRight />}
          onSend={() => api.collectiveEmailChangeStart()}
          onVerify={async (code) => {
            action.clear();
            setStage({ kind: "next", oldCode: code });
          }}
        />
      )}

      {stage.kind === "next" && (
        <form onSubmit={(e) => void sendNext(e, stage.oldCode)} className="space-y-3">
          <FieldLabel htmlFor="collective-new-email">{E.newEmail}</FieldLabel>
          <div className="flex gap-2 max-sm:flex-col">
            <Input id="collective-new-email" autoFocus type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t.collective.key.emailPlaceholder} autoComplete="email" disabled={action.busy} />
            <Button type="submit" disabled={action.busy} className="h-10 shrink-0">
              {action.busy ? <Loader2 className="animate-spin" /> : <AtSign />} {E.sendNext}
            </Button>
          </div>
          <p className="text-[12px] leading-5 text-muted-foreground">{E.nextHint}</p>
          {action.error && (
            <div className="space-y-1">
              <InlineError message={action.error} />
              <button type="button" onClick={() => { action.clear(); setStage({ kind: "current", sent: false }); }} className="cursor-pointer text-[12px] text-brand-lavender underline-offset-2 hover:underline">
                {E.startOver}
              </button>
            </div>
          )}
        </form>
      )}

      {stage.kind === "confirm" && (
        <CodeStep
          idPrefix="collective-email-next"
          to={
            <span key="email" className="font-semibold break-all">
              {stage.email}
            </span>
          }
          submitLabel={E.save}
          submitIcon={<Check />}
          onChangeAddress={() => setStage({ kind: "current", sent: false })}
          onVerify={async (code) => {
            const masked = await api.collectiveEmailChangeConfirm(code);
            setStage({ kind: "done", masked });
            onChanged(masked);
          }}
        />
      )}

      {stage.kind === "done" && (
        <div className="space-y-4 animate-panel-in">
          <div className="flex items-start gap-3 rounded-2xl bg-success/[0.05] px-4 py-4 ring-1 ring-inset ring-success/25">
            <MailCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              <p className="text-[14px] font-semibold text-foreground">{E.done}</p>
              <p className="text-[13px] leading-6 text-muted-foreground">{E.doneBody(stage.masked)}</p>
            </div>
          </div>
          <div className="flex justify-end">
            <Button onClick={onClose}>{t.collective.recovery.done}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function RecoveryEmailRow() {
  const E = t.collective.emailChange;
  const [current, setCurrent] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    api.collectiveRecoveryEmail().then(
      (masked) => alive && setCurrent(masked),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent/60 text-muted-foreground ring-1 ring-inset ring-border/60">
          <Mail className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-[12px] text-muted-foreground">{E.title}</p>
          <p className="text-[13.5px] text-foreground [overflow-wrap:anywhere]">{current ?? "—"}</p>
        </div>
      </div>
      <Button variant="tinted" size="sm" onClick={() => setOpen(true)} disabled={!current}>
        <AtSign /> {E.change}
      </Button>
      <Dialog open={open} onOpenChange={(next) => !next && setOpen(false)}>
        <DialogContent className="max-w-[600px]">
          <div className="relative min-h-0 space-y-6 overflow-y-auto px-7 pt-7 pb-6 scrollbar-thin">
            <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-violet/70 to-transparent" />
            <div className="flex items-start gap-4 pr-8">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
                <AtSign className="size-5" />
              </span>
              <div className="min-w-0 pt-0.5">
                <DialogTitle className="text-[18px]">{E.dialogTitle}</DialogTitle>
                <DialogDescription className="mt-1">{E.body}</DialogDescription>
              </div>
            </div>
            {open && current && <Flow current={current} onChanged={setCurrent} onClose={() => setOpen(false)} />}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
