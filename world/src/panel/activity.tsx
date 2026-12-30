import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Armchair,
  Grid3x3,
  Ban,
  BrushCleaning,
  BookOpen,
  Bot,
  Brain,
  Cigarette,
  Brush,
  CircleAlert,
  CircleCheck,
  CircleDot,
  Clock,
  Coffee,
  Dna,
  DoorClosed,
  Droplets,
  Dumbbell,
  FileSearch,
  FileText,
  Film,
  Fish,
  Carrot,
  Flame,
  Flower2,
  Shovel,
  Gamepad2,
  GlassWater,
  Globe,
  Guitar,
  Goal,
  Hexagon,
  History,
  Hourglass,
  IceCreamCone,
  Image,
  Images,
  Inbox,
  Joystick,
  LoaderCircle,
  MapPin,
  Moon,
  Music,
  Music2,
  Music3,
  Music4,
  PenTool,
  Piano,
  Presentation,
  RotateCcw,
  ScanFace,
  Scissors,
  ScrollText,
  ShowerHead,
  Smartphone,
  Smile,
  Snowflake,
  Sparkles,
  SprayCan,
  Sprout,
  SquareKanban,
  Target,
  Telescope,
  Terminal,
  Timer,
  Trash2,
  Trophy,
  Tv,
  Users,
  Utensils,
  Martini,
  Volleyball,
  Wind,
  Wine,
  X,
  Zap,
  type LucideIcon,
  Gem,
  Palette,
  PersonStanding,
  Shirt,
  Box,
  Boxes,
  Waypoints,
  Wrench,
  Tablet,
} from "lucide-react";

import type { ActivityPage, ActivityRecord } from "../protocol";
import { ConfirmAction } from "../ui/confirm-action";
import { JsonBlock } from "../ui/json-view";
import { IconButton } from "../ui/chat/controls";
import { Markdown } from "../ui/chat/markdown";
import { FloatingLayerContext } from "../ui/floating-layer";
import { Button } from "../ui/button";
import { LoadError } from "../ui/load-error";
import { EmptyState } from "../ui/empty-state";
import { DetailPending, ListControls, ListFooter, ListPending, ListRow, MasterDetail, SPLIT_MAX, SPLIT_MIN, type Picker } from "../ui/master-detail";
import { RowMenu } from "../ui/row-menu";
import { Badge } from "../ui/badge";
import { ShowMoreButton } from "../ui/show-more";
import { DateField } from "../ui/date-field";
import { Disclosure } from "../ui/disclosure";
import { ReadableWords, Section } from "../ui/chat/trace";
import { keyLabel, valueLabel } from "./words";
import { Toggle } from "../ui/toggle";
import { cn } from "../ui/utils";
import { useUi } from "../ui/i18n";
import { ACTIVITIES, ITEMS, itemName, TOOLS } from "../names";
import { blank, PAGE, pageLabel, queryOf, span, type Filters } from "../life/format";
import { byDay, dayLabel, deepText, effectOf, robotOf, roomOf, storyOf, timeOf, TOLD_KINDS } from "./story";
import { AUTO_SOURCE, label, options, say, type Lang } from "../life/words";
import { ApiError } from "./client";
import { useController, useNow, usePanel } from "./hooks";
import { relative, say as sayText, t } from "./strings";

export const SEARCH_DEBOUNCE_MS = 250;
const HIT_PREVIEW = 4;
const SNIPPET = 220;
const HEAD_KEYS = ["name", "title", "label", "subject"];

const TONE: Record<string, string> = {
  tool: "bg-brand-violet/12 text-brand-lavender ring-brand-violet/25",
  life: "bg-brand-cyan/10 text-brand-cyan ring-brand-cyan/25",
  leisure: "bg-brand-pink/10 text-brand-pink ring-brand-pink/25",
  chore: "bg-warning/10 text-warning ring-warning/25",
};

const ITEM_ICON: Record<string, LucideIcon> = {
  tablet: Tablet,
  orb_cabinet: Brain,
  orb_bench: Brain,
  hologram: Users,
  scan_cabin: ScanFace,
  light_table: Images,
  magnet_board: Image,
  mail_tube: Inbox,
  microfilm: FileSearch,
  editing_desk: Film,
  dna_helix: Dna,
  drawing_table: PenTool,
  synthesizer: Music,
  typewriter: FileText,
  whiteboard: Presentation,
  phone: Smartphone,
  kanban: SquareKanban,
  switch_panel: Timer,
  robot_station: Bot,
  robot_bay: Bot,
  hacker_station: Terminal,
  obsidian_table: Hexagon,
  plasma_core: Zap,
};

