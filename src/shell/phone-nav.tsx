import type { ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Archive, CloudUpload, Gem, ListTodo, MessageCircleHeart, X, type LucideIcon } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { ShardMark } from "@/components/icons";
import { ShardGlowIcon } from "@/components/shard-glow-icon";
import { Beacon } from "@/about/beacon";
import { percentLabel } from "@/brain/fill";

import { ProgressRing, useEngramProgress, type EngramPage } from "./engram-nav";

export interface PhoneNavItem<K extends string> {
  key: K;
  icon: LucideIcon;
}

export interface NavMark {
  running: boolean;
  failed: boolean;
  unread: number;
}

function Mark({ mark }: { mark: NavMark }) {
  if (mark.unread > 0) {
    return (
      <span className="absolute -top-1.5 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-brand-pink px-1 text-[9.5px] leading-none font-semibold text-white tabular-nums ring-2 ring-card" aria-hidden="true">
        {mark.unread > 9 ? "9+" : mark.unread}
      </span>
    );
  }
  if (mark.running) {
    return (
      <span className="absolute -top-1 -right-1.5 flex size-2.5" aria-hidden="true">
        <span className="absolute inset-0 animate-ping rounded-full bg-brand-cyan/70" />
        <span className="relative size-2.5 rounded-full bg-brand-cyan ring-2 ring-card" />
      </span>
    );
  }
  if (mark.failed) return <span className="absolute -top-1 -right-1.5 size-2.5 rounded-full bg-destructive ring-2 ring-card" aria-hidden="true" />;
  return null;
}

export function PhoneTopBar({ aboutSeen, aboutOpen, onAbout, disabled, brain, trailing }: { aboutSeen: boolean; aboutOpen: boolean; onAbout: () => void; disabled: boolean; brain: ReactNode; trailing: ReactNode }) {
  return (
    <header className="relative z-20 flex shrink-0 items-center gap-3 border-b border-border/50 bg-card/55 px-4 pt-[max(env(safe-area-inset-top),calc(var(--titlebar-inset,0px)+0.25rem),0.625rem)] pb-2.5 backdrop-blur-xl md:hidden">
      <Beacon strength={aboutSeen ? "soft" : "strong"} label={t.shell.whatIs} onClick={onAbout} disabled={disabled} className={cn("size-10 rounded-xl bg-background/60 ring-1 ring-inset", aboutOpen ? "ring-brand-violet/50" : "ring-white/10")}>
        <ShardMark className="h-7 w-auto" />
      </Beacon>
      <div className="min-w-0 flex-1" />
      {brain}
      {trailing}
    </header>
  );
}

const TAB_ICONS: Record<"chat" | "automation" | "archive" | "collective", LucideIcon> = {
  chat: MessageCircleHeart,
  automation: ListTodo,
  archive: Archive,
  collective: CloudUpload,
};

export function PhoneTabBar<K extends string>({
  page,
  engramPages,
  disabled,
  mark,
  onGo,
  onEngram,
}: {
  page: K;
  engramPages: readonly K[];
  disabled: (key: K) => boolean;
  mark: (key: K) => NavMark;
  onGo: (key: K) => void;
  onEngram: () => void;
}) {
  const label = t.shell.nav as Record<string, string>;
  const tab = (key: "chat" | "automation" | "archive" | "collective") => {
    const typed = key as unknown as K;
    const active = page === typed;
    const Icon = TAB_ICONS[key];
    return (
      <li key={key} className="flex-1">
        <button
          type="button"
          onClick={() => onGo(typed)}
          disabled={disabled(typed)}
          aria-current={active ? "page" : undefined}
          className={cn("group relative flex h-[58px] w-full cursor-pointer flex-col items-center justify-center gap-1 outline-none transition-colors focus-visible:bg-accent/50 disabled:opacity-40", active ? "text-foreground" : "text-muted-foreground")}
        >
          {active && <span aria-hidden="true" className="absolute top-0 h-[2px] w-8 rounded-full bg-gradient-to-r from-brand-violet to-brand-cyan" />}
          <span className="relative grid h-7 w-12 place-items-center">
            {key === "collective" ? <ShardGlowIcon icon={Icon} className="size-[21px]" lit={active} /> : <Icon className="size-[21px]" aria-hidden="true" />}
            <Mark mark={mark(typed)} />
          </span>
          <span className="text-[10.5px] leading-none font-medium">{label[key]}</span>
        </button>
      </li>
    );
  };
  const engramActive = engramPages.includes(page);
  return (
    <nav aria-label={t.shell.navLabel} className="relative z-20 shrink-0 border-t border-border/50 bg-card/70 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
      <ul className="flex items-stretch px-1">
        {tab("chat")}
        {tab("automation")}
        <li className="flex-1">
          <button type="button" onClick={onEngram} aria-current={engramActive ? "page" : undefined} className="group relative flex h-[58px] w-full cursor-pointer flex-col items-center justify-center gap-1 outline-none">
            <span className={cn("grid h-7 w-12 place-items-center rounded-full ring-1 ring-inset transition-colors", engramActive ? "bg-gradient-to-br from-brand-violet/50 to-brand-cyan/30 text-white ring-brand-violet/60 shadow-[0_6px_18px_-8px_var(--brand-violet)]" : "text-brand-lavender ring-transparent")}>
              <Gem className="size-[18px]" aria-hidden="true" />
            </span>
            <span className={cn("text-[10.5px] leading-none font-medium", engramActive ? "text-foreground" : "text-brand-lavender")}>{t.shell.engram.label}</span>
          </button>
        </li>
        {tab("archive")}
        {tab("collective")}
      </ul>
    </nav>
  );
}

