import { useEffect, useState } from "react";
import { Cable, KeyRound, Loader2, LogIn, Pencil, RefreshCw, Settings2 } from "lucide-react";

import type { Code } from "../protocol";
import { Alert } from "../ui/alert";
import { Button } from "../ui/button";
import { CodeBlock } from "../ui/chat/code-block";
import { Disclosure } from "../ui/disclosure";
import { PasswordInput } from "../ui/password-input";
import { Select } from "../ui/select";
import { WorldMark } from "../ui/icons";
import type { EngramView } from "../protocol";
import { EngramAvatar } from "../ui/engram-avatar";
import { KEEP_KEY_CODES, lastConnection } from "./desktop";
import { useController, usePanel, useTr } from "./hooks";
import { aboutEngram } from "./engram";
import { say, t, type Key, type Lang } from "./strings";

export const NO_CONNECTIONS_POLL_MS = 5_000;

export function cliAdd(lang: Lang): string {
  return `engram-world-server connection-add "${t(lang, "cliProfileName")}" http://127.0.0.1:7731`;
}

const FIX: Partial<Record<Code, Key>> = {
  invalid_key: "fixInvalidKey",
  key_invalidated: "fixKeyInvalidated",
  key_expired: "fixKeyExpired",
  key_other_profile: "fixKeyOtherProfile",
  key_rate_limited: "fixKeyRateLimited",
  unreachable: "fixUnreachable",
  rate_limited: "fixRateLimited",
  unknown_connection: "fixUnknownConnection",
};

function Brand({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-col items-center text-center">
      <span className="relative grid size-14 place-items-center">
        <span className="absolute inset-0 rounded-2xl bg-gradient-to-br from-brand-violet/40 to-brand-cyan/30 blur-lg" />
        <span className="relative grid size-14 place-items-center rounded-2xl bg-card ring-1 ring-inset ring-white/10">
          <WorldMark className="h-9 w-auto" />
        </span>
      </span>
      <h2 className="mt-5 text-[20px] font-semibold tracking-tight text-foreground">{title}</h2>
      <p className="mt-2 max-w-[360px] text-[13.5px] leading-6 text-muted-foreground text-balance">{body}</p>
    </div>
  );
}

function Engram({ engram, about, line }: { engram: EngramView; about: string; line: string }) {
  return (
    <div data-login-engram className="flex flex-col items-center text-center">
      <span className="relative grid size-20 place-items-center">
        <span className="absolute -inset-1 rounded-[24px] bg-gradient-to-br from-brand-violet/50 to-brand-cyan/35 blur-xl" />
        <EngramAvatar name={engram.name} photo={engram.photo} className="relative size-20 rounded-[22px] text-[26px]" />
        <span className="absolute -right-2 -bottom-2 grid size-8 place-items-center rounded-xl bg-card shadow-lg ring-1 ring-inset ring-white/10">
          <WorldMark className="h-5 w-auto" />
        </span>
      </span>
      <p className="mt-5 text-[12px] font-medium tracking-[0.01em] text-brand-lavender">Engram World</p>
      <h2 data-login-name className="mt-1 text-[22px] font-semibold tracking-tight text-foreground">{engram.name}</h2>
      <p className="mt-1.5 rounded-full bg-foreground/[0.05] px-2.5 py-0.5 text-[11.5px] text-muted-foreground ring-1 ring-inset ring-border/70">{about}</p>
      <p className="mt-3.5 max-w-[380px] text-[13.5px] leading-6 text-foreground/80 text-balance">{line}</p>
    </div>
  );
}

