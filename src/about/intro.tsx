import { AudioLines, Brain, BookHeart, Dna, HardDrive, Heart, Images, KeyRound, Lightbulb, MessageCircleHeart, Mic, ScanFace, ScrollText, ShieldAlert, Waves, Infinity as InfinityIcon, PersonStanding, Contact } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { ShardMark } from "@/components/icons";

import { CollectiveArt, EngramArt, GenerationsArt, HeroArt, LostArt, MirrorArt, PrismArt } from "./gem-art";
import { BRAND_LINE, Kicker, POSITIONING, SLOGAN, SectionTitle, Soon } from "./shared";

const FACTS = ["people", "years", "questions", "file"] as const;

const CHAPTERS = [
  { key: "lost", art: LostArt },
  { key: "mirror", art: MirrorArt },
  { key: "prism", art: PrismArt },
  { key: "engram", art: EngramArt },
  { key: "generations", art: GenerationsArt },
  { key: "collective", art: CollectiveArt, soon: true },
] as const;

const FACETS = [
  { key: "voice", icon: AudioLines },
  { key: "face", icon: ScanFace },
  { key: "body", icon: PersonStanding },
  { key: "dna", icon: Dna },
  { key: "thinking", icon: Lightbulb },
  { key: "feeling", icon: Heart },
  { key: "memories", icon: BookHeart },
  { key: "experiences", icon: Waves },
  { key: "writings", icon: ScrollText },
  { key: "sights", icon: Images },
  { key: "people", icon: Contact },
] as const;

const FLOW = [
  { key: "tell", icon: Mic },
  { key: "shape", icon: Brain },
  { key: "speak", icon: MessageCircleHeart },
  { key: "liveOn", icon: InfinityIcon },
] as const;

const PRINCIPLES = [
  { key: "local", icon: HardDrive },
  { key: "yours", icon: KeyRound },
  { key: "lasting", icon: InfinityIcon },
] as const;

