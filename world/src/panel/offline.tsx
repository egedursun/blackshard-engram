import { useEffect, useState } from "react";
import { RotateCcw, ServerOff, WifiOff } from "lucide-react";

import { Button } from "../ui/button";
import { CodeBlock } from "../ui/chat/code-block";
import { Disclosure } from "../ui/disclosure";
import { desktopBridge } from "./desktop";
import { useController, usePanel, useTr } from "./hooks";
import { platformOf, type Platform } from "./keys";
import type { Key } from "./strings";

export const DEV_COMMAND = "cd world/server && cargo run --release -- serve";

export type Shell = "desktop" | "browser";

const DESKTOP_HELP: Record<Platform, Key> = { mac: "offlineBody", windows: "offlineBodyWindows", linux: "offlineBodyLinux" };

export function offlineHelp(shell: Shell, platform: Platform): Key {
  return shell === "desktop" ? DESKTOP_HELP[platform] : "offlineBodyBrowser";
}

export function devBuild(): boolean {
  return import.meta.env.DEV === true;
}

function Countdown({ at }: { at: number }) {
  const tr = useTr();
  const left = () => Math.max(0, Math.ceil((at - Date.now()) / 1000));
  const [n, setN] = useState(left);
  useEffect(() => {
    setN(left());
    const id = setInterval(() => setN(left()), 250);
    return () => clearInterval(id);
  }, [at]);
  return <span data-countdown>{n > 0 ? tr("offlineRetrying", { n }) : tr("offlineChecking")}</span>;
}

export function Offline() {
  const c = useController();
  const tr = useTr();
  const retryAt = usePanel((p) => p.ui.retryAt);
  const netOff = usePanel((p) => p.ui.netOff);
  const win = c.doc.defaultView;
  const help = netOff ? "netOffBody" : offlineHelp(desktopBridge(win) ? "desktop" : "browser", platformOf(win?.navigator));
  return (
    <div data-offline className="min-h-0 flex-1 overflow-y-auto px-6 pt-14 pb-10 scrollbar-thin">
      <div className="mx-auto flex max-w-[420px] flex-col items-center text-center">
        <span className="relative grid size-14 place-items-center">
          <span className="absolute inset-0 rounded-2xl bg-gradient-to-br from-brand-violet/40 to-brand-pink/25 blur-lg" />
          <span className="relative grid size-14 place-items-center rounded-2xl bg-card ring-1 ring-inset ring-white/10">
            {netOff ? <WifiOff className="size-6 text-brand-lavender" aria-hidden="true" /> : <ServerOff className="size-6 text-brand-lavender" aria-hidden="true" />}
          </span>
        </span>
        <h2 className="mt-5 text-[20px] font-semibold tracking-tight text-foreground">{tr(netOff ? "netOffTitle" : "offlineTitle")}</h2>
        <p data-offline-help={help} className="mt-2 text-[13.5px] leading-6 text-muted-foreground text-balance">{tr(help)}</p>
        <div className="mt-6 w-full space-y-3 rounded-2xl bg-card/50 p-4 text-left ring-1 ring-inset ring-border/70">
          <div className="flex items-center gap-3" role="status" aria-live="polite">
            <span className="relative flex size-2.5 shrink-0">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-warning/60 motion-reduce:animate-none" />
              <span className="relative inline-flex size-2.5 rounded-full bg-warning" />
            </span>
            <span className="min-w-0 flex-1 text-[13px] font-medium text-foreground/90 tabular-nums">{retryAt ? <Countdown at={retryAt} /> : tr("offlineChecking")}</span>
            <Button size="sm" onClick={() => c.retryNow()}>
              <RotateCcw /> {tr("tryNow")}
            </Button>
          </div>
          <p className="text-[12px] leading-5 text-muted-foreground">{tr(netOff ? "netOffAuto" : "offlineAuto")}</p>
        </div>
        {devBuild() && (
          <Disclosure label={tr("forDevelopers")} tone="muted" className="mt-5 w-full text-left">
            <div className="space-y-2">
              <p className="text-[12px] leading-5 text-muted-foreground">{tr("offlineDev")}</p>
              <CodeBlock code={DEV_COMMAND} lang="bash" />
            </div>
          </Disclosure>
        )}
      </div>
    </div>
  );
}
