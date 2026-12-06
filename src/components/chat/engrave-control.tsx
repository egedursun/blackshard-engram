import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, BadgeCheck, Gem, Loader2, Play, Square } from "lucide-react";

import { t } from "@/i18n";
import type { EngraveStatus } from "@/lib/api";
import { formatDateTime, formatInteger, formatPercent } from "@/lib/format";
import { engravePercent, type useEngrave } from "@/lib/use-engrave";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const RADIUS = 8;

function outline(w: number, h: number): string {
  const r = Math.min(RADIUS, (h - 2) / 2, (w - 2) / 2);
  const e = w - 1;
  const b = h - 1;
  return `M ${w / 2} 1 H ${e - r} A ${r} ${r} 0 0 1 ${e} ${1 + r} V ${b - r} A ${r} ${r} 0 0 1 ${e - r} ${b} H ${1 + r} A ${r} ${r} 0 0 1 1 ${b - r} V ${1 + r} A ${r} ${r} 0 0 1 ${1 + r} 1 Z`;
}

function ProgressOutline({ percent, paused }: { percent: number; paused: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  const gradient = useId();
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);

  useLayoutEffect(() => {
    const host = ref.current?.parentElement;
    if (!host) return;
    const measure = () => setBox({ w: host.offsetWidth, h: host.offsetHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const dash = Math.max(0, Math.min(100, percent));
  return (
    <svg ref={ref} className="pointer-events-none absolute inset-0 overflow-visible" width={box?.w ?? 0} height={box?.h ?? 0} aria-hidden="true">
      {box && box.w > 0 && (
        <>
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
              {paused ? (
                <>
                  <stop offset="0" style={{ stopColor: "var(--warning)" }} />
                  <stop offset="1" style={{ stopColor: "color-mix(in oklab, var(--warning), var(--brand-pink))" }} />
                </>
              ) : (
                <>
                  <stop offset="0" style={{ stopColor: "var(--brand-violet)" }} />
                  <stop offset="0.55" style={{ stopColor: "var(--brand-cyan)" }} />
                  <stop offset="1" style={{ stopColor: "var(--brand-pink)" }} />
                </>
              )}
            </linearGradient>
          </defs>
          <path d={outline(box.w, box.h)} fill="none" className="stroke-border" strokeWidth="1.5" />
          {dash > 0 && (
            <path
              d={outline(box.w, box.h)}
              fill="none"
              stroke={`url(#${gradient})`}
              strokeWidth="2"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={`${dash} ${100 - dash}`}
              className={cn("motion-safe:transition-[stroke-dasharray] motion-safe:duration-700 motion-safe:ease-out", !paused && "[filter:drop-shadow(0_0_3px_color-mix(in_oklab,var(--brand-cyan)_55%,transparent))]")}
            />
          )}
        </>
      )}
    </svg>
  );
}

function Tip({ content, children, className }: { content: ReactNode; children: ReactNode; className?: string }) {
  return (
    <span className={cn("group/tip relative inline-flex", className)}>
      {children}
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute top-full right-0 z-30 mt-2 w-max max-w-[300px] translate-y-1 rounded-lg bg-popover/95 px-2.5 py-1.5 text-left text-[12px] leading-snug whitespace-normal text-popover-foreground opacity-0 shadow-lg ring-1 ring-border transition-all duration-150 group-focus-within/tip:visible group-focus-within/tip:translate-y-0 group-focus-within/tip:opacity-100 group-hover/tip:visible group-hover/tip:translate-y-0 group-hover/tip:opacity-100"
      >
        {content}
      </span>
    </span>
  );
}

const BASE = "relative flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium whitespace-nowrap ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring";
const ACTIVE = "cursor-pointer bg-brand-violet/[0.14] text-[color-mix(in_oklab,var(--brand-violet),white_35%)] ring-brand-violet/40 hover:bg-brand-violet/[0.22]";
const INERT = "cursor-not-allowed bg-transparent text-muted-foreground/60 ring-border/60";

function counts(status: EngraveStatus) {
  return { done: formatInteger(status.done), total: formatInteger(status.total), percent: formatPercent(engravePercent(status)) };
}

export function EngraveControl({ engrave, disabledReason }: { engrave: ReturnType<typeof useEngrave>; disabledReason: string | null }) {
  const E = t.chat.engrave;
  const { status, busy } = engrave;
  const [confirming, setConfirming] = useState(false);
  const [stopping, setStopping] = useState(false);
  const phase = status?.phase;

  useEffect(() => {
    if (phase !== "running" && phase !== "paused") setStopping(false);
    if (phase === "running" || phase === "paused") setConfirming(false);
  }, [phase]);

  if (!status) {
    return (
      <span className={cn(BASE, INERT)} aria-hidden="true">
        <Gem className="size-4" />
        {E.label}
      </span>
    );
  }

  const blocked = disabledReason !== null || busy;
  const { done, total, percent } = counts(status);
  const stale = status.phase === "done" && status.stale;
  const staleText = status.languageChanged ? E.staleLanguage : E.staleChanges(status.pending);
  const working = status.phase === "running" || status.phase === "paused";

  let main: ReactNode;
  if (status.phase === "running") {
    main = (
      <Tip content={E.progressLabel(done, total, percent)}>
        <div role="progressbar" aria-valuemin={0} aria-valuemax={status.total} aria-valuenow={status.done} aria-label={E.progressLabel(done, total, percent)} tabIndex={0} className={cn(BASE, "min-w-[118px] justify-center bg-brand-violet/[0.08] text-foreground/90 tabular-nums ring-transparent")}>
          <ProgressOutline percent={engravePercent(status)} paused={false} />
          <Loader2 className="size-3.5 animate-spin text-brand-cyan motion-reduce:animate-none" aria-hidden="true" />
          <span>{E.progress(done, total)}</span>
          <span className="text-muted-foreground">·</span>
          <span>{percent}</span>
        </div>
      </Tip>
    );
  } else if (status.phase === "paused") {
    main = (
      <Tip content={<><span className="block font-medium">{E.pausedTitle}</span>{status.error && <span className="mt-0.5 block text-muted-foreground [overflow-wrap:anywhere]">{status.error}</span>}{disabledReason && <span className="mt-0.5 block text-warning">{disabledReason}</span>}</>}>
        <button
          type="button"
          disabled={blocked}
          onClick={() => void engrave.resume()}
          aria-label={E.resumeLabel(done, total)}
          className={cn(BASE, "min-w-[118px] justify-center tabular-nums ring-transparent", blocked ? "cursor-not-allowed text-muted-foreground/70" : "cursor-pointer bg-warning/[0.08] text-warning hover:bg-warning/[0.14]")}
        >
          <ProgressOutline percent={engravePercent(status)} paused />
          {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}
          <span>{E.resume}</span>
          <span className="opacity-60">·</span>
          <span>{E.progress(done, total)}</span>
        </button>
      </Tip>
    );
  } else if (status.phase === "done" && !stale) {
    const when = status.card ? E.doneHint(formatDateTime(status.card.createdAt)) : null;
    main = (
      <Tip content={<>{when && <span className="block">{when}</span>}<span className={cn("block", when && "mt-0.5 text-muted-foreground", disabledReason && "text-warning")}>{disabledReason ?? E.rebuildHint}</span></>}>
        <button
          type="button"
          disabled={blocked}
          onClick={() => setConfirming(true)}
          aria-label={[E.done, when, disabledReason ?? E.rebuildHint].filter(Boolean).join(". ")}
          className={cn(BASE, blocked ? "cursor-not-allowed bg-success/[0.05] text-success/60 ring-success/20" : "cursor-pointer bg-success/[0.08] text-success ring-success/30 hover:bg-success/[0.14]")}
        >
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <BadgeCheck className="size-4" aria-hidden="true" />}
          {E.done}
        </button>
      </Tip>
    );
  } else {
    const label = stale ? E.update : E.start;
    main = (
      <Tip content={disabledReason ?? (stale && status.card ? E.doneHint(formatDateTime(status.card.createdAt)) : E.startHint)}>
        <button type="button" disabled={blocked} onClick={() => setConfirming(true)} aria-label={disabledReason ? `${label}. ${disabledReason}` : label} className={cn(BASE, blocked ? INERT : ACTIVE)}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Gem className="size-4" aria-hidden="true" />}
          {label}
        </button>
      </Tip>
    );
  }

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {stale && (
        <Tip content={<><span className="block font-medium">{E.stale}</span><span className="mt-0.5 block text-muted-foreground">{staleText}</span></>}>
          <span tabIndex={0} aria-label={`${E.stale}. ${staleText}`} className="grid size-8 place-items-center rounded-lg text-warning outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <AlertTriangle className="size-4" aria-hidden="true" />
          </span>
        </Tip>
      )}
      {working && (
        <button
          type="button"
          onClick={() => setStopping(true)}
          disabled={busy}
          aria-label={E.stop}
          title={E.stop}
          className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground ring-1 ring-inset ring-border/80 outline-none transition-colors hover:bg-destructive/10 hover:text-destructive hover:ring-destructive/30 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Square className="size-3 fill-current" aria-hidden="true" />
        </button>
      )}
      {main}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent className="w-[min(92vw,32rem)]">
          <AlertDialogHeader>
            <AlertDialogTitle>{E.confirm.title}</AlertDialogTitle>
            <AlertDialogDescription>{E.confirm.body(total)}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex items-start gap-2 rounded-xl bg-warning/[0.07] px-3 py-2.5 text-[12.5px] leading-relaxed text-warning ring-1 ring-inset ring-warning/25">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{E.confirm.privacy}</span>
          </div>
          {status.card && <p className="text-[12.5px] text-muted-foreground">{E.confirm.rebuild}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: "default" })} onClick={() => void engrave.start()}>
              <Gem /> {E.confirm.action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={stopping} onOpenChange={setStopping}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{E.cancel.title}</AlertDialogTitle>
            <AlertDialogDescription>
              {E.cancel.body(done)}
              {status.card && <span className="mt-2 block">{E.cancel.keep}</span>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{E.cancel.dismiss}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void engrave.cancel()}>{E.cancel.action}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
