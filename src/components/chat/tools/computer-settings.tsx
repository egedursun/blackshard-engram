import { useCallback, useEffect, useState } from "react";
import { Check, FolderOpen, Loader2, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";

import { t } from "@/i18n";
import { isRemote } from "@/lib/preview-flag";
import { Input } from "@/components/ui/input";
import { api, toBackendError, type ComputerMode, type ComputerStatus } from "@/lib/api";
import { cn } from "@/lib/utils";
import { ErrorNote } from "@/components/chat/shared";
import { Toggle } from "@/components/chat/toggle";
import { Button } from "@/components/ui/button";
import { Fold } from "@/components/chat/tools/fold";
import { LoadError } from "@/components/ui/load-error";
import { Delayed, PanelSkeleton } from "@/components/ui/skeleton";

const MODES: ComputerMode[] = ["ask", "workspace", "full"];

function useComputerStatus() {
  const [status, setStatus] = useState<ComputerStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(() => {
    api
      .computerStatus()
      .then((s) => {
        setStatus(s);
        setError(null);
      })
      .catch((err) => setError(toBackendError(err).message));
  }, []);
  useEffect(() => refresh(), [refresh]);
  return { status, setStatus, error, setError, refresh };
}

export function SystemSettings() {
  const L = t.chat.tools.computer;
  const { status, setStatus, error, setError, refresh } = useComputerStatus();
  const [saving, setSaving] = useState(false);
  if (!status) return error ? <LoadError compact title={t.ui.loadError.section} detail={error} onRetry={refresh} className="py-4" /> : <Delayed><PanelSkeleton lines={2} /></Delayed>;
  const { settings, sandbox } = status;

  const save = async (next: Partial<typeof settings>) => {
    setSaving(true);
    try {
      setStatus(await api.computerSave({ ...settings, ...next }));
      setError(null);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const full = settings.mode === "full";

  return (
    <div className="space-y-2.5">
      <div className="rounded-lg bg-background/50 p-3 ring-1 ring-inset ring-border/50">
        <div>
          <p className="text-[12px] font-medium text-foreground/85">{L.workspace}</p>
          {isRemote ? (
            <Input
              key={settings.workspace}
              defaultValue={settings.workspace}
              disabled={saving}
              aria-label={L.workspace}
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              onBlur={(e) => {
                const next = e.target.value.trim();
                if (next && next !== settings.workspace) void save({ workspace: next });
              }}
              className="mt-1 font-mono text-[12.5px]"
            />
          ) : (
          <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-md bg-background/70 px-2 py-1.5 font-mono text-[12px] text-foreground/90 ring-1 ring-inset ring-border/60" title={settings.workspace}>
                {settings.workspace}
              </code>
              <Button
                size="sm"
                variant="outline"
                disabled={saving}
                onClick={() =>
                  void api
                    .pickFolder(settings.workspace)
                    .then((path) => (path ? save({ workspace: path }) : undefined))
                    .catch((err) => setError(toBackendError(err).message))
                }
              >
                <FolderOpen /> {L.choose}
              </Button>
            </div>
          )}
          <p className="mt-1 text-[11.5px] text-muted-foreground">{L.workspaceHint}</p>
        </div>
      </div>
      <Fold id="computer.mode" icon={full ? ShieldAlert : ShieldCheck} tone={full ? "warning" : "neutral"} title={L.mode} summary={L.modes[settings.mode].title} summaryTone={full ? "warning" : undefined}>
        <div className="space-y-3 px-3 pb-3">
          <div role="radiogroup" aria-label={L.mode}>
            <div className="grid gap-1.5">
              {MODES.map((mode) => {
                const active = settings.mode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={saving}
                    onClick={() => !active && void save({ mode })}
                    className={cn(
                      "flex cursor-pointer items-start gap-2.5 rounded-lg px-3 py-2 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait",
                      active ? "bg-brand-violet/[0.08] ring-brand-violet/40" : "ring-border/60 hover:bg-accent/40",
                    )}
                  >
                    <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full ring-1 ring-inset", active ? "bg-primary-from text-primary-foreground ring-primary-from" : "ring-border")}>{active && <Check className="size-3" />}</span>
                    <span className="min-w-0">
                      <span className={cn("block text-[12.5px] font-medium", mode === "full" ? "text-warning" : "text-foreground/90")}>{L.modes[mode].title}</span>
                      <span className="block text-[11.5px] leading-5 text-muted-foreground">{L.modes[mode].note}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {settings.mode === "workspace" && !sandbox && (
              <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-warning">
                <ShieldAlert className="size-3.5 shrink-0" /> {L.noSandbox}
              </p>
            )}
          </div>
          {settings.mode === "workspace" && sandbox && (
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0">
                <span className="block text-[12.5px] text-foreground/90">{L.network}</span>
                <span className="block text-[11.5px] text-muted-foreground">{L.networkHint}</span>
              </span>
              <Toggle checked={settings.network} onChange={(on) => void save({ network: on })} label={L.network} hideLabel disabled={saving} />
            </div>
          )}
        </div>
      </Fold>
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}

export function ScreenAccess() {
  const L = t.chat.tools.computer;
  const { status, setStatus, error, setError, refresh } = useComputerStatus();
  const [asking, setAsking] = useState<"screen" | "input" | null>(null);
  if (!status) return error ? <LoadError compact title={t.ui.loadError.section} detail={error} onRetry={refresh} className="py-4" /> : <Delayed><PanelSkeleton lines={2} /></Delayed>;
  if (!status.access.macos) return null;

  const ask = async (kind: "screen" | "input") => {
    setAsking(kind);
    try {
      const access = await api.computerRequestAccess(kind);
      setStatus({ ...status, access });
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setAsking(null);
    }
  };

  const missing = !status.access.screen || !status.access.input;
  return (
    <div className="space-y-2 rounded-lg bg-background/50 p-3 ring-1 ring-inset ring-border/50">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-[12px] font-medium text-foreground/85">{L.access}</span>
          <span className="block text-[11.5px] leading-5 text-muted-foreground">{L.accessHint}</span>
        </span>
        <Button size="sm" variant="ghost" onClick={refresh}>
          <RefreshCw /> {L.recheck}
        </Button>
      </div>
      {(["screen", "input"] as const).map((kind) => (
        <div key={kind} className="flex items-center justify-between gap-3 rounded-md bg-background/60 px-2.5 py-1.5 ring-1 ring-inset ring-border/50">
          <span className="text-[12.5px] text-foreground/90">{L[kind]}</span>
          {status.access[kind] ? (
            <span className="flex items-center gap-1 text-[12px] font-medium text-success">
              <Check className="size-3.5" /> {L.granted}
            </span>
          ) : (
            <Button size="sm" variant="outline" onClick={() => void ask(kind)} disabled={asking !== null}>
              {asking === kind && <Loader2 className="animate-spin" />} {L.grant}
            </Button>
          )}
        </div>
      ))}
      {missing && <p className="text-[11.5px] text-muted-foreground">{L.restartNote}</p>}
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}
