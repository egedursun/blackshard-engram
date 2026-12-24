import { Fragment, useEffect, useRef, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "./utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog";

export type SettingsTab<K extends string> = { key: K; label: string; icon: LucideIcon; group: string; description?: string; dot?: "muted" | "warning" | "success" };

const DOT = { muted: "bg-muted-foreground/60", warning: "bg-warning", success: "bg-success" };

export function SettingsShell<K extends string>({
  open,
  onOpenChange,
  title,
  description,
  tabs,
  groupLabel,
  active,
  onSelect,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  tabs: SettingsTab<K>[];
  groupLabel: (group: string) => string;
  active: SettingsTab<K> | undefined;
  onSelect: (key: K) => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const navRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const shown = active?.key;
  useEffect(() => {
    panelRef.current?.scrollTo?.({ top: 0 });
    if (panelRef.current) panelRef.current.scrollTop = 0;
  }, [shown]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="w-[min(94vw,980px)]"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          requestAnimationFrame(() => navRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true }));
        }}
      >
        <div data-settings className="grid h-[min(720px,calc(100vh-5rem))] grid-cols-[220px_minmax(0,1fr)]">
          <nav ref={navRef} className="flex min-h-0 flex-col gap-0.5 overflow-y-auto border-r border-border/70 bg-background/30 p-3 scrollbar-thin [mask-image:linear-gradient(to_bottom,black_calc(100%-20px),transparent)] pb-6" aria-label={title}>
            <div className="px-2.5 pt-1 pb-3">
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription className="mt-1 text-[12px]">{description}</DialogDescription>
            </div>
            <div role="tablist" aria-orientation="vertical" className="contents">
              {tabs.map((item, index) => {
                const Icon = item.icon;
                const selected = active?.key === item.key;
                const opens = index === 0 || tabs[index - 1].group !== item.group;
                return (
                  <Fragment key={item.key}>
                    {opens && (
                      <div role="presentation" aria-hidden="true" className={cn("px-2.5 pb-1 text-[10.5px] font-medium tracking-[0.08em] text-muted-foreground/85 uppercase", index === 0 ? "pt-0" : "pt-3")}>
                        {groupLabel(item.group)}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelect(item.key)}
                      role="tab"
                      aria-selected={selected}
                      className={cn(
                        "flex min-h-8 shrink-0 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                        selected ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className="min-w-0 flex-1 text-left leading-tight">{item.label}</span>
                      {item.dot && <span className={cn("size-1.5 shrink-0 rounded-full", DOT[item.dot])} aria-hidden="true" />}
                    </button>
                  </Fragment>
                );
              })}
            </div>
          </nav>
          <div className="flex min-h-0 flex-col">
            <div data-settings-head className="flex min-h-[68px] shrink-0 flex-col justify-center border-b border-border/70 py-3.5 pr-16 pl-7">
              <h2 className="truncate text-[15px] font-semibold text-foreground">{active?.label ?? ""}</h2>
              {active?.description && <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{active.description}</p>}
            </div>
            <div ref={panelRef} data-settings-panel className="min-h-0 flex-1 overflow-y-auto px-7 pt-6 pb-8 scrollbar-thin" role="tabpanel" aria-label={active?.label ?? ""}>
              {children}
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border/70 bg-background/30 px-7 py-3.5">{footer}</div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
