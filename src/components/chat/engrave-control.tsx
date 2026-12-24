import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { BadgeAlert, BadgeCheck, Gem, Loader2, Play, Square } from "lucide-react";

import { t } from "@/i18n";
import { api, type EngraveStatus } from "@/lib/api";
import { CardsConfirm, planCards, type CardsPlan } from "@/components/engrave/cards-confirm";
import { formatDateTime, formatInteger, formatPercent } from "@/lib/format";
import { engravePercent, stylePercent, styleStage, type useEngrave } from "@/lib/use-engrave";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tip";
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


const BASE = "relative flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium whitespace-nowrap ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring";
const ACTIVE = "cursor-pointer bg-brand-violet/[0.14] text-[color-mix(in_oklab,var(--brand-violet),white_35%)] ring-brand-violet/40 hover:bg-brand-violet/[0.22]";
const ICON = "relative grid size-8 shrink-0 place-items-center rounded-lg ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring";
const INERT = "cursor-not-allowed bg-transparent text-muted-foreground/60 ring-border/60";

function counts(status: EngraveStatus) {
  const stage = styleStage(status);
  if (stage) return { done: formatInteger(stage.labelled), total: formatInteger(stage.needed), percent: formatPercent(stylePercent(stage)), value: stylePercent(stage), stage: true };
  return { done: formatInteger(status.done), total: formatInteger(status.total), percent: formatPercent(engravePercent(status)), value: engravePercent(status), stage: false };
}

function styleLines(status: EngraveStatus): string[] {
  const E = t.chat.engrave;
  const style = status.style;
  if (!style || style.total <= 0) return [];
  const line = style.needed < style.total ? E.styleSampleLine(formatInteger(style.labelled), formatInteger(style.needed), formatInteger(style.total)) : E.styleLine(formatInteger(style.labelled), formatInteger(style.total));
  return [line, style.skipped > 0 ? E.styleSkipped(formatInteger(style.skipped)) : null].filter((l): l is string => l !== null);
}

function styleFailure(status: EngraveStatus): string | null {
  return status.styleError ? t.chat.engrave.styleFailed(status.styleError) : null;
}

