import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRightToLine, Check, ChevronRight, Copy, KeyRound, LifeBuoy, Loader2, X, type LucideIcon } from "lucide-react";

import { api } from "@/lib/api";
import { t } from "@/i18n";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useCopy } from "@/components/chat/use-copy";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InlineError } from "@/components/ui/inline-error";
import { EmailCodeFlow, FieldLabel } from "./email-code";
import { KeyRecovery } from "./key-recovery";

export function CopyableKey({ value, copyValue }: { value: string; copyValue?: string }) {
  const [copied, copy, failed] = useCopy();
  const label = failed ? t.common.copyFailed : copied ? t.common.copied : t.common.copy;
  return (
    <div className="flex items-center gap-2 rounded-xl bg-background/60 py-2 pr-2 pl-3.5 ring-1 ring-inset ring-brand-violet/30">
      <KeyRound className="size-4 shrink-0 text-brand-lavender" aria-hidden="true" />
      <code className="min-w-0 flex-1 font-mono text-[13.5px] tracking-wide break-all text-foreground select-all">{value}</code>
      <Button type="button" variant="outline" size="sm" onClick={() => copy(copyValue ?? value)} className={failed ? "shrink-0 text-destructive" : "shrink-0"}>
        {failed ? <X /> : copied ? <Check className="text-success" /> : <Copy />}
        <span role={failed ? "alert" : undefined}>{label}</span>
      </Button>
    </div>
  );
}

export type KeyAdded = "created" | "used" | "changed" | "moved";

export function KeyAddedNotice({ kind, creditKey, created, onDismiss }: { kind: KeyAdded; creditKey: string | null; created: string | null; onDismiss: () => void }) {
  return (
    <Alert tone="success" title={t.collective.key.added[kind]} onDismiss={onDismiss} className="animate-panel-in">
      {created ? (
        <div className="space-y-2.5 pt-0.5">
          <p className="text-[12.5px] leading-5 text-muted-foreground">{kind === "created" ? t.collective.key.created : t.collective.key.saveHint}</p>
          <CopyableKey value={created} />
        </div>
      ) : (
        creditKey && <code className="font-mono text-[12.5px] text-muted-foreground">{maskKey(creditKey)}</code>
      )}
    </Alert>
  );
}

export function maskKey(key: string): string {
  return key
    .split("-")
    .map((part, i, all) => (i === 0 || i === all.length - 1 ? part : "••••"))
    .join("-");
}

function Choice({ icon: Icon, title, body, accent, onClick }: { icon: LucideIcon; title: string; body: string; accent?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group flex min-w-0 cursor-pointer items-start gap-3.5 rounded-2xl px-4 py-3.5 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        accent ? "bg-brand-violet/[0.08] ring-brand-violet/40 hover:bg-brand-violet/[0.13]" : "bg-card/40 ring-border/70 hover:bg-accent/40",
      )}
    >
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl ring-1 ring-inset", accent ? "bg-brand-violet/15 text-brand-lavender ring-brand-violet/30" : "bg-accent/60 text-muted-foreground ring-border/60")}>
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-[14px] font-medium text-foreground">
          {title}
          <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </span>
        <span className="mt-0.5 block text-[12.5px] leading-5 text-muted-foreground">{body}</span>
      </span>
    </button>
  );
}

export interface KeyResult {
  key: string;
  created: boolean;
  waiting: boolean;
}

export function KeyForm({ onDone, onCancel }: { onDone: (result: KeyResult) => void; onCancel?: () => void }) {
  const K = t.collective.key;
  const [mode, setMode] = useState<"have" | "create" | "lost" | null>(null);
  const [key, setKey] = useState("");
  const action = useAction();

  async function useKey(e: FormEvent) {
    e.preventDefault();
    if (!key.trim()) return document.getElementById("collective-key")?.focus();
    let outcome: { key: string; waiting: boolean } | null = null;
    if (await action.run(async () => void (outcome = await api.collectiveCreditKeyUse(key))) && outcome) onDone({ ...(outcome as { key: string; waiting: boolean }), created: false });
  }

  function back() {
    action.clear();
    setMode(null);
  }

  if (mode === null) {
    return (
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Choice icon={KeyRound} title={K.create} body={K.createBody} accent onClick={() => setMode("create")} />
          <Choice icon={ArrowRightToLine} title={K.have} body={K.haveBody} onClick={() => setMode("have")} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => setMode("lost")} className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-brand-lavender underline-offset-2 hover:underline">
            <LifeBuoy className="size-3.5" /> {t.collective.recovery.lostLink}
          </button>
          {onCancel && (
            <Button variant="ghost" size="sm" onClick={onCancel}>
              {t.common.cancel}
            </Button>
          )}
        </div>
      </div>
    );
  }

  const title = mode === "create" ? K.create : mode === "have" ? K.have : t.collective.recovery.title;
  const Icon = mode === "create" ? KeyRound : mode === "have" ? ArrowRightToLine : LifeBuoy;

  return (
    <div className="space-y-4 rounded-2xl bg-card/30 px-4 py-4 ring-1 ring-inset ring-border/70">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-[13.5px] font-medium text-foreground">
          <Icon className="size-4 text-brand-lavender" />
          {title}
        </span>
        <Button variant="ghost" size="sm" onClick={back} disabled={action.busy}>
          <ArrowLeft /> {K.back}
        </Button>
      </div>
      {mode === "have" && (
        <form onSubmit={useKey} className="space-y-2">
          <FieldLabel htmlFor="collective-key">{K.keyLabel}</FieldLabel>
          <div className="flex gap-2 max-sm:flex-col">
            <Input id="collective-key" autoFocus value={key} onChange={(e) => setKey(e.target.value)} placeholder={K.keyPlaceholder} autoComplete="off" spellCheck={false} className="font-mono" disabled={action.busy} />
            <Button type="submit" disabled={action.busy} className="h-10 shrink-0">
              {action.busy ? <Loader2 className="animate-spin" /> : <KeyRound />} {K.use}
            </Button>
          </div>
          <InlineError message={action.error} />
        </form>
      )}
      {mode === "create" && (
        <EmailCodeFlow
          idPrefix="collective"
          emailLabel={K.email}
          emailHint={K.emailHint}
          onSend={(email) => api.collectiveCreditKeyNew(email)}
          onVerify={async (_email, code) => {
            const outcome = await api.collectiveCreditKeyVerify(code);
            onDone({ ...outcome, created: true });
          }}
        />
      )}
      {mode === "lost" && <KeyRecovery embedded onDone={(outcome) => onDone({ ...outcome, created: false })} onRenewed={(renewed) => onDone({ key: renewed.key, waiting: false, created: false })} />}
    </div>
  );
}
