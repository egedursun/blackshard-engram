import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlarmClock,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Bell,
  Bot,
  Boxes,
  Cable,
  Check,
  Code2,
  Coffee,
  EyeOff,
  Github,
  Globe,
  HardDrive,
  HeartPulse,
  Info,
  KeyRound,
  Layers,
  Lightbulb,
  LogIn,
  Mail,
  MessageSquareText,
  Mouse,
  Move,
  Music,
  Radio,
  Scale,
  ScrollText,
  SearchX,
  Server,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Tag,
  UserRound,
  Users,
  Volume2,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";

import { version } from "../../package.json";
import serverNotice from "../../server/NOTICE?raw";
import uiNotice from "../ui/NOTICE?raw";
import { ITEMS } from "../names";
import { house } from "../house";
import { ROOMS as ROOM_NAMES } from "./story";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { Disclosure } from "../ui/disclosure";
import { ShardMark, WorldMark } from "../ui/icons";
import { AccordionItem, ArrowLink, CategoryButton, SubTabs, TextReveal } from "../ui/guide";
import { IconTile, type IconTone } from "../ui/icon-tile";
import { SearchField } from "../ui/search-field";
import { cn } from "../ui/utils";
import { ShortcutList, shortcutGroups, type Row } from "./help";
import { useController, useTr, usePanel } from "./hooks";
import { Button } from "../ui/button";
import { fill, INFO, type FaqCategory, type FaqItem, type GuideTarget, type HouseCard, type InfoCopy, type InfoTab, type JourneyStage, type SetupCard, type TipKey } from "./info-copy";
import type { Lang } from "./strings";

export const INFO_TABS: InfoTab[] = ["intro", "guide", "faq", "keys", "about"];
const WIDE_ROOM = 11;

const REPOSITORY = "https://github.com/egedursun/blackshard-engram";
const WEBSITE = "https://egedursun.github.io/blackshard-engram";

function useCopy(): { m: InfoCopy; lang: Lang } {
  const lang = usePanel((p) => p.ui.lang);
  return { m: INFO[lang], lang };
}