export function Intro() {
  const m = t.about.intro;
  return (
    <div className="space-y-24 pb-10">
      <section className="space-y-10">
        <div className="relative -mx-2 overflow-hidden rounded-[28px] ring-1 ring-inset ring-white/[0.06]">
          <HeroArt className="block h-[360px] w-full" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background/70 to-transparent" />
        </div>
        <div className="flex flex-col items-center gap-4 text-center">
          <h2 className="max-w-3xl text-balance text-[42px] leading-[1.08] font-semibold tracking-[-0.035em] text-foreground">{SLOGAN}</h2>
          <p className="brand-text text-[19px] font-semibold">{BRAND_LINE}</p>
        </div>
      </section>

      <section className="space-y-14">
        <p className="mx-auto max-w-3xl text-pretty text-center text-[17px] leading-8 text-foreground/85">{POSITIONING}</p>
        <dl className="grid grid-cols-1 gap-px sm:grid-cols-2 overflow-hidden rounded-2xl bg-border/60 ring-1 ring-inset ring-border/60 md:grid-cols-4">
          {FACTS.map((key) => (
            <div key={key} className="bg-background/80 px-6 py-6 max-sm:flex max-sm:items-baseline max-sm:gap-4 max-sm:px-5 max-sm:py-4">
              <dt className="shrink-0 text-[28px] leading-none max-sm:w-[7.5rem] max-sm:text-[22px] font-semibold tracking-[-0.03em] text-foreground tabular-nums">{m.facts[key].value}</dt>
              <dd className="mt-2.5 text-[12.5px] leading-5 text-muted-foreground max-sm:mt-0">{m.facts[key].label}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="space-y-20">
        <SectionTitle kicker={m.story.kicker} title={m.story.title} body={m.story.body} />
        <ol className="space-y-24">
          {CHAPTERS.map((c, i) => (
            <li key={c.key} className={cn("grid items-center gap-12 md:grid-cols-2", i % 2 === 1 && "md:[&>*:first-child]:order-2")}>
              <div className="relative overflow-hidden rounded-[24px] bg-[radial-gradient(ellipse_at_center,rgba(30,27,75,.55),rgba(5,6,13,.2)_70%)] ring-1 ring-inset ring-white/[0.05]">
                <c.art className="block" />
              </div>
              <div className="space-y-4">
                <Kicker>{m.chapters[c.key].kicker}</Kicker>
                <h3 className="flex flex-wrap items-center gap-3 text-[30px] leading-tight font-semibold tracking-[-0.03em] text-foreground">
                  {m.chapters[c.key].title} {"soon" in c && <Soon />}
                </h3>
                <p className="text-pretty text-[15.5px] leading-8 text-foreground/80">{m.chapters[c.key].body}</p>
                <p className="border-l-2 border-brand-violet/50 pl-4 text-[14px] leading-6 text-brand-lavender/90 italic">{m.chapters[c.key].note}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="space-y-10">
        <SectionTitle kicker={m.facetsSection.kicker} title={m.facetsSection.title} body={m.facetsSection.body} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FACETS.map((f) => (
            <div key={f.key} className="group rounded-2xl bg-card/50 p-5 ring-1 ring-inset ring-border/70 transition-colors hover:bg-card/80">
              <span className="grid size-10 place-items-center rounded-xl bg-gradient-to-br from-brand-violet/20 to-brand-cyan/10 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
                <f.icon className="size-[18px]" />
              </span>
              <p className="mt-4 text-[15px] font-semibold text-foreground">{m.facets[f.key].title}</p>
              <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">{m.facets[f.key].body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-10">
        <SectionTitle kicker={m.flowSection.kicker} title={m.flowSection.title} />
        <div className="relative rounded-[24px] bg-card/40 px-6 pt-9 pb-8 ring-1 ring-inset ring-border/70">
          <span aria-hidden="true" className="absolute top-[58px] right-[12.5%] left-[12.5%] h-px max-md:hidden bg-gradient-to-r from-brand-violet/70 via-brand-cyan/70 to-brand-pink/70" />
          <ol className="relative grid gap-y-8 max-md:gap-y-6 md:grid-cols-4">
            {FLOW.map((s, i) => {
              const tone = ["text-brand-lavender ring-brand-violet/45 shadow-[0_0_28px_-6px_rgba(167,139,250,.9)]", "text-brand-cyan ring-brand-cyan/45 shadow-[0_0_28px_-6px_rgba(34,211,238,.9)]", "text-sky-300 ring-sky-300/45 shadow-[0_0_28px_-6px_rgba(125,211,252,.9)]", "text-brand-pink ring-brand-pink/45 shadow-[0_0_28px_-6px_rgba(244,114,182,.9)]"][i];
              return (
                <li key={s.key} className="flex flex-col items-center px-4 text-center max-md:flex-row max-md:items-start max-md:gap-4 max-md:px-0 max-md:text-left">
                  <span className={cn("grid size-12 shrink-0 place-items-center rounded-full bg-background ring-1 ring-inset", tone)}>
                    <s.icon className="size-5" />
                  </span>
                  <span className="flex min-w-0 flex-col items-center max-md:items-start">
                    <span className="mt-4 text-[16px] font-semibold tracking-[-0.01em] text-foreground max-md:mt-0.5">{m.flow[s.key].title}</span>
                    <span className="mt-1.5 max-w-[220px] text-[13px] leading-6 text-muted-foreground max-md:max-w-none">{m.flow[s.key].body}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      <section className="space-y-10">
        <SectionTitle kicker={m.principlesSection.kicker} title={m.principlesSection.title} />
        <div className="grid gap-4 md:grid-cols-3">
          {PRINCIPLES.map((p) => (
            <div key={p.key} className="relative overflow-hidden rounded-2xl bg-card/50 p-6 ring-1 ring-inset ring-border/70">
              <span className="absolute -top-16 -right-16 size-40 rounded-full bg-brand-violet/10 blur-3xl" />
              <span className="relative grid size-11 place-items-center rounded-xl bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
                <p.icon className="size-5" />
              </span>
              <p className="relative mt-5 text-[17px] font-semibold text-foreground">{m.principles[p.key].title}</p>
              <p className="relative mt-2 text-[13.5px] leading-6 text-muted-foreground">{m.principles[p.key].body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="relative grid items-center overflow-hidden rounded-[28px] bg-[#05060d] ring-1 ring-inset ring-brand-cyan/20 md:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
        <div className="relative space-y-4 px-10 py-12">
          <div className="flex items-center gap-3">
            <Kicker className="text-brand-cyan">{m.vision.kicker}</Kicker>
            <Soon />
          </div>
          <h3 className="text-[30px] leading-tight font-semibold tracking-[-0.03em] text-white">Obsidian Collective</h3>
          <p className="text-[15px] leading-7 text-white/80">{m.vision.body}</p>
        </div>
        <CollectiveArt className="relative block" />
      </section>

      <section className="flex items-start gap-4 rounded-2xl bg-warning/[0.05] p-6 ring-1 ring-inset ring-warning/25">
        <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warning" />
        <div className="space-y-1.5">
          <p className="text-[14.5px] font-semibold text-foreground">{m.others.title}</p>
          <p className="text-[13.5px] leading-6 text-foreground/80">{m.others.body}</p>
        </div>
      </section>

      <section className="space-y-4 border-t border-border/60 pt-16 text-center">
        <ShardMark className="mx-auto h-12 w-auto" />
        <p className="mx-auto max-w-2xl text-balance text-[30px] leading-tight font-semibold tracking-[-0.03em] text-foreground">{SLOGAN}</p>
        <p className="brand-text text-[18px] font-semibold">{BRAND_LINE}</p>
      </section>
    </div>
  );
}
