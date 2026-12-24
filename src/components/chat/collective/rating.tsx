import { useEffect, useId, useMemo, useState } from "react";
import {
  ChevronRight,
  Clock3,
  Loader2,
  Lock,
  Star,
  TrendingDown,
  TrendingUp,
} from "lucide-react";

import { locale, t } from "@/i18n";
import {
  api,
  toBackendError,
  type Prestige,
  type Standing,
  type StandingDetail,
  type TalkMessage,
} from "@/lib/api";
import { formatInteger, formatMonthShort } from "@/lib/format";
import { RULES } from "@/lib/rules.generated";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

const SCORES = Array.from({ length: RULES.ratingMax - RULES.ratingMin + 1 }, (_, i) => RULES.ratingMin + i);

export function formatScore(score: number): string {
  return score.toLocaleString(locale(), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

export function rateable(
  message: TalkMessage | null | undefined,
): message is TalkMessage {
  return (
    Boolean(message) &&
    message!.state === "answered" &&
    message!.reason !== "silent"
  );
}

export function ScoreStars({
  score,
  className,
  size = "size-3.5",
}: {
  score: number;
  className?: string;
  size?: string;
}) {
  return (
    <span
      className={cn("inline-flex items-center gap-0.5", className)}
      aria-hidden="true"
    >
      {SCORES.map((n) => {
        const fill = Math.max(0, Math.min(1, score - (n - 1)));
        return (
          <span key={n} className={cn("relative inline-block", size)}>
            <Star
              className={cn("absolute inset-0 text-muted-foreground/35", size)}
            />
            <span
              className="absolute inset-y-0 left-0 overflow-hidden"
              style={{ width: `${fill * 100}%` }}
            >
              <Star className={cn("fill-warning text-warning", size)} />
            </span>
          </span>
        );
      })}
    </span>
  );
}

function useRating(message: TalkMessage) {
  const [value, setValue] = useState<number | null>(message.rating);
  const [by, setBy] = useState(message.ratingBy);
  const [state, setState] = useState(message.ratingState);
  const [hover, setHover] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setValue(message.rating);
    setBy(message.ratingBy);
    setState(message.ratingState);
  }, [message.rating, message.ratingBy, message.ratingState]);

  const closed =
    state === "closed" ||
    (message.ratingUntil !== null && Date.now() > message.ratingUntil);
  const rate = async (score: number) => {
    if (busy || closed || score === value) return;
    setBusy(true);
    setError(null);
    try {
      const rated = await api.collectiveRate(message.id, score);
      setValue(rated.rating);
      setBy(rated.ratingBy);
      setState(rated.ratingState);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setBusy(false);
    }
  };
  return { value, by, state, hover, setHover, busy, error, closed, rate };
}

function Stars({
  rating,
  size,
  gap,
}: {
  rating: ReturnType<typeof useRating>;
  size: string;
  gap: string;
}) {
  const R = t.chat.talk.rating;
  const shown = rating.hover ?? rating.value ?? 0;
  return (
    <div
      role="group"
      className={cn("flex items-center max-md:gap-0", gap)}
      onMouseLeave={() => rating.setHover(null)}
    >
      {SCORES.map((score) => (
        <button
          key={score}
          type="button"
          aria-pressed={rating.value === score}
          aria-label={R.star(score)}
          disabled={rating.busy || rating.closed}
          onMouseEnter={() => rating.setHover(score)}
          onFocus={() => rating.setHover(score)}
          onBlur={() => rating.setHover(null)}
          onClick={() => void rating.rate(score)}
          className="grid cursor-pointer place-items-center rounded-md p-0.5 outline-none transition-transform focus-visible:ring-2 focus-visible:ring-ring enabled:hover:scale-110 disabled:cursor-default motion-reduce:transition-none max-md:size-11 max-md:p-0"
        >
          <Star
            className={cn(
              size,
              "transition-colors motion-reduce:transition-none",
              score <= shown
                ? "fill-warning text-warning"
                : "text-muted-foreground/45",
              rating.hover !== null && score <= shown && "opacity-85",
            )}
          />
        </button>
      ))}
    </div>
  );
}