function Kicker({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-[12.5px] font-medium tracking-[0.01em] text-brand-lavender", className)}>{children}</p>;
}

function SectionTitle({ kicker, title, body, className }: { kicker?: string; title: ReactNode; body?: ReactNode; className?: string }) {
  return (
    <div className={cn("max-w-2xl space-y-2", className)}>
      {kicker && <Kicker>{kicker}</Kicker>}
      <h3 className="text-[22px] leading-tight font-semibold tracking-[-0.02em] text-balance text-foreground">{title}</h3>
      {body && <p className="text-[14px] leading-6 text-pretty text-muted-foreground">{body}</p>}
    </div>
  );
}

function Tile({ icon, tone = "violet", size = "md" }: { icon: LucideIcon; tone?: IconTone; size?: "sm" | "md" }) {
  return <IconTile icon={icon} tone={tone} className={size === "md" ? "size-11 rounded-xl" : "size-9"} />;
}

function ExternalLink({ icon: Icon, label, href }: { icon: LucideIcon; label: string; href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-foreground/[0.05] px-3 py-2 text-[12.5px] font-medium text-foreground/85 ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-foreground/[0.09] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon className="size-3.5 text-brand-cyan" aria-hidden="true" />
      {label}
      <ArrowUpRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
    </a>
  );
}

const FACT_ICONS: Record<keyof InfoCopy["intro"]["facts"], LucideIcon> = { rooms: Layers, needs: HeartPulse, bays: Bot, pastimes: Coffee };
const FLOW: { key: keyof InfoCopy["intro"]["flow"]; icon: LucideIcon }[] = [
  { key: "write", icon: MessageSquareText },
  { key: "think", icon: Sparkles },
  { key: "report", icon: Radio },
  { key: "walk", icon: Move },
];
const PRINCIPLES: { key: keyof InfoCopy["intro"]["principles"]; icon: LucideIcon; tone: "violet" | "cyan" | "pink" }[] = [
  { key: "local", icon: HardDrive, tone: "violet" },
  { key: "own", icon: Users, tone: "cyan" },
  { key: "mind", icon: Zap, tone: "pink" },
];

function Intro() {
  const { m } = useCopy();
  const x = m.intro;
  return (
    <div data-info-intro className="space-y-14">
      <section className="relative overflow-hidden rounded-[26px] bg-[radial-gradient(120%_130%_at_0%_0%,color-mix(in_oklab,var(--brand-violet)_26%,transparent),transparent_60%)] p-8 ring-1 ring-inset ring-border/70">
        <span aria-hidden="true" className="pointer-events-none absolute -right-24 -bottom-24 size-72 rounded-full bg-brand-cyan/10 blur-3xl" />
        <div className="relative grid items-center gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
          <div className="space-y-4">
            <Kicker>{x.hero.kicker}</Kicker>
            <h3 className="text-[30px] leading-[1.1] font-semibold tracking-[-0.03em] text-foreground">{x.hero.title}</h3>
            <p data-info-line className="text-[16px] leading-7 font-medium text-foreground/90">
              {m.line}
            </p>
            <p className="max-w-xl text-[14px] leading-6 text-muted-foreground">{x.hero.body}</p>
          </div>
          <dl className="grid grid-cols-2 gap-3">
            {(Object.keys(x.facts) as (keyof typeof x.facts)[]).map((k) => {
              const Icon = FACT_ICONS[k];
              return (
                <div key={k} className="rounded-2xl bg-background/50 p-4 ring-1 ring-inset ring-border/60">
                  <Icon className="size-4 text-brand-lavender" aria-hidden="true" />
                  <dt className="sr-only">{x.facts[k].label}</dt>
                  <dd className="mt-2.5 text-[26px] leading-none font-semibold tracking-[-0.02em] text-foreground tabular-nums">{x.facts[k].value}</dd>
                  <dd className="mt-1.5 text-[12.5px] leading-5 text-muted-foreground" aria-hidden="true">
                    {x.facts[k].label}
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      </section>

      <section className="space-y-7">
        <SectionTitle kicker={x.flowSection.kicker} title={x.flowSection.title} />
        <div className="relative rounded-[22px] bg-card/40 px-4 pt-8 pb-7 ring-1 ring-inset ring-border/70">
          <span aria-hidden="true" className="absolute top-[56px] right-[12.5%] left-[12.5%] h-px bg-gradient-to-r from-brand-violet/70 via-brand-cyan/70 to-brand-pink/70" />
          <ol className="relative grid grid-cols-4">
            {FLOW.map((step, i) => (
              <li key={step.key} className="flex flex-col items-center px-3 text-center">
                <span className="relative grid size-12 place-items-center rounded-full bg-background text-brand-lavender shadow-[0_0_26px_-6px_color-mix(in_oklab,var(--brand-violet)_90%,transparent)] ring-1 ring-inset ring-brand-violet/45">
                  <step.icon className="size-5" aria-hidden="true" />
                  <span className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-gradient-to-br from-primary-from to-primary-to text-[10.5px] font-semibold text-primary-foreground">{i + 1}</span>
                </span>
                <span className="mt-4 block text-[14.5px] font-semibold text-foreground">{x.flow[step.key].title}</span>
                <span className="mt-1.5 block text-[12.5px] leading-5 text-muted-foreground">{x.flow[step.key].body}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="space-y-7">
        <SectionTitle kicker={x.splitSection.kicker} title={x.splitSection.title} body={x.splitSection.body} />
        <div className="grid gap-4 md:grid-cols-2">
          <div data-info-adds className="rounded-2xl bg-card/50 p-6 ring-1 ring-inset ring-brand-violet/30">
            <div className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-card ring-1 ring-inset ring-white/10">
                <WorldMark className="h-6 w-auto" />
              </span>
              <p className="text-[16px] font-semibold text-foreground">{x.world.title}</p>
            </div>
            <ul className="mt-5 space-y-2.5">
              {x.world.points.map((p) => (
                <li key={p} className="flex items-start gap-2.5 text-[13.5px] leading-6 text-foreground/85">
                  <span className="mt-1 grid size-4 shrink-0 place-items-center rounded-full bg-brand-violet/20 text-brand-lavender">
                    <Check className="size-3" aria-hidden="true" />
                  </span>
                  {p}
                </li>
              ))}
            </ul>
          </div>
          <div data-info-stays className="rounded-2xl bg-card/30 p-6 ring-1 ring-inset ring-border/70">
            <div className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-card ring-1 ring-inset ring-white/10">
                <ShardMark className="h-6 w-auto" />
              </span>
              <p className="text-[16px] font-semibold text-foreground">{x.blackshard.title}</p>
            </div>
            <ul className="mt-5 space-y-2.5">
              {x.blackshard.points.map((p) => (
                <li key={p} className="flex items-start gap-2.5 text-[13.5px] leading-6 text-foreground/85">
                  <span className="mt-[9px] size-1.5 shrink-0 rounded-full bg-brand-cyan/80" aria-hidden="true" />
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="space-y-7">
        <SectionTitle kicker={x.principlesSection.kicker} title={x.principlesSection.title} />
        <div className="grid gap-4 md:grid-cols-3">
          {PRINCIPLES.map((p) => (
            <div key={p.key} className="rounded-2xl bg-card/50 p-5 ring-1 ring-inset ring-border/70">
              <Tile icon={p.icon} tone={p.tone} />
              <p className="mt-4 text-[15px] font-semibold text-foreground">{x.principles[p.key].title}</p>
              <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">{x.principles[p.key].body}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

const JOURNEY: { key: JourneyStage; icon: LucideIcon }[] = [
  { key: "connection", icon: Cable },
  { key: "blackshard", icon: Server },
  { key: "signIn", icon: LogIn },
];
const SETUP: { key: SetupCard; icon: LucideIcon; stage: JourneyStage; target?: GuideTarget }[] = [
  { key: "connection", icon: Cable, stage: "connection", target: "connections" },
  { key: "server", icon: Server, stage: "blackshard", target: "setup" },
  { key: "service", icon: Boxes, stage: "blackshard", target: "setup" },
  { key: "hooks", icon: Radio, stage: "blackshard", target: "setup" },
  { key: "key", icon: KeyRound, stage: "signIn" },
  { key: "signIn", icon: LogIn, stage: "signIn" },
];
const HOUSE: { key: HouseCard; icon: LucideIcon; tone: IconTone; target?: GuideTarget }[] = [
  { key: "tools", icon: Wrench, tone: "violet" },
  { key: "robots", icon: Bot, tone: "violet" },
  { key: "needs", icon: HeartPulse, tone: "cyan", target: "needs" },
  { key: "leisure", icon: Coffee, tone: "pink", target: "life" },
  { key: "wake", icon: AlarmClock, tone: "warning", target: "life" },
  { key: "cryo", icon: Snowflake, tone: "cyan" },
];
export type RoomCard = { key: string; items: string[] };

export function roomCards(): RoomCard[] {
  const order = Object.keys(house.rooms);
  const cards = new Map<string, string[]>(order.map((k) => [k, []]));
  for (const i of house.items) {
    const list = cards.get(i.room) ?? cards.set(i.room, []).get(i.room)!;
    if (!list.includes(i.item)) list.push(i.item);
  }
  return [...cards].map(([key, items]) => ({ key, items }));
}

export const ROOMS = roomCards();

function stationSize(): string {
  const rooms = Object.values(house.rooms);
  const w = Math.max(...rooms.map((r) => r.x + r.w)) - Math.min(...rooms.map((r) => r.x));
  const h = Math.max(...rooms.map((r) => r.y + r.h)) - Math.min(...rooms.map((r) => r.y));
  return `${Math.round(w)} × ${Math.round(h)}`;
}
const TIPS: { key: TipKey; icon: LucideIcon }[] = [
  { key: "around", icon: Mouse },
  { key: "teleport", icon: Zap },
  { key: "hidden", icon: EyeOff },
  { key: "notify", icon: Bell },
  { key: "sound", icon: Volume2 },
  { key: "approve", icon: ShieldCheck },
];

function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="space-y-2.5">
      {steps.map((step, i) => (
        <li key={step} className="flex gap-3 text-[13.5px] leading-6 text-foreground/85">
          <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-foreground/[0.06] text-[11px] font-medium text-muted-foreground tabular-nums ring-1 ring-inset ring-border">{i + 1}</span>
          {step}
        </li>
      ))}
    </ol>
  );
}

function GoTo({ target, onNavigate }: { target?: GuideTarget; onNavigate?: (target: GuideTarget) => void }) {
  const { m } = useCopy();
  if (!target || !onNavigate) return null;
  return (
    <div className="mt-4 flex justify-end">
      <Button variant="ghost" size="sm" data-guide-go={target} onClick={() => onNavigate(target)} className="text-muted-foreground hover:text-foreground">
        {m.guide.goTo[target]} <ArrowRight aria-hidden="true" />
      </Button>
    </div>
  );
}

function Guide({ onNavigate }: { onNavigate?: (target: GuideTarget) => void }) {
  const { m, lang } = useCopy();
  const g = m.guide;
  return (
    <div data-info-guide className="space-y-16">
      <section className="space-y-7">
        <SectionTitle kicker={g.start.kicker} title={g.start.title} body={g.start.body} />
        <div className="relative rounded-[22px] bg-card/40 px-4 pt-8 pb-7 ring-1 ring-inset ring-border/70">
          <span aria-hidden="true" className="absolute top-[56px] right-[10%] left-[10%] h-px bg-gradient-to-r from-brand-violet/70 via-brand-cyan/70 to-brand-pink/70" />
          <ol data-guide-journey className="relative grid grid-cols-3">
            {JOURNEY.map((step, i) => (
              <li key={step.key} className="flex flex-col items-center px-2 text-center">
                <span className="relative grid size-12 place-items-center rounded-full bg-background text-brand-lavender shadow-[0_0_26px_-6px_color-mix(in_oklab,var(--brand-violet)_90%,transparent)] ring-1 ring-inset ring-brand-violet/45">
                  <step.icon className="size-5" aria-hidden="true" />
                  <span className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-gradient-to-br from-primary-from to-primary-to text-[10.5px] font-semibold text-primary-foreground">{i + 1}</span>
                </span>
                <span className="mt-4 block text-[14px] font-semibold text-foreground">{g.journey[step.key].title}</span>
                <span className="mt-1 block text-[12.5px] leading-5 text-muted-foreground">{g.journey[step.key].body}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="space-y-7">
        <SectionTitle kicker={g.setupSection.kicker} title={g.setupSection.title} body={g.setupSection.body} />
        <div className="grid gap-4 md:grid-cols-2">
          {SETUP.map((card, i) => {
            const c = g.setup[card.key];
            return (
              <div key={card.key} data-guide-card={card.key} className="flex min-w-0 flex-col rounded-2xl bg-card/50 p-6 ring-1 ring-inset ring-border/70">
                <div className="flex items-start gap-4">
                  <Tile icon={card.icon} />
                  <div className="min-w-0">
                    <p className="text-[11.5px] font-medium text-muted-foreground tabular-nums">
                      {g.journey[card.stage].title} · {fill(g.step, { n: i + 1 })}
                    </p>
                    <p className="text-[16px] font-semibold tracking-[-0.01em] text-foreground">{c.title}</p>
                    <p className="mt-1 text-[13px] leading-6 text-muted-foreground">{c.body}</p>
                  </div>
                </div>
                <div className="mt-5 flex-1">
                  <Steps steps={c.steps} />
                </div>
                <p className="mt-5 flex gap-2.5 rounded-xl bg-background/50 px-3.5 py-2.5 text-[12.5px] leading-5 text-foreground/75 ring-1 ring-inset ring-border/60">
                  <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-amber-300" aria-hidden="true" />
                  {c.tip}
                </p>
                <GoTo target={card.target} onNavigate={onNavigate} />
              </div>
            );
          })}
        </div>
      </section>

      <section className="space-y-7">
        <SectionTitle kicker={g.houseSection.kicker} title={g.houseSection.title} body={g.houseSection.body} />
        <div className="grid gap-4 md:grid-cols-2">
          {HOUSE.map((card) => {
            const c = g.house[card.key];
            return (
              <div key={card.key} data-house-card={card.key} className="min-w-0 rounded-2xl bg-card/50 p-6 ring-1 ring-inset ring-border/70">
                <div className="flex items-start gap-4">
                  <Tile icon={card.icon} tone={card.tone} />
                  <div className="min-w-0">
                    <p className="text-[16px] font-semibold tracking-[-0.01em] text-foreground">{c.title}</p>
                    <p className="mt-1 text-[13px] leading-6 text-muted-foreground">{c.body}</p>
                  </div>
                </div>
                <ul className="mt-4 space-y-2 border-t border-border/60 pt-4">
                  {c.points.map((p) => (
                    <li key={p} className="flex items-start gap-2.5 text-[13px] leading-6 text-foreground/85">
                      <span className="mt-[9px] size-1.5 shrink-0 rounded-full bg-gradient-to-br from-brand-violet to-brand-cyan" aria-hidden="true" />
                      {p}
                    </li>
                  ))}
                </ul>
                <GoTo target={card.target} onNavigate={onNavigate} />
              </div>
            );
          })}
        </div>
      </section>

      <section className="space-y-7">
        <SectionTitle kicker={g.roomsSection.kicker} title={fill(g.roomsSection.title, { n: Object.keys(house.rooms).length })} body={fill(g.roomsSection.body ?? "", { v: stationSize() })} />
        <div data-rooms className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ROOMS.map((room) => (
            <div key={room.key} data-room={room.key} className={cn("rounded-2xl bg-card/40 p-4 ring-1 ring-inset ring-border/70", room.items.length > WIDE_ROOM && "lg:col-span-2")}>
              <p className="text-[14px] font-semibold text-foreground">{ROOM_NAMES[room.key]?.[lang]}</p>
              <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{g.rooms[room.key]}</p>
              {room.items.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-1.5">
                  {room.items.map((id) => (
                    <li key={id} className="rounded-md bg-foreground/[0.05] px-2 py-0.5 text-[11.5px] text-foreground/80 ring-1 ring-inset ring-border/60">
                      {ITEMS[id]?.[lang]}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-7">
        <SectionTitle kicker={g.tipsSection.kicker} title={g.tipsSection.title} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {TIPS.map((tip) => (
            <div key={tip.key} className="flex gap-4 rounded-2xl bg-card/50 p-5 ring-1 ring-inset ring-border/70">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
                <tip.icon className="size-[18px]" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-[14.5px] font-semibold text-foreground">{g.tips[tip.key].title}</p>
                <p className="mt-1 text-[13px] leading-6 text-muted-foreground">{g.tips[tip.key].body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

const CATEGORIES: (FaqCategory | "all")[] = ["all", "general", "setup", "privacy", "costs", "house", "people", "app"];

export function fold(text: string, lang: Lang): string {
  return text
    .toLocaleLowerCase(lang === "tr" ? "tr-TR" : "en-GB")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9\s]/g, " ");
}

function tokens(text: string, lang: Lang): string[] {
  return fold(text, lang).split(/\s+/).filter((w) => w.length > 1);
}

function score(query: string[], words: { q: string[]; a: string[]; tags: string[] }): number {
  let total = 0;
  for (const term of query) {
    const hit = (list: string[], weight: number) => {
      let best = 0;
      for (const w of list) {
        if (w === term) best = Math.max(best, weight);
        else if (w.startsWith(term) || (term.length >= 4 && term.startsWith(w) && w.length >= 4)) best = Math.max(best, weight * 0.7);
        else if (term.length >= 4 && w.includes(term)) best = Math.max(best, weight * 0.4);
      }
      return best;
    };
    total += hit(words.q, 5) + hit(words.tags, 3) + hit(words.a, 1.2);
  }
  return total;
}

export function searchFaq(items: FaqItem[], query: string, category: FaqCategory | "all", lang: Lang): FaqItem[] {
  const terms = tokens(query, lang);
  const pool = items.filter((i) => category === "all" || i.category === category);
  if (!terms.length) return pool;
  return pool
    .map((item) => ({ item, s: score(terms, { q: tokens(item.q, lang), a: tokens(item.a, lang), tags: tokens(item.tags, lang) }) }))
    .filter((r) => r.s >= Math.max(1.2, terms.length * 0.9))
    .sort((a, b) => b.s - a.s)
    .map((r) => r.item);
}

function Faq({ onGuide }: { onGuide: () => void }) {
  const { m, lang } = useCopy();
  const f = m.faq;
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<FaqCategory | "all">("all");
  const [open, setOpen] = useState<string | null>(f.items[0]?.q ?? null);
  const results = useMemo(() => searchFaq(f.items, query, category, lang), [f.items, query, category, lang]);
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const i of f.items) map.set(i.category, (map.get(i.category) ?? 0) + 1);
    return map;
  }, [f.items]);
  const searching = tokens(query, lang).length > 0;
  const shown = searching ? (open ?? results[0]?.q ?? null) : open;
  return (
    <div data-info-faq className="grid grid-cols-[220px_minmax(0,1fr)] gap-10">
      <aside className="sticky top-0 space-y-6 self-start">
        <div className="space-y-2">
          <p className="text-[12.5px] font-medium text-brand-lavender">{f.title}</p>
          <p className="text-[13px] leading-6 text-muted-foreground">{f.lead}</p>
        </div>
        <nav aria-label={f.categoriesLabel} className="space-y-0.5">
          {CATEGORIES.map((key) => {
            const active = category === key;
            const count = key === "all" ? f.items.length : (counts.get(key) ?? 0);
            return (
              <CategoryButton key={key} data-category={key} active={active} count={count} onClick={() => setCategory(key)}>
                {f.categories[key]}
              </CategoryButton>
            );
          })}
        </nav>
        <div className="rounded-2xl bg-card/50 p-4 ring-1 ring-inset ring-border/70">
          <p className="text-[13.5px] font-medium text-foreground">{f.notFoundTitle}</p>
          <p className="mt-1 text-[12.5px] leading-5 text-muted-foreground">{f.notFoundBody}</p>
          <div className="mt-3">
            <ArrowLink onClick={onGuide}>{f.toGuide}</ArrowLink>
          </div>
        </div>
      </aside>
      <div className="min-w-0 space-y-4">
        <SearchField
          value={query}
          onChange={(next) => {
            setQuery(next);
            setOpen(null);
          }}
          placeholder={f.placeholder}
          label={f.searchLabel}
        />
        <p data-faq-count className="text-[12.5px] text-muted-foreground tabular-nums" aria-live="polite">
          {searching ? (results.length === 1 ? f.resultOne : results.length ? fill(f.results, { n: results.length }) : f.noResults) : fill(f.count, { n: results.length })}
        </p>
        {results.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl bg-card/40 px-6 py-14 text-center ring-1 ring-inset ring-border/70">
            <SearchX className="size-7 text-muted-foreground" aria-hidden="true" />
            <p className="text-[15px] font-medium text-foreground">{f.emptyTitle}</p>
            <p className="max-w-sm text-[13px] leading-6 text-muted-foreground">{f.emptyBody}</p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {results.map((item, i) => {
              const expanded = shown === item.q;
              return (
                <AccordionItem
                  key={item.q}
                  expanded={expanded}
                  onToggle={() => setOpen(expanded ? "" : item.q)}
                  kicker={
                    <>
                      {searching && i === 0 && <span className="rounded-full bg-brand-violet/15 px-2 py-0.5 text-[10.5px] font-medium text-brand-lavender ring-1 ring-inset ring-brand-violet/30">{f.topMatch}</span>}
                      <span className="text-[11.5px] text-muted-foreground">{f.categories[item.category]}</span>
                    </>
                  }
                  title={item.q}
                >
                  <p className="text-[13.5px] leading-7 text-foreground/80">{item.a}</p>
                </AccordionItem>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

const GROUP_ICONS: Record<string, LucideIcon> = { scGroupChat: MessageSquareText, scGroupWindows: Layers, scGroupActivity: ScrollText };

function Shortcuts() {
  const tr = useTr();
  const { m } = useCopy();
  const k = m.keys;
  const groups = shortcutGroups();
  const card = (title: string, icon: LucideIcon, rows: Row[], key: string, hint?: string) => (
    <section key={key} data-keys-group={key} className="rounded-2xl bg-card/50 p-5 ring-1 ring-inset ring-border/70">
      <div className="mb-3 flex items-center gap-3">
        <Tile icon={icon} size="sm" />
        <h4 className="text-[15px] font-semibold text-foreground">{title}</h4>
      </div>
      <ShortcutList rows={rows} hint={hint} roomy />
    </section>
  );
  const rows = (g: (typeof groups)[number]): Row[] => g.lines.map((l) => ({ label: tr(l.label), keys: l.keys, pair: l.pair }));
  return (
    <div data-info-keys className="space-y-8">
      <SectionTitle kicker={k.section.kicker} title={k.section.title} body={k.section.body} />
      <div className="grid items-start gap-4 md:grid-cols-2">
        <div className="space-y-4">
          {card(tr(groups[0].title), GROUP_ICONS[groups[0].title], rows(groups[0]), groups[0].title, groups[0].hint && tr(groups[0].hint))}
          {card(k.world, Mouse, (["drag", "wheel", "double"] as const).map((id) => ({ label: k.gestures[id].label, keys: [[k.gestures[id].key]] })), "world")}
        </div>
        <div className="space-y-4">{groups.slice(1).map((g) => card(tr(g.title), GROUP_ICONS[g.title] ?? Layers, rows(g), g.title, g.hint && tr(g.hint)))}</div>
      </div>
      <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
        <Lightbulb className="size-3.5 text-amber-300" aria-hidden="true" />
        {k.quick}
      </p>
    </div>
  );
}

type CreditsModule = { groups: import("../music/catalogue").CreditGroup[]; names: typeof import("../music/genres").GENRE_NAMES; notes: import("../sfx/catalogue").SfxCredit[] };

function loadCredits(): Promise<CreditsModule> {
  return Promise.all([import("../music/catalogue"), import("../music/genres"), import("../sfx/catalogue")]).then(([c, g, s]) => ({
    groups: c.credits(),
    names: g.GENRE_NAMES,
    notes: s.sfxCredits().find((x) => x.key === "music")?.credits ?? [],
  }));
}

function CreditsList({ c, lang }: { c: InfoCopy["about"]["music"]; lang: Lang }) {
  const [list, setList] = useState<CreditsModule | null>(null);
  useEffect(() => {
    let live = true;
    void loadCredits().then((l) => {
      if (live) setList(l);
    });
    return () => {
      live = false;
    };
  }, []);
  if (!list) return <p className="mt-2 text-[12.5px] text-muted-foreground">{c.loading}</p>;
  return (
    <div data-selectable className="mt-2 max-h-[420px] space-y-4 overflow-auto pr-1 scrollbar-thin">
      {list.groups.map((g) => (
        <div key={g.key} data-credit-group={g.key}>
          <p className="mb-1.5 flex items-baseline justify-between gap-3 text-[12px] font-medium text-brand-lavender">
            <span>{g.key === "ambient" ? c.ambient : list.names[g.key][lang]}</span>
            <span className="text-muted-foreground tabular-nums">{fill(c.count, { n: g.tracks.length })}</span>
          </p>
          <ul className="divide-y divide-border/50 rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
            {g.tracks.map((t) => (
              <li key={t.id} data-credit={t.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3.5 py-2.5">
                <span className="min-w-0 text-[13px] text-foreground [overflow-wrap:anywhere]">
                  <span className="font-medium">{t.title}</span>
                  <span className="text-muted-foreground"> · {t.artist}</span>
                </span>
                <span className="flex shrink-0 items-center gap-3 text-[12px]">
                  <a href={t.licence_url} target="_blank" rel="noopener noreferrer" className="text-foreground/80 underline-offset-2 hover:underline">
                    {t.licence}
                  </a>
                  <a href={t.source} target="_blank" rel="noopener noreferrer" className="text-brand-lavender underline-offset-2 hover:underline">
                    {c.source}
                  </a>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {list.notes.length ? (
        <div data-credit-group="instrument-notes">
          <p className="mb-1.5 flex items-baseline justify-between gap-3 text-[12px] font-medium text-brand-lavender">
            <span>{c.notes}</span>
            <span className="text-muted-foreground tabular-nums">{fill(c.noteCount, { n: list.notes.reduce((n, s) => n + s.ids.length, 0) })}</span>
          </p>
          <ul className="divide-y divide-border/50 rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
            {list.notes.map((s) => (
              <li key={s.ids[0]} data-note-credit={s.ids.join(" ")} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3.5 py-2.5">
                <span className="min-w-0 text-[13px] text-foreground [overflow-wrap:anywhere]">
                  <span className="font-medium">{s.title}</span>
                  <span className="text-muted-foreground"> · {s.author}</span>
                </span>
                <span className="flex shrink-0 items-center gap-3 text-[12px]">
                  <a href={s.licence_url} target="_blank" rel="noopener noreferrer" className="text-foreground/80 underline-offset-2 hover:underline">
                    {s.licence}
                  </a>
                  <a href={s.source} target="_blank" rel="noopener noreferrer" className="text-brand-lavender underline-offset-2 hover:underline">
                    {c.source}
                  </a>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function MusicCredits() {
  const { m, lang } = useCopy();
  const c = m.about.music;
  return (
    <section data-info-music className="rounded-[22px] bg-card/50 p-6 ring-1 ring-inset ring-border/70">
      <div className="flex min-w-0 items-start gap-3.5">
        <Tile icon={Music} tone="cyan" size="sm" />
        <div className="min-w-0 flex-1">
          <p className="text-[16px] font-semibold text-foreground">{c.title}</p>
          <p className="mt-0.5 text-[13px] leading-6 text-muted-foreground">{c.body}</p>
          <Disclosure label={c.show} openLabel={c.hide} className="mt-2">
            <CreditsList c={c} lang={lang} />
          </Disclosure>
        </div>
      </div>
    </section>
  );
}

function loadSfxCredits(): Promise<import("../sfx/catalogue").SfxCreditGroup[]> {
  return import("../sfx/catalogue").then((c) => c.sfxCredits());
}

function SfxList({ c }: { c: InfoCopy["about"]["sfx"] }) {
  const [groups, setGroups] = useState<import("../sfx/catalogue").SfxCreditGroup[] | null>(null);
  useEffect(() => {
    let live = true;
    void loadSfxCredits().then((g) => {
      if (live) setGroups(g);
    });
    return () => {
      live = false;
    };
  }, []);
  if (!groups) return <p className="mt-2 text-[12.5px] text-muted-foreground">{c.loading}</p>;
  return (
    <div data-selectable className="mt-2 max-h-[420px] space-y-4 overflow-auto pr-1 scrollbar-thin">
      {groups.map((g) => (
        <div key={g.key} data-sfx-group={g.key}>
          <p className="mb-1.5 flex items-baseline justify-between gap-3 text-[12px] font-medium text-brand-lavender">
            <span>{c.groups[g.key]}</span>
            <span className="text-muted-foreground tabular-nums">{fill(c.count, { n: g.sounds })}</span>
          </p>
          <ul className="divide-y divide-border/50 rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
            {g.credits.map((s) => (
              <li key={s.ids[0]} data-sfx-credit={s.ids.join(" ")} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3.5 py-2.5">
                <span className="min-w-0 text-[13px] text-foreground [overflow-wrap:anywhere]">
                  <span className="font-medium">{s.title}</span>
                  <span className="text-muted-foreground"> · {s.author}</span>
                  {s.ids.length > 1 ? <span className="text-muted-foreground tabular-nums"> · {fill(c.count, { n: s.ids.length })}</span> : null}
                </span>
                <span className="flex shrink-0 items-center gap-3 text-[12px]">
                  <a href={s.licence_url} target="_blank" rel="noopener noreferrer" className="text-foreground/80 underline-offset-2 hover:underline">
                    {s.licence}
                  </a>
                  {s.source.startsWith("https://") ? (
                    <a href={s.source} target="_blank" rel="noopener noreferrer" className="text-brand-lavender underline-offset-2 hover:underline">
                      {c.source}
                    </a>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function SfxCredits() {
  const { m } = useCopy();
  const c = m.about.sfx;
  return (
    <section data-info-sfx className="rounded-[22px] bg-card/50 p-6 ring-1 ring-inset ring-border/70">
      <div className="flex min-w-0 items-start gap-3.5">
        <Tile icon={AudioLines} tone="cyan" size="sm" />
        <div className="min-w-0 flex-1">
          <p className="text-[16px] font-semibold text-foreground">{c.title}</p>
          <p className="mt-0.5 text-[13px] leading-6 text-muted-foreground">{c.body}</p>
          <Disclosure label={c.show} openLabel={c.hide} className="mt-2">
            <SfxList c={c} />
          </Disclosure>
        </div>
      </div>
    </section>
  );
}

function About() {
  const { m } = useCopy();
  const a = m.about;
  return (
    <div data-info-about className="space-y-6">
      <section className="relative overflow-hidden rounded-[26px] bg-[radial-gradient(120%_130%_at_0%_0%,color-mix(in_oklab,var(--brand-violet)_28%,transparent),transparent_60%)] p-8 ring-1 ring-inset ring-border/70">
        <div className="flex items-center gap-6">
          <span className="grid size-20 shrink-0 place-items-center rounded-[24px] bg-card/80 ring-1 ring-inset ring-white/10">
            <WorldMark className="h-14 w-auto" />
          </span>
          <div className="min-w-0 space-y-2">
            <Kicker>{a.hero.kicker}</Kicker>
            <h3 className="text-[28px] leading-none font-semibold tracking-[-0.03em] text-foreground">Engram World</h3>
            <p className="max-w-2xl text-[14px] leading-6 text-muted-foreground">{a.hero.body}</p>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-[22px] bg-card/50 ring-1 ring-inset ring-border/70">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
          <div className="relative flex min-w-0 flex-col gap-5 overflow-hidden border-b border-border/60 p-6 lg:border-r lg:border-b-0">
            <span aria-hidden="true" className="pointer-events-none absolute -top-20 -left-16 size-56 rounded-full bg-brand-violet/15 blur-3xl" />
            <div className="relative flex items-center gap-2.5">
              <Tag className="size-4 text-brand-lavender" aria-hidden="true" />
              <p className="text-[12.5px] font-medium text-brand-lavender">{a.release.kicker}</p>
            </div>
            <div className="relative flex flex-wrap items-end gap-3">
              <p data-info-version className="text-[40px] leading-none font-semibold tracking-[-0.03em] text-foreground tabular-nums">
                {version}
              </p>
              <span className="mb-1 rounded-full bg-amber-300/12 px-2.5 py-0.5 text-[11.5px] font-medium text-amber-200 ring-1 ring-inset ring-amber-300/30">{a.release.early}</span>
            </div>
            <p className="relative max-w-md text-[13px] leading-6 text-muted-foreground">{a.release.body}</p>
            <div className="relative space-y-2">
              <p className="text-[11.5px] text-muted-foreground">{a.release.defaults}</p>
              <dl className="divide-y divide-border/50 rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
                {[
                  [a.release.server, "http://127.0.0.1:7740"],
                  [a.release.api, "http://127.0.0.1:7731"],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                    <dt className="text-[12.5px] text-foreground/85">{label}</dt>
                    <dd className="font-mono text-[12px] text-muted-foreground">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <dl className="relative mt-auto grid grid-cols-3 gap-4 border-t border-border/60 pt-4">
              {[
                [a.release.runs, a.release.runsValue],
                [a.release.licence, "Apache-2.0"],
                [a.release.price, a.release.free],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-[11.5px] text-muted-foreground">{label}</dt>
                  <dd className="mt-0.5 text-[13.5px] leading-snug font-medium text-foreground">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="relative flex flex-wrap gap-2">
              <ExternalLink icon={Code2} label={a.release.source} href={`${REPOSITORY}/tree/main/world`} />
              <ExternalLink icon={Globe} label="BlackShard" href={WEBSITE} />
            </div>
          </div>
          <div className="min-w-0 space-y-4 p-6">
            <div className="flex items-center gap-2.5">
              <Scale className="size-4 text-brand-cyan" aria-hidden="true" />
              <p className="text-[12.5px] font-medium text-brand-cyan">{a.licence.title}</p>
            </div>
            <div>
              <p className="text-[19px] font-semibold tracking-[-0.01em] text-foreground">{a.licence.name}</p>
              <p className="mt-1 text-[13px] leading-6 text-muted-foreground">{a.licence.body}</p>
            </div>
            <ul className="space-y-2">
              {a.licence.points.map((p) => (
                <li key={p} className="flex items-start gap-2.5 text-[13px] leading-6 text-foreground/85">
                  <span className="mt-1 grid size-4 shrink-0 place-items-center rounded-full bg-success/15 text-success">
                    <Check className="size-3" aria-hidden="true" />
                  </span>
                  {p}
                </li>
              ))}
            </ul>
            <p className="text-[12.5px] leading-5 text-muted-foreground">{a.licence.warranty}</p>
            <p className="flex items-start gap-2.5 rounded-xl bg-brand-violet/[0.07] px-3.5 py-3 text-[12.5px] leading-5 text-foreground/80 ring-1 ring-inset ring-brand-violet/25">
              <Layers className="mt-0.5 size-3.5 shrink-0 text-brand-lavender" aria-hidden="true" />
              {a.licence.adapted}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
              <p className="text-[12.5px] text-foreground/70">{a.licence.copyright}</p>
              <div className="flex flex-wrap gap-2">
                <ExternalLink icon={Scale} label={a.licence.link} href={`${REPOSITORY}/blob/main/LICENSE`} />
                <ExternalLink icon={ScrollText} label={a.licence.notice} href={`${REPOSITORY}/blob/main/world/src/ui/NOTICE`} />
                <ExternalLink icon={Layers} label={a.licence.thirdParty} href={`${REPOSITORY}/blob/main/world/desktop/THIRD_PARTY_NOTICES.md`} />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section data-info-notices className="rounded-[22px] bg-card/50 p-6 ring-1 ring-inset ring-border/70">
        <div className="flex items-start gap-3.5">
          <Tile icon={ScrollText} tone="warning" size="sm" />
          <div className="min-w-0">
            <p className="text-[16px] font-semibold text-foreground">{a.notices.title}</p>
            <p className="mt-0.5 text-[13px] leading-6 text-muted-foreground">{a.notices.body}</p>
          </div>
        </div>
        <div className="mt-4 divide-y divide-border/60 rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
          {[
            { key: "ui", title: a.notices.ui, text: uiNotice },
            { key: "server", title: a.notices.server, text: serverNotice },
          ].map((n) => (
            <TextReveal key={n.key} id={n.key} title={n.title} text={n.text} show={a.notices.show} hide={a.notices.hide} />
          ))}
        </div>
      </section>

      <MusicCredits />

      <SfxCredits />

      <div className="grid gap-4 md:grid-cols-2">
        <section className="min-w-0 rounded-[22px] bg-card/50 p-6 ring-1 ring-inset ring-border/70">
          <div className="flex items-start gap-3.5">
            <Tile icon={Layers} size="sm" />
            <div className="min-w-0">
              <p className="text-[16px] font-semibold text-foreground">{a.stack.title}</p>
              <p className="mt-0.5 text-[13px] leading-6 text-muted-foreground">{a.stack.body}</p>
            </div>
          </div>
          <ul className="mt-4 divide-y divide-border/60">
            {a.stack.rows.map(([name, role]) => (
              <li key={name} className="flex items-baseline justify-between gap-4 py-2.5">
                <span className="text-[13.5px] font-medium text-foreground">{name}</span>
                <span className="text-right text-[12.5px] text-muted-foreground">{role}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="min-w-0 rounded-[22px] bg-card/50 p-6 ring-1 ring-inset ring-border/70">
          <div className="flex items-start gap-3.5">
            <Tile icon={UserRound} tone="cyan" size="sm" />
            <div className="min-w-0">
              <p className="text-[11.5px] text-muted-foreground">{a.developer.title}</p>
              <p className="text-[16px] font-semibold text-foreground">Ege Dogan Dursun</p>
              <p className="mt-0.5 text-[13px] leading-6 text-muted-foreground">{a.developer.role}</p>
            </div>
          </div>
          <ul className="mt-4 space-y-2">
            {[
              { icon: Github, label: "GitHub", value: "github.com/egedursun", href: "https://github.com/egedursun" },
              { icon: Code2, label: a.developer.repository, value: "github.com/egedursun/blackshard-engram", href: REPOSITORY },
              { icon: Globe, label: a.developer.website, value: "egedursun.github.io/blackshard-engram", href: WEBSITE },
              { icon: Mail, label: a.developer.contact, value: "edogandursun@gmail.com", href: "mailto:edogandursun@gmail.com" },
            ].map((row) => (
              <li key={row.label}>
                <a href={row.href} target="_blank" rel="noopener noreferrer" className="group flex items-center gap-3 rounded-xl px-2 py-1.5 -mx-2 outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-foreground/[0.05] text-muted-foreground ring-1 ring-inset ring-border/70 group-hover:text-foreground">
                    <row.icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11.5px] text-muted-foreground">{row.label}</span>
                    <span className="block truncate text-[13.5px] text-foreground">{row.value}</span>
                  </span>
                  <ArrowUpRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

const TAB_ICONS: Record<InfoTab, LucideIcon> = { intro: Sparkles, guide: Lightbulb, faq: MessageSquareText, keys: KeyRound, about: Info };

export function InfoWindow({ open, onOpenChange, tab, onTab }: { open: boolean; onOpenChange: (open: boolean) => void; tab: InfoTab; onTab: (tab: InfoTab) => void }) {
  const { m } = useCopy();
  const c = useController();
  const reachable = usePanel((p) => p.state.phase === "open" || (p.ui.local === true && p.state.phase !== "missing" && p.state.phase !== "checking"));
  const connection = usePanel((p) => p.state.connection?.connection_id ?? null);
  const navigate = (target: GuideTarget) => {
    onOpenChange(false);
    if (target === "setup") c.openSetup(connection);
    else c.openSettings(target);
  };
  const bar = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const go = (next: InfoTab) => {
    onTab(next);
    body.current?.scrollTo({ top: 0 });
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-info
        className="h-[min(880px,calc(100vh-3rem))] max-h-[calc(100vh-3rem)] w-[min(94vw,1120px)]"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          requestAnimationFrame(() => bar.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true }));
        }}
      >
        <div className="shrink-0 border-b border-border/70 bg-gradient-to-b from-brand-violet/[0.07] to-transparent px-10 pt-6">
          <div className="flex items-center gap-4 pr-10">
            <span className="relative grid size-12 shrink-0 place-items-center">
              <span aria-hidden="true" className="absolute inset-0 rounded-2xl bg-gradient-to-br from-brand-violet/40 to-brand-cyan/30 blur-md" />
              <span className="relative grid size-12 place-items-center rounded-2xl bg-card ring-1 ring-inset ring-white/10">
                <WorldMark className="h-8 w-auto" />
              </span>
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2.5">
                <DialogTitle className="text-[19px]">{m.title}</DialogTitle>
                <span className="rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums ring-1 ring-inset ring-border/70">{fill(m.version, { v: version })}</span>
              </div>
              <DialogDescription className="mt-0.5 text-[13.5px]">{m.lead}</DialogDescription>
            </div>
          </div>
          <SubTabs listRef={bar} className="mt-5" label={m.tabsLabel} idPrefix="info-tab" controls="info-panel" value={tab} onChange={go} tabs={INFO_TABS.map((key) => ({ value: key, label: m.tabs[key], icon: TAB_ICONS[key] }))} />
        </div>
        <div ref={body} id="info-panel" role="tabpanel" aria-labelledby={`info-tab-${tab}`} tabIndex={0} className="min-h-0 flex-1 overflow-y-auto px-10 pt-8 pb-12 outline-none scrollbar-thin">
          <div className="mx-auto max-w-[1000px]">
            {tab === "intro" && <Intro />}
            {tab === "guide" && <Guide onNavigate={reachable ? navigate : undefined} />}
            {tab === "faq" && <Faq onGuide={() => go("guide")} />}
            {tab === "keys" && <Shortcuts />}
            {tab === "about" && <About />}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
