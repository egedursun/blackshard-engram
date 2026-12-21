import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronsDown, ChevronsUp, Equal, Feather, Globe, Handshake, Heart, MessageCircle, MoveHorizontal, ScrollText, Swords, UserRound, type LucideIcon } from "lucide-react";

import { t } from "@/i18n";
import { api, CLOSENESS, ROLES, toBackendError, type Rol, type StyleCell, type StyleForm, type StyleOverview, type Yakinlik } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Section } from "@/components/ui/section";
import { Bar } from "@/components/ui/skeleton";
import { LoadError, LoadNotice } from "@/components/ui/load-error";
import { Tip } from "@/components/ui/tip";

export const ROLE_ICON: Record<Rol, LucideIcon> = { partner: Heart, ust: ChevronsUp, esit: Equal, alt: ChevronsDown };
export const CLOSENESS_ICON: Record<Yakinlik, LucideIcon> = { yakin: Handshake, uzak: MoveHorizontal, hasim: Swords };

type Channel = "chat" | "long";

const TONE: Record<Channel, { fill: string; text: string; icon: string; swatch: string }> = {
  chat: {
    fill: "bg-brand-cyan/[0.07] shadow-[inset_0_2px_0_color-mix(in_oklab,var(--brand-cyan)_55%,transparent)]",
    text: "text-foreground",
    icon: "text-brand-cyan",
    swatch: "bg-brand-cyan/70",
  },
  long: {
    fill: "bg-brand-violet/[0.10] shadow-[inset_0_2px_0_color-mix(in_oklab,var(--brand-violet)_70%,transparent)]",
    text: "text-foreground",
    icon: "text-brand-lavender",
    swatch: "bg-brand-violet/80",
  },
};

const DIM = "bg-white/[0.015] text-muted-foreground/45";
const COLUMNS = "grid grid-cols-[auto_repeat(6,minmax(0,1fr))] gap-x-1.5 gap-y-1.5";

const STYLE_EVENTS_MS = 2_000;

function isEmpty(overview: StyleOverview): boolean {
  return overview.self.paragraphs === 0 && overview.public.paragraphs === 0 && overview.cells.every((c) => c.chat.paragraphs === 0 && c.long.paragraphs === 0);
}

function formLine(channel: Channel, form: StyleForm): string {
  const L = t.overview.style;
  return `${L.count(channel === "chat" ? L.chat : L.long, form.paragraphs)} · ${form.sends ? L.sends : L.silent}`;
}

function TipBody({ title, lines }: { title: string; lines: string[] }) {
  return (
    <>
      <span className="block font-medium text-foreground">{title}</span>
      {lines.map((line) => (
        <span key={line} className="mt-0.5 block text-muted-foreground tabular-nums">
          {line}
        </span>
      ))}
    </>
  );
}

function Half({ channel, form }: { channel: Channel; form: StyleForm }) {
  return (
    <span data-channel={channel} data-sends={form.sends} className={cn("grid place-items-center text-[14.5px] leading-none font-semibold tabular-nums transition-colors @max-md:text-[13px]", form.sends ? cn(TONE[channel].fill, TONE[channel].text) : DIM)}>
      {formatInteger(form.paragraphs)}
    </span>
  );
}

function Cell({ cell }: { cell: StyleCell }) {
  const L = t.overview.style;
  const title = L.cell(t.people.roles[cell.rol], t.people.closeness[cell.yakinlik]);
  const lines = [formLine("chat", cell.chat), formLine("long", cell.long), L.people(cell.people)];
  return (
    <Tip content={<TipBody title={title} lines={lines} />} align="center" className="col-span-2 block min-w-0">
      <div
        role="group"
        tabIndex={0}
        aria-label={[title, ...lines].join(". ")}
        data-cell={`${cell.rol}-${cell.yakinlik}`}
        className="grid h-11 w-full grid-cols-2 divide-x divide-border/50 overflow-hidden rounded-lg ring-1 ring-inset ring-border/60 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Half channel="chat" form={cell.chat} />
        <Half channel="long" form={cell.long} />
      </div>
    </Tip>
  );
}