function RatingState({ rating }: { rating: ReturnType<typeof useRating> }) {
  const R = t.chat.talk.rating;
  return (
    <>
      {rating.busy && (
        <Loader2
          className="size-3.5 animate-spin motion-reduce:animate-none"
          aria-label={t.common.loading}
        />
      )}
      {!rating.busy && rating.state === "pending" && (
        <Tip content={R.pending}>
          <Clock3 className="size-3.5" aria-label={R.pending} />
        </Tip>
      )}
      {!rating.busy && !rating.error && rating.state === "refused" && (
        <span className="text-warning">{R.refused}</span>
      )}
      {rating.closed && (
        <Tip content={R.closed}>
          <Lock className="size-3.5" aria-label={R.closed} />
        </Tip>
      )}
      {rating.error && (
        <span role="alert" className="text-destructive">
          {rating.error}
        </span>
      )}
    </>
  );
}

function labelOf(
  value: number | null,
  by: TalkMessage["ratingBy"],
  side: "caller" | "provider",
): string {
  const R = t.chat.talk.rating;
  return value === null
    ? R.group
    : by === "agent"
      ? R.agent
      : by === "clone"
        ? R.clone
        : side === "provider"
          ? R.ownerProvider
          : R.mine;
}

export function RatingPicker({
  message,
  side,
  className,
}: {
  message: TalkMessage;
  side: "caller" | "provider";
  className?: string;
}) {
  const R = t.chat.talk.rating;
  const rating = useRating(message);
  const label = labelOf(rating.value, rating.by, side);
  return (
    <div
      className={cn(
        "inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-full bg-card/60 py-1 pr-2 pl-3 text-[11.5px] text-muted-foreground ring-1 ring-inset ring-border/60 max-md:rounded-2xl max-md:py-0.5 max-md:pr-1",
        className,
      )}
    >
      <Tip
        content={side === "caller" ? R.hintCaller : R.hintProvider}
        align="start"
      >
        <span className="cursor-default">{label}</span>
      </Tip>
      <Stars rating={rating} size="size-3.5" gap="gap-0" />
      <RatingState rating={rating} />
    </div>
  );
}

export function RatingStrip({
  message,
  className,
}: {
  message: TalkMessage;
  className?: string;
}) {
  const R = t.chat.talk.rating;
  const rating = useRating(message);
  const sub =
    rating.value === null
      ? R.stripAsk
      : rating.by === "agent"
        ? R.stripAgent(rating.value)
        : R.stripMine(rating.value);
  return (
    <div
      className={cn(
        "relative flex flex-wrap items-center gap-x-4 gap-y-2.5 overflow-hidden border-b border-warning/15 bg-gradient-to-r from-warning/[0.09] via-brand-violet/[0.05] to-transparent px-6 py-3",
        className,
      )}
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-warning/12 ring-1 ring-inset ring-warning/30">
        <Star className="size-4 fill-warning text-warning" />
      </span>
      <div className="min-w-[12rem] flex-1">
        <p className="text-[13px] font-semibold text-foreground">
          {R.stripTitle}
        </p>
        <p className="mt-0.5 text-[11.5px] leading-4 text-muted-foreground">
          {sub}
          <span className="text-muted-foreground/70"> · {R.stripNote}</span>
        </p>
      </div>
      <div className="flex items-center gap-2 text-[11.5px] text-muted-foreground">
        <Stars rating={rating} size="size-6" gap="gap-0.5" />
        <RatingState rating={rating} />
      </div>
    </div>
  );
}

function standingTone(score: number): string {
  return score < 2.5
    ? "text-warning ring-warning/35 bg-warning/[0.08]"
    : "text-foreground/90 ring-border/80 bg-background/40";
}

export function StandingPill({
  standing,
  className,
}: {
  standing: Prestige | null | undefined;
  className?: string;
}) {
  const P = t.chat.collective;
  if (!standing) {
    return (
      <Tip content={P.standingNewHint}>
        <span
          className={cn(
            "inline-flex shrink-0 cursor-default items-center rounded-full bg-brand-cyan/10 px-1.5 py-px text-[10.5px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25",
            className,
          )}
        >
          {P.standingNew}
        </span>
      </Tip>
    );
  }
  return (
    <Tip
      content={P.standingHint(
        formatScore(standing.score),
        formatInteger(standing.raters),
      )}
    >
      <span
        className={cn(
          "inline-flex shrink-0 cursor-default items-center gap-1 rounded-full px-1.5 py-px text-[10.5px] font-semibold tabular-nums ring-1 ring-inset",
          standingTone(standing.score),
          className,
        )}
        aria-label={P.standingHint(
          formatScore(standing.score),
          formatInteger(standing.raters),
        )}
      >
        <Star className="size-2.5 fill-warning text-warning" />
        {formatScore(standing.score)}
      </span>
    </Tip>
  );
}

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function lastMonths(count: number): string[] {
  const now = new Date();
  return Array.from({ length: count }, (_, i) =>
    monthKey(new Date(now.getFullYear(), now.getMonth() - (count - 1 - i), 15)),
  );
}