function StyleTip({ status }: { status: EngraveStatus }) {
  const lines = styleLines(status);
  const failure = styleFailure(status);
  if (lines.length === 0 && !failure) return null;
  return (
    <>
      {lines.length > 0 && (
        <span className="mt-0.5 flex flex-wrap gap-x-3 text-muted-foreground tabular-nums">
          {lines.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </span>
      )}
      {failure && <span className="mt-0.5 block text-warning [overflow-wrap:anywhere]">{failure}</span>}
    </>
  );
}

export function EngraveControl({ engrave, disabledReason }: { engrave: ReturnType<typeof useEngrave>; disabledReason: string | null }) {
  const E = t.chat.engrave;
  const { status, busy } = engrave;
  const [plan, setPlan] = useState<CardsPlan | null>(null);
  const confirm = () => {
    api.spectersGet().then(
      (book) => setPlan(planCards(book, status)),
      () => setPlan(planCards(null, status)),
    );
  };
  const [stopping, setStopping] = useState(false);
  const phase = status?.phase;

  useEffect(() => {
    if (phase !== "running" && phase !== "paused") setStopping(false);
    if (phase === "running" || phase === "paused") setPlan(null);
  }, [phase]);

  if (!status) {
    return (
      <span className={cn(BASE, INERT)} aria-hidden="true">
        <Gem className="size-4" />
        {E.label}
      </span>
    );
  }

  const why = disabledReason ?? (status.taggingReady ? null : E.taggingMissing);
  const blocked = why !== null || busy;
  const { done, total, percent, value, stage } = counts(status);
  const cardCounts = { done: formatInteger(status.done) };
  const runningLabel = stage ? E.styleLabel(done, total, percent) : E.progressLabel(done, total, percent);
  const missing = status.phase === "done" && status.missingCards.length > 0;
  const stale = status.phase === "done" && (status.stale || missing);
  const staleText = status.stale ? (status.languageChanged ? E.staleLanguage : E.staleChanges(status.pending)) : E.staleCards(status.missingCards.length);
  const working = status.phase === "running" || status.phase === "paused";

  let main: ReactNode;
  if (status.phase === "running" || stage) {
    main = (
      <Tip content={<><span className="block">{runningLabel}</span>{!stage && <StyleTip status={status} />}</>}>
        <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-label={[runningLabel, ...(stage ? [] : [...styleLines(status), styleFailure(status)])].filter(Boolean).join(". ")} tabIndex={0} className={cn(BASE, "min-w-[118px] justify-center bg-brand-violet/[0.08] text-foreground/90 tabular-nums ring-transparent")}>
          <ProgressOutline percent={value} paused={false} />
          <Loader2 className="size-3.5 animate-spin text-brand-cyan motion-reduce:animate-none" aria-hidden="true" />
          {stage && <span>{E.styleStage}</span>}
          <span>{E.progress(done, total)}</span>
          <span className="text-muted-foreground">·</span>
          <span>{percent}</span>
        </div>
      </Tip>
    );
  } else if (status.phase === "paused") {
    main = (
      <Tip content={<><span className="block font-medium">{E.pausedTitle}</span><StyleTip status={status} />{status.error && <span className="mt-0.5 block text-muted-foreground [overflow-wrap:anywhere]">{status.error}</span>}{why && <span className="mt-0.5 block text-warning">{why}</span>}</>}>
        <button
          type="button"
          disabled={blocked}
          onClick={() => void engrave.resume()}
          aria-label={E.resumeLabel(done, total)}
          className={cn(BASE, "min-w-[118px] justify-center tabular-nums ring-transparent", blocked ? "cursor-not-allowed text-muted-foreground/70" : "cursor-pointer bg-warning/[0.08] text-warning hover:bg-warning/[0.14]")}
        >
          <ProgressOutline percent={value} paused />
          {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}
          <span>{E.resume}</span>
          <span className="opacity-60">·</span>
          <span>{E.progress(done, total)}</span>
        </button>
      </Tip>
    );
  } else if (status.phase === "done") {
    const when = status.card ? E.doneHint(formatDateTime(status.card.createdAt)) : null;
    const title = stale ? E.stale : E.done;
    const action = why ?? (stale ? E.update : E.rebuildHint);
    main = (
      <Tip content={<><span className="block font-medium">{title}</span>{stale && <span className="mt-0.5 block text-muted-foreground">{staleText}</span>}{when && <span className="mt-0.5 block text-muted-foreground">{when}</span>}<StyleTip status={status} /><span className={cn("mt-0.5 block text-muted-foreground", why && "text-warning")}>{action}</span></>}>
        <button
          type="button"
          disabled={blocked}
          onClick={confirm}
          aria-label={[title, stale ? staleText : null, when, ...styleLines(status), styleFailure(status), action].filter(Boolean).join(". ")}
          className={cn(
            ICON,
            stale
              ? blocked ? "cursor-not-allowed bg-warning/[0.05] text-warning/60 ring-warning/20" : "cursor-pointer bg-warning/[0.08] text-warning ring-warning/30 hover:bg-warning/[0.14]"
              : blocked ? "cursor-not-allowed bg-success/[0.05] text-success/60 ring-success/20" : "cursor-pointer bg-success/[0.08] text-success ring-success/30 hover:bg-success/[0.14]",
          )}
        >
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : stale ? <BadgeAlert className="size-4" aria-hidden="true" /> : <BadgeCheck className="size-4" aria-hidden="true" />}
        </button>
      </Tip>
    );
  } else {
    const label = E.start;
    main = (
      <Tip content={why ?? E.startHint}>
        <button type="button" disabled={blocked} onClick={confirm} aria-label={why ? `${label}. ${why}` : label} className={cn(BASE, blocked ? INERT : ACTIVE)}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Gem className="size-4" aria-hidden="true" />}
          {label}
        </button>
      </Tip>
    );
  }

  return (
    <div className="flex shrink-0 items-center gap-1.5">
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

      <CardsConfirm
        plan={plan}
        busy={busy}
        onClose={() => setPlan(null)}
        onConfirm={() => {
          void engrave.start().then((ok) => ok && setPlan(null));
        }}
      />

      <AlertDialog open={stopping} onOpenChange={setStopping}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{E.cancel.title}</AlertDialogTitle>
            <AlertDialogDescription>
              {E.cancel.body(cardCounts.done)}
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
