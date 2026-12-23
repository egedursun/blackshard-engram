import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, ArrowRight, Cable, CheckCircle2, ChevronDown, CircleDashed, KeyRound, Loader2, Pencil, Plus, Trash2 } from "lucide-react";

import type { CheckState, ConnectionSecret, SetupChecks, SetupConnection, Text } from "../protocol";
import { Alert } from "../ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { ValueRow } from "../ui/copy-value";
import { ShardMark } from "../ui/icons";
import { InlineError } from "../ui/inline-error";
import { Input } from "../ui/input";
import { Tip } from "../ui/tip";
import { cn } from "../ui/utils";
import { ApiError } from "./client";
import { useController, usePanel, useTr } from "./hooks";
import { say, t, type Key } from "./strings";

export const CHECK_EVERY_MS = 3_000;

function errorText(e: unknown): Text | null {
  return e instanceof ApiError ? e.text : null;
}

function useSay() {
  const lang = usePanel((p) => p.ui.lang);
  return (text: Text | null) => say(lang, text);
}

function ConnectionForm({ initial, submitLabel, onSubmit, onCancel }: { initial?: { name: string; base_url: string }; submitLabel: string; onSubmit: (name: string, base_url: string) => Promise<void>; onCancel?: () => void }) {
  const tr = useTr();
  const speak = useSay();
  const fallback = usePanel((p) => p.ui.setup?.default_base_url ?? "http://127.0.0.1:7731");
  const [name, setName] = useState(initial?.name ?? "");
  const [address, setAddress] = useState(initial?.base_url ?? fallback);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Text | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(name, address);
    } catch (err) {
      setError(errorText(err) ?? { code: "internal", tr: t("tr", "somethingWrong"), en: t("en", "somethingWrong") });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form data-connection-form onSubmit={(e) => void submit(e)} className="space-y-3 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/60">
      <label className="block space-y-1.5">
        <span className="block text-[12px] font-medium text-foreground/85">{tr("connectionName")}</span>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("connectionNamePlaceholder")} maxLength={60} autoFocus={!initial} name="name" />
      </label>
      <label className="block space-y-1.5">
        <span className="block text-[12px] font-medium text-foreground/85">{tr("connectionAddress")}</span>
        <Input value={address} onChange={(e) => setAddress(e.target.value)} className="font-mono text-[13px]" spellCheck={false} name="address" />
        <span className="block text-[12px] leading-5 text-muted-foreground">{tr("connectionAddressHint")}</span>
      </label>
      <InlineError message={error ? speak(error) : null} />
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
            {tr("cancel")}
          </Button>
        )}
        <Button type="submit" size="sm" disabled={busy || !name.trim()}>
          {busy ? <Loader2 className="animate-spin" /> : initial ? null : <Plus />} {busy && !initial ? tr("adding") : submitLabel}
        </Button>
      </div>
    </form>
  );
}

export function SecretCard({ secret }: { secret: ConnectionSecret }) {
  const tr = useTr();
  return (
    <div data-secret className="space-y-3">
      <div className="flex items-center gap-2">
        <KeyRound className="size-4 text-brand-lavender" />
        <h3 className="text-[13.5px] font-semibold text-foreground">{tr("secretTitle")}</h3>
      </div>
      <div className="space-y-1.5">
        <ValueRow label={tr("mcpAddress")} value={secret.mcp_url} />
        <ValueRow label={tr("headerName")} value={secret.header_name} />
        <ValueRow label={tr("headerValue")} value={secret.header_value} secret />
      </div>
      <Alert tone="warning" className="px-3.5 py-2.5">
        {tr("secretOnce")}
      </Alert>
    </div>
  );
}

const STATE: Record<CheckState, { key: Key; icon: typeof CheckCircle2; className: string }> = {
  ok: { key: "stepOk", icon: CheckCircle2, className: "text-success" },
  waiting: { key: "stepWaiting", icon: CircleDashed, className: "text-muted-foreground" },
  failed: { key: "stepFailed", icon: AlertTriangle, className: "text-warning" },
};

function Step({ n, state, title, detail }: { n: number; state: CheckState | null; title: string; detail: string }) {
  const tr = useTr();
  const look = state ? STATE[state] : null;
  const Icon = look?.icon ?? Loader2;
  return (
    <li data-step={n} data-state={state ?? "checking"} className="flex items-start gap-3 px-4 py-3">
      <span className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full ring-1 ring-inset", state === "ok" ? "bg-success/10 ring-success/30" : state === "failed" ? "bg-warning/10 ring-warning/30" : "bg-background/60 ring-border")}>
        <Icon className={cn("size-3.5", look?.className ?? "animate-spin text-muted-foreground")} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-[13px] font-medium text-foreground">
            <span className="mr-1.5 text-muted-foreground tabular-nums">{n}.</span>
            {title}
          </p>
          {look && <span className={cn("shrink-0 text-[11.5px] font-medium", look.className)}>{tr(look.key)}</span>}
        </div>
        <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground [overflow-wrap:anywhere]">{detail}</p>
      </div>
    </li>
  );
}