export function Login() {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const connections = usePanel((p) => p.ui.connections);
  const busy = usePanel((p) => p.ui.busyLogin);
  const error = usePanel((p) => p.state.loginError);
  const local = usePanel((p) => p.ui.local);
  const switching = usePanel((p) => p.ui.switching);
  const [connection, setConnection] = useState<string>("");
  const [key, setKey] = useState("");
  const remembered = lastConnection(c.doc.defaultView);
  const chosen = connection || String((connections.find((x) => x.connection_id === remembered) ?? connections[0])?.connection_id ?? "");
  const only = connections.length === 1 ? connections[0] : null;
  const engram = connections.find((x) => String(x.connection_id) === chosen)?.engram ?? null;
  const fix = error ? FIX[error.code] : undefined;
  const kept = error !== null && KEEP_KEY_CODES.includes(error.code);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let live = true;
    setSaved(false);
    if (kept && chosen) void c.storedKey(Number(chosen)).then((k) => live && setSaved(Boolean(k)));
    return () => {
      live = false;
    };
  }, [c, kept, chosen]);
  const movable = local && error?.code === "key_other_profile" && chosen !== "";
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pt-10 pb-8 scrollbar-thin">
      <form
        data-login
        className="mx-auto my-auto w-full max-w-[400px]"
        onSubmit={(e) => {
          e.preventDefault();
          if (!key.trim() || busy) return;
          void c.login(Number(chosen), key);
        }}
      >
        {engram ? <Engram engram={engram} about={aboutEngram(engram, lang)} line={tr("worldWhat")} /> : <Brand title={tr("loginTitle")} body={tr("worldWhat")} />}
        {switching && (
          <Alert tone="info" data-switching className="mt-6 px-3.5 py-2.5">
            {tr("switchKeyHint")}
          </Alert>
        )}
        <div className="mt-7 space-y-4 rounded-2xl bg-card/50 p-5 shadow-[0_24px_60px_-40px_var(--brand-violet)] ring-1 ring-inset ring-border/70">
          <div>
            {engram && <h3 className="text-[14px] font-semibold text-foreground">{tr("loginTitle")}</h3>}
            <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{tr("loginBody")}</p>
          </div>
          {only ? (
            <div className="flex items-center gap-3 rounded-xl bg-background/50 px-3 py-2.5 ring-1 ring-inset ring-border/60">
              <Cable className="size-4 shrink-0 text-brand-lavender" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-[11.5px] text-muted-foreground">{tr("connection")}</span>
                <span data-login-connection className="block truncate text-[13.5px] font-medium text-foreground">
                  {only.name}
                </span>
              </span>
            </div>
          ) : (
            <label className="block space-y-1.5">
              <span className="block text-[12.5px] font-medium text-foreground/90">{tr("connection")}</span>
              <Select id="login-connection" value={chosen} onChange={(e) => setConnection(e.target.value)} required className="h-10 text-[13.5px]">
                {connections.map((x) => (
                  <option key={x.connection_id} value={x.connection_id}>
                    {x.name}
                  </option>
                ))}
              </Select>
            </label>
          )}
          <div className="space-y-1.5">
            <label htmlFor="login-key" className="block text-[12.5px] font-medium text-foreground/90">
              {tr("key")}
            </label>
            <PasswordInput id="login-key" value={key} onChange={(e) => setKey(e.target.value)} required autoFocus autoComplete="off" spellCheck={false} placeholder="bsk_…" className="font-mono" invalid={error !== null} aria-describedby={error ? "login-error" : undefined} />
            <Disclosure label={tr("keyHelp")} tone="muted">
              <p className="rounded-lg bg-background/50 px-3 py-2 text-[12px] leading-5 text-muted-foreground ring-1 ring-inset ring-border/60">{tr("keyHelpBody")}</p>
            </Disclosure>
          </div>
          {error && (
            <Alert tone="destructive" id="login-error" className="px-3.5 py-2.5">
              <span data-login-error className="block font-medium">
                {say(lang, error)}
              </span>
              {fix && (
                <span data-login-fix className="mt-0.5 block text-foreground/75">
                  {tr(fix)}
                </span>
              )}
              {(saved || movable) && (
                <span className="mt-2 flex flex-wrap gap-2">
                  {saved && (
                    <Button type="button" data-login-saved variant="secondary" size="sm" className="h-8 gap-1.5 text-[12px]" disabled={busy} onClick={() => void c.signInSaved(Number(chosen))}>
                      <KeyRound className="size-3.5" /> {tr("signInSaved")}
                    </Button>
                  )}
                  {movable && (
                    <Button type="button" data-login-edit variant="secondary" size="sm" className="h-8 gap-1.5 text-[12px]" onClick={() => c.openSetup(Number(chosen), true)}>
                      <Pencil className="size-3.5" /> {tr("editConnection")}
                    </Button>
                  )}
                </span>
              )}
            </Alert>
          )}
          <Button type="submit" className="h-10 w-full" disabled={busy || connections.length === 0 || !key.trim()}>
            {busy ? <Loader2 className="animate-spin" /> : <LogIn />} {busy ? tr("signingIn") : tr("signIn")}
          </Button>
          <p className="text-center text-[12px] leading-5 text-muted-foreground">{tr("keyNote")}</p>
        </div>
        {local && (
          <div className="mt-4 flex justify-center">
            <Button type="button" variant="ghost" size="sm" onClick={() => c.openSettings("connections")}>
              <Settings2 /> {tr("manageConnections")}
            </Button>
          </div>
        )}
      </form>
    </div>
  );
}

export function NoConnections() {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const id = setInterval(() => void c.refreshConnections(), NO_CONNECTIONS_POLL_MS);
    return () => clearInterval(id);
  }, [c]);
  const check = async () => {
    setBusy(true);
    await c.refreshConnections();
    setBusy(false);
  };
  return (
    <div data-no-connections className="flex min-h-0 flex-1 flex-col overflow-y-auto px-8 pt-16 pb-10">
      <Brand title={tr("noConnectionsTitle")} body={tr("noConnectionsRemote")} />
      <ol className="mx-auto mt-7 w-full max-w-[380px] space-y-2.5 rounded-2xl bg-card/50 p-4 ring-1 ring-inset ring-border/70">
        {(["remoteStep1", "remoteStep2", "remoteStep3"] as Key[]).map((k, i) => (
          <li key={k} className="flex items-start gap-3 text-[12.5px] leading-5 text-foreground/85">
            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-brand-violet/15 text-[11px] font-semibold text-brand-lavender tabular-nums">{i + 1}</span>
            <span className="min-w-0">{tr(k)}</span>
          </li>
        ))}
      </ol>
      <div className="mx-auto mt-4 flex w-full max-w-[380px] flex-col items-center gap-3">
        <p data-no-connections-watch className="text-center text-[12px] leading-5 text-muted-foreground">
          {tr("noConnectionsWatch")}
        </p>
        <Button type="button" variant="secondary" size="sm" onClick={() => void check()} disabled={busy}>
          <RefreshCw className={busy ? "animate-spin motion-reduce:animate-none" : undefined} /> {tr("checkNow")}
        </Button>
        <Disclosure label={tr("noConnectionsCli")} tone="muted" className="w-full">
          <div className="space-y-2">
            <p className="text-[12px] leading-5 text-muted-foreground">{tr("noConnectionsCliBody")}</p>
            <CodeBlock code={cliAdd(lang)} lang="bash" wrap />
          </div>
        </Disclosure>
      </div>
    </div>
  );
}