function Single({ icon: Icon, label, hint, form, cellKey }: { icon: LucideIcon; label: string; hint: string; form: StyleForm; cellKey: string }) {
  const lines = [hint, formLine("long", form)];
  return (
    <Tip content={<TipBody title={label} lines={lines} />} align="center" className="col-span-3 mt-1.5 block min-w-0">
      <div
        role="group"
        tabIndex={0}
        aria-label={[label, ...lines].join(". ")}
        data-cell={cellKey}
        data-sends={form.sends}
        className={cn(
          "flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 ring-1 ring-inset ring-border/60 outline-none focus-visible:ring-2 focus-visible:ring-ring @max-md:flex-col @max-md:items-start @max-md:justify-center @max-md:gap-0.5 @max-md:px-2.5",
          form.sends ? TONE.long.fill : DIM,
        )}
      >
        <span className={cn("flex min-w-0 items-center gap-1.5 text-[12px]", form.sends ? "text-foreground/80" : "text-muted-foreground/70")}>
          <Icon className={cn("size-3.5 shrink-0", form.sends ? TONE.long.icon : "text-muted-foreground/60")} aria-hidden="true" />
          <span className="truncate">{label}</span>
        </span>
        <span className={cn("text-[14.5px] leading-none font-semibold tabular-nums @max-md:text-[13px]", form.sends ? "text-foreground" : "text-muted-foreground/45")}>{formatInteger(form.paragraphs)}</span>
      </div>
    </Tip>
  );
}

function RoleLabel({ rol }: { rol: Rol }) {
  const Icon = ROLE_ICON[rol];
  return (
    <div className="flex h-11 items-center gap-1.5 pr-1.5 text-[12px] text-muted-foreground @max-md:w-12 @max-md:flex-col @max-md:justify-center @max-md:gap-0.5 @max-md:pr-0 @max-md:text-[10.5px]">
      <Icon className="size-3.5 shrink-0 text-foreground/70" aria-hidden="true" />
      <span className="truncate">{t.people.roles[rol]}</span>
    </div>
  );
}

function ClosenessHead({ yakinlik }: { yakinlik: Yakinlik }) {
  const Icon = CLOSENESS_ICON[yakinlik];
  return (
    <div className="col-span-2 flex min-w-0 items-center justify-center gap-1.5 text-[12px] text-muted-foreground @max-md:text-[11px]">
      <Icon className="size-3.5 shrink-0 text-foreground/70" aria-hidden="true" />
      <span className="truncate">{t.people.closeness[yakinlik]}</span>
    </div>
  );
}

function ChannelHead({ channel }: { channel: Channel }) {
  const L = t.overview.style;
  const Icon = channel === "chat" ? MessageCircle : ScrollText;
  return (
    <span className="grid place-items-center" title={channel === "chat" ? L.chat : L.long}>
      <Icon className={cn("size-3", TONE[channel].icon)} aria-hidden="true" />
    </span>
  );
}

function Legend() {
  const L = t.overview.style;
  const item = (channel: Channel, label: string, hint: string) => (
    <span className="flex items-center gap-1.5">
      <span className={cn("size-2 shrink-0 rounded-[3px]", TONE[channel].swatch)} aria-hidden="true" />
      <span className="text-foreground/80">{label}</span>
      <span className="@max-md:hidden">· {hint}</span>
    </span>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] leading-4 text-muted-foreground">
      {item("chat", L.chat, L.chatHint)}
      {item("long", L.long, L.longHint)}
      <span className="flex items-center gap-1.5">
        <span className="size-2 shrink-0 rounded-[3px] bg-white/[0.06] ring-1 ring-inset ring-border" aria-hidden="true" />
        {L.dim}
      </span>
    </div>
  );
}

export function StyleMatrix({ overview }: { overview: StyleOverview }) {
  const L = t.overview.style;
  const byKey = new Map(overview.cells.map((c) => [`${c.rol}-${c.yakinlik}`, c]));
  const rows: ReactNode[] = [];
  for (const rol of ROLES) {
    rows.push(<RoleLabel key={`r-${rol}`} rol={rol} />);
    for (const yakinlik of CLOSENESS) {
      const cell = byKey.get(`${rol}-${yakinlik}`) ?? { rol, yakinlik, chat: { paragraphs: 0, sends: false }, long: { paragraphs: 0, sends: false }, people: 0 };
      rows.push(<Cell key={`${rol}-${yakinlik}`} cell={cell} />);
    }
  }
  return (
    <div role="group" aria-label={L.matrix} className={COLUMNS}>
      <span aria-hidden="true" />
      {CLOSENESS.map((y) => (
        <ClosenessHead key={y} yakinlik={y} />
      ))}
      <span aria-hidden="true" />
      {CLOSENESS.map((y) => (
        <div key={y} className="col-span-2 -mb-0.5 grid grid-cols-2" aria-hidden="true">
          <ChannelHead channel="chat" />
          <ChannelHead channel="long" />
        </div>
      ))}
      {rows}
      <span aria-hidden="true" />
      <Single icon={UserRound} label={L.self} hint={L.selfHint} form={overview.self} cellKey="self" />
      <Single icon={Globe} label={L.public} hint={L.publicHint} form={overview.public} cellKey="public" />
    </div>
  );
}