const NAME_ICON: Record<string, LucideIcon> = {
  web_search: Globe,
  web_fetch: Globe,
  eat: Utensils,
  drink: GlassWater,
  sleep: Moon,
  shower: ShowerHead,
  brush: Smile,
  toilet: DoorClosed,
  exercise: Dumbbell,
  cryo_in: Snowflake,
  cryo_out: Snowflake,
  coffee: Coffee,
  wine: Wine,
  bar: Martini,
  read: BookOpen,
  listen_music: Music,
  telescope: Telescope,
  stargaze: Telescope,
  aquarium: Fish,
  plants: Sprout,
  planter: Sprout,
  tv: Tv,
  piano: Piano,
  guitar: Guitar,
  violin: Music2,
  harp: Music3,
  flute: Music4,
  cigarette: Cigarette,
  cigar: Flame,
  tea: GlassWater,
  turkish_coffee: Coffee,
  ice_cream: IceCreamCone,
  face_wash: Droplets,
  shave: Sparkles,
  beard_trim: Scissors,
  hair_comb: Sparkles,
  hair_dry: Wind,
  face_mask: Sparkles,
  cream: Droplets,
  makeup: Brush,
  nail_clip: Scissors,
  nail_polish: Brush,
  perfume: SprayCan,
  video_game: Gamepad2,
  arcade: Joystick,
  pinball: Trophy,
  go: Grid3x3,
  knitting: Shirt,
  sewing: Scissors,
  jewellery: Gem,
  calligraphy: PenTool,
  origami: Hexagon,
  pottery: Flame,
  scale_model: Wrench,
  wood_carving: Box,
  painting: Palette,
  run_model_train: Waypoints,
  jigsaw: Image,
  block_building: Boxes,
  juggling: CircleDot,
  yoga: PersonStanding,
  dance: Music4,
  dance_practice: PersonStanding,
  meditation: Sparkles,
  water_plants: Droplets,
  prune: Scissors,
  sow: Sprout,
  repot: Shovel,
  harvest: Carrot,
  pick_flowers: Flower2,
  darts: Target,
  pool: CircleDot,
  table_tennis: Volleyball,
  foosball: Goal,
};

type Look = { badge: "success" | "cyan" | "destructive" | "warning" | "default"; icon: LucideIcon };

const STATUS: Record<string, Look> = {
  done: { badge: "success", icon: CircleCheck },
  running: { badge: "cyan", icon: LoaderCircle },
  error: { badge: "destructive", icon: CircleAlert },
  denied: { badge: "destructive", icon: Ban },
  declined: { badge: "warning", icon: Ban },
  cut: { badge: "warning", icon: Ban },
  cancelled: { badge: "default", icon: Ban },
};

function lookOf(status: string): Look {
  return STATUS[status] ?? STATUS.cancelled;
}

function iconOf(r: Pick<ActivityRecord, "kind" | "name" | "item">): LucideIcon {
  const head = r.name.split(".")[0];
  if (NAME_ICON[head]) return NAME_ICON[head];
  if (r.kind === "tool" && r.item && ITEM_ICON[r.item]) return ITEM_ICON[r.item];
  if (r.kind === "leisure") return Armchair;
  if (r.kind === "chore") return BrushCleaning;
  if (r.kind === "life") return Utensils;
  return r.item && ITEM_ICON[r.item] ? ITEM_ICON[r.item] : Zap;
}

function Tile({ r, large = false }: { r: Pick<ActivityRecord, "kind" | "name" | "item" | "actor">; large?: boolean }) {
  const Icon = iconOf(r);
  return (
    <span data-tile={r.kind} className={cn("relative grid shrink-0 place-items-center ring-1 ring-inset", large ? "size-12 rounded-2xl" : "size-9 rounded-xl", TONE[r.kind] ?? TONE.tool)}>
      <Icon className={large ? "size-5" : "size-4"} aria-hidden="true" />
      {r.actor === "robot" && (
        <span data-robot-mark className={cn("absolute -right-1 -bottom-1 grid place-items-center rounded-full bg-popover text-brand-pink ring-1 ring-brand-pink/40", large ? "size-5" : "size-4")}>
          <Users className={large ? "size-3" : "size-2.5"} aria-hidden="true" />
        </span>
      )}
    </span>
  );
}

