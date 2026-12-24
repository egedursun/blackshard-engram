import { Loader2, Monitor, MonitorSmartphone, Square } from "lucide-react";

import { useUi } from "../i18n";
import { Button } from "../button";

export function computerAction(input: string | null | undefined): string | null {
  try {
    const v = JSON.parse(input ?? "") as { action?: unknown };
    return typeof v?.action === "string" && v.action ? v.action : null;
  } catch {
    return null;
  }
}

export function ComputerLive({ name, action, image, stopping = false, onStop }: { name: string; action: string | null; image?: string | null; stopping?: boolean; onStop: () => void }) {
  const t = useUi();
  const doing = (action && t.computer.actions[action]) || t.computer.using;
  return (
    <div data-computer-live className="animate-panel-in flex items-center gap-3 rounded-xl bg-brand-cyan/[0.06] p-2 pr-3 ring-1 ring-inset ring-brand-cyan/30 motion-reduce:animate-none" role="status">
      {image ? (
        <img data-computer-frame src={image} alt="" className="h-14 w-24 shrink-0 rounded-md bg-black object-cover ring-1 ring-border/60" />
      ) : (
        <span data-computer-frame="none" className="grid h-14 w-24 shrink-0 place-items-center rounded-md bg-gradient-to-br from-brand-cyan/15 to-brand-violet/10 text-brand-cyan ring-1 ring-border/60" aria-hidden="true">
          <Monitor className="size-6 opacity-80" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-[13px] leading-5 font-medium [overflow-wrap:anywhere] text-foreground">
          <span className="relative flex size-2 shrink-0" aria-hidden="true">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-cyan/70 motion-reduce:animate-none" />
            <span className="relative inline-flex size-2 rounded-full bg-brand-cyan" />
          </span>
          {name ? t.computer.title(name) : t.computer.titleAnon}
        </p>
        <p data-computer-action className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
          <MonitorSmartphone className="size-3.5 shrink-0" aria-hidden="true" /> {doing}
        </p>
      </div>
      <Button size="sm" variant="outline" onClick={onStop} disabled={stopping} data-computer-stop>
        {stopping ? <Loader2 className="animate-spin" /> : <Square className="fill-current" />} {t.computer.stop}
      </Button>
    </div>
  );
}
