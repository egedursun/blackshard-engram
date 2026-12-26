import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, Download, LoaderCircle, Power, RotateCw } from "lucide-react";

import { api, type UpdateStatus } from "@/lib/api";
import { t } from "@/i18n";
import { isRemote } from "@/lib/preview-flag";
import { percentOf, updates, useUpdates } from "@/lib/use-updates";
import { Aurora } from "@/components/ambient";
import { ShardMark } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/ui/inline-error";
import { Progress } from "@/components/ui/progress";
import { LinkFailed, useOpenLink } from "@/components/chat/use-open-link";

export function UpdateGate({ children }: { children: ReactNode }) {
  const [newer, setNewer] = useState<boolean | null>(isRemote ? false : null);

  useEffect(() => {
    if (isRemote) return;
    let alive = true;
    api.startupStatus().then(
      (status) => alive && setNewer(status.newerData),
      () => alive && setNewer(false),
    );
    return () => {
      alive = false;
    };
  }, []);

  if (newer === null) return null;
  if (newer) return <UpdateRequiredScreen />;
  return <>{children}</>;
}

const SHOWN_UNASKED: UpdateStatus["phase"][] = ["checking", "downloading", "ready", "installing"];

function progressLine(s: UpdateStatus, started: boolean): string | null {
  const G = t.updates.gate;
  if (s.managed === "off") return G.off;
  if (s.managed === "unconfigured") return t.updates.row.unconfigured;
  if (!started && !SHOWN_UNASKED.includes(s.phase)) return null;
  const percent = percentOf(s);
  switch (s.phase) {
    case "checking":
      return G.checking;
    case "downloading":
      return percent === null ? G.downloading : G.downloadingPercent(percent);
    case "ready":
      return s.failure ? null : G.waiting;
    case "installing":
      return G.installing;
    case "current":
      return G.current;
    case "available":
      return s.page ? t.updates.notice.availableBody(s.version ?? "") : t.updates.notice.availableManaged(s.version ?? "");
    default:
      return null;
  }
}

function UpdateRequiredScreen() {
  const L = t.profiles.newerData;
  const G = t.updates.gate;
  const status = useUpdates();
  const link = useOpenLink();
  const [started, setStarted] = useState(false);
  const managed = status?.managed === "off" || status?.managed === "unconfigured";
  const working = status !== null && ["checking", "downloading", "installing"].includes(status.phase);
  const line = status ? progressLine(status, started) : null;
  const failure = status?.failure && (started || status.asked) ? t.updates.failures[status.failure] : null;
  const percent = status ? percentOf(status) : null;
  const start = () => {
    setStarted(true);
    void updates.install();
  };

  return (
    <div className="relative grid h-full place-items-center overflow-hidden px-6">
      <Aurora />
      <div className="relative w-full max-w-[460px] rounded-2xl bg-card/80 p-8 text-center ring-1 ring-inset ring-border/70 backdrop-blur">
        <span className="mx-auto grid size-16 place-items-center rounded-2xl bg-background/60 ring-1 ring-inset ring-border/70">
          <ShardMark className="size-9" />
        </span>
        <h1 className="mt-5 text-[22px] font-semibold tracking-tight text-foreground">{L.title}</h1>
        <p className="mt-2 text-[14px] leading-6 text-muted-foreground">{L.body}</p>
        <p className="mt-4 flex items-start justify-center gap-2 rounded-xl bg-brand-cyan/10 px-4 py-3 text-left text-[13px] leading-5 text-brand-cyan ring-1 ring-inset ring-brand-cyan/20">
          <Download className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {L.hint}
        </p>
        {(line || status?.phase === "downloading") && (
          <div className="mt-4 space-y-2 text-left" aria-live="polite">
            {line && (
              <p className="flex items-center gap-2 text-[13px] leading-5 text-foreground/85">
                {working && <LoaderCircle className="size-3.5 shrink-0 animate-spin text-brand-cyan" aria-hidden="true" />}
                {line}
              </p>
            )}
            {status?.phase === "downloading" && <Progress value={percent ?? 0} aria-label={G.downloading} />}
          </div>
        )}
        {failure && <InlineError className="mt-4 justify-center text-left" message={failure} />}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <Button variant="outline" onClick={() => void api.quitNow().catch(() => undefined)}>
            <Power /> {L.quit}
          </Button>
          {status?.phase === "available" && status.page ? (
            <Button onClick={() => link.open(status.page, ["https:"])}>
              {t.updates.notice.openPage} <ArrowUpRight />
            </Button>
          ) : (
            !managed && (
              <Button disabled={!status || working} onClick={start}>
                <RotateCw /> {G.now}
              </Button>
            )
          )}
        </div>
        <LinkFailed show={link.failed !== null} />
      </div>
    </div>
  );
}
