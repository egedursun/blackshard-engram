import { BadgeAlert, Gem, Loader2, PauseCircle, Play } from "lucide-react";

import type { EngraveStatus, SpecterBook } from "@/lib/api";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { specterName } from "./use-specters";

type Tone = "work" | "warn" | "plain";

function Frame({ tone, icon, title, body, children }: { tone: Tone; icon: React.ReactNode; title: string; body: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className={cn("flex flex-wrap items-center gap-4 rounded-2xl px-4 py-4 ring-1 ring-inset max-md:[&>button]:w-full md:px-5", tone === "warn" ? "bg-warning/[0.06] ring-warning/30" : tone === "work" ? "bg-brand-violet/[0.06] ring-brand-violet/30" : "bg-card/40 ring-border/70")}>
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl ring-1 ring-inset", tone === "warn" ? "bg-warning/12 text-warning ring-warning/30" : "bg-brand-violet/15 text-brand-lavender ring-brand-violet/35")}>{icon}</span>
      <div className="min-w-[12rem] flex-1">
        <p className="text-[14px] font-semibold text-foreground">{title}</p>
        <div className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{body}</div>
      </div>
      {children}
    </section>
  );
}

export function SpecterCardsBanner({ status, book, busy, onWrite, onResume }: { status: EngraveStatus | null; book: SpecterBook; busy: boolean; onWrite: () => void; onResume: () => void }) {
  const E = t.collective.specters.engrave;
  if (!status) return null;
  if (status.phase === "running") {
    return (
      <Frame tone="work" icon={<Loader2 className="size-5 animate-spin motion-reduce:animate-none" />} title={E.running} body={E.runningBody(status.done, status.total)}>
        <Progress value={status.total > 0 ? (status.done / status.total) * 100 : 0} className="basis-full" />
      </Frame>
    );
  }
  if (status.phase === "paused") {
    return (
      <Frame tone="warn" icon={<PauseCircle className="size-5" />} title={E.paused} body={status.error ?? E.runningBody(status.done, status.total)}>
        <Button variant="outline" onClick={onResume} disabled={busy || !status.taggingReady}>
          {busy ? <Loader2 className="animate-spin" /> : <Play />} {E.resume}
        </Button>
      </Frame>
    );
  }
  if (!status.card) {
    return (
      <Frame tone="plain" icon={<Gem className="size-5" />} title={E.none} body={E.noneBody}>
        <Button onClick={onWrite} disabled={busy}>
          <Gem /> {E.create}
        </Button>
      </Frame>
    );
  }
  if (status.stale) {
    return (
      <Frame tone="warn" icon={<BadgeAlert className="size-5" />} title={E.stale} body={E.staleBody}>
        <Button variant="outline" onClick={onWrite} disabled={busy}>
          <Gem /> {E.update}
        </Button>
      </Frame>
    );
  }
  if (status.missingCards.length > 0) {
    const names = book.specters.filter((s) => status.missingCards.includes(s.id)).map(specterName).join(", ");
    return (
      <Frame tone="warn" icon={<BadgeAlert className="size-5" />} title={E.missing} body={E.missingBody(names)}>
        <Button variant="outline" onClick={onWrite} disabled={busy}>
          <Gem /> {E.write}
        </Button>
      </Frame>
    );
  }
  return null;
}
