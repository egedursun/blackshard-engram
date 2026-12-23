import { History, Settings2 } from "lucide-react";

import { WorldMark } from "../ui/icons";
import { LanguageSelect } from "../ui/language-select";
import { HeaderButton } from "../ui/header-button";
import { cn } from "../ui/utils";
import { useController, usePanel, useTr } from "./hooks";

type Tone = "ok" | "warn" | "bad" | "idle";

const DOT: Record<Tone, string> = {
  ok: "bg-success shadow-[0_0_6px_color-mix(in_oklab,var(--success)_70%,transparent)]",
  warn: "bg-warning",
  bad: "bg-destructive",
  idle: "bg-muted-foreground/60",
};

function Status() {
  const tr = useTr();
  const phase = usePanel((p) => p.state.phase);
  const socket = usePanel((p) => p.state.socket);
  const connection = usePanel((p) => p.state.connection);
  if (phase !== "open")
    return (
      <p className="truncate text-[11.5px] leading-tight text-muted-foreground">
        <span className="brand-text font-semibold">BlackShard</span>
      </p>
    );
  const socketKey = socket === "open" ? "socketOpen" : socket === "connecting" ? "socketConnecting" : "socketClosed";
  const alive = connection?.alive ?? false;
  const hooks = connection?.hooks ?? "unknown";
  const tone: Tone = socket !== "open" ? (socket === "connecting" ? "idle" : "bad") : !connection ? "idle" : !alive ? "bad" : hooks === "linked" ? "ok" : "warn";
  const line = connection && socket === "open" ? `${connection.name} · ${alive ? (hooks === "unknown" ? tr("hooksUnknown") : tr("online")) : tr("offline")}` : tr(socketKey);
  return (
    <p data-status role="status" aria-live="polite" title={tr(socketKey)} className="flex min-w-0 items-center gap-1.5 text-[11.5px] leading-tight text-muted-foreground">
      <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", DOT[tone])} />
      <span className="truncate" title={line}>
        {line}
      </span>
      <span className="sr-only">{tr(socketKey)}</span>
    </p>
  );
}

export function PanelHeader() {
  const c = useController();
  const tr = useTr();
  const world = usePanel((p) => p.state.world?.name ?? "");
  const local = usePanel((p) => p.ui.local);
  const phase = usePanel((p) => p.state.phase);
  const activity = usePanel((p) => p.ui.activityOpen);
  const canSettings = phase === "open" || (local === true && phase !== "missing" && phase !== "checking");
  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border/60 px-4">
      <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-background/60 ring-1 ring-inset ring-white/10">
        <WorldMark className="h-7 w-auto" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] leading-tight font-semibold tracking-[-0.01em] text-foreground">
          Engram World{world && <span className="font-normal text-muted-foreground"> · {world}</span>}
        </p>
        <div className="mt-1">
          <Status />
        </div>
      </div>
      {phase === "open" && <HeaderButton icon={History} label={tr("activityTitle")} hint={tr("activityHint")} onClick={() => c.toggleActivity()} pressed={activity} data-action="activity" />}
      {canSettings && (
        <HeaderButton icon={Settings2} label={tr("settings")} onClick={() => c.openSettings()} data-action="settings" />
      )}
      <LanguageSelect compact onChange={(lang) => c.setLang(lang)} className="w-[128px] shrink-0" />
    </header>
  );
}
