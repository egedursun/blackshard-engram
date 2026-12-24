import { Archive, ArrowRight, AudioLines, BookHeart, Brain, Clock, CloudUpload, Contact, Dna, FileArchive, Ghost, Images, KeyRound, Lightbulb, ListTodo, MessageCircleHeart, MessagesSquare, Mic, PersonStanding, RefreshCw, ScanFace, ScrollText, ShieldCheck, Smartphone, Sparkles, UserPlus, Volume2, Waves, type LucideIcon } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

import { GenerationsArt } from "./gem-art";
import { Kicker, SectionTitle, type GuideTarget } from "./shared";
import { isRemote } from "@/lib/preview-flag";

const JOURNEY = [
  { key: "account", icon: UserPlus },
  { key: "speech", icon: Mic },
  { key: "questions", icon: MessagesSquare },
  { key: "life", icon: Waves },
  { key: "chat", icon: MessageCircleHeart },
] as const;

type CardKey = "questions" | "memories" | "experiences" | "people" | "writings" | "gallery" | "voice" | "face" | "body" | "dna" | "chat" | "tasks" | "archive" | "brain" | "engram" | "collective" | "specters" | "mobile" | "updates";

type Card = { key: CardKey; icon: LucideIcon; target?: GuideTarget };

const GROUPS: { key: "tell" | "identity" | "talk" | "keep"; tone: string; cards: Card[] }[] = [
  {
    key: "tell",
    tone: "from-brand-violet/25 to-brand-violet/5 text-brand-lavender ring-brand-violet/30",
    cards: [
      { key: "questions", icon: MessagesSquare, target: "questions" },
      { key: "memories", icon: BookHeart, target: "memories" },
      { key: "experiences", icon: Waves, target: "experiences" },
      { key: "people", icon: Contact, target: "people" },
      { key: "writings", icon: ScrollText, target: "writings" },
      { key: "gallery", icon: Images, target: "gallery" },
    ],
  },
  {
    key: "identity",
    tone: "from-brand-cyan/25 to-brand-cyan/5 text-brand-cyan ring-brand-cyan/30",
    cards: [
      { key: "voice", icon: AudioLines, target: "voice" },
      { key: "face", icon: ScanFace, target: "face" },
      { key: "body", icon: PersonStanding, target: "body" },
      { key: "dna", icon: Dna, target: "dna" },
    ],
  },
  {
    key: "talk",
    tone: "from-brand-pink/25 to-brand-pink/5 text-brand-pink ring-brand-pink/30",
    cards: [
      { key: "chat", icon: MessageCircleHeart, target: "chat" },
      { key: "tasks", icon: ListTodo, target: "automation" },
      { key: "archive", icon: Archive, target: "archive" },
      { key: "brain", icon: Brain, target: "overview" },
      { key: "mobile", icon: Smartphone, target: "mobile" },
    ],
  },
  {
    key: "keep",
    tone: "from-amber-300/25 to-amber-300/5 text-amber-200 ring-amber-300/30",
    cards: [
      { key: "engram", icon: FileArchive, target: "account" },
      { key: "collective", icon: CloudUpload, target: "collective" },
      { key: "specters", icon: Ghost, target: "collective" },
      { key: "updates", icon: RefreshCw },
    ],
  },
];

const LEGACY = ["export", "password", "howTo"] as const;

const TIPS = [
  { key: "steady", icon: Clock },
  { key: "aloud", icon: Volume2 },
  { key: "detail", icon: Sparkles },
  { key: "consent", icon: ShieldCheck },
  { key: "password", icon: KeyRound },
  { key: "backup", icon: FileArchive },
] as const;

function GuideCard({ card, tone, wide, onNavigate }: { card: Card; tone: string; wide?: boolean; onNavigate?: (target: GuideTarget) => void }) {
  const text = t.about.guide.cards[card.key];
  const target = card.target;
  return (
    <div className={cn("group min-w-0 rounded-2xl bg-card/50 p-5 ring-1 ring-inset ring-border/70 transition-colors hover:bg-card/75 sm:p-6", wide ? "grid gap-x-10 md:col-span-2 md:grid-cols-2" : "flex flex-col")}>
      <div className={cn("flex items-start gap-4", wide && "md:row-span-2")}>
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br ring-1 ring-inset", tone)}>
          <card.icon className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-[16px] font-semibold tracking-[-0.01em] text-foreground">{text.title}</p>
          <p className="mt-1 text-[13.5px] leading-6 text-muted-foreground">{text.body}</p>
        </div>
      </div>
      <ol className={cn("flex-1 space-y-2.5", wide ? "mt-5 md:mt-0" : "mt-5")}>
        {text.steps.map((step, i) => (
          <li key={step} className="flex gap-3 text-[13.5px] leading-6 text-foreground/85">
            <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-foreground/[0.06] text-[11px] font-medium text-muted-foreground tabular-nums ring-1 ring-inset ring-border">{i + 1}</span>
            {step}
          </li>
        ))}
      </ol>
      <p className={cn("mt-5 flex gap-2.5 rounded-xl bg-background/50 px-3.5 py-2.5 text-[12.5px] leading-5 text-foreground/75 ring-1 ring-inset ring-border/60", wide && "md:col-start-2")}>
        <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-amber-300" />
        {text.tip}
      </p>
      {onNavigate && target && !(isRemote && target === "mobile") && (
        <div className={cn("mt-4 flex justify-end", wide && "md:col-start-2")}>
          <Button variant="ghost" size="sm" onClick={() => onNavigate(target)} className="text-muted-foreground hover:text-foreground">
            {t.about.guide.goTo[target]} <ArrowRight />
          </Button>
        </div>
      )}
    </div>
  );
}

