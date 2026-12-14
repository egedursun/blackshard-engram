import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Loader2, Mail, MailCheck, RotateCw, ShieldCheck } from "lucide-react";

import { locale, t } from "@/i18n";
import { useAction } from "@/lib/use-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InlineError } from "@/components/ui/inline-error";

const RESEND_SECONDS = 30;

export function FieldLabel({ htmlFor, children }: { htmlFor: string; children: string }) {
  return (
    <label htmlFor={htmlFor} className="block text-[12.5px] font-medium text-muted-foreground">
      {children}
    </label>
  );
}

function useResendClock() {
  const [sentAt, setSentAt] = useState<number>(() => Date.now());
  const [sends, setSends] = useState(1);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [sentAt]);
  const wait = Math.max(0, RESEND_SECONDS - Math.floor((now - sentAt) / 1000));
  return {
    sentAt,
    sends,
    wait,
    mark: () => {
      const at = Date.now();
      setSentAt(at);
      setNow(at);
      setSends((n) => n + 1);
    },
  };
}

export interface SentText {
  first: string;
  again: (time: string) => string;
}

function SentNotice({ sends, to, sentAt, hint, text }: { sends: number; to: ReactNode; sentAt: number; hint: string; text?: SentText }) {
  const K = t.collective.key;
  const time = new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit" }).format(sentAt);
  const message = text ? (sends > 1 ? text.again(time) : text.first) : (sends > 1 ? K.resent : K.sent)(to, time);
  return (
    <div key={sends} className="flex animate-panel-in items-start gap-3 rounded-xl bg-success/[0.06] px-3.5 py-3 ring-1 ring-inset ring-success/25">
      <MailCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
      <div className="min-w-0" role="status">
        <p className="text-[13px] leading-5 text-foreground">{message}</p>
        <p className="text-[12px] leading-5 text-muted-foreground">{hint}</p>
      </div>
    </div>
  );
}

const digits = (raw: string) => raw.replace(/\D/g, "").slice(0, 6);

interface CodeStepProps {
  idPrefix: string;
  to?: ReactNode;
  sentText?: SentText;
  hint?: string;
  submitLabel?: string;
  submitIcon?: ReactNode;
  autoSubmit?: boolean;
  onSend?: () => Promise<unknown>;
  onVerify: (code: string) => Promise<unknown>;
  onChangeAddress?: () => void;
  children?: ReactNode;
  ready?: () => boolean;
  onCancel?: () => void;
}

export function CodeStep({ idPrefix, to, sentText, hint, submitLabel, submitIcon, autoSubmit = true, onSend, onVerify, onChangeAddress, children, ready, onCancel }: CodeStepProps) {
  const K = t.collective.key;
  const clock = useResendClock();
  const [code, setCode] = useState("");
  const action = useAction();
  const codeId = `${idPrefix}-code`;

  async function check(value: string) {
    if (value.length !== 6) return document.getElementById(codeId)?.focus();
    if (ready && !ready()) return;
    await action.run(() => onVerify(value));
  }

  function type(raw: string) {
    const next = digits(raw);
    setCode(next);
    if (autoSubmit && next.length === 6 && next !== code && !action.busy) void check(next);
  }

  async function resend() {
    if (clock.wait > 0 || !onSend) return;
    if (await action.run(onSend)) {
      clock.mark();
      setCode("");
    }
  }

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void check(code);
      }}
      className="space-y-3"
    >
      <SentNotice sends={clock.sends} to={to} sentAt={clock.sentAt} hint={hint ?? K.sentHint} text={sentText} />
      <FieldLabel htmlFor={codeId}>{K.code}</FieldLabel>
      <div className="flex gap-2 max-sm:flex-col">
        <Input id={codeId} autoFocus inputMode="numeric" value={code} onChange={(e) => type(e.target.value)} placeholder={K.codePlaceholder} autoComplete="one-time-code" className="font-mono tracking-[0.3em]" disabled={action.busy} />
        {!children && (
          <Button type="submit" disabled={action.busy} className="h-10 shrink-0">
            {action.busy ? <Loader2 className="animate-spin" /> : (submitIcon ?? <ShieldCheck />)} {submitLabel ?? K.verify}
          </Button>
        )}
      </div>
      {children && (
        <>
          {children}
          <div className="flex justify-end gap-2">
            {onCancel && (
              <Button type="button" variant="ghost" onClick={onCancel} disabled={action.busy} className="h-10">
                {t.common.cancel}
              </Button>
            )}
            <Button type="submit" disabled={action.busy} className="h-10">
              {action.busy ? <Loader2 className="animate-spin" /> : (submitIcon ?? <ShieldCheck />)} {submitLabel ?? K.verify}
            </Button>
          </div>
        </>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
        {onSend && (
          <button type="button" onClick={() => void resend()} disabled={action.busy || clock.wait > 0} className="flex cursor-pointer items-center gap-1.5 text-brand-lavender underline-offset-2 hover:underline disabled:cursor-default disabled:text-muted-foreground disabled:no-underline">
            <RotateCw className="size-3.5" /> {clock.wait > 0 ? K.resendIn(clock.wait) : K.resend}
          </button>
        )}
        {onChangeAddress && (
          <button type="button" onClick={onChangeAddress} disabled={action.busy} className="cursor-pointer text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
            {K.changeEmail}
          </button>
        )}
      </div>
      <InlineError message={action.error} />
    </form>
  );
}

interface EmailCodeFlowProps {
  idPrefix: string;
  emailLabel: string;
  emailHint: string;
  codeHint?: string;
  onSend: (email: string) => Promise<unknown>;
  onVerify: (email: string, code: string) => Promise<unknown>;
  onSentChange?: (sent: boolean) => void;
}

export function EmailCodeFlow({ idPrefix, emailLabel, emailHint, codeHint, onSend, onVerify, onSentChange }: EmailCodeFlowProps) {
  const K = t.collective.key;
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const action = useAction();
  const emailId = `${idPrefix}-email`;

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!email.trim()) return document.getElementById(emailId)?.focus();
    if (await action.run(() => onSend(email.trim()))) {
      setSent(true);
      onSentChange?.(true);
    }
  }

  if (sent) {
    return (
      <CodeStep
        idPrefix={idPrefix}
        to={
          <span key="email" className="font-semibold break-all">
            {email.trim()}
          </span>
        }
        hint={codeHint}
        onSend={() => onSend(email.trim())}
        onVerify={(code) => onVerify(email.trim(), code)}
        onChangeAddress={() => {
          action.clear();
          setSent(false);
          onSentChange?.(false);
        }}
      />
    );
  }

  return (
    <form onSubmit={send} className="space-y-2">
      <FieldLabel htmlFor={emailId}>{emailLabel}</FieldLabel>
      <div className="flex gap-2 max-sm:flex-col">
        <Input id={emailId} autoFocus type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={K.emailPlaceholder} autoComplete="email" disabled={action.busy} />
        <Button type="submit" disabled={action.busy} className="h-10 shrink-0">
          {action.busy ? <Loader2 className="animate-spin" /> : <Mail />} {K.sendCode}
        </Button>
      </div>
      <p className="text-[12px] leading-5 text-muted-foreground">{emailHint}</p>
      <InlineError message={action.error} />
    </form>
  );
}
