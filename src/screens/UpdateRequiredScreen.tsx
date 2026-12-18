import { useEffect, useState, type ReactNode } from "react";
import { Download, Power } from "lucide-react";

import { api } from "@/lib/api";
import { t } from "@/i18n";
import { isRemote } from "@/lib/preview-flag";
import { Aurora } from "@/components/ambient";
import { ShardMark } from "@/components/icons";
import { Button } from "@/components/ui/button";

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

function UpdateRequiredScreen() {
  const L = t.profiles.newerData;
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
        <Button variant="outline" className="mt-6" onClick={() => void api.quitNow().catch(() => undefined)}>
          <Power /> {L.quit}
        </Button>
      </div>
    </div>
  );
}