function MatrixSkeleton() {
  return (
    <div role="status" aria-label={t.common.loading} aria-busy="true" className={cn("@container", COLUMNS)}>
      <span />
      {CLOSENESS.map((y) => (
        <span key={y} className="col-span-2 flex justify-center py-0.5">
          <Bar className="h-3 w-14" />
        </span>
      ))}
      {ROLES.map((rol) => (
        <div key={rol} className="contents">
          <span className="flex h-11 items-center pr-1.5 @max-md:w-12">
            <Bar className="h-3 w-12 @max-md:w-9" />
          </span>
          {CLOSENESS.map((y) => (
            <Bar key={y} className="col-span-2 h-11 rounded-lg" />
          ))}
        </div>
      ))}
      <span />
      <Bar className="col-span-3 mt-1.5 h-11 rounded-lg" />
      <Bar className="col-span-3 mt-1.5 h-11 rounded-lg" />
    </div>
  );
}

function EmptyState() {
  const L = t.overview.style;
  const ghost: StyleOverview = {
    cells: ROLES.flatMap((rol) => CLOSENESS.map((yakinlik) => ({ rol, yakinlik, chat: { paragraphs: 0, sends: false }, long: { paragraphs: 0, sends: false }, people: 0 }))),
    self: { paragraphs: 0, sends: false },
    public: { paragraphs: 0, sends: false },
  };
  return (
    <div className="@container relative">
      <div aria-hidden="true" inert className="pointer-events-none opacity-35 select-none [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_85%)]">
        <StyleMatrix overview={ghost} />
      </div>
      <div role="status" className="absolute inset-0 grid place-items-center px-4">
        <div className="flex max-w-[340px] flex-col items-center gap-2 text-center">
          <span className="grid size-10 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
            <Feather className="size-[18px]" aria-hidden="true" />
          </span>
          <p className="text-[14px] font-semibold text-foreground">{L.emptyTitle}</p>
          <p className="text-[12.5px] leading-5 text-muted-foreground text-balance">{L.empty}</p>
        </div>
      </div>
    </div>
  );
}

export function useStyleOverview() {
  const [overview, setOverview] = useState<StyleOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const turn = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const next = await api.styleOverview();
      if (!alive.current || mine !== turn.current) return;
      setOverview(next);
      setError(null);
    } catch (err) {
      if (alive.current && mine === turn.current) setError(toBackendError(err).message);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void refresh();
    let seen: string | null = null;
    let timer: number | null = null;
    let unlisten: (() => void) | null = null;
    api
      .onEngraveStatus((status) => {
        const key = `${status.phase}:${status.style?.labelled ?? 0}:${status.style?.total ?? 0}`;
        if (key === seen) return;
        const first = seen === null;
        seen = key;
        if (first || timer !== null) return;
        timer = window.setTimeout(() => {
          timer = null;
          void refresh();
        }, STYLE_EVENTS_MS);
      })
      .then((u) => {
        if (alive.current) unlisten = u;
        else u();
      })
      .catch(() => undefined);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      alive.current = false;
      unlisten?.();
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  return { overview, error, refresh };
}

export function StyleCard() {
  const L = t.overview.style;
  const { overview, error, refresh } = useStyleOverview();
  return (
    <Section title={L.title} description={L.description}>
      {error && (overview ? <LoadNotice title={t.ui.loadError.section} detail={error} onRetry={() => void refresh()} className="mb-3" /> : <LoadError compact title={t.ui.loadError.section} detail={error} onRetry={() => void refresh()} />)}
      {!overview && !error && <MatrixSkeleton />}
      {overview &&
        (isEmpty(overview) ? (
          <EmptyState />
        ) : (
          <div className="@container space-y-3.5">
            <StyleMatrix overview={overview} />
            <Legend />
          </div>
        ))}
    </Section>
  );
}
