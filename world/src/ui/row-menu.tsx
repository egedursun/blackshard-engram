import * as Menu from "@radix-ui/react-dropdown-menu";
import type { ReactNode } from "react";
import { Ellipsis, type LucideIcon } from "lucide-react";

import { cn } from "./utils";
import { useFloatingContainer } from "./floating-layer";
import { MenuContent } from "./menu-content";

export interface RowMenuItem {
  icon: LucideIcon;
  label: string;
  danger?: boolean;
  onSelect: () => void;
}

export function RowMenu({ label, items, className, lead }: { label: string; items: RowMenuItem[]; className?: string; lead?: ReactNode }) {
  const container = useFloatingContainer();
  const safe = items.filter((item) => !item.danger);
  const danger = items.filter((item) => item.danger);
  const row = (item: RowMenuItem) => (
    <Menu.Item
      key={item.label}
      onSelect={item.onSelect}
      className={cn(
        "flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] outline-none select-none transition-colors max-md:min-h-11",
        item.danger ? "text-destructive data-[highlighted]:bg-destructive/10" : "text-foreground/90 data-[highlighted]:bg-accent data-[highlighted]:text-foreground",
      )}
    >
      <item.icon className="size-4 shrink-0" aria-hidden="true" />
      {item.label}
    </Menu.Item>
  );
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "hit-44 grid size-7 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.07] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-foreground/[0.07] data-[state=open]:text-foreground",
            className,
          )}
        >
          <Ellipsis className="size-4" />
        </button>
      </Menu.Trigger>
      <Menu.Portal container={container}>
        <MenuContent align="end" sideOffset={4} className="min-w-[12rem] max-w-[18rem] p-1">
          {lead}
          {safe.map(row)}
          {safe.length > 0 && danger.length > 0 && <Menu.Separator className="mx-1.5 my-1 h-px bg-border/70" />}
          {danger.map(row)}
        </MenuContent>
      </Menu.Portal>
    </Menu.Root>
  );
}