export function Guide({ onNavigate }: { onNavigate?: (target: GuideTarget) => void }) {
  const m = t.about.guide;
  return (
    <div className="space-y-16 pt-4 pb-10 md:space-y-24">
      <section className="space-y-6 md:space-y-10">
        <SectionTitle kicker={m.start.kicker} title={m.start.title} body={m.start.body} />
        <div className="relative rounded-[24px] bg-card/40 px-5 py-6 ring-1 ring-inset ring-border/70 md:px-4 md:pt-9 md:pb-8">
          <span aria-hidden="true" className="absolute top-[58px] right-[10%] left-[10%] hidden h-px bg-gradient-to-r from-brand-violet/70 via-brand-cyan/70 to-brand-pink/70 md:block" />
          <span aria-hidden="true" className="absolute top-12 bottom-12 left-[44px] w-px bg-gradient-to-b from-brand-violet/70 via-brand-cyan/70 to-brand-pink/70 md:hidden" />
          <ol className="relative flex flex-col gap-6 md:grid md:grid-cols-5 md:gap-0">
            {JOURNEY.map((step, i) => (
              <li key={step.key} className="flex items-start gap-4 md:flex-col md:items-center md:px-3 md:text-center">
                <span className="relative grid size-12 shrink-0 place-items-center rounded-full bg-background text-brand-lavender ring-1 ring-inset ring-brand-violet/45 shadow-[0_0_26px_-6px_rgba(167,139,250,.9)]">
                  <step.icon className="size-5" />
                  <span className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-gradient-to-br from-primary-from to-primary-to text-[10.5px] font-semibold text-primary-foreground">{i + 1}</span>
                </span>
                <div className="min-w-0 pt-1.5 md:pt-0">
                  <span className="block text-[14.5px] font-semibold text-foreground md:mt-4">{m.journey[step.key].title}</span>
                  <span className="mt-1 block text-[13px] leading-5 text-muted-foreground md:mt-1.5 md:text-[12.5px]">{m.journey[step.key].body}</span>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {GROUPS.map((group) => (
        <section key={group.key} className="space-y-6 md:space-y-8">
          <SectionTitle kicker={m.groups[group.key].kicker} title={m.groups[group.key].title} body={m.groups[group.key].body} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {group.cards.map((card, i) => (
              <GuideCard key={card.key} card={card} tone={group.tone} wide={group.cards.length % 2 === 1 && i === group.cards.length - 1} onNavigate={onNavigate} />
            ))}
          </div>
        </section>
      ))}

      <section className="grid items-center overflow-hidden rounded-[28px] bg-[#05060d] ring-1 ring-inset ring-brand-violet/25 md:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <div className="space-y-6 px-6 py-8 md:px-10 md:py-12">
          <div className="space-y-3">
            <Kicker>{m.legacy.kicker}</Kicker>
            <h3 className="text-[24px] leading-tight font-semibold tracking-[-0.03em] text-white md:text-[30px]">{m.legacy.title}</h3>
            <p className="text-[14.5px] leading-7 text-white/75">{m.legacy.body}</p>
          </div>
          <ol className="space-y-4">
            {LEGACY.map((key, i) => (
              <li key={key} className="flex gap-4">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary-from to-primary-to text-[13px] font-semibold text-primary-foreground">{i + 1}</span>
                <div>
                  <p className="text-[15px] font-semibold text-white">{m.legacy.steps[key].title}</p>
                  <p className="mt-0.5 text-[13.5px] leading-6 text-white/70">{m.legacy.steps[key].body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <GenerationsArt className="block" />
      </section>

      <section className="space-y-8">
        <SectionTitle kicker={m.tipsSection.kicker} title={m.tipsSection.title} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {TIPS.map((tip) => (
            <div key={tip.key} className="flex gap-4 rounded-2xl bg-card/50 p-5 ring-1 ring-inset ring-border/70">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
                <tip.icon className="size-[18px]" />
              </span>
              <div>
                <p className="text-[14.5px] font-semibold text-foreground">{m.tips[tip.key].title}</p>
                <p className="mt-1 text-[13px] leading-6 text-muted-foreground">{m.tips[tip.key].body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
