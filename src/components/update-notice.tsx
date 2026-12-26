import { useId, useState } from "react";
import { ArrowUpRight, ChevronDown, Hourglass, LoaderCircle, RotateCw } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { isRemote } from "@/lib/preview-flag";
import { updates, useRowShown, useUpdates } from "@/lib/use-updates";
import type { UpdateStatus } from "@/lib/api";
import { ShardMark } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/ui/inline-error";
import { LinkFailed, useOpenLink } from "@/components/chat/use-open-link";

export function noticeKind(status: UpdateStatus | null): "ready" | "installing" | "available" | null {
  if (!status || !status.version || status.deferred) return null;
  if (status.phase === "ready") return "ready";
  if (status.phase === "installing") return "installing";
  if (status.phase === "available") return "available";
  return null;
}

export function UpdateNotes({ notes, className }: { notes: string | null; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const L = t.updates.notice;
  if (!notes) return null;
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-md text-[12.5px] font-medium text-brand-lavender outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden="true" />
        {open ? L.hideNotes : L.showNotes}
      </button>
      {open && (
        <div id={id} className="mt-2 max-h-44 overflow-y-auto rounded-xl bg-background/50 px-3.5 py-3 text-[12.5px] leading-5 whitespace-pre-wrap text-foreground/80 ring-1 ring-inset ring-border/60 scrollbar-thin [overflow-wrap:anywhere]">
          {notes}
        </div>
      )}
    </div>
  );
}

export function UpdateNotice() {
  const status = useUpdates();
  const link = useOpenLink();
  const rowShown = useRowShown();
  const kind = noticeKind(status);
  if (isRemote || rowShown || !status || !kind) return null;
  const L = t.updates.notice;
  const version = status.version ?? "";
  const waiting = kind === "ready" && status.waiting ? L.waiting(t.updates.jobs[status.waiting]) : null;
  const title = kind === "available" ? L.availableTitle : kind === "ready" && status.failure ? L.failedTitle : L.readyTitle;
  const body = kind === "available" ? (status.page ? L.availableBody(version) : L.availableManaged(version)) : kind === "installing" ? L.installing : L.readyBody(version);

  return (
    <section
      role="status"
      aria-live="polite"
      aria-label={L.label}
      className="glass animate-panel-in fixed right-5 bottom-5 z-50 w-[min(384px,calc(100vw-2.5rem))] max-md:right-3 max-md:bottom-[calc(var(--safe-bottom,0px)+5.5rem)] max-md:w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl bg-card/95 shadow-[0_24px_60px_-24px_rgba(0,0,0,.85)] ring-1 ring-inset ring-border/70 backdrop-blur-xl"
    >
      <span className="pointer-events-none absolute -top-16 -right-10 size-40 rounded-full bg-brand-violet/20 blur-3xl" aria-hidden="true" />
      <div className="relative space-y-3 p-4">
        <div className="flex items-start gap-3">
          <span className="relative grid size-10 shrink-0 place-items-center rounded-xl bg-background/60 ring-1 ring-inset ring-border/70">
            <ShardMark className="size-6" />
            <span className={cn("absolute -top-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-card", kind === "available" ? "bg-amber-300" : "bg-brand-cyan")} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14.5px] font-semibold tracking-[-0.01em] text-foreground">{title}</p>
            <p className="mt-1 text-[12.5px] leading-5 text-muted-foreground">
              {kind === "installing" && <LoaderCircle className="mr-1.5 inline size-3.5 animate-spin align-[-2px] text-brand-cyan" aria-hidden="true" />}
              {body}
            </p>
          </div>
        </div>

        {kind !== "installing" && <UpdateNotes notes={status.notes} />}

        {waiting && (
          <p className="flex items-start gap-2 rounded-xl bg-amber-300/[0.07] px-3 py-2.5 text-[12.5px] leading-5 text-amber-100/90 ring-1 ring-inset ring-amber-300/20">
            <Hourglass className="mt-0.5 size-3.5 shrink-0 text-amber-300" aria-hidden="true" />
            {waiting}
          </p>
        )}

        {kind === "ready" && status.failure && <InlineError message={t.updates.failures[status.failure]} />}

        {kind !== "installing" && (
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={() => void updates.later()}>
              {L.later}
            </Button>
            {kind === "ready" && (
              <Button size="sm" disabled={waiting !== null} onClick={() => void updates.install()}>
                <RotateCw /> {L.restart}
              </Button>
            )}
            {kind === "available" && status.page && (
              <Button size="sm" onClick={() => link.open(status.page, ["https:"])}>
                {L.openPage} <ArrowUpRight />
              </Button>
            )}
          </div>
        )}
        {kind === "available" && <LinkFailed show={link.failed !== null} />}
        {kind === "ready" && <p className="text-[11.5px] leading-4 text-muted-foreground/80">{L.laterHint}</p>}
      </div>
    </section>
  );
}