function monthLabel(month: string): string {
  return formatMonthShort(`${month}-15`);
}

function change(detail: StandingDetail): number | null {
  const h = detail.history;
  if (h.length < 2) return null;
  const diff =
    Math.round((h[h.length - 1].score - h[h.length - 2].score) * 10) / 10;
  return diff;
}

function yearOf(month: string): string {
  return `’${month.slice(2, 4)}`;
}

function Chart({
  points,
  height,
  compact = false,
  active,
  onActive,
}: {
  points: StandingDetail["history"];
  height: number;
  compact?: boolean;
  active?: number | null;
  onActive?: (i: number | null) => void;
}) {
  const gradient = useId().replace(/:/g, "");
  const months = useMemo(() => lastMonths(RULES.ratingHistoryMonths), []);
  const width = compact ? 300 : 560;
  const pad = compact
    ? { left: 16, right: 30, top: 10, bottom: 20 }
    : { left: 26, right: 16, top: 14, bottom: 28 };
  const x = (i: number) =>
    pad.left + (i * (width - pad.left - pad.right)) / (months.length - 1);
  const y = (score: number) =>
    pad.top + ((5 - score) / 4) * (height - pad.top - pad.bottom);
  const byMonth = new Map(points.map((p) => [p.month, p]));
  const placed = months
    .map((m, i) => ({ i, p: byMonth.get(m) }))
    .filter((v): v is { i: number; p: StandingDetail["history"][number] } =>
      Boolean(v.p),
    );
  const line = placed
    .map(
      ({ i, p }, k) =>
        `${k === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.score).toFixed(1)}`,
    )
    .join(" ");
  const area =
    placed.length > 1
      ? `${line} L${x(placed[placed.length - 1].i).toFixed(1)},${height - pad.bottom} L${x(placed[0].i).toFixed(1)},${height - pad.bottom} Z`
      : "";
  const last = placed[placed.length - 1];
  const label = (i: number) => {
    const m = months[i];
    const yearChange = i === 0 || m.slice(0, 4) !== months[i - 1].slice(0, 4);
    return yearChange ? `${monthLabel(m)} ${yearOf(m)}` : monthLabel(m);
  };
  const shownLabels = months.map((_, i) => i).filter((i) => !compact || i % 3 === 0 || i === months.length - 1);
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-auto w-full overflow-visible"
      role="img"
      aria-label={t.collective.standing.history}
      onMouseLeave={() => onActive?.(null)}
    >
      <defs>
        <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
          <stop
            offset="0%"
            stopColor="var(--color-brand-violet)"
            stopOpacity="0.38"
          />
          <stop
            offset="100%"
            stopColor="var(--color-brand-violet)"
            stopOpacity="0"
          />
        </linearGradient>
      </defs>
      <rect
        x={pad.left}
        y={pad.top}
        width={width - pad.left - pad.right}
        height={height - pad.top - pad.bottom}
        rx={compact ? 4 : 6}
        className="fill-white/[0.015] stroke-border/50"
        strokeWidth={1}
      />
      {months.map((m, i) =>
        i === 0 || i === months.length - 1 ? null : (
          <line
            key={m}
            x1={x(i)}
            x2={x(i)}
            y1={pad.top}
            y2={height - pad.bottom}
            className="stroke-border/30"
            strokeWidth={1}
          />
        ),
      )}
      {[2, 3, 4].map((v) => (
        <line
          key={v}
          x1={pad.left}
          x2={width - pad.right}
          y1={y(v)}
          y2={y(v)}
          className="stroke-border/40"
          strokeWidth={1}
          strokeDasharray={v === 3 ? undefined : "2 4"}
        />
      ))}
      {[1, 3, 5].map((v) => (
        <text
          key={v}
          x={pad.left - (compact ? 5 : 9)}
          y={y(v) + 3.5}
          textAnchor="end"
          className={cn(
            "fill-muted-foreground/75 tabular-nums",
            compact ? "text-[9px]" : "text-[10px]",
          )}
        >
          {v}
        </text>
      ))}
      {active !== null && active !== undefined && (
        <line
          x1={x(active)}
          x2={x(active)}
          y1={pad.top}
          y2={height - pad.bottom}
          className="stroke-brand-lavender/50"
          strokeWidth={1.25}
        />
      )}
      {area && <path d={area} fill={`url(#${gradient})`} />}
      {placed.length > 1 && (
        <path
          d={line}
          fill="none"
          className="stroke-brand-violet"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
      {placed.map(({ i, p }) => (
        <circle
          key={p.month}
          cx={x(i)}
          cy={y(p.score)}
          r={active === i ? 5.5 : compact ? 3.25 : 4}
          className="fill-brand-lavender stroke-card"
          strokeWidth={2}
        />
      ))}
      {last && (
        <text
          x={x(last.i) + (compact ? 7 : 9)}
          y={y(last.p.score) + 3.5}
          className={cn(
            "fill-foreground font-semibold tabular-nums",
            compact ? "text-[10px]" : "text-[11px]",
          )}
        >
          {formatScore(last.p.score)}
        </text>
      )}
      {shownLabels.map((i) => (
        <text
          key={months[i]}
          x={x(i)}
          y={height - (compact ? 5 : 8)}
          textAnchor={
            compact && i === 0
              ? "start"
              : compact && i === months.length - 1
                ? "end"
                : "middle"
          }
          className={cn(
            compact ? "text-[9px]" : "text-[10px]",
            byMonth.has(months[i])
              ? "fill-foreground/80"
              : "fill-muted-foreground/60",
          )}
        >
          {label(i)}
        </text>
      ))}
      {onActive &&
        months.map((m, i) =>
          byMonth.has(m) ? (
            <rect
              key={`h${m}`}
              x={x(i) - 20}
              y={0}
              width={40}
              height={height}
              fill="transparent"
              onMouseEnter={() => onActive(i)}
            />
          ) : null,
        )}
    </svg>
  );
}

function Spread({
  spread,
  compact = false,
}: {
  spread: StandingDetail["spread"];
  compact?: boolean;
}) {
  const total = spread.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...spread);
  return (
    <ul className={compact ? "space-y-1" : "space-y-2"}>
      {[5, 4, 3, 2, 1].map((score) => {
        const count = spread[score - RULES.ratingMin];
        const share = total > 0 ? Math.round((count / total) * 100) : 0;
        return (
          <li
            key={score}
            className={cn(
              "flex items-center tabular-nums",
              compact ? "gap-1.5 text-[10.5px]" : "gap-3 text-[12px]",
            )}
          >
            <span
              className={cn(
                "flex shrink-0 items-center justify-end gap-0.5 text-muted-foreground",
                compact ? "w-5" : "w-7",
              )}
            >
              {score}
              <Star
                className={cn(
                  "fill-warning/80 text-warning/80",
                  compact ? "size-2.5" : "size-3",
                )}
                aria-hidden="true"
              />
            </span>
            <span
              className={cn(
                "relative min-w-0 flex-1 overflow-hidden rounded-full bg-white/[0.06] ring-1 ring-inset ring-white/[0.04]",
                compact ? "h-1.5" : "h-2.5",
              )}
              aria-hidden="true"
            >
              <span
                className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-brand-violet to-brand-lavender transition-[width] duration-500 motion-reduce:transition-none"
                style={{
                  width: count > 0 ? `max(${(count / max) * 100}%, 6px)` : "0%",
                }}
              />
            </span>
            {!compact && (
              <span className="flex w-20 shrink-0 items-baseline justify-end gap-1.5">
                <span className="text-foreground/90">
                  {formatInteger(count)}
                </span>
                <span className="w-9 text-right text-[11px] text-muted-foreground/70">
                  {share}%
                </span>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Delta({ detail }: { detail: StandingDetail }) {
  const S = t.collective.standing;
  const diff = change(detail);
  if (diff === null) return <span className="text-muted-foreground/70">—</span>;
  const Icon = diff < 0 ? TrendingDown : TrendingUp;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1",
        diff > 0
          ? "text-success"
          : diff < 0
            ? "text-warning"
            : "text-muted-foreground",
      )}
    >
      {diff !== 0 && <Icon className="size-3.5" aria-hidden="true" />}
      {diff === 0
        ? S.steady
        : `${diff > 0 ? "+" : "−"}${formatScore(Math.abs(diff))}`}
    </span>
  );
}

function Hero({
  detail,
  raters,
}: {
  detail: StandingDetail;
  raters: (n: string) => string;
}) {
  const S = t.collective.standing;
  const prestige = detail.prestige;
  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-violet/[0.16] via-card/60 to-warning/[0.06] p-5 ring-1 ring-inset ring-brand-violet/25">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 -right-10 size-48 rounded-full bg-warning/10 blur-3xl"
      />
      {prestige ? (
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-[46px] leading-none font-semibold tracking-tight text-foreground tabular-nums">
                {formatScore(prestige.score)}
              </span>
              <span className="text-[14px] text-muted-foreground">/ 5</span>
            </div>
            <ScoreStars
              score={prestige.score}
              size="size-5"
              className="mt-2.5"
            />
          </div>
          <dl className="grid grid-cols-3 gap-x-6 gap-y-1 text-[12px]">
            <div>
              <dt className="text-muted-foreground">{S.ratersLabel}</dt>
              <dd className="mt-0.5 text-[15px] font-semibold text-foreground tabular-nums">
                {raters(formatInteger(prestige.raters))}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{S.period}</dt>
              <dd className="mt-0.5 text-[15px] font-semibold text-foreground">
                {S.periodValue}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{S.change}</dt>
              <dd className="mt-0.5 text-[15px] font-semibold tabular-nums">
                <Delta detail={detail} />
              </dd>
            </div>
          </dl>
        </div>
      ) : (
        <div className="relative flex items-center gap-4">
          <ScoreStars score={0} size="size-6" />
          <div>
            <p className="text-[15px] font-semibold text-foreground">
              {S.none}
            </p>
            <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">
              {S.noneBody}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function Panel({
  title,
  hint,
  aside,
  children,
}: {
  title: string;
  hint: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="rounded-2xl bg-background/40 p-4 ring-1 ring-inset ring-border/60"
    >
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[13px] font-semibold text-foreground">{title}</h3>
          <p className="text-[11.5px] text-muted-foreground">{hint}</p>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function HistoryPanel({ detail }: { detail: StandingDetail }) {
  const S = t.collective.standing;
  const [active, setActive] = useState<number | null>(null);
  const months = useMemo(() => lastMonths(RULES.ratingHistoryMonths), []);
  const point =
    active !== null
      ? detail.history.find((p) => p.month === months[active])
      : null;
  return (
    <Panel
      title={S.history}
      hint={S.historyHint}
      aside={
        <p
          className="min-h-4 shrink-0 text-[11.5px] text-muted-foreground tabular-nums"
          aria-live="polite"
        >
          {point ? (
            <>
              <span className="text-foreground/85">
                {monthLabel(point.month)}
              </span>{" "}
              · ★ {formatScore(point.score)} ·{" "}
              {S.people(formatInteger(point.raters))}
            </>
          ) : null}
        </p>
      }
    >
      {detail.history.length === 0 ? (
        <p className="py-6 text-center text-[12px] text-muted-foreground">
          {S.historyEmpty}
        </p>
      ) : (
        <>
          <Chart
            points={detail.history}
            height={160}
            active={active}
            onActive={setActive}
          />
          <table className="sr-only">
            <caption>{S.history}</caption>
            <tbody>
              {detail.history.map((p) => (
                <tr key={p.month}>
                  <th scope="row">{monthLabel(p.month)}</th>
                  <td>{formatScore(p.score)}</td>
                  <td>{S.people(formatInteger(p.raters))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Panel>
  );
}

export function StandingDialog({
  open,
  onClose,
  title,
  body,
  detail,
  raters,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  body: string;
  detail: StandingDetail | null;
  raters?: (n: string) => string;
}) {
  const S = t.collective.standing;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[660px]">
        <div className="max-h-[calc(100vh-5rem)] space-y-4 overflow-y-auto px-6 pt-5 pb-6 scrollbar-thin">
          <div className="pr-8">
            <DialogTitle className="flex items-center gap-2">
              <Star
                className="size-4 fill-warning text-warning"
                aria-hidden="true"
              />
              {title}
            </DialogTitle>
            <DialogDescription className="mt-1 text-[12.5px] leading-5">
              {body}
            </DialogDescription>
          </div>
          {detail === null ? (
            <p className="rounded-xl bg-background/40 px-4 py-6 text-center text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/60">
              {S.unavailable}
            </p>
          ) : (
            <>
              <Hero detail={detail} raters={raters ?? S.people} />
              <Panel title={S.spread} hint={S.spreadHint}>
                <Spread spread={detail.spread} />
              </Panel>
              <HistoryPanel detail={detail} />
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PrestigeBadgeButton({
  detail,
  onOpen,
  className,
}: {
  detail: StandingDetail | null | undefined;
  onOpen: () => void;
  className?: string;
}) {
  const S = t.collective.standing;
  const prestige = detail?.prestige ?? null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      disabled={detail === undefined}
      aria-label={S.open}
      title={
        prestige
          ? t.chat.collective.prestigeHint(formatInteger(prestige.raters))
          : undefined
      }
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[12px] text-white/90 tabular-nums ring-1 ring-inset ring-white/15 backdrop-blur-md outline-none transition-colors hover:bg-black/70 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
        className,
      )}
    >
      {detail === undefined ? (
        <Loader2
          className="size-3.5 animate-spin motion-reduce:animate-none"
          aria-label={S.loading}
        />
      ) : detail === null ? (
        <span title={S.unavailable}>—</span>
      ) : prestige ? (
        <>
          <Star className="size-3.5 fill-warning text-warning" />
          <span className="font-semibold">{formatScore(prestige.score)}</span>
          <span className="text-white/65">
            · {S.people(formatInteger(prestige.raters))}
          </span>
        </>
      ) : (
        <>
          <Star className="size-3.5 text-white/60" />
          <span>{t.chat.collective.isNew}</span>
        </>
      )}
    </button>
  );
}

export function StandingCard({
  detail,
  onOpen,
}: {
  detail: StandingDetail | null | undefined;
  onOpen: () => void;
}) {
  const S = t.collective.standing;
  if (detail === undefined) {
    return (
      <div className="flex h-[118px] items-center justify-center rounded-2xl bg-background/30 ring-1 ring-inset ring-border/60">
        <Loader2
          className="size-4 animate-spin text-muted-foreground motion-reduce:animate-none"
          aria-label={S.loading}
        />
      </div>
    );
  }
  if (detail === null)
    return (
      <p className="rounded-2xl bg-background/30 px-4 py-5 text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/60">
        {S.unavailable}
      </p>
    );
  const prestige = detail.prestige;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={S.open}
      className="group grid w-full cursor-pointer items-center gap-5 overflow-hidden rounded-2xl bg-gradient-to-br from-brand-violet/[0.12] via-card/50 to-transparent p-5 text-left ring-1 ring-inset ring-brand-violet/20 outline-none transition-[box-shadow,background-color] hover:ring-brand-violet/40 focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
    >
      <div className="min-w-0">
        {prestige ? (
          <>
            <div className="flex items-baseline gap-1.5">
              <span className="text-[34px] leading-none font-semibold tracking-tight text-foreground tabular-nums">
                {formatScore(prestige.score)}
              </span>
              <span className="text-[12.5px] text-muted-foreground">/ 5</span>
            </div>
            <ScoreStars score={prestige.score} size="size-4" className="mt-2" />
            <p className="mt-1.5 text-[12px] text-muted-foreground">
              {S.providers(formatInteger(prestige.raters))}
            </p>
          </>
        ) : (
          <>
            <ScoreStars score={0} size="size-4" />
            <p className="mt-2 text-[14px] font-semibold text-foreground">
              {t.chat.collective.standingNew}
            </p>
            <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">
              {S.ownNone}
            </p>
          </>
        )}
      </div>
      <div className="min-w-0">
        <p className="mb-1.5 text-[11px] text-muted-foreground">{S.spread}</p>
        <Spread spread={detail.spread} compact />
      </div>
      <div className="min-w-0">
        <p className="mb-1.5 text-[11px] text-muted-foreground">{S.history}</p>
        {detail.history.length > 0 ? (
          <Chart points={detail.history} height={96} compact />
        ) : (
          <p className="flex h-[96px] items-center text-[11.5px] text-muted-foreground/70">
            {S.historyEmpty}
          </p>
        )}
      </div>
      <span className="hidden items-center gap-0.5 text-[12px] font-medium text-brand-lavender sm:flex">
        {S.details}
        <ChevronRight className="size-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
      </span>
    </button>
  );
}

export function useStanding(): {
  standing: Standing | null | undefined;
  reload: () => void;
} {
  const [standing, setStanding] = useState<Standing | null | undefined>(
    undefined,
  );
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    api.collectiveStanding().then(
      (s) => live && setStanding(s),
      () => live && setStanding(null),
    );
    return () => {
      live = false;
    };
  }, [tick]);
  return { standing, reload: () => setTick((n) => n + 1) };
}
