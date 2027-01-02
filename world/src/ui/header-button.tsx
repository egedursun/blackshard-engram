import type { ReactNode } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Check, Ellipsis, type LucideIcon } from "lucide-react";

import { cn } from "./utils";
import { Tip } from "./tip";
import { useFloatingContainer } from "./floating-layer";
import { LANGUAGES, useLang, useUi, type Lang } from "./i18n";
import { MenuContent } from "./menu-content";

export function HeaderButton({ icon: Icon, label, hint, onClick, pressed, showLabel = false, className, ...rest }: { icon: LucideIcon; label: string; hint?: ReactNode; onClick: () => void; pressed?: boolean; showLabel?: boolean; className?: string; "data-action"?: string }) {
  return (
    <Tip content={hint ?? label}>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        aria-pressed={pressed}
        data-action={rest["data-action"]}
        className={cn(
          "shrink-0 cursor-pointer items-center rounded-lg ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
          showLabel ? "inline-flex h-8 gap-1.5 px-2.5 text-[12.5px] font-medium" : "grid size-8 place-items-center",
          pressed ? "bg-brand-violet/15 text-brand-lavender ring-brand-violet/35" : "text-muted-foreground ring-border/80 hover:bg-accent/60 hover:text-foreground",
          className,
        )}
      >
        <Icon className="size-4" aria-hidden="true" />
        {showLabel && label}
      </button>
    </Tip>
  );
}

export interface HeaderMenuItem {
  icon: LucideIcon;
  label: string;
  action: string;
  onSelect: () => void;
}

const MENU_ITEM = "flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-foreground/90 outline-none select-none transition-colors data-[highlighted]:bg-accent data-[highlighted]:text-foreground";

export function HeaderMenu({ items, account = [], onLang }: { items: HeaderMenuItem[]; account?: HeaderMenuItem[]; onLang: (lang: Lang) => void }) {
  const t = useUi();
  const lang = useLang();
  const container = useFloatingContainer();
  const current = LANGUAGES.find((l) => l.code === lang) ?? LANGUAGES[0];
  return (
    <Menu.Root modal={false}>
      <Tip content={t.more}>
        <Menu.Trigger asChild>
          <button
            type="button"
            aria-label={`${t.more} · ${t.common.language}: ${current.label}`}
            data-action="more"
            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground ring-1 ring-border/80 ring-inset outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent/60 data-[state=open]:text-foreground"
          >
            <Ellipsis className="size-4" aria-hidden="true" />
          </button>
        </Menu.Trigger>
      </Tip>
      <Menu.Portal container={container}>
        <MenuContent data-header-more align="end" sideOffset={6} className="min-w-[14rem] max-w-[18rem] p-1">
          {items.map((item) => (
            <Menu.Item key={item.action} className={MENU_ITEM} onSelect={item.onSelect} data-action={item.action}>
              <item.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              {item.label}
            </Menu.Item>
          ))}
          {items.length > 0 && <Menu.Separator className="mx-1.5 my-1 h-px bg-border/70" />}
          <Menu.Label className="px-2.5 pt-1.5 pb-1 text-[11.5px] font-medium text-muted-foreground">{t.common.language}</Menu.Label>
          <Menu.RadioGroup value={lang} onValueChange={(next) => next !== lang && onLang(next as Lang)}>
            {LANGUAGES.map((l) => (
              <Menu.RadioItem key={l.code} value={l.code} className={MENU_ITEM}>
                <span className="grid size-4 shrink-0 place-items-center">
                  <Menu.ItemIndicator>
                    <Check className="size-4 text-brand-lavender" aria-hidden="true" />
                  </Menu.ItemIndicator>
                </span>
                {l.label}
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
          {account.length > 0 && (
            <>
              <Menu.Separator className="mx-1.5 my-1 h-px bg-border/70" />
              {account.map((item) => (
                <Menu.Item key={item.action} className={MENU_ITEM} onSelect={item.onSelect} data-action={item.action}>
                  <item.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  {item.label}
                </Menu.Item>
              ))}
            </>
          )}
        </MenuContent>
      </Menu.Portal>
    </Menu.Root>
  );
}
