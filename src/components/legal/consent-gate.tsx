import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, FileText, Loader2, ScrollText, ShieldCheck, type LucideIcon } from "lucide-react";

import { api, type TermsStatus } from "@/lib/api";
import { t } from "@/i18n";
import { errorText, useAction } from "@/lib/use-action";
import { Button } from "@/components/ui/button";
import { ConsentCheck } from "@/components/clone/consent-check";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { InlineError } from "@/components/ui/inline-error";
import { LegalReader, type LegalKind } from "./legal-reader";
import { LoadError } from "@/components/ui/load-error";

function parts(version: string): number[] {
  return version.split(/[.+-]/).map((p) => Number.parseInt(p, 10) || 0);
}

export function newerThan(a: string, b: string): boolean {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}

export function changesSince(accepted: string, current: string): { version: string; items: string[] }[] {
  return t.legal.changes.filter((c) => newerThan(c.version, accepted) && !newerThan(c.version, current));
}

function DocCard({ icon: Icon, title, lead, onOpen }: { icon: LucideIcon; title: string; lead: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="group flex min-w-0 cursor-pointer items-start gap-3.5 rounded-2xl bg-card/40 px-4 py-4 text-left ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-brand-violet/[0.07] hover:ring-brand-violet/35 focus-visible:ring-2 focus-visible:ring-ring">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-[14px] font-medium text-foreground">
          {title}
          <ArrowRight className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </span>
        <span className="mt-1 line-clamp-3 text-[12.5px] leading-5 text-muted-foreground">{lead}</span>
      </span>
    </button>
  );
}

function Consent({ onAccepted }: { onAccepted: (status: TermsStatus) => void }) {
  const C = t.legal.consent;
  const [checked, setChecked] = useState(false);
  const [reading, setReading] = useState<LegalKind | null>(null);
  const action = useAction();
  const link = (kind: LegalKind) => (label: string) => (
    <button
      key={kind}
      type="button"
      onClick={(e) => {
        e.preventDefault();
        setReading(kind);
      }}
      className="cursor-pointer font-medium text-brand-lavender underline underline-offset-2 hover:text-foreground"
    >
      {label}
    </button>
  );

  async function accept() {
    let status: TermsStatus | null = null;
    if (await action.run(async () => void (status = await api.termsAccept())) && status) onAccepted(status);
  }

  return (
    <div className="relative grid min-h-full place-items-center overflow-y-auto px-5 py-10 sm:px-6 sm:py-16">
      <span aria-hidden="true" className="pointer-events-none absolute -top-32 left-1/4 size-96 rounded-full bg-brand-violet/[0.12] blur-3xl" />
      <span aria-hidden="true" className="pointer-events-none absolute right-1/4 -bottom-32 size-80 rounded-full bg-brand-cyan/[0.06] blur-3xl" />
      <main className="relative w-full max-w-[640px] space-y-7">
        <div className="space-y-3">
          <span className="grid size-12 place-items-center rounded-2xl bg-gradient-to-br from-brand-violet/25 via-brand-violet/10 to-brand-cyan/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/35">
            <ScrollText className="size-5" />
          </span>
          <h1 className="text-[26px] font-semibold tracking-tight text-foreground">{C.title}</h1>
          <p className="text-[14px] leading-6 text-muted-foreground">{C.body}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <DocCard icon={FileText} title={t.legal.terms.title} lead={t.legal.terms.lead} onOpen={() => setReading("terms")} />
          <DocCard icon={ShieldCheck} title={t.legal.privacy.title} lead={t.legal.privacy.lead} onOpen={() => setReading("privacy")} />
        </div>
        <div className="space-y-4 rounded-2xl bg-card/40 px-5 py-4 ring-1 ring-inset ring-border/70">
          <ConsentCheck checked={checked} onChange={setChecked} disabled={action.busy}>
            {C.statement(link("terms"), link("privacy"))}
          </ConsentCheck>
          <InlineError message={action.error} />
          <div className="flex justify-end">
            <Button onClick={() => void accept()} disabled={!checked || action.busy} className="h-10 px-5">
              {action.busy ? <Loader2 className="animate-spin" /> : <ArrowRight />} {C.continue}
            </Button>
          </div>
        </div>
      </main>
      <LegalReader open={reading !== null} kind={reading ?? "terms"} onKindChange={setReading} onClose={() => setReading(null)} />
    </div>
  );
}

function Updated({ status, onDone }: { status: TermsStatus; onDone: (status: TermsStatus) => void }) {
  const U = t.legal.updated;
  const [reading, setReading] = useState<LegalKind | null>(null);
  const action = useAction();
  const changes = changesSince(status.acceptedVersion ?? "0", status.currentVersion);

  async function proceed() {
    let next: TermsStatus | null = null;
    if (await action.run(async () => void (next = await api.termsAccept())) && next) onDone(next);
  }

  return (
    <>
      <Dialog open>
        <DialogContent className="max-w-[560px]" hideClose onEscapeKeyDown={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
          <div className="min-h-0 space-y-5 overflow-y-auto px-7 pt-7 pb-6 scrollbar-thin">
            <div className="flex items-start gap-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
                <ScrollText className="size-5" />
              </span>
              <div className="min-w-0">
                <DialogTitle className="text-[18px]">{U.title}</DialogTitle>
                <DialogDescription className="mt-1">{U.body(status.currentVersion)}</DialogDescription>
              </div>
            </div>
            {changes.map((change) => (
              <ul key={change.version} className="space-y-1.5">
                {change.items.map((item) => (
                  <li key={item} className="flex gap-2.5 text-[13.5px] leading-6 text-foreground/90">
                    <span aria-hidden="true" className="mt-[0.6rem] size-1 shrink-0 rounded-full bg-brand-lavender/70" />
                    {item}
                  </li>
                ))}
              </ul>
            ))}
            <InlineError message={action.error} />
            <div className="flex flex-wrap justify-end gap-2 border-t border-border/60 pt-4">
              <Button variant="ghost" onClick={() => setReading("terms")}>
                <FileText /> {U.read}
              </Button>
              <Button onClick={() => void proceed()} disabled={action.busy}>
                {action.busy ? <Loader2 className="animate-spin" /> : <ArrowRight />} {U.continue}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <LegalReader open={reading !== null} kind={reading ?? "terms"} onKindChange={setReading} onClose={() => setReading(null)} />
    </>
  );
}

export function ConsentGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<TermsStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    void (async () => {
      try {
        let current = await api.termsStatus();
        const accepted = current.acceptedVersion;
        if (accepted && accepted !== current.currentVersion && changesSince(accepted, current.currentVersion).length === 0) {
          current = await api.termsAccept();
        }
        if (alive) setStatus(current);
      } catch (err) {
        if (alive) setError(errorText(err));
      }
    })();
    return () => {
      alive = false;
    };
  }, [attempt]);

  if (error) return <LoadError title={t.ui.loadError.section} detail={error} onRetry={() => setAttempt((n) => n + 1)} />;
  if (!status) {
    return (
      <div role="status" className="grid h-full place-items-center">
        <Loader2 className="size-6 animate-spin text-brand-cyan" aria-hidden="true" />
      </div>
    );
  }
  if (!status.acceptedVersion) return <Consent onAccepted={setStatus} />;
  return (
    <>
      {children}
      {status.acceptedVersion !== status.currentVersion && <Updated status={status} onDone={setStatus} />}
    </>
  );
}