export function Checklist({ connection, mcpUrl, titled = true }: { connection: SetupConnection; mcpUrl: string; titled?: boolean }) {
  const c = useController();
  const tr = useTr();
  const [checks, setChecks] = useState<SetupChecks | null>(null);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = async () => {
      try {
        const next = await c.api.checks(connection.connection_id);
        if (live) setChecks(next);
      } catch {
        if (live) setChecks(null);
      }
      if (live) timer = setTimeout(() => void run(), CHECK_EVERY_MS);
    };
    void run();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [c, connection.connection_id, connection.base_url]);
  const url = connection.base_url;
  return (
    <div data-checklist className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        {titled && <h3 className="text-[13.5px] font-semibold text-foreground">{tr("checklist")}</h3>}
        <span className="text-[11.5px] text-muted-foreground">{tr("checklistHint")}</span>
      </div>
      <ol className="divide-y divide-border/60 overflow-hidden rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
        <Step n={1} state={checks?.api ?? null} title={tr("stepApi")} detail={checks?.api === "ok" ? tr("stepApiOk", { url }) : tr("stepApiFix", { url })} />
        <Step n={2} state={checks?.mcp ?? null} title={tr("stepMcp")} detail={checks?.mcp === "ok" ? tr("stepMcpOk") : tr("stepMcpFix", { mcp: mcpUrl })} />
        <Step
          n={3}
          state={checks?.hooks ?? null}
          title={tr("stepHooks")}
          detail={checks?.hooks === "ok" ? tr("stepHooksOk", { n: checks.hook_protocol }) : checks?.hook_state === "reconnect" ? tr("stepHooksReconnect") : tr("stepHooksFix")}
        />
        <Step n={4} state={checks?.person ?? null} title={tr("stepPerson")} detail={checks?.person === "ok" ? tr("stepPersonOk") : (checks?.keys ?? 0) > 0 ? tr("stepPersonWait") : tr("stepPersonFix")} />
      </ol>
    </div>
  );
}

