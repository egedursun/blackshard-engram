import { Fragment, useEffect, useState, type FormEvent } from "react";
import { CircleCheck, Loader2, Lock, PlugZap, Server } from "lucide-react";

import { api, type CollectiveCheckout, type CollectiveServer, type CollectiveServerError, type CollectiveServerTest } from "@/lib/api";
import { t } from "@/i18n";
import { errorText } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { InlineError } from "@/components/ui/inline-error";
import { Input } from "@/components/ui/input";
import { hostOf, serverChanged, useCollectiveServer } from "./use-server";
import { Delayed, PanelSkeleton } from "@/components/ui/skeleton";

type Choice = "official" | "custom";

export function serverErrorText(error: CollectiveServerError): string {
  const E = t.collective.server.err;
  const texts: Record<CollectiveServerError, string> = { insecure: E.insecure, unreachable: E.unreachable, certificate: E.certificate, not_collective: E.notCollective, server_old: E.serverOld, app_old: E.appOld };
  return texts[error];
}

export function serverOkText(checkout: CollectiveCheckout | null): string {
  const O = t.collective.server.ok;
  if (checkout === "internal") return O.internal;
  if (checkout === "unavailable") return O.unavailable;
  return O.hosted;
}

function Option({ selected, disabled, title, note, onSelect }: { selected: boolean; disabled: boolean; title: string; note?: string; onSelect: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-lg px-3.5 py-3 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45",
        selected ? "bg-brand-violet/[0.1] ring-brand-violet/50" : "bg-background/40 ring-border/60 hover:bg-accent/40",
      )}
    >
      <span className="text-[13.5px] font-medium text-foreground">{title}</span>
      {note && <span className="text-[11.5px] text-muted-foreground">{note}</span>}
    </button>
  );
}

function initialChoice(server: CollectiveServer): Choice {
  if (!server.defaultUrl) return "custom";
  if (server.source === "user" || server.source === "env") return server.url === server.defaultUrl ? "official" : "custom";
  return "official";
}

