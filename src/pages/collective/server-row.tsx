import { useEffect, useState } from "react";
import { Server } from "lucide-react";

import { api, type CollectiveServerError } from "@/lib/api";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/ui/inline-error";
import { CollectiveServerDialog, serverErrorText } from "./collective-server-dialog";
import { StateCard } from "./state-card";
import { hostOf, useCollectiveServer } from "./use-server";

type Health = "checking" | "connected" | "unreachable" | "certificate" | "version";

const PILL = "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ring-1 ring-inset";
const PILL_TONE: Record<Exclude<Health, "checking">, string> = {
  connected: "bg-success/10 text-success ring-success/25",
  unreachable: "bg-destructive/10 text-destructive ring-destructive/25",
  certificate: "bg-destructive/10 text-destructive ring-destructive/25",
  version: "bg-warning/10 text-warning ring-warning/25",
};

function healthOf(error: CollectiveServerError | null): Health {
  if (!error) return "connected";
  if (error === "certificate") return "certificate";
  if (error === "server_old" || error === "app_old") return "version";
  return "unreachable";
}

export function ServerRow({ configured, onChanged }: { configured: boolean; onChanged: () => void }) {
  const S = t.collective.server;
  const { server } = useCollectiveServer();
  const [open, setOpen] = useState(false);
  const [health, setHealth] = useState<Health>("checking");
  const [problem, setProblem] = useState<CollectiveServerError | null>(null);
  const url = server?.url ?? null;

  useEffect(() => {
    if (!url || !configured) return;
    let cancelled = false;
    setHealth("checking");
    setProblem(null);
    api.collectiveServerTest(url, true).then(
      (result) => {
        if (cancelled) return;
        setHealth(healthOf(result.ok ? null : result.error));
        setProblem(result.ok ? null : result.error);
      },
      () => {
        if (cancelled) return;
        setHealth("unreachable");
        setProblem("unreachable");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [url, configured]);

  const dialog = <CollectiveServerDialog open={open} onClose={() => setOpen(false)} onSaved={onChanged} />;

  if (!server) return null;

  if (!configured || !url) {
    return (
      <>
        <StateCard
          tone="warning"
          icon={Server}
          title={S.none}
          actions={
            <Button size="sm" onClick={() => setOpen(true)}>
              <Server /> {S.choose}
            </Button>
          }
        />
        {dialog}
      </>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl bg-background/30 ring-1 ring-inset ring-border/60">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <Server className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="text-[12.5px] text-muted-foreground">{S.row}</span>
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground" title={url}>
          {hostOf(url)}
        </span>
        <span className="flex items-center gap-3 max-md:basis-full max-md:pl-7">
          <span aria-live="polite" className="flex items-center">
            {health === "checking" ? (
              <span role="status" className={cn(PILL, "gap-1.5 bg-muted/40 text-muted-foreground ring-border/70")}>
                <span className="size-1.5 animate-pulse rounded-full bg-current motion-reduce:animate-none" aria-hidden="true" />
                {S.status.checking}
              </span>
            ) : (
              <span className={cn(PILL, PILL_TONE[health])}>{S.status[health]}</span>
            )}
          </span>
          <Button variant="tinted" size="sm" onClick={() => setOpen(true)} className="max-md:ml-auto">
            {S.change}
          </Button>
        </span>
      </div>
      {problem && (
        <div className="border-t border-border/50 px-4 py-2.5">
          {health === "version" ? <p className="text-[12.5px] leading-5 text-warning">{serverErrorText(problem)}</p> : <InlineError message={serverErrorText(problem)} />}
        </div>
      )}
      {dialog}
    </div>
  );
}
