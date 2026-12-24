import * as React from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";

import { cn } from "@/lib/utils";

export const MENU_SCROLL = "max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto overscroll-contain scrollbar-thin has-[[data-menu-header]]:scroll-pt-10";

export const MenuContent = React.forwardRef<React.ComponentRef<typeof Menu.Content>, React.ComponentPropsWithoutRef<typeof Menu.Content>>(({ className, collisionPadding = 12, ...props }, ref) => (
  <Menu.Content ref={ref} data-menu-scroll="" collisionPadding={collisionPadding} className={cn("z-[150] rounded-xl bg-popover shadow-lg ring-1 ring-border/70 outline-none", MENU_SCROLL, className)} {...props} />
));
MenuContent.displayName = "MenuContent";

export function MenuHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-menu-header="" className={cn("sticky top-0 z-10 bg-popover", className)} {...props} />;
}