export function CollectiveServerDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved?: () => void }) {
  const S = t.collective.server;
  const { server } = useCollectiveServer();
  const [choice, setChoice] = useState<Choice>("official");
  const [address, setAddress] = useState("");
  const [tested, setTested] = useState<{ value: string; result: CollectiveServerTest } | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !server) return;
    const first = initialChoice(server);
    setChoice(first);
    setAddress(first === "custom" && server.source !== "default" ? (server.url ?? "") : "");
    setTested(null);
    setError(null);
    setTesting(false);
    setSaving(false);
  }, [open, server]);

  const lockedByAdmin = server?.source === "env";
  const lockedBySync = !lockedByAdmin && (server?.lockedBySync.length ?? 0) > 0;
  const locked = lockedByAdmin || lockedBySync;
  const value = choice === "official" ? (server?.defaultUrl ?? "") : address.trim();
  const result = tested && tested.value === value ? tested.result : null;
  const canSave = Boolean(result?.ok) && !testing && !saving;

  function pick(next: Choice) {
    setChoice(next);
    setTested(null);
    setError(null);
    if (next === "custom") window.setTimeout(() => document.getElementById("collective-server-address")?.focus(), 0);
  }

  async function test(e?: FormEvent) {
    e?.preventDefault();
    if (!value) return document.getElementById("collective-server-address")?.focus();
    setTesting(true);
    setError(null);
    try {
      const next = await api.collectiveServerTest(value);
      setTested({ value, result: next });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      serverChanged(await api.collectiveServerSet(choice === "official" ? null : value));
      onSaved?.();
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  const names = server?.lockedBySync ?? [];

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !saving && onClose()}>
      <DialogContent className="max-w-[560px]">
        <div className="relative min-h-0 overflow-y-auto px-7 pt-7 pb-6 scrollbar-thin">
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-violet/70 to-transparent" />
          <div className="flex items-start gap-4 pr-8">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
              <Server className="size-5" />
            </span>
            <div className="min-w-0 pt-0.5">
              <DialogTitle className="text-[18px]">{S.title}</DialogTitle>
              <DialogDescription className="mt-1">{S.description}</DialogDescription>
            </div>
          </div>

          {!server ? (
            <Delayed>
              <PanelSkeleton lines={3} className="mt-6" />
            </Delayed>
          ) : (
            <form onSubmit={(e) => void test(e)} className="mt-6 space-y-4">
              {server.defaultUrl && (
                <div role="radiogroup" aria-label={S.title} className="grid gap-2">
                  <Option selected={choice === "official"} disabled={locked || testing || saving} title={S.official} note={hostOf(server.defaultUrl)} onSelect={() => pick("official")} />
                  <Option selected={choice === "custom"} disabled={locked || testing || saving} title={S.custom} onSelect={() => pick("custom")} />
                </div>
              )}

              {choice === "custom" && (
                <div className="space-y-1.5">
                  {!server.defaultUrl && (
                    <label htmlFor="collective-server-address" className="block text-[12.5px] font-medium text-muted-foreground">
                      {S.custom}
                    </label>
                  )}
                  <Input
                    id="collective-server-address"
                    value={address}
                    onChange={(e) => {
                      setAddress(e.target.value);
                      setTested(null);
                      setError(null);
                    }}
                    placeholder={S.placeholder}
                    aria-label={server.defaultUrl ? S.custom : undefined}
                    inputMode="url"
                    autoComplete="off"
                    spellCheck={false}
                    disabled={locked || testing || saving}
                    className={cn("h-10 animate-panel-in", locked && "opacity-45")}
                  />
                </div>
              )}

              {lockedByAdmin && (
                <div className="flex items-start gap-3 rounded-xl bg-background/30 px-4 py-3 ring-1 ring-inset ring-border/60">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent/60 text-muted-foreground ring-1 ring-inset ring-border/60">
                    <Lock className="size-4" aria-hidden="true" />
                  </span>
                  <p className="min-w-0 self-center text-[13px] leading-5 text-foreground">{S.lockedByAdmin}</p>
                </div>
              )}

              {lockedBySync && (
                <Alert tone="warning">
                  <p className="text-[13px] leading-6">
                    {S.lockedBySync(
                      <Fragment key="names">
                        {names.map((name, i) => (
                          <Fragment key={`${name}-${i}`}>
                            {i > 0 && ", "}
                            <span className="font-medium text-foreground">{name}</span>
                          </Fragment>
                        ))}
                      </Fragment>,
                    )}
                  </p>
                </Alert>
              )}

              {!locked && (
                <div className="space-y-2">
                  <Button type="submit" variant="outline" disabled={testing || saving || !value}>
                    {testing ? <Loader2 className="animate-spin" /> : <PlugZap />} {S.test}
                  </Button>
                  {result?.ok && (
                    <p role="status" className="flex items-start gap-1.5 text-[12.5px] leading-5 text-success">
                      <CircleCheck className="mt-[3px] size-3.5 shrink-0" aria-hidden="true" />
                      {serverOkText(result.checkout)}
                    </p>
                  )}
                  {result && !result.ok && result.error && <InlineError message={serverErrorText(result.error)} />}
                  <InlineError message={error} />
                </div>
              )}
            </form>
          )}

          <div className="mt-6 flex justify-end gap-2 border-t border-border/60 pt-4 max-sm:flex-col-reverse max-sm:[&>button]:w-full">
            {locked ? (
              <Button variant="outline" onClick={onClose}>
                {t.common.close}
              </Button>
            ) : (
              <>
                <Button variant="ghost" onClick={onClose} disabled={saving}>
                  {t.common.cancel}
                </Button>
                <Button onClick={() => void save()} disabled={!canSave}>
                  {saving && <Loader2 className="animate-spin" />} {S.save}
                </Button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
