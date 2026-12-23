import { useEffect, useState } from "react";
import { RotateCcw, ServerOff } from "lucide-react";

import { Button } from "../ui/button";
import { CodeBlock } from "../ui/chat/code-block";
import { useController, usePanel, useTr } from "./hooks";

export const DEV_COMMAND = "cd world/server && cargo run --release -- serve";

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
  return (
    <div data-offline className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-8 pt-16 pb-10 text-center scrollbar-thin">
      <span className="relative grid size-14 place-items-center">
        <span className="absolute inset-0 rounded-2xl bg-gradient-to-br from-brand-violet/40 to-brand-pink/25 blur-lg" />
        <span className="relative grid size-14 place-items-center rounded-2xl bg-card ring-1 ring-inset ring-white/10">
          <ServerOff className="size-6 text-brand-lavender" />
        </span>
      </span>
      <h2 className="mt-5 text-[20px] font-semibold tracking-tight text-foreground">{tr("offlineTitle")}</h2>
      <p className="mt-2 max-w-sm text-[13.5px] leading-6 text-muted-foreground">{tr("offlineBody")}</p>
      <CodeBlock code={DEV_COMMAND} className="mt-4 w-full max-w-sm text-left" />
      <p className="mt-2 max-w-sm text-[12px] leading-5 text-muted-foreground">{tr("offlinePort")}</p>
      <div className="mt-6 flex items-center gap-3 text-[12.5px] text-muted-foreground tabular-nums" role="status" aria-live="polite">
        <span className="relative flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-warning/60" />
          <span className="relative inline-flex size-2 rounded-full bg-warning" />
        </span>
        {retryAt ? <Countdown at={retryAt} /> : tr("offlineChecking")}
      </div>
      <Button variant="secondary" size="sm" className="mt-4" onClick={() => c.retryNow()}>
        <RotateCcw /> {tr("retry")}
      </Button>
    </div>
  );
}
