import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, ArrowRight, Cable, Check, CheckCircle2, CircleDashed, Copy, KeyRound, Loader2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";

import type { ApiCheck, CheckState, ConnectionSecret, ServiceState, SetupChecks, SetupConnection, Text } from "../protocol";
import { Alert } from "../ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { useCopy } from "../ui/chat/use-copy";
import { ValueRow } from "../ui/copy-value";
import { Disclosure } from "../ui/disclosure";
import { WorldMark } from "../ui/icons";
import { InlineError } from "../ui/inline-error";
import { Input } from "../ui/input";
import { PasswordInput } from "../ui/password-input";
import { ShowMoreButton } from "../ui/show-more";
import { Tip } from "../ui/tip";
import { cn } from "../ui/utils";
import { ApiError } from "./client";
import { EngramAvatar } from "../ui/engram-avatar";
import { useController, usePanel, useTr } from "./hooks";
import { aboutEngram, avatarSeed } from "./engram";
import { say, t, type Key } from "./strings";

export const CHECK_EVERY_MS = 3_000;

function EngramRow({ connection, mcp }: { connection: SetupConnection; mcp?: ServiceState }) {
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const e = connection.engram;
  const off = mcp === "off";
  return (
    <div data-setup-engram={off ? "mcp_off" : e ? "known" : "later"} className="flex items-center gap-3 rounded-xl bg-background/40 px-3.5 py-3 ring-1 ring-inset ring-border/60">
      {e ? (
        <EngramAvatar name={e.name} photo={e.photo} seed={avatarSeed(null, connection.connection_id)} className="size-10 rounded-xl text-[15px]" />
      ) : (
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl border border-dashed border-border text-[15px] font-semibold text-muted-foreground">?</span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[11.5px] text-muted-foreground">{tr("engramWho")}</p>
        {e ? (
          <p className="flex min-w-0 items-baseline gap-1.5">
            <span className="truncate text-[13.5px] font-semibold text-foreground">{e.name}</span>
            <span className="truncate text-[11.5px] text-muted-foreground">{aboutEngram(e, lang)}</span>
          </p>
        ) : (
          !off && <p className="text-[12.5px] leading-5 text-foreground/80">{tr("engramLater")}</p>
        )}
        {off && (
          <p data-engram-mcp-off className="mt-0.5 flex items-start gap-1.5 text-[12.5px] leading-5 text-warning">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>{tr("engramMcpOff")}</span>
          </p>
        )}
      </div>
    </div>
  );
}

function errorText(e: unknown): Text | null {
  return e instanceof ApiError ? e.text : null;
}

function useSay() {
  const lang = usePanel((p) => p.ui.lang);
  return (text: Text | null) => say(lang, text);
}

export const KEY_CODES: readonly string[] = ["key_needed", "key_refused", "key_expired"];
const KEY_NEEDED: readonly string[] = ["key_needed"];

function ConnectionForm({ initial, connectionId, submitLabel, onSubmit, onCancel, primary = false }: { initial?: { name: string; base_url: string }; connectionId?: number; submitLabel: string; onSubmit: (name: string, base_url: string, api_key?: string) => Promise<void>; onCancel?: () => void; primary?: boolean }) {
  const c = useController();
  const tr = useTr();
  const speak = useSay();
  const fallback = usePanel((p) => p.ui.setup?.default_base_url ?? "http://127.0.0.1:7731");
  const [name, setName] = useState(initial?.name ?? "");
  const [address, setAddress] = useState(initial?.base_url ?? fallback);
  const [key, setKey] = useState<string | null>(null);
  const [stored, setStored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Text | null>(null);
  const ids = useId();
  const askKey = async () => {
    if (key !== null || connectionId === undefined) return;
    const saved = await c.storedKey(connectionId);
    setStored(Boolean(saved));
    setKey(saved ?? "");
  };
  const send = async (api_key: string | undefined): Promise<Text | null> => {
    try {
      await onSubmit(name, address, api_key);
      return null;
    } catch (err) {
      return errorText(err) ?? { code: "internal", tr: t("tr", "somethingWrong"), en: t("en", "somethingWrong") };
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    const typed = key?.trim() || undefined;
    let said = await send(typed);
    if (said && KEY_NEEDED.includes(said.code) && !typed && connectionId !== undefined) {
      const saved = await c.storedKey(connectionId);
      if (saved) said = await send(saved);
    }
    setError(said);
    if (said && KEY_CODES.includes(said.code)) await askKey();
    setBusy(false);
  };
  return (
    <form data-connection-form onSubmit={(e) => void submit(e)} className={cn("space-y-4", primary ? "" : "rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/60")}>
      <div className="space-y-1.5">
        <label htmlFor={`${ids}-name`} className="block text-[12.5px] font-medium text-foreground/90">
          {tr("connectionName")}
        </label>
        <Input id={`${ids}-name`} value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("connectionNamePlaceholder")} maxLength={60} autoFocus={!initial} name="name" required aria-describedby={`${ids}-name-hint`} />
        <p id={`${ids}-name-hint`} className="text-[12px] leading-5 text-muted-foreground">
          {tr("connectionNameHint")}
        </p>
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${ids}-address`} className="block text-[12.5px] font-medium text-foreground/90">
          {tr("connectionAddress")}
        </label>
        <Input id={`${ids}-address`} value={address} onChange={(e) => setAddress(e.target.value)} className="font-mono text-[13px]" spellCheck={false} name="address" aria-describedby={`${ids}-address-hint`} />
        <p id={`${ids}-address-hint`} className="text-[12px] leading-5 text-muted-foreground">
          {tr("connectionAddressHint")}
        </p>
      </div>
      {key !== null && (
        <div data-connection-key className="space-y-1.5">
          <label htmlFor={`${ids}-key`} className="block text-[12.5px] font-medium text-foreground/90">
            {tr("editKey")}
          </label>
          <PasswordInput id={`${ids}-key`} value={key} onChange={(e) => setKey(e.target.value)} className="font-mono text-[13px]" spellCheck={false} autoComplete="off" name="api_key" autoFocus={!stored} aria-describedby={`${ids}-key-hint`} />
          <p id={`${ids}-key-hint`} className="text-[12px] leading-5 text-muted-foreground">
            {stored ? tr("editKeyStored") : tr("editKeyAsk")}
          </p>
        </div>
      )}
      <InlineError message={error ? speak(error) : null} />
      <div className={cn("flex gap-2", primary ? "flex-col" : "justify-end")}>
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
            {tr("cancel")}
          </Button>
        )}
        <Button type="submit" size={primary ? "default" : "sm"} className={cn(primary && "h-10 w-full")} disabled={busy || !name.trim()}>
          {busy ? <Loader2 className="animate-spin" /> : initial ? null : <Plus />} {busy && !initial ? tr("adding") : submitLabel}
        </Button>
      </div>
    </form>
  );
}

export const SERVICE_NAME = "Engram World";

export function blackShardConfig(secret: Pick<ConnectionSecret, "mcp_url" | "header_name" | "header_value">): string {
  return JSON.stringify({ mcpServers: { [SERVICE_NAME]: { url: secret.mcp_url, headers: { [secret.header_name]: secret.header_value } } } }, null, 2);
}

function hidden(value: string): string {
  const [scheme, ...rest] = value.split(" ");
  const token = rest.length ? rest.join(" ") : scheme;
  const shown = `${"•".repeat(10)}${token.slice(-4)}`;
  return rest.length ? `${scheme} ${shown}` : shown;
}

const LOOPBACK = ["127.0.0.1", "localhost", "[::1]"];

export function formNoteKey(mcpUrl: string): Key {
  try {
    const url = new URL(mcpUrl);
    if (url.protocol === "https:") return "formNoteTls";
    return LOOPBACK.includes(url.hostname) ? "formNote" : "formNoteOpen";
  } catch {
    return "formNote";
  }
}

export function SecretCard({ secret, renewed = false }: { secret: ConnectionSecret; renewed?: boolean }) {
  const tr = useTr();
  const [copied, copy, failed] = useCopy();
  const [once, setOnce] = useState(false);
  useEffect(() => {
    if (copied) setOnce(true);
  }, [copied]);
  const config = blackShardConfig(secret);
  const preview = blackShardConfig({ ...secret, header_value: hidden(secret.header_value) });
  return (
    <section data-secret className="space-y-3.5 rounded-2xl bg-card/50 p-4 ring-1 ring-inset ring-border/70">
      <div className="flex items-start gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
          <KeyRound className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 className="text-[13.5px] font-semibold text-foreground">{tr("secretTitle")}</h3>
          <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">{renewed ? tr("secretRenewed") : tr("secretWhere")}</p>
        </div>
      </div>
      <Button type="button" data-copy-config onClick={() => copy(config)} className="h-10 w-full">
        {copied ? <Check /> : <Copy />} {tr("copyForBlackShard")}
      </Button>
      <p data-copy-state aria-live="polite" className={cn("-mt-1.5 text-center text-[12px] leading-5", failed ? "text-destructive" : "text-success", !once && !failed && "sr-only")}>
        {failed ? tr("configCopyFailed") : once ? tr("configCopied") : ""}
      </p>
      <pre data-config-preview data-selectable aria-label={tr("configPreview")} className="overflow-x-auto rounded-xl bg-background/60 px-3.5 py-3 font-mono text-[11.5px] leading-[1.6] text-foreground/90 ring-1 ring-inset ring-border/60 scrollbar-thin">
        <code>{preview}</code>
      </pre>
      <Disclosure label={tr("formTitle")} tone="muted">
        <div data-form-fields className="space-y-2">
          <p data-form-note className="text-[12px] leading-5 text-muted-foreground">{tr(formNoteKey(secret.mcp_url))}</p>
          <div className="space-y-1.5">
            <ValueRow label={tr("formName")} value={SERVICE_NAME} />
            <ValueRow label={tr("formUrl")} value={secret.mcp_url} nowrap />
            <ValueRow label={tr("formHeader")} value={secret.header_name} />
            <ValueRow label={tr("formValue")} value={secret.header_value} secret />
          </div>
        </div>
      </Disclosure>
      <Alert tone="warning" className="px-3.5 py-2.5">
        {tr("secretOnce")}
      </Alert>
    </section>
  );
}

const STATE: Record<CheckState, { key: Key; icon: typeof CheckCircle2; className: string; pill: string }> = {
  ok: { key: "stepOk", icon: CheckCircle2, className: "text-success", pill: "bg-success/10 text-success ring-success/25" },
  waiting: { key: "stepWaiting", icon: CircleDashed, className: "text-muted-foreground", pill: "bg-accent text-muted-foreground ring-border" },
  failed: { key: "stepFailed", icon: AlertTriangle, className: "text-warning", pill: "bg-warning/10 text-warning ring-warning/25" },
};

function Step({ n, state, title, detail, more, always = false }: { n: number; state: CheckState | null; title: string; detail: string; more?: string; always?: boolean }) {
  const tr = useTr();
  const look = state ? STATE[state] : null;
  const Icon = look?.icon ?? Loader2;
  return (
    <li data-step={n} data-state={state ?? "checking"} className="relative flex items-start gap-3 px-4 py-3.5">
      <span className={cn("mt-px grid size-6 shrink-0 place-items-center rounded-full ring-1 ring-inset transition-colors", state === "ok" ? "bg-success/10 ring-success/30" : state === "failed" ? "bg-warning/10 ring-warning/30" : "bg-background/60 ring-border")}>
        <Icon className={cn("size-3.5", look?.className ?? "animate-spin text-muted-foreground")} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className="text-[13px] leading-5 font-medium text-foreground">
            <span className="mr-1.5 text-muted-foreground tabular-nums">{n}.</span>
            {title}
          </p>
          {look && <span className={cn("shrink-0 rounded-full px-2 py-px text-[11px] font-medium ring-1 ring-inset", look.pill)}>{tr(look.key)}</span>}
        </div>
        <p data-step-detail className={cn("mt-0.5 text-[12.5px] leading-5 [overflow-wrap:anywhere]", state === "ok" ? "text-muted-foreground" : "text-foreground/85")}>
          {detail}
        </p>
        {more && (always || state !== "ok") && (
          <Disclosure label={tr("showHow")} openLabel={tr("hideHow")} className="mt-1">
            <p data-step-more className="rounded-lg bg-background/50 px-3 py-2 text-[12px] leading-5 text-muted-foreground ring-1 ring-inset ring-border/60 [overflow-wrap:anywhere]">
              {more}
            </p>
          </Disclosure>
        )}
      </div>
    </li>
  );
}

function Ago({ at }: { at: number }) {
  const tr = useTr();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const n = Math.max(0, Math.round((now - at) / 1000));
  return <>{n < 3 ? tr("checkedJustNow") : tr("checkedAgo", { n })}</>;
}

export function signedIn(checks: SetupChecks | null): CheckState | null {
  if (!checks) return null;
  if (checks.keys_refused) return "failed";
  return checks.person === "ok" || checks.keys > 0 ? "ok" : checks.person;
}

export function done(checks: SetupChecks | null): number {
  if (!checks) return 0;
  return [checks.api, checks.mcp, checks.hooks, signedIn(checks)].filter((s) => s === "ok").length;
}

export function useChecks(id: number, address: string, enabled = true) {
  const c = useController();
  const [checks, setChecks] = useState<SetupChecks | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  const forced = useRef(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = async () => {
      setBusy(true);
      const now = forced.current;
      forced.current = false;
      try {
        const next = await c.api.checks(id, now);
        if (!live) return;
        setChecks(next);
        setFailed(false);
      } catch {
        if (live) setFailed(true);
      }
      if (!live) return;
      setBusy(false);
      setAt(Date.now());
      timer = setTimeout(() => void run(), CHECK_EVERY_MS);
    };
    void run();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [c, id, address, round, enabled]);
  const again = () => {
    forced.current = true;
    setRound((n) => n + 1);
  };
  return { checks, at, failed, busy, again };
}

const API_TEXT: Record<ApiCheck, Key> = {
  ready: "apiReady",
  on: "apiOn",
  no_model: "apiNoModel",
  signed_out: "apiSignedOut",
  other_profile: "apiOtherProfile",
  key_expired: "apiKeyExpired",
  openai_off: "apiOpenaiOff",
  wrong_address: "apiWrongAddress",
  unreachable: "apiUnreachable",
};

export function apiDetail(checks: SetupChecks | null, tr: ReturnType<typeof useTr>, url: string): string {
  if (!checks) return tr("offlineChecking");
  const reachable = checks.api_detail === "ready" || checks.api_detail === "on";
  if (reachable && checks.blackshard_mcp === "off") return tr("apiMcpOff", { url });
  return tr(API_TEXT[checks.api_detail], { url });
}

export function personDetail(checks: SetupChecks | null, tr: ReturnType<typeof useTr>, connection: SetupConnection): string {
  if (!checks) return tr("offlineChecking");
  if (checks.keys_refused) return tr("stepPersonRefused");
  if (signedIn(checks) === "ok") return connection.engram ? tr("stepPersonOkNamed", { name: connection.engram.name }) : tr("stepPersonOk");
  return tr("stepPersonFix");
}

export function hooksDetail(checks: SetupChecks | null, tr: ReturnType<typeof useTr>): string {
  if (!checks) return tr("offlineChecking");
  const theirs = checks.blackshard_hook_protocol;
  if (theirs != null && theirs !== checks.hook_protocol) return tr("stepHooksMismatch", { theirs, ours: checks.hook_protocol });
  if (checks.hook_state === "linked") return theirs == null ? tr("stepHooksUnsaid") : tr("stepHooksOk", { n: theirs });
  if (checks.hook_state === "reconnect") return tr("stepHooksReconnect");
  return tr("stepHooksFix");
}

export function Checklist({ connection, titled = true, live }: { connection: SetupConnection; titled?: boolean; live?: ReturnType<typeof useChecks> }) {
  const tr = useTr();
  const own = useChecks(connection.connection_id, connection.base_url, !live);
  const { checks, at, failed, busy, again } = live ?? own;
  const url = connection.base_url;
  const count = done(checks);
  return (
    <section data-checklist className="space-y-3">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          {titled ? <h3 className="text-[13.5px] font-semibold text-foreground">{tr("checklist")}</h3> : <span />}
          <span data-progress className="text-[12px] font-medium text-foreground/85 tabular-nums">
            {tr("progress", { n: count })}
          </span>
        </div>
        <div role="progressbar" aria-label={tr("checklist")} aria-valuemin={0} aria-valuemax={4} aria-valuenow={count} className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-gradient-to-r from-brand-violet to-brand-cyan transition-[width] duration-500 ease-out motion-reduce:transition-none" style={{ width: `${(count / 4) * 100}%` }} />
        </div>
        <div className="flex items-center justify-between gap-3 text-[11.5px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5" aria-live="polite">
            <span className={cn("size-1.5 rounded-full", failed ? "bg-warning" : "bg-success animate-pulse motion-reduce:animate-none")} aria-hidden="true" />
            {failed ? tr("checksFailed") : at ? <Ago at={at} /> : tr("offlineChecking")}
          </span>
          <Button type="button" variant="ghost" size="sm" className="-mr-2 h-7 gap-1.5 px-2 text-[12px]" onClick={again} disabled={busy}>
            <RefreshCw className={cn("size-3.5", busy && "animate-spin")} /> {tr("checkNow")}
          </Button>
        </div>
      </div>
      <ol className="divide-y divide-border/60 overflow-hidden rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
        <Step n={1} state={checks?.api ?? null} title={tr("stepApi")} detail={apiDetail(checks, tr, url)} more={tr("stepApiMore", { url })} />
        <Step n={2} state={checks?.mcp ?? null} title={tr("stepMcp")} detail={!checks ? tr("offlineChecking") : checks.mcp === "ok" ? tr("stepMcpOk") : checks.mcp_refused ? tr("stepMcpRefused") : tr("stepMcpFix")} more={tr("stepMcpMore")} />
        <Step n={3} state={checks?.hooks ?? null} title={tr("stepHooks")} detail={hooksDetail(checks, tr)} more={tr("stepHooksMore")} />
        <Step n={4} state={signedIn(checks)} title={tr("stepPerson")} detail={personDetail(checks, tr, connection)} more={tr("stepPersonMore")} always />
      </ol>
    </section>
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

function ConnectionCard({ connection, fresh, onChanged }: { connection: SetupConnection; fresh: ConnectionSecret | null; onChanged: (secret?: ConnectionSecret) => void }) {
  const c = useController();
  const tr = useTr();
  const speak = useSay();
  const focus = usePanel((p) => p.ui.setupFocus === connection.connection_id);
  const editFocus = usePanel((p) => p.ui.setupEdit);
  const [editing, setEditing] = useState(focus && editFocus);
  const [open, setOpen] = useState(fresh !== null || focus);
  const live = useChecks(connection.connection_id, connection.base_url, open);
  const [ask, setAsk] = useState<"secret" | "remove" | null>(null);
  const [secret, setSecret] = useState<ConnectionSecret | null>(fresh);
  const [renewed, setRenewed] = useState(false);
  const card = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!focus) return;
    setOpen(true);
    if (editFocus) setEditing(true);
    card.current?.scrollIntoView?.({ block: "start" });
  }, [focus, editFocus]);
  const [error, setError] = useState<Text | null>(null);
  const inUse = connection.worlds > 0;
  const renew = async () => {
    setAsk(null);
    try {
      const next = await c.api.newSecret(connection.connection_id);
      setSecret(next);
      setRenewed(true);
      setOpen(true);
      c.toast({ tone: "success", title: tr("secretMade") });
    } catch (e) {
      setError(errorText(e));
    }
  };
  const remove = async () => {
    setAsk(null);
    try {
      await c.api.removeConnection(connection.connection_id);
      c.toast({ tone: "success", title: tr("connectionRemoved"), body: connection.name });
      onChanged();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <li ref={card} data-connection={connection.connection_id} className="rounded-2xl bg-background/30 ring-1 ring-inset ring-border/70">
      <div className="flex items-start gap-3 px-4 pt-3.5 pb-2">
        {connection.engram ? (
          <EngramAvatar name={connection.engram.name} photo={connection.engram.photo} seed={avatarSeed(null, connection.connection_id)} className="size-9 rounded-xl text-[14px]" />
        ) : (
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-violet/30 to-brand-cyan/20 text-brand-lavender ring-1 ring-inset ring-white/10">
            <Cable className="size-4" aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-medium text-foreground" title={connection.engram ? `${connection.name} · ${connection.engram.name}` : connection.name}>
            {connection.name}
            {connection.engram && <span data-connection-engram className="font-normal text-muted-foreground"> · {connection.engram.name}</span>}
          </p>
          <p className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted-foreground">
            <code className="truncate font-mono">{connection.base_url}</code>
            <span aria-hidden="true">·</span>
            <span className="shrink-0">{inUse ? (connection.worlds === 1 ? tr("worldOn") : tr("worldsOn", { n: connection.worlds })) : tr("noWorlds")}</span>
          </p>
        </div>
      </div>
      <div className="flex items-center gap-0.5 pr-3 pb-2.5 pl-[58px]">
        <Button type="button" variant="ghost" size="sm" className="-ml-2 h-8 gap-1.5 text-[12px] text-muted-foreground hover:text-foreground" onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
          <Pencil className="size-3.5" /> {tr("edit")}
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-[12px] text-muted-foreground hover:text-foreground" onClick={() => setAsk("secret")}>
          <KeyRound className="size-3.5" /> {tr("newSecret")}
        </Button>
        <span className="flex-1" />
        <Tip content={inUse ? tr("connectionInUse") : tr("remove")}>
          <Button type="button" variant="ghost" size="sm" aria-label={tr("remove")} className="h-8 gap-1.5 text-[12px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={() => setAsk("remove")} disabled={inUse}>
            <Trash2 className="size-3.5" /> {tr("remove")}
          </Button>
        </Tip>
      </div>
      {error && <InlineError message={speak(error)} className="px-4 pb-3" />}
      {editing && (
        <div className="px-4 pb-4">
          <ConnectionForm
            initial={{ name: connection.name, base_url: connection.base_url }}
            connectionId={connection.connection_id}
            submitLabel={tr("save")}
            onCancel={() => setEditing(false)}
            onSubmit={async (name, base_url, api_key) => {
              await c.api.editConnection(connection.connection_id, api_key ? { name, base_url, api_key } : { name, base_url });
              setEditing(false);
              c.toast({ tone: "success", title: tr("connectionSaved") });
              onChanged();
            }}
          />
        </div>
      )}
      <div className="border-t border-border/60">
        <ShowMoreButton expanded={open} onClick={() => setOpen((v) => !v)} className="px-4 py-2.5">
          {tr("checklist")}
        </ShowMoreButton>
        {open && (
          <div className="space-y-5 px-4 pb-4">
            <EngramRow connection={connection} mcp={live.checks?.blackshard_mcp} />
            {secret && <SecretCard secret={secret} renewed={renewed} />}
            <Checklist connection={connection} titled={false} live={live} />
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
          <ConnectionCard key={conn.connection_id} connection={conn} fresh={fresh?.connection.connection_id === conn.connection_id ? fresh : null} onChanged={changed} />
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

const STAGES: Key[] = ["stageAdd", "stageConnect", "stageSignIn"];

function Stages({ at }: { at: number }) {
  const tr = useTr();
  return (
    <ol data-stages aria-label={tr("setupTitle")} className="flex items-center gap-2">
      {STAGES.map((k, i) => {
        const state = i < at ? "done" : i === at ? "current" : "next";
        return (
          <li key={k} data-stage={state} aria-current={state === "current" ? "step" : undefined} className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className={cn(
                "grid size-6 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold tabular-nums ring-1 ring-inset transition-colors",
                state === "done" ? "bg-success/15 text-success ring-success/30" : state === "current" ? "bg-primary-from text-primary-foreground ring-primary-from shadow-[0_0_0_4px_color-mix(in_oklab,var(--brand-violet)_18%,transparent)]" : "bg-background/60 text-muted-foreground ring-border",
              )}
            >
              {state === "done" ? <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> : i + 1}
            </span>
            <span className={cn("min-w-0 text-[12px] leading-tight font-medium", state === "current" ? "text-foreground" : "text-muted-foreground")}>{tr(k)}</span>
            {i < STAGES.length - 1 && <span aria-hidden="true" className={cn("h-px min-w-3 flex-1", i < at ? "bg-success/40" : "bg-border")} />}
          </li>
        );
      })}
    </ol>
  );
}

function Connect({ secret, connection }: { secret: ConnectionSecret; connection: SetupConnection }) {
  const c = useController();
  const tr = useTr();
  const live = useChecks(connection.connection_id, connection.base_url);
  const ready = live.checks !== null && live.checks.api === "ok" && live.checks.mcp === "ok" && live.checks.hooks === "ok";
  return (
    <div className="space-y-6">
      <EngramRow connection={connection} mcp={live.checks?.blackshard_mcp} />
      <SecretCard secret={secret} />
      <Checklist connection={connection} live={live} />
      <div className={cn("space-y-3 rounded-2xl p-4 ring-1 ring-inset", ready ? "bg-success/[0.06] ring-success/25" : "bg-background/30 ring-border/60")}>
        <p className="text-[12.5px] leading-5 text-foreground/85">{ready ? tr("readyToSign") : tr("notReady")}</p>
        <Button onClick={() => void c.toLogin(null)} variant={ready ? "default" : "secondary"} className="h-10 w-full">
          {tr("continueToSignIn")} <ArrowRight />
        </Button>
      </div>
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
    <div data-first-run className="min-h-0 flex-1 overflow-y-auto px-6 pt-9 pb-10 scrollbar-thin">
      <div className="mx-auto max-w-[480px]">
        <div className="flex flex-col items-center text-center">
          <span className="relative grid size-16 place-items-center">
            <span className="absolute inset-0 rounded-2xl bg-gradient-to-br from-brand-violet/45 to-brand-cyan/30 blur-lg" />
            <span className="relative grid size-16 place-items-center rounded-2xl bg-card ring-1 ring-inset ring-white/10">
              <WorldMark className="h-10 w-auto" />
            </span>
          </span>
          <h2 className="mt-5 text-[21px] font-semibold tracking-tight text-foreground">{tr("setupTitle")}</h2>
          <p data-world-what className="mt-2 max-w-[420px] text-[14px] leading-6 text-foreground/85 text-balance">{tr("worldWhat")}</p>
          <p className="mt-1.5 max-w-[400px] text-[13px] leading-6 text-muted-foreground text-balance">{tr("setupBody")}</p>
        </div>
        <div className="mt-7">
          <Stages at={secret ? 1 : 0} />
        </div>
        <div className="mt-6">
          {!secret || !connection ? (
            <div className="rounded-2xl bg-card/50 p-5 ring-1 ring-inset ring-border/70">
              <ConnectionForm
                primary
                submitLabel={tr("addConnection")}
                onSubmit={async (name, base_url) => {
                  const next = await c.api.addConnection({ name, base_url });
                  setSecret(next);
                  void c.loadSetup();
                }}
              />
            </div>
          ) : (
            <Connect secret={secret} connection={connection} />
          )}
        </div>
      </div>
    </div>
  );
}