function StatusChip({ status, lang, size = "sm" }: { status: string; lang: Lang; size?: "sm" | "md" }) {
  const look = lookOf(status);
  const Icon = look.icon;
  return (
    <Badge data-status-chip={status} variant={look.badge} className={cn("shrink-0 gap-1", size === "md" ? "px-2.5 py-0.5 text-[12px]" : "px-1.5 py-px text-[10.5px]", look.badge === "default" && "text-muted-foreground")}>
      <Icon className={cn(size === "md" ? "size-3.5" : "size-3", status === "running" && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
      {label("status", status, lang)}
    </Badge>
  );
}

function Chip({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "warning" }) {
  return (
    <Badge variant={tone === "warning" ? "warning" : "outline"} className="shrink-0 gap-1 px-1.5 py-px text-[10.5px]">
      {children}
    </Badge>
  );
}

function lasted(r: Pick<ActivityRecord, "started_at" | "ended_at">, now: number, lang: Lang): string {
  return span((r.ended_at ?? now) - r.started_at, lang);
}

const Row = memo(function Row({ r, selected, lang, now, onPick }: { r: ActivityRecord; selected: boolean; lang: Lang; now: number; onPick: (id: number) => void }) {
  const item = itemName(r.item);
  const room = roomOf(r.item);
  const quiet = r.status === "done";
  return (
    <ListRow selected={selected} onSelect={() => onPick(r.id)} lead={<Tile r={r} />} className="[&>div]:py-2.5">
      <span data-record={r.id} data-status={r.status} className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline gap-3">
          <span data-title className="min-w-0 flex-1 truncate text-[13.5px] leading-5 font-medium text-foreground/95">
            {storyOf(r, lang)}
          </span>
          <time data-time dateTime={new Date(r.started_at).toISOString()} className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums">
            {timeOf(r.started_at, lang)}
          </time>
        </span>
        <span className="mt-1 flex min-w-0 items-center gap-1.5 text-[11.5px] leading-4 text-muted-foreground">
          {!quiet && <StatusChip status={r.status} lang={lang} />}
          {r.forced && <Chip tone="warning">{say("forced", lang)}</Chip>}
          {item && (
            <span className="flex min-w-0 items-center gap-1 truncate">
              <MapPin className="size-3 shrink-0 opacity-70" aria-hidden="true" />
              <span data-item className="truncate">
                {item[lang]}
              </span>
              {room && <span className="shrink-0">· {room[lang]}</span>}
            </span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-1 tabular-nums">
            <Hourglass className="size-3 opacity-70" aria-hidden="true" />
            {lasted(r, now, lang)}
          </span>
        </span>
      </span>
    </ListRow>
  );
});

function DayHeader({ at, count, lang, now }: { at: number; count: number; lang: Lang; now: number }) {
  return (
    <div data-day-header className="sticky top-0 z-[1] -mx-2 flex items-center gap-3 bg-popover px-4 pt-3 pb-1.5">
      <span className="text-[11.5px] font-semibold tracking-[0.01em] text-foreground/85 first-letter:uppercase">{dayLabel(at, now, lang)}</span>
      <span aria-hidden="true" className="h-px flex-1 bg-border/60" />
      <span className="text-[11px] text-muted-foreground tabular-nums">{count === 1 ? say("dayOne", lang) : say("dayCount", lang).replace("{n}", String(count))}</span>
    </div>
  );
}

function Card({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{title}</h4>
        {aside}
      </div>
      {children}
    </section>
  );
}

function parsed(text: string | null): unknown {
  if (!text) return null;
  const s = text.trim();
  if (!/^[[{]/.test(s)) return s;
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

const strip = (s: string) => s.replace(/<\/?[^>]+>/g, "").replace(/\s+/g, " ").trim();
const cut = (s: string, n = SNIPPET) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

function firstString(o: Record<string, unknown>, keys: string[]): string | null {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) return v;
  }
  return null;
}

type Hit = { title: string | null; date: string | null; text: string | null };

function hitsOf(v: unknown): { total: number | null; hits: Hit[] } | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const outer = (v as { hits?: unknown }).hits;
  if (!outer || typeof outer !== "object" || Array.isArray(outer)) return null;
  const list = (outer as { hits?: unknown }).hits;
  if (!Array.isArray(list)) return null;
  const totalRaw = (outer as { total?: unknown }).total;
  const total = typeof totalRaw === "number" ? totalRaw : totalRaw && typeof totalRaw === "object" && typeof (totalRaw as { value?: unknown }).value === "number" ? (totalRaw as { value: number }).value : null;
  const hits = list.map((h): Hit => {
    const src = (h && typeof h === "object" ? ((h as { _source?: unknown })._source as Record<string, unknown>) : null) ?? {};
    const hl = h && typeof h === "object" ? ((h as { highlight?: unknown }).highlight as Record<string, unknown> | undefined) : undefined;
    const marked = hl ? Object.values(hl).flatMap((x) => (Array.isArray(x) ? x : [])).find((x): x is string => typeof x === "string") : undefined;
    const body = marked ?? firstString(src, ["content", "text", "summary", "description"]);
    return { title: firstString(src, ["title", "name", "question", "subject"]), date: firstString(src, ["date_from", "date", "created_at", "day"]), text: body ? cut(strip(body)) : null };
  });
  return { total, hits };
}

function listOf(v: unknown): { key: string | null; rows: Record<string, unknown>[] } | null {
  const objects = (x: unknown): x is Record<string, unknown>[] => Array.isArray(x) && x.length > 0 && x.every((e) => e && typeof e === "object" && !Array.isArray(e));
  if (objects(v)) return { key: null, rows: v };
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const entries = Object.entries(v as Record<string, unknown>).filter(([, x]) => objects(x));
  if (entries.length !== 1) return null;
  return { key: entries[0][0], rows: entries[0][1] as Record<string, unknown>[] };
}

function More<T>({ items, lang, render }: { items: T[]; lang: Lang; render: (item: T, i: number) => ReactNode }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, HIT_PREVIEW);
  return (
    <>
      <ul className="space-y-2">{shown.map((item, i) => <li key={i}>{render(item, i)}</li>)}</ul>
      {items.length > HIT_PREVIEW && (
        <ShowMoreButton expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? say("showFewer", lang) : say("showAll", lang).replace("{n}", String(items.length))}
        </ShowMoreButton>
      )}
    </>
  );
}

const SURFACE = "rounded-xl bg-background/40 ring-1 ring-inset ring-border/60";

function Hits({ found, lang }: { found: { total: number | null; hits: Hit[] }; lang: Lang }) {
  return (
    <div data-hits className="space-y-2">
      <More
        items={found.hits}
        lang={lang}
        render={(h) => (
          <div className={cn(SURFACE, "px-3.5 py-3")}>
            {(h.title || h.date) && (
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 truncate text-[13px] font-medium text-foreground/90">{h.title ?? ""}</p>
                {h.date && <span className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums">{h.date}</span>}
              </div>
            )}
            {h.text && <p data-selectable className={cn("text-[12.5px] leading-5 text-foreground/80", (h.title || h.date) && "mt-1")}>{h.text}</p>}
          </div>
        )}
      />
    </div>
  );
}

function Rows({ rows, lang }: { rows: Record<string, unknown>[]; lang: Lang }) {
  return (
    <div data-rows className="space-y-2">
      <More
        items={rows}
        lang={lang}
        render={(row) => {
          const headKey = HEAD_KEYS.find((k) => typeof row[k] === "string" && (row[k] as string).trim());
          const head = headKey ? (row[headKey] as string) : null;
          const rest = Object.fromEntries(Object.entries(row).filter(([k]) => k !== headKey && k !== "_source"));
          return (
            <div className={cn(SURFACE, "space-y-2 px-3.5 py-3")}>
              {head && <p className="text-[13px] font-medium text-foreground/90">{head}</p>}
              {Object.keys(rest).length > 0 && <Section label="" text={JSON.stringify(rest)} empty="" />}
            </div>
          );
        }}
      />
    </div>
  );
}

function Readable({ text, empty, result, lang }: { text: string | null; empty: string; result?: boolean; lang: Lang }) {
  const value = parsed(text);
  if (value === null || value === "" || (typeof value === "object" && value !== null && !Array.isArray(value) && Object.keys(value).length === 0)) {
    return <p className={cn(SURFACE, "px-4 py-3 text-[12.5px] text-muted-foreground")}>{empty}</p>;
  }
  if (typeof value === "string") {
    return (
      <div data-prose className={cn(SURFACE, "px-4 py-3")}>
        <Markdown text={value} className="text-[13.5px] leading-[1.65]" />
      </div>
    );
  }
  if (result) {
    const found = hitsOf(value);
    if (found && found.hits.length) return <Hits found={found} lang={lang} />;
    const list = listOf(value);
    if (list) return <Rows rows={list.rows} lang={lang} />;
  }
  return (
    <div data-readable className={cn(SURFACE, "px-4 py-3.5")}>
      <Section label="" text={text} empty={empty} result={result} />
    </div>
  );
}

const INTERNAL = /^(index|_.*)$/;

export function shownInput(text: string | null): string | null {
  const v = parsed(text);
  if (!v || typeof v !== "object" || Array.isArray(v)) return text;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (INTERNAL.test(k)) continue;
    const deep = x !== null && typeof x === "object" && (!Array.isArray(x) || x.some((e) => e !== null && typeof e === "object"));
    out[k] = deep ? (deepText(x) ?? x) : x;
  }
  return JSON.stringify(out);
}

function Raw({ record, lang }: { record: ActivityRecord; lang: Lang }) {
  const parts = [record.input, record.result].filter((x): x is string => !!x && x.trim() !== "" && x.trim() !== "{}");
  if (!parts.length) return null;
  return (
    <Disclosure label={say("raw", lang)} tone="muted">
      <JsonBlock parts={parts} />
    </Disclosure>
  );
}

function Stat({ icon: Icon, label: name, value, sub, live }: { icon: LucideIcon; label: string; value: ReactNode; sub?: ReactNode; live?: boolean }) {
  return (
    <div className="min-w-0 bg-popover px-4 py-3">
      <p className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        {name}
      </p>
      <p className="mt-1 flex items-center gap-1.5 text-[14px] font-semibold tracking-tight text-foreground tabular-nums [overflow-wrap:anywhere]">
        {live && <span aria-hidden="true" className="size-2 shrink-0 animate-pulse rounded-full bg-brand-cyan motion-reduce:animate-none" />}
        {value}
      </p>
      {sub && <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

function Overview({ rows, lang }: { rows: ActivityRecord[]; lang: Lang }) {
  const now = useNow(false);
  const own = rows.filter((r) => r.actor !== "robot");
  const count = (kind: string) => own.filter((r) => r.kind === kind).length;
  const robots = rows.length - own.length;
  const time = own.reduce((sum, r) => sum + Math.max(0, (r.ended_at ?? now) - r.started_at), 0);
  const failed = rows.filter((r) => r.status === "error" || r.status === "denied").length;
  return (
    <div data-overview className="flex flex-1 flex-col justify-center overflow-y-auto px-8 py-10 scrollbar-thin">
      <div className="mx-auto w-full max-w-[520px] space-y-5">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-violet/10 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
            <ScrollText className="size-[18px]" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[14px] font-semibold text-foreground">{say("pickTitle", lang)}</p>
            <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{say("pick", lang)}</p>
          </div>
        </div>
        <section data-overview-stats aria-label={say("overview", lang)} className="@container overflow-hidden rounded-xl ring-1 ring-inset ring-border/60">
          <h3 className="border-b border-border/50 bg-popover px-4 py-2 text-[12px] font-medium text-foreground/80">{say("overview", lang)}</h3>
          <div className="grid grid-cols-1 gap-px bg-border/50 @[19rem]:grid-cols-2">
            <Stat icon={Zap} label={say("statTools", lang)} value={count("tool").toLocaleString(lang === "tr" ? "tr-TR" : "en-GB")} sub={failed ? say("statFailed", lang).replace("{n}", String(failed)) : undefined} />
            <Stat icon={Utensils} label={say("statLife", lang)} value={count("life").toLocaleString(lang === "tr" ? "tr-TR" : "en-GB")} />
            <Stat icon={Coffee} label={say("statLeisure", lang)} value={count("leisure").toLocaleString(lang === "tr" ? "tr-TR" : "en-GB")} />
            <Stat icon={Sparkles} label={say("statChores", lang)} value={count("chore").toLocaleString(lang === "tr" ? "tr-TR" : "en-GB")} />
            <Stat icon={Users} label={say("statRobots", lang)} value={robots.toLocaleString(lang === "tr" ? "tr-TR" : "en-GB")} />
            <Stat icon={Hourglass} label={say("statTime", lang)} value={span(time, lang)} />
          </div>
        </section>
      </div>
    </div>
  );
}

function Effect({ record, lang }: { record: ActivityRecord; lang: Lang }) {
  const e = effectOf(record);
  if (!e) return null;
  const cutShort = record.status === "cut" || record.status === "cancelled";
  const chore = record.kind === "chore";
  const text = chore ? say("effectChore", lang) : e.none ? say("effectNone", lang) : e.need ? say("effectNeed", lang).replace("{need}", lang === "tr" ? e.need.tr : e.need.en.toLocaleLowerCase("en-GB")) : null;
  if (!text) return null;
  return (
    <Card title={say("effect", lang)}>
      <div data-effect className={cn(SURFACE, "flex items-center gap-3 px-4 py-3")}>
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg ring-1 ring-inset", chore ? TONE.chore : e.none ? TONE.leisure : TONE.life)}>
          {chore ? <BrushCleaning className="size-4" aria-hidden="true" /> : e.none ? <Coffee className="size-4" aria-hidden="true" /> : cutShort && !e.gained ? <Ban className="size-4" aria-hidden="true" /> : <CircleCheck className="size-4" aria-hidden="true" />}
        </span>
        <p className="min-w-0 flex-1 text-[13px] leading-5 text-foreground/90">{cutShort && !e.none && !e.gained ? say("effectCut", lang) : text}</p>
        {e.gained !== null && e.gained > 0 && <span className="shrink-0 rounded-full bg-success/10 px-2 py-0.5 text-[12px] font-medium text-success tabular-nums ring-1 ring-inset ring-success/25">{say("effectGained", lang).replace("{n}", e.gained.toLocaleString(lang === "tr" ? "tr-TR" : "en-GB"))}</span>}
      </div>
    </Card>
  );
}

function Detail({ record, lang }: { record: ActivityRecord; lang: Lang }) {
  const live = record.ended_at === null;
  const now = useNow(live);
  const item = itemName(record.item ?? "in_place") ?? ITEMS.in_place;
  const room = roomOf(record.item);
  const day = dayLabel(record.started_at, now, lang);
  const range = live ? `${timeOf(record.started_at, lang, true)} –` : `${timeOf(record.started_at, lang, true)} – ${timeOf(record.ended_at!, lang, true)}`;
  const showInput = record.kind === "tool";
  return (
    <div data-detail={record.id} className="@container flex min-h-0 flex-1 flex-col">
      <div data-detail-head className="border-b border-border/60 px-6 pt-6 pb-5">
        <div className="flex items-start gap-4">
          <Tile r={record} large />
          <div className="min-w-0 flex-1">
            <h3 className="text-[18px] leading-7 font-semibold tracking-[-0.01em] text-foreground [overflow-wrap:anywhere]">{storyOf(record, lang)}</h3>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <StatusChip status={record.status} lang={lang} size="md" />
              <Badge variant="outline" className="text-[12px]">{label("kind", record.kind, lang)}</Badge>
              {record.actor === "robot" && (
                <Badge data-robot-badge variant="outline" className="gap-1 bg-brand-pink/10 text-[12px] text-brand-pink ring-brand-pink/30">
                  <Users className="size-3.5" aria-hidden="true" />
                  {say("byRobot", lang)}
                </Badge>
              )}
              {record.forced && <Badge variant="warning" className="text-[12px]">{say("forced", lang)}</Badge>}
            </div>
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5 scrollbar-thin">
        <div data-facts className="grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-border/50 ring-1 ring-inset ring-border/60 @3xl:grid-cols-4">
          <Stat icon={Clock} label={say("whenTitle", lang)} value={range} sub={`${day} · ${relative(lang, record.started_at, now)}`} />
          <Stat icon={Hourglass} label={say("took", lang)} value={lasted(record, now, lang)} sub={live ? label("status", "running", lang) : undefined} live={live} />
          <Stat icon={MapPin} label={say("where", lang)} value={item[lang]} sub={room?.[lang]} />
          {record.actor === "robot" ? (
            <Stat icon={Users} label={say("byRobot", lang)} value={robotOf(record, lang) ?? say("aRobot", lang)} sub={record.source === AUTO_SOURCE ? label("source", record.source, lang) : `${say("askedBy", lang)} · ${label("source", record.source, lang)}`} />
          ) : (
            <Stat icon={History} label={say("how", lang)} value={label("source", record.source, lang)} sub={label("actor", record.actor, lang)} />
          )}
        </div>
        <Effect record={record} lang={lang} />
        <ReadableWords keyLabel={keyLabel(lang)} valueLabel={valueLabel(lang)}>
          {showInput && (
            <Card title={say("input", lang)}>
              <Readable text={shownInput(record.input)} empty={say("noInput", lang)} lang={lang} />
            </Card>
          )}
          {(record.kind === "tool" || !effectOf(record)) && (
            <Card title={say("result", lang)}>
              <Readable text={record.result} empty={live ? label("status", "running", lang) : say("noResult", lang)} result lang={lang} />
            </Card>
          )}
        </ReadableWords>
        <Raw record={record} lang={lang} />
      </div>
    </div>
  );
}

function errorText(e: unknown, lang: Lang): string {
  if (e instanceof ApiError && e.status === 401) return say("signedOut", lang);
  if (e instanceof ApiError && e.text) return sayText(lang, e.text);
  return say("failed", lang);
}

const byName = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label);

export function namesFor(kind: string, lang: Lang): { value: string; label: string }[] {
  const tools = Object.entries(TOOLS).map(([id, n]) => ({ value: id, label: n[lang] }));
  const acts = Object.entries(ACTIVITIES)
    .filter(([id]) => TOLD_KINDS.has(id) && !id.includes(".") && !id.startsWith("robot_"))
    .map(([id, n]) => ({ value: id, label: n[lang] }));
  return (kind === "tool" ? tools : kind ? acts : [...tools, ...acts]).sort(byName);
}

export function itemsFor(lang: Lang): { value: string; label: string }[] {
  return Object.entries(ITEMS)
    .map(([id, n]) => ({ value: id, label: n[lang] }))
    .sort(byName);
}

export const PRESETS = ["lastHour", "today", "yesterday", "last7"] as const;
type Preset = (typeof PRESETS)[number];

function local(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function presetRange(p: Preset, now = new Date()): { from: string; to: string } {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  if (p === "lastHour") return { from: local(new Date(now.getTime() - 3_600_000)), to: "" };
  if (p === "today") return { from: local(day), to: "" };
  if (p === "yesterday") {
    const y = new Date(day.getTime() - 86_400_000);
    return { from: local(y), to: local(new Date(day.getTime() - 60_000)) };
  }
  return { from: local(new Date(day.getTime() - 6 * 86_400_000)), to: "" };
}

export const SPLIT_KEY = "engram-world-activity-split";
export const SPLIT_DEFAULT = 420;

function storedSplit(doc: Document): number {
  try {
    const v = Number(doc.defaultView?.localStorage.getItem(SPLIT_KEY));
    return Number.isFinite(v) && v >= SPLIT_MIN && v <= SPLIT_MAX ? v : SPLIT_DEFAULT;
  } catch {
    return SPLIT_DEFAULT;
  }
}

export function ActivityWindow() {
  const c = useController();
  const open = usePanel((p) => p.ui.activityOpen);
  if (!open) return null;
  return createPortal(<Activity onClose={() => c.toggleActivity(false)} />, c.doc.body);
}

function Activity({ onClose }: { onClose: () => void }) {
  const c = useController();
  const lang = usePanel((p) => p.ui.lang);
  const removed = usePanel((p) => p.state.removed);
  const [filters, setFilters] = useState<Filters>(blank);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState<ActivityPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [record, setRecord] = useState<ActivityRecord | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [split, setSplit] = useState(() => storedSplit(c.doc));
  const [preset, setPreset] = useState<Preset | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const typing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const round = useRef(0);

  const load = useCallback(
    async (f: Filters) => {
      const mine = ++round.current;
      try {
        const next = await c.api.activity(queryOf(f));
        if (mine !== round.current) return;
        setPage(next);
        setError(null);
      } catch (e) {
        if (mine === round.current) setError(errorText(e, lang));
      }
    },
    [c, lang],
  );

  useEffect(() => {
    void load(filters);
  }, [filters, load, removed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || asking || c.ui.settingsOpen) return;
      if (c.doc.querySelector("[data-lightbox], [role=alertdialog]")) return;
      const inDetail = detailRef.current?.contains(c.doc.activeElement);
      if (inDetail) {
        e.preventDefault();
        listRef.current?.querySelector<HTMLElement>("[aria-current] button, li[data-selected] button, [aria-current=true]")?.focus();
        return;
      }
      onClose();
    };
    c.doc.addEventListener("keydown", onKey);
    return () => c.doc.removeEventListener("keydown", onKey);
  }, [c, asking, onClose]);

  const resize = (w: number) => {
    setSplit(w);
    try {
      c.doc.defaultView?.localStorage.setItem(SPLIT_KEY, String(w));
    } catch {
      void 0;
    }
  };

  useEffect(() => () => {
    if (typing.current) clearTimeout(typing.current);
  }, []);

  const set = (change: Partial<Filters>) => setFilters((f) => ({ ...f, ...change, offset: 0 }));

  const latest = useRef<number | null>(null);
  const pick = useCallback(
    async (id: number) => {
      latest.current = id;
      setChosen(id);
      setRecord(null);
      setRecordError(null);
      try {
        const r = await c.api.record(id);
        if (latest.current === id) setRecord(r);
      } catch (e) {
        if (latest.current === id) setRecordError(errorText(e, lang));
      }
    },
    [c, lang],
  );

  const search = (v: string) => {
    setQuery(v);
    if (typing.current) clearTimeout(typing.current);
    typing.current = setTimeout(() => set({ query: v }), SEARCH_DEBOUNCE_MS);
  };

  const all = say("all", lang);
  const choice = (group: "kind" | "actor" | "source" | "status") => [{ value: "", label: `${say(group, lang)}: ${all}` }, ...options(group).map((o) => ({ value: o, label: label(group, o, lang) }))];
  const sorts = options("sort").filter((o) => o !== "relevance" || filters.query.trim());
  const pickers: Picker[] = [
    ...(filters.idle ? [] : [{ label: say("kind", lang), value: filters.kind, options: choice("kind"), onChange: (v: string) => set({ kind: v }) }]),
    ...(filters.idle ? [] : [{ label: say("source", lang), value: filters.source, options: choice("source"), onChange: (v: string) => set({ source: v }) }]),
    { label: say("name", lang), value: filters.name, options: [{ value: "", label: `${say("name", lang)}: ${all}` }, ...namesFor(filters.idle ? "leisure" : filters.kind, lang)], onChange: (v: string) => set({ name: v }) },
    { label: say("item", lang), value: filters.item, options: [{ value: "", label: `${say("item", lang)}: ${all}` }, ...itemsFor(lang)], onChange: (v: string) => set({ item: v }) },
    { label: say("actor", lang), value: filters.actor, options: choice("actor"), onChange: (v) => set({ actor: v }) },
    { label: say("status", lang), value: filters.status, options: choice("status"), onChange: (v) => set({ status: v }) },
    ...(filters.idle
      ? []
      : [
          {
            label: say("forced", lang),
            value: filters.forced,
            options: [
              { value: "", label: `${say("forced", lang)}: ${all}` },
              { value: "true", label: say("forcedYes", lang) },
              { value: "false", label: say("forcedNo", lang) },
            ],
            onChange: (v: string) => set({ forced: v as Filters["forced"] }),
          },
        ]),
    {
      label: say("sort", lang),
      value: filters.sort,
      options: [{ value: "", label: label("sort", filters.query.trim() ? "relevance" : "newest", lang) }, ...sorts.map((o) => ({ value: o, label: label("sort", o, lang) }))],
      onChange: (v) => set({ sort: v }),
    },
  ];
  const active = Boolean(filters.query || filters.kind || filters.name || filters.item || filters.source || filters.actor || filters.status || filters.forced || filters.sort || filters.from || filters.to);
  const pageCount = page ? Math.max(1, Math.ceil(page.total / PAGE)) : 1;
  const current = page ? Math.floor(page.offset / PAGE) + 1 : 1;
  const hidden = page && !filters.idle ? page.hidden_idle : 0;
  const rows = useMemo(() => page?.records ?? [], [page]);
  const days = useMemo(() => byDay(rows), [rows]);
  const grouped = !filters.sort || filters.sort === "newest" || filters.sort === "oldest";
  const now = useNow(rows.some((r) => r.ended_at === null));

  const step = (delta: number, edge?: "first" | "last") => {
    if (!rows.length) return;
    const at = rows.findIndex((r) => r.id === chosen);
    const next = edge === "first" ? 0 : edge === "last" ? rows.length - 1 : at < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, at + delta));
    const id = rows[next].id;
    void pick(id);
    requestAnimationFrame(() => {
      const el = listRef.current?.querySelector<HTMLElement>(`[data-record="${id}"]`)?.closest("button");
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: "nearest" });
    });
  };

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === "ArrowDown" || e.key === "j") step(1);
    else if (e.key === "ArrowUp" || e.key === "k") step(-1);
    else if (e.key === "Home") step(0, "first");
    else if (e.key === "End") step(0, "last");
    else if (e.key === "Enter" && chosen !== null) detailRef.current?.focus();
    else return;
    e.preventDefault();
  };

  const clear = async () => {
    const done = await c.api.clearActivity();
    c.toast({ tone: "success", title: say("removed2", lang), body: `${done.deleted} ${say("removed", lang)}` });
    setChosen(null);
    setRecord(null);
    void load(filters);
  };

  const ui = useUi();
  const reset = () => {
    setPreset(null);
    setQuery("");
    setFilters((f) => ({ ...blank(), idle: f.idle }));
  };

  const choosePreset = (p: Preset) => {
    if (preset === p) {
      setPreset(null);
      set({ from: "", to: "" });
    } else {
      setPreset(p);
      set(presetRange(p));
    }
  };
  const dates = (
    <div data-dates className="space-y-2">
      <div role="group" aria-label={say("when", lang)} className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <Button
            key={p}
            type="button"
            variant="outline"
            size="sm"
            aria-pressed={preset === p}
            data-preset={p}
            onClick={() => choosePreset(p)}
            className={cn("h-7 rounded-full px-2.5 text-[11.5px]", preset === p && "bg-brand-violet/15 text-brand-lavender ring-brand-violet/40")}
          >
            {say(p, lang)}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <span className="block text-[11.5px] text-muted-foreground">{say("from", lang)}</span>
          <DateField label={say("from", lang)} value={filters.from.slice(0, 10)} onChange={(d) => {
              setPreset(null);
              set({ from: d ? `${d}T00:00` : "" });
            }} max={filters.to.slice(0, 10) || undefined} clearable size="sm" />
        </div>
        <div className="space-y-1">
          <span className="block text-[11.5px] text-muted-foreground">{say("to", lang)}</span>
          <DateField label={say("to", lang)} value={filters.to.slice(0, 10)} onChange={(d) => {
              setPreset(null);
              set({ to: d ? `${d}T23:59` : "" });
            }} min={filters.from.slice(0, 10) || undefined} clearable size="sm" align="right" />
        </div>
      </div>
    </div>
  );

  return (
    <section
      ref={setLayer}
      data-activity
      role="dialog"
      aria-modal="false"
      aria-labelledby="activity-title"
      className="fixed top-4 bottom-4 left-4 z-40 flex w-[calc(100%-var(--panel-w)-32px)] max-w-[1280px] animate-panel-in flex-col overflow-hidden rounded-2xl border border-border bg-popover/95 shadow-2xl backdrop-blur-xl motion-reduce:animate-none"
    >
      <FloatingLayerContext.Provider value={layer}>
        <div data-activity-head className="flex shrink-0 flex-wrap items-start gap-x-3.5 gap-y-3 border-b border-border/70 px-6 pt-5 pb-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-violet/30 to-brand-cyan/20 text-brand-lavender ring-1 ring-inset ring-white/10">
            <History className="size-[18px]" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1 basis-[18rem]">
            <h2 id="activity-title" className="text-[17px] font-semibold tracking-tight text-foreground">
              {say("activityTitle", lang)}
            </h2>
            <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">{say("activityBody", lang)}</p>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-3 pt-1">
            <div data-idle className="flex items-center gap-2 rounded-lg bg-background/40 py-1.5 pr-2.5 pl-2 ring-1 ring-inset ring-border/60">
              <Toggle checked={filters.idle} onChange={(v) => set({ idle: v })} label={say("idleShow", lang)} />
              {hidden > 0 && (
                <span className="rounded-full bg-accent px-1.5 py-px text-[10.5px] text-muted-foreground tabular-nums">
                  {hidden} {say("idleHidden", lang)}
                </span>
              )}
            </div>
            <RowMenu label={say("more", lang)} items={[{ icon: Trash2, label: `${say("remove", lang)}…`, danger: true, onSelect: () => setAsking(true) }]} className="size-8" />
            <span aria-hidden="true" className="h-5 w-px bg-border/70" />
            <IconButton label={say("close", lang)} keys={["Esc"]} onClick={onClose} className="size-8">
              <X className="size-4" />
            </IconButton>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col p-4">
          <MasterDetail
            className="min-h-0 flex-1"
            listWidth={split}
            onListWidth={resize}
            splitLabel={say("resize", lang)}
            toolbar={
              <ListControls
                query={query}
                onQuery={search}
                placeholder={say("search", lang)}
                pickers={pickers}
                count={page && page.total > 0 ? `${page.total.toLocaleString(lang === "tr" ? "tr-TR" : "en-US")} ${say("records", lang)}` : ""}
                active={active}
                onClear={reset}
                extra={dates}
              />
            }
            list={
              error && !page ? (
                <LoadError compact title={say("listFailed", lang)} hint={error} onRetry={() => void load(filters)} />
              ) : !page ? (
                <ListPending lead />
              ) : rows.length === 0 ? (
                <EmptyState
                  data-list-empty
                  icon={ScrollText}
                  title={active || filters.idle ? say("noMatch", lang) : say("none", lang)}
                  body={active || filters.idle ? say("nothingBody", lang) : say("noneBody", lang)}
                  action={
                    active ? (
                      <Button variant="secondary" size="sm" onClick={reset}>
                        <RotateCcw /> {ui.filters.clear}
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <ul className="space-y-1" ref={listRef} onKeyDown={onListKey} aria-label={say("activityTitle", lang)}>
                  {grouped
                    ? days.map((d) => (
                        <li key={d.key} data-day={d.key} aria-label={dayLabel(d.at, now, lang)}>
                          <DayHeader at={d.at} count={d.items.length} lang={lang} now={now} />
                          <ul className="space-y-0.5 pt-0.5">
                            {d.items.map((r) => (
                              <Row key={r.id} r={r} selected={r.id === chosen} lang={lang} now={now} onPick={(id) => void pick(id)} />
                            ))}
                          </ul>
                        </li>
                      ))
                    : rows.map((r) => <Row key={r.id} r={r} selected={r.id === chosen} lang={lang} now={now} onPick={(id) => void pick(id)} />)}
                </ul>
              )
            }
            footer={page && page.total > 0 ? <ListFooter range={pageLabel(page)} page={current} pageCount={pageCount} onPage={(n) => setFilters((f) => ({ ...f, offset: (n - 1) * PAGE }))} /> : undefined}
            detail={
              chosen === null ? (
                page ? (
                  <Overview rows={rows} lang={lang} />
                ) : (
                  <EmptyState icon={ScrollText} title={say("pickTitle", lang)} body={say("pick", lang)} />
                )
              ) : recordError ? (
                <LoadError compact title={say("recordFailed", lang)} hint={recordError} onRetry={() => void pick(chosen)} />
              ) : !record ? (
                <DetailPending />
              ) : (
                <div ref={detailRef} tabIndex={-1} data-detail-region className="flex min-h-0 flex-1 flex-col outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  <Detail record={record} lang={lang} />
                </div>
              )
            }
          />
        </div>
        <ConfirmAction
          open={asking}
          copy={{ title: say("remove", lang), body: say("removeAsk", lang), action: say("remove", lang), cancel: t(lang, "cancel"), content: { "data-activity-clear-dialog": true }, confirm: { "data-activity-clear-confirm": true } }}
          run={clear}
          failure={(e) => errorText(e, lang)}
          onClose={() => setAsking(false)}
        />
      </FloatingLayerContext.Provider>
    </section>
  );
}
