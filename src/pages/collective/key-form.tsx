import { useState, type FormEvent } from "react";
import { Check, Coins, Copy, KeyRound, Loader2, Mail, ShieldCheck, X } from "lucide-react";

import { api } from "@/lib/api";
import { t } from "@/i18n";
import { useAction } from "@/lib/use-action";
import { useCopy } from "@/components/chat/use-copy";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { InlineError } from "@/components/ui/inline-error";

function Label({ htmlFor, children }: { htmlFor: string; children: string }) {
  return (
    <label htmlFor={htmlFor} className="block text-[12.5px] font-medium text-muted-foreground">
      {children}
    </label>
  );
}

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

export function KeyForm({ onDone, onCancel }: { onDone: (created: boolean) => void; onCancel?: () => void }) {
  const K = t.collective.key;
  const [mode, setMode] = useState<"have" | "create">("have");
  const [key, setKey] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const action = useAction();

  async function useKey(e: FormEvent) {
    e.preventDefault();
    if (!key.trim()) return document.getElementById("collective-key")?.focus();
    if (await action.run(() => api.collectiveCreditKeyUse(key))) onDone(false);
  }

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (!email.trim()) return document.getElementById("collective-email")?.focus();
    if (await action.run(() => api.collectiveCreditKeyNew(email))) setSent(true);
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (code.trim().length !== 6) return document.getElementById("collective-code")?.focus();
    await action.run(async () => setCreated(await api.collectiveCreditKeyVerify(code)));
  }

  if (created) {
    return (
      <div className="space-y-3">
        <p className="text-[13px] leading-5 text-foreground">{K.created}</p>
        <div className="flex items-center gap-2 max-sm:flex-col max-sm:items-stretch">
          <div className="min-w-0 flex-1">
            <CopyableKey value={created} />
          </div>
          <Button onClick={() => onDone(true)} className="h-[46px] shrink-0 px-5">
            <Coins /> {K.create}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <Segmented value={mode} onChange={(next) => setMode(next as "have" | "create")} label={K.keyLabel} options={[{ value: "have", label: K.have }, { value: "create", label: K.create }]} disabled={action.busy} />
        {onCancel && (
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={action.busy}>
            {t.common.cancel}
          </Button>
        )}
      </div>
      {mode === "create" && !sent && <p className="text-[12.5px] leading-5 text-muted-foreground">{K.createIntro}</p>}
      {mode === "have" ? (
        <form onSubmit={useKey} className="space-y-2">
          <Label htmlFor="collective-key">{K.keyLabel}</Label>
          <div className="flex gap-2 max-sm:flex-col">
            <Input id="collective-key" value={key} onChange={(e) => setKey(e.target.value)} placeholder={K.keyPlaceholder} autoComplete="off" spellCheck={false} className="font-mono" disabled={action.busy} />
            <Button type="submit" disabled={action.busy} className="h-10 shrink-0">
              {action.busy ? <Loader2 className="animate-spin" /> : <KeyRound />} {K.use}
            </Button>
          </div>
        </form>
      ) : !sent ? (
        <form onSubmit={send} className="space-y-2">
          <Label htmlFor="collective-email">{K.email}</Label>
          <div className="flex gap-2 max-sm:flex-col">
            <Input id="collective-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" disabled={action.busy} />
            <Button type="submit" disabled={action.busy} className="h-10 shrink-0">
              {action.busy ? <Loader2 className="animate-spin" /> : <Mail />} {K.sendCode}
            </Button>
          </div>
          <p className="text-[12px] leading-5 text-muted-foreground">{K.emailHint}</p>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-2">
          <Label htmlFor="collective-code">{K.code}</Label>
          <div className="flex gap-2 max-sm:flex-col">
            <Input id="collective-code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoComplete="one-time-code" className="font-mono tracking-[0.3em]" disabled={action.busy} />
            <Button type="submit" disabled={action.busy} className="h-10 shrink-0">
              {action.busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />} {K.verify}
            </Button>
          </div>
          <button type="button" onClick={() => void send()} disabled={action.busy} className="cursor-pointer text-[12px] text-brand-lavender underline-offset-2 hover:underline disabled:opacity-50">
            {K.resend}
          </button>
        </form>
      )}
      <InlineError message={action.error} />
    </div>
  );
}