export function EngramSheet<K extends string>({
  open,
  onOpenChange,
  page,
  overview,
  items,
  dnaDone,
  mark,
  disabled,
  onGo,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  page: K;
  overview: PhoneNavItem<K>;
  items: PhoneNavItem<K>[];
  dnaDone: boolean;
  mark: (key: K) => NavMark;
  disabled: (key: K) => boolean;
  onGo: (key: K) => void;
}) {
  const { pages, overall } = useEngramProgress();
  const label = t.shell.nav as Record<string, string>;
  const go = (key: K) => {
    onOpenChange(false);
    onGo(key);
  };
  const OverviewIcon = overview.icon;
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm data-[state=open]:animate-overlay-in md:hidden" />
        <DialogPrimitive.Content className="fixed inset-x-0 bottom-0 z-50 max-h-[86dvh] overflow-y-auto rounded-t-[28px] border-t border-border bg-popover px-5 pt-3 pb-[max(env(safe-area-inset-bottom),1.25rem)] shadow-2xl outline-none data-[state=open]:animate-sheet-in md:hidden">
          <span aria-hidden="true" className="mx-auto mb-4 block h-1 w-10 rounded-full bg-border" />
          <div className="mb-4 flex items-center justify-between gap-3">
            <DialogPrimitive.Title className="text-[19px] font-semibold tracking-tight text-foreground">{t.shell.engram.label}</DialogPrimitive.Title>
            <DialogPrimitive.Close aria-label={t.common.close} className="grid size-9 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
              <X className="size-4" />
            </DialogPrimitive.Close>
          </div>
          <DialogPrimitive.Description className="sr-only">{t.shell.engram.hint}</DialogPrimitive.Description>
          <button
            type="button"
            onClick={() => go(overview.key)}
            disabled={disabled(overview.key)}
            aria-current={page === overview.key ? "page" : undefined}
            className={cn("relative mb-3 flex w-full cursor-pointer items-center gap-3.5 overflow-hidden rounded-2xl p-4 text-left outline-none ring-1 ring-inset transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40", page === overview.key ? "bg-brand-violet/[0.14] ring-brand-violet/45" : "bg-card/60 ring-border/70")}
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-violet/25 to-brand-cyan/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/35">
              <OverviewIcon className="size-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium text-foreground">{t.overview.page.title}</span>
              <span className="mt-0.5 block text-[12.5px] text-muted-foreground tabular-nums">{t.shell.engram.filled(percentLabel(overall))}</span>
            </span>
            <span className="h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <span className="block h-full rounded-full bg-gradient-to-r from-brand-violet to-brand-cyan" style={{ width: `${Math.round(Math.min(1, overall) * 100)}%` }} />
            </span>
          </button>
          <ul className="grid grid-cols-2 gap-2">
            {items.map((item) => {
              const Icon = item.icon;
              const active = page === item.key;
              const progress = item.key === ("dna" as K) ? (dnaDone ? 1 : 0) : (pages[item.key as unknown as EngramPage] ?? 0);
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => go(item.key)}
                    disabled={disabled(item.key)}
                    aria-current={active ? "page" : undefined}
                    className={cn("flex h-14 w-full cursor-pointer items-center gap-3.5 rounded-2xl pr-3.5 pl-[18px] text-left outline-none ring-1 ring-inset transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40", active ? "bg-accent text-foreground ring-brand-violet/40" : "bg-card/50 text-muted-foreground ring-border/50")}
                  >
                    <span className="relative grid size-[19px] place-items-center">
                      <ProgressRing value={progress} />
                      <Icon className="size-[19px]" aria-hidden="true" />
                      <Mark mark={mark(item.key)} />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-foreground/90">{label[item.key]}</span>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">{percentLabel(progress)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
