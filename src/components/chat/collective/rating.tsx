import { useEffect, useState } from "react";
import { Clock3, Loader2, Lock, Star } from "lucide-react";

import { locale, t } from "@/i18n";
import {
  api,
  toBackendError,
  type Prestige,
  type Standing,
  type StandingDetail,
  type TalkMessage,
} from "@/lib/api";
import { formatDecimal, formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

const SCORES = [1, 2, 3, 4, 5] as const;

export function rateable(
  message: TalkMessage | null | undefined,
): message is TalkMessage {
  return (
    Boolean(message) &&
    message!.state === "answered" &&
    message!.reason !== "silent"
  );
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
  const label =
    value === null
      ? R.group
      : by === "agent"
        ? R.agent
        : by === "clone"
          ? R.clone
          : side === "provider"
            ? R.ownerProvider
            : R.mine;
  const shown = hover ?? value ?? 0;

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

  return (
    <div
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground",
        className,
      )}
    >
      <Tip
        content={side === "caller" ? R.hintCaller : R.hintProvider}
        align="start"
      >
        <span className="cursor-default">{label}</span>
      </Tip>
      <div
        role="group"
        aria-label={label}
        className="flex items-center"
        onMouseLeave={() => setHover(null)}
      >
        {SCORES.map((score) => (
          <button
            key={score}
            type="button"
            aria-pressed={value === score}
            aria-label={R.star(score)}
            disabled={busy || closed}
            onMouseEnter={() => setHover(score)}
            onFocus={() => setHover(score)}
            onBlur={() => setHover(null)}
            onClick={() => void rate(score)}
            className="grid size-5 cursor-pointer place-items-center rounded outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
          >
            <Star
              className={cn(
                "size-3.5 transition-colors motion-reduce:transition-none",
                score <= shown
                  ? "fill-warning text-warning"
                  : "text-muted-foreground/45",
                hover !== null && score <= shown && "opacity-80",
              )}
            />
          </button>
        ))}
      </div>
      {busy && (
        <Loader2
          className="size-3 animate-spin motion-reduce:animate-none"
          aria-label={t.common.loading}
        />
      )}
      {!busy && state === "pending" && (
        <Tip content={R.pending}>
          <Clock3 className="size-3" aria-label={R.pending} />
        </Tip>
      )}
      {!busy && !error && state === "refused" && (
        <span className="text-warning">{R.refused}</span>
      )}
      {closed && (
        <Tip content={R.closed}>
          <Lock className="size-3" aria-label={R.closed} />
        </Tip>
      )}
      {error && (
        <span role="alert" className="text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}

export function StandingBadge({
  standing,
  className,
}: {
  standing: Prestige | null | undefined;
  className?: string;
}) {
  const P = t.chat.collective;
  if (!standing) {
    return (
      <span
        title={P.standingNewHint}
        className={cn(
          "shrink-0 rounded-md bg-brand-cyan/10 px-1.5 py-px text-[10.5px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25",
          className,
        )}
      >
        {P.standingNew}
      </span>
    );
  }
  return (
    <span
      title={P.standingHint(formatInteger(standing.raters))}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 tabular-nums",
        className,
      )}
    >
      <Star className="size-3 fill-warning text-warning" />
      {P.standing(
        formatDecimal(standing.score),
        formatInteger(standing.raters),
      )}
    </span>
  );
}

function monthLabel(month: string): string {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m - 1, 15)).toLocaleDateString(locale(), {
    month: "short",
    timeZone: "UTC",
  });
}

