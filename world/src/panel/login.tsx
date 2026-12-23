import { useState } from "react";
import { Eye, EyeOff, Loader2, LogIn, Settings2 } from "lucide-react";

import { Alert } from "../ui/alert";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { ShardMark } from "../ui/icons";
import { useController, usePanel, useTr } from "./hooks";
import { say } from "./strings";

export function Login() {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const connections = usePanel((p) => p.ui.connections);
  const busy = usePanel((p) => p.ui.busyLogin);
  const error = usePanel((p) => p.state.loginError);
  const local = usePanel((p) => p.ui.local);
  const [connection, setConnection] = useState<string>("");
  const [key, setKey] = useState("");
  const [shown, setShown] = useState(false);
  const chosen = connection || String(connections[0]?.connection_id ?? "");
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-12 pb-8 scrollbar-thin">
      <form
        data-login
        className="mx-auto max-w-[400px]"
        onSubmit={(e) => {
          e.preventDefault();
          void c.login(Number(chosen), key);
        }}
      >
        <div className="flex flex-col items-center text-center">
          <span className="relative grid size-14 place-items-center">
            <span className="absolute inset-0 rounded-2xl bg-gradient-to-br from-brand-violet/40 to-brand-cyan/30 blur-lg" />
            <span className="relative grid size-14 place-items-center rounded-2xl bg-card ring-1 ring-inset ring-white/10">
              <ShardMark className="h-9 w-auto" />
            </span>
          </span>
          <h2 className="mt-5 text-[20px] font-semibold tracking-tight text-foreground">{tr("loginTitle")}</h2>
          <p className="mt-2 text-[13.5px] leading-6 text-muted-foreground">{tr("loginBody")}</p>
        </div>
        <div className="mt-7 space-y-4 rounded-2xl bg-card/40 p-5 ring-1 ring-inset ring-border/70">
          <label className="block space-y-1.5">
            <span className="block text-[12.5px] font-medium text-foreground/85">{tr("connection")}</span>
            <Select id="login-connection" value={chosen} onChange={(e) => setConnection(e.target.value)} required className="h-10 text-[13.5px]">
              {connections.map((x) => (
                <option key={x.connection_id} value={x.connection_id}>
                  {x.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="block space-y-1.5">
            <span className="block text-[12.5px] font-medium text-foreground/85">{tr("key")}</span>
            <span className="relative block">
              <Input id="login-key" type={shown ? "text" : "password"} value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} required autoFocus className="pr-10 font-mono" aria-invalid={error ? true : undefined} />
              <button type="button" onClick={() => setShown((v) => !v)} aria-label={shown ? tr("keyHide") : tr("keyShow")} className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </span>
          </label>
          {error && (
            <Alert tone="destructive" data-login-error className="px-3.5 py-2.5">
              {say(lang, error)}
            </Alert>
          )}
          <Button type="submit" className="w-full" disabled={busy || connections.length === 0 || !key.trim()}>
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
  const tr = useTr();
  return (
    <div data-no-connections className="flex min-h-0 flex-1 flex-col items-center px-8 pt-16 text-center">
      <span className="relative grid size-14 place-items-center rounded-2xl bg-card ring-1 ring-inset ring-white/10">
        <ShardMark className="h-9 w-auto opacity-80" />
      </span>
      <h2 className="mt-5 text-[19px] font-semibold tracking-tight text-foreground">{tr("noConnectionsTitle")}</h2>
      <p className="mt-2 max-w-sm text-[13.5px] leading-6 text-muted-foreground">{tr("noConnectionsRemote")}</p>
    </div>
  );
}