function Confirm({ open, title, body, action, tone = "destructive", onConfirm, onClose }: { open: boolean; title: string; body: string; action: string; tone?: "destructive" | "default"; onConfirm: () => void; onClose: () => void }) {
  const tr = useTr();
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tr("cancel")}</AlertDialogCancel>
          <AlertDialogAction tone={tone} onClick={onConfirm}>
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ConnectionCard({ connection, mcpUrl, fresh, onChanged }: { connection: SetupConnection; mcpUrl: string; fresh: ConnectionSecret | null; onChanged: (secret?: ConnectionSecret) => void }) {
  const c = useController();
  const tr = useTr();
  const speak = useSay();
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(fresh !== null);
  const [ask, setAsk] = useState<"secret" | "remove" | null>(null);
  const [secret, setSecret] = useState<ConnectionSecret | null>(fresh);
  const [error, setError] = useState<Text | null>(null);
  const inUse = connection.worlds > 0;
  const renew = async () => {
    setAsk(null);
    try {
      const next = await c.api.newSecret(connection.connection_id);
      setSecret(next);
      setOpen(true);
    } catch (e) {
      setError(errorText(e));
    }
  };
  const remove = async () => {
    setAsk(null);
    try {
      await c.api.removeConnection(connection.connection_id);
      onChanged();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <li data-connection={connection.connection_id} className="rounded-xl bg-background/30 ring-1 ring-inset ring-border/70">
      <div className="flex items-start gap-3 px-4 pt-3.5 pb-2">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-violet/30 to-brand-cyan/20 text-brand-lavender ring-1 ring-inset ring-white/10">
          <Cable className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-medium text-foreground">{connection.name}</p>
          <p className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted-foreground">
            <code className="truncate font-mono">{connection.base_url}</code>
            <span aria-hidden="true">·</span>
            <span className="shrink-0">{inUse ? tr("worldsOn", { n: connection.worlds }) : tr("noWorlds")}</span>
          </p>
        </div>
      </div>
      <div className="flex items-center gap-0.5 pr-3 pb-2.5 pl-[58px]">
        <Button type="button" variant="ghost" size="sm" className="-ml-2 h-8 gap-1.5 text-[12px] text-muted-foreground hover:text-foreground" onClick={() => setEditing((v) => !v)}>
          <Pencil className="size-3.5" /> {tr("edit")}
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-[12px] text-muted-foreground hover:text-foreground" onClick={() => setAsk("secret")}>
          <KeyRound className="size-3.5" /> {tr("newSecret")}
        </Button>
        <Tip content={inUse ? tr("connectionInUse") : tr("remove")}>
          <Button type="button" variant="ghost" size="sm" aria-label={tr("remove")} className="h-8 gap-1.5 text-[12px] text-muted-foreground hover:text-destructive" onClick={() => setAsk("remove")} disabled={inUse}>
            <Trash2 className="size-3.5" /> {tr("remove")}
          </Button>
        </Tip>
      </div>
      {error && <InlineError message={speak(error)} className="px-4 pb-3" />}
      {editing && (
        <div className="px-4 pb-4">
          <ConnectionForm
            initial={{ name: connection.name, base_url: connection.base_url }}
            submitLabel={tr("save")}
            onCancel={() => setEditing(false)}
            onSubmit={async (name, base_url) => {
              await c.api.editConnection(connection.connection_id, { name, base_url });
              setEditing(false);
              onChanged();
            }}
          />
        </div>
      )}
      <div className="border-t border-border/60">
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full cursor-pointer items-center gap-1.5 px-4 py-2.5 text-left text-[12px] font-medium text-brand-lavender outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          {tr("checklist")}
          <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
        </button>
        {open && (
          <div className="space-y-5 px-4 pb-4">
            {secret && <SecretCard secret={secret} />}
            <Checklist connection={connection} mcpUrl={mcpUrl} titled={false} />
          </div>
        )}
      </div>
      <Confirm open={ask === "secret"} title={tr("newSecretTitle")} body={tr("newSecretBody")} action={tr("newSecret")} tone="default" onConfirm={() => void renew()} onClose={() => setAsk(null)} />
      <Confirm open={ask === "remove"} title={tr("removeConnectionTitle")} body={tr("removeConnectionBody")} action={tr("remove")} onConfirm={() => void remove()} onClose={() => setAsk(null)} />
    </li>
  );
}

export function Connections() {
  const c = useController();
  const tr = useTr();
  const setup = usePanel((p) => p.ui.setup);
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState<ConnectionSecret | null>(null);
  if (!setup) return null;
  const changed = () => {
    void c.loadSetup();
    void c.refreshConnections();
  };
  return (
    <div data-connections className="space-y-4">
      <p className="text-[12.5px] leading-5 text-muted-foreground">{tr("connectionsHint")}</p>
      <ul className="space-y-3">
        {setup.connections.map((conn) => (
          <ConnectionCard key={conn.connection_id} connection={conn} mcpUrl={setup.mcp_url} fresh={fresh?.connection.connection_id === conn.connection_id ? fresh : null} onChanged={changed} />
        ))}
      </ul>
      {adding ? (
        <ConnectionForm
          submitLabel={tr("add")}
          onCancel={() => setAdding(false)}
          onSubmit={async (name, base_url) => {
            const secret = await c.api.addConnection({ name, base_url });
            setFresh(secret);
            setAdding(false);
            changed();
          }}
        />
      ) : (
        <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
          <Plus /> {tr("addConnection")}
        </Button>
      )}
    </div>
  );
}

export function FirstRun() {
  const c = useController();
  const tr = useTr();
  const setup = usePanel((p) => p.ui.setup);
  const [secret, setSecret] = useState<ConnectionSecret | null>(null);
  const connection = secret ? (setup?.connections.find((x) => x.connection_id === secret.connection.connection_id) ?? secret.connection) : null;
  return (
    <div data-first-run className="min-h-0 flex-1 overflow-y-auto px-6 pt-10 pb-8 scrollbar-thin">
      <div className="mx-auto max-w-[480px]">
        <div className="flex flex-col items-center text-center">
          <span className="relative grid size-16 place-items-center">
            <span className="absolute inset-0 rounded-2xl bg-gradient-to-br from-brand-violet/45 to-brand-cyan/30 blur-lg" />
            <span className="relative grid size-16 place-items-center rounded-2xl bg-card ring-1 ring-inset ring-white/10">
              <ShardMark className="h-10 w-auto" />
            </span>
          </span>
          <h2 className="mt-5 text-[21px] font-semibold tracking-tight text-foreground">{tr("setupTitle")}</h2>
          <p className="mt-2 text-[13.5px] leading-6 text-muted-foreground">{tr("setupBody")}</p>
        </div>
        <div className="mt-8 space-y-6">
          {!secret || !connection ? (
            <ConnectionForm
              submitLabel={tr("addConnection")}
              onSubmit={async (name, base_url) => {
                const next = await c.api.addConnection({ name, base_url });
                setSecret(next);
                void c.loadSetup();
              }}
            />
          ) : (
            <>
              <SecretCard secret={secret} />
              <Checklist connection={connection} mcpUrl={secret.mcp_url} />
              <div className="flex justify-end">
                <Button onClick={() => void c.toLogin(null)}>
                  {tr("continueToSignIn")} <ArrowRight />
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