function Spread({ spread }: { spread: StandingDetail["spread"] }) {
  const S = t.collective.standing;
  const max = Math.max(1, ...spread);
  return (
    <section aria-label={S.spread} className="space-y-2">
      <Tip content={S.spreadHint} align="start">
        <h3 className="cursor-default text-[12.5px] font-medium text-foreground/90">
          {S.spread}
        </h3>
      </Tip>
      <ul className="space-y-1.5">
        {[5, 4, 3, 2, 1].map((score) => {
          const count = spread[score - 1];
          return (
            <li
              key={score}
              className="flex items-center gap-2.5 text-[12px] tabular-nums"
            >
              <span className="flex w-7 shrink-0 items-center gap-0.5 text-muted-foreground">
                {score}
                <Star
                  className="size-3 text-muted-foreground/70"
                  aria-hidden="true"
                />
              </span>
              <span
                className="relative h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-accent/50"
                aria-hidden="true"
              >
                <span
                  className="absolute inset-y-0 left-0 rounded-full bg-brand-violet/80"
                  style={{ width: `${(count / max) * 100}%` }}
                />
              </span>
              <span className="w-12 shrink-0 text-right text-foreground/85">
                {formatInteger(count)}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function History({ points }: { points: StandingDetail["history"] }) {
  const S = t.collective.standing;
  const [active, setActive] = useState<number | null>(null);
  const width = 560;
  const height = 150;
  const pad = { left: 26, right: 12, top: 12, bottom: 24 };
  const x = (i: number) =>
    pad.left +
    (points.length <= 1
      ? (width - pad.left - pad.right) / 2
      : (i * (width - pad.left - pad.right)) / (points.length - 1));
  const y = (score: number) =>
    pad.top + ((5 - score) / 4) * (height - pad.top - pad.bottom);
  const line = points
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.score).toFixed(1)}`,
    )
    .join(" ");
  const shown = active !== null ? points[active] : null;
  return (
    <section aria-label={S.history} className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <Tip content={S.historyHint} align="start">
          <h3 className="cursor-default text-[12.5px] font-medium text-foreground/90">
            {S.history}
          </h3>
        </Tip>
        <p
          className="min-h-4 text-[11.5px] text-muted-foreground tabular-nums"
          aria-live="polite"
        >
          {shown
            ? `${monthLabel(shown.month)} · ${formatDecimal(shown.score)} · ${S.people(formatInteger(shown.raters))}`
            : ""}
        </p>
      </div>
      {points.length === 0 ? (
        <p className="text-[12px] text-muted-foreground">{S.noneBody}</p>
      ) : (
        <>
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-auto w-full"
            role="img"
            aria-label={S.history}
            onMouseLeave={() => setActive(null)}
          >
            {[1, 3, 5].map((v) => (
              <g key={v}>
                <line
                  x1={pad.left}
                  x2={width - pad.right}
                  y1={y(v)}
                  y2={y(v)}
                  className="stroke-border/60"
                  strokeWidth={1}
                />
                <text
                  x={pad.left - 8}
                  y={y(v) + 3.5}
                  textAnchor="end"
                  className="fill-muted-foreground text-[10px]"
                >
                  {v}
                </text>
              </g>
            ))}
            {active !== null && (
              <line
                x1={x(active)}
                x2={x(active)}
                y1={pad.top}
                y2={height - pad.bottom}
                className="stroke-muted-foreground/40"
                strokeWidth={1}
              />
            )}
            {points.length > 1 && (
              <path
                d={line}
                fill="none"
                className="stroke-brand-violet"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}
            {points.map((p, i) => (
              <g key={p.month}>
                <circle
                  cx={x(i)}
                  cy={y(p.score)}
                  r={active === i ? 5 : 4}
                  className="fill-brand-violet stroke-background"
                  strokeWidth={2}
                />
                <text
                  x={x(i)}
                  y={height - 6}
                  textAnchor="middle"
                  className="fill-muted-foreground text-[10px]"
                >
                  {monthLabel(p.month)}
                </text>
                <rect
                  x={x(i) - 18}
                  y={0}
                  width={36}
                  height={height}
                  fill="transparent"
                  onMouseEnter={() => setActive(i)}
                />
              </g>
            ))}
          </svg>
          <table className="sr-only">
            <caption>{S.history}</caption>
            <tbody>
              {points.map((p) => (
                <tr key={p.month}>
                  <th scope="row">{monthLabel(p.month)}</th>
                  <td>{formatDecimal(p.score)}</td>
                  <td>{S.people(formatInteger(p.raters))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

export function StandingSummary({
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
      onClick={onOpen}
      disabled={detail === undefined}
      aria-label={S.open}
      className={cn(
        "inline-flex min-w-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-[12.5px] text-muted-foreground tabular-nums outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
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
          <span className="font-medium text-foreground/90">
            {formatDecimal(prestige.score)}
          </span>
          <span>· {S.people(formatInteger(prestige.raters))}</span>
        </>
      ) : (
        <span className="text-brand-cyan">{t.chat.collective.isNew}</span>
      )}
    </button>
  );
}

export function StandingDialog({
  open,
  onClose,
  title,
  body,
  detail,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  body: string;
  detail: StandingDetail | null;
}) {
  const S = t.collective.standing;
  const prestige = detail?.prestige ?? null;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[620px]">
        <div className="space-y-5 px-6 py-5">
          <div className="pr-8">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="mt-1 text-[12.5px] leading-5">
              {body}
            </DialogDescription>
          </div>
          {detail === null ? (
            <p className="text-[12.5px] text-muted-foreground">
              {S.unavailable}
            </p>
          ) : (
            <>
              <div className="flex items-baseline gap-2.5">
                {prestige ? (
                  <>
                    <Star
                      className="size-5 self-center fill-warning text-warning"
                      aria-hidden="true"
                    />
                    <span className="text-[30px] leading-none font-semibold tracking-tight text-foreground tabular-nums">
                      {formatDecimal(prestige.score)}
                    </span>
                    <span
                      className="text-[13px] text-muted-foreground"
                      title={t.chat.collective.prestigeHint(
                        formatInteger(prestige.raters),
                      )}
                    >
                      {S.people(formatInteger(prestige.raters))}
                    </span>
                  </>
                ) : (
                  <div>
                    <p className="text-[15px] font-medium text-foreground">
                      {S.none}
                    </p>
                    <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                      {S.noneBody}
                    </p>
                  </div>
                )}
              </div>
              <Spread spread={detail.spread} />
              <History points={detail.history} />
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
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
