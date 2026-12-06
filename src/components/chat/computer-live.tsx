import { useEffect, useState } from "react";
import { MonitorSmartphone, Square } from "lucide-react";

import { t } from "@/i18n";
import { api, type ComputerFrame } from "@/lib/api";
import { Button } from "@/components/ui/button";

export function useComputerFrame(sessionId: string | null, running: boolean): ComputerFrame | null {
  const [frame, setFrame] = useState<ComputerFrame | null>(null);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    api
      .onComputerFrame((f) => setFrame(f))
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!running) setFrame(null);
  }, [running, sessionId]);

  return frame && frame.sessionId === sessionId && running ? frame : null;
}

export function ComputerLive({ frame, name, onStop }: { frame: ComputerFrame; name: string; onStop: () => void }) {
  const L = t.chat.computerLive;
  const action = (L.actions as Record<string, string>)[frame.action] ?? frame.action;
  return (
    <div className="animate-panel-in flex items-center gap-3 rounded-xl bg-brand-cyan/[0.06] p-2 pr-3 ring-1 ring-inset ring-brand-cyan/30 motion-reduce:animate-none" role="status">
      <img src={frame.image} alt="" className="h-14 w-24 shrink-0 rounded-md bg-black object-cover ring-1 ring-border/60" />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 truncate text-[13px] font-medium text-foreground">
          <span className="relative flex size-2 shrink-0">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-cyan/70 motion-reduce:animate-none" />
            <span className="relative inline-flex size-2 rounded-full bg-brand-cyan" />
          </span>
          {L.title(name)}
        </p>
        <p className="mt-0.5 flex items-center gap-1.5 truncate text-[11.5px] text-muted-foreground">
          <MonitorSmartphone className="size-3.5 shrink-0" /> {action}
        </p>
      </div>
      <Button size="sm" variant="outline" onClick={onStop}>
        <Square className="fill-current" /> {L.stop}
      </Button>
    </div>
  );
}
