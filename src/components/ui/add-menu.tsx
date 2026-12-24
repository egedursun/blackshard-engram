import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, Loader2, Plus } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useOpenDetail } from "@/components/layout/page";
import { useRoomBelow } from "@/components/ui/floating-layer";

export interface AddMenuItem {
  key: string;
  icon: ReactNode;
  label: string;
  note?: string;
  onSelect: () => void;
  disabled?: boolean;
  opensDetail?: boolean;
}

export function AddMenu({ items, label = t.common.add, busy = false, disabled = false, active = false, className }: { items: AddMenuItem[]; label?: string; busy?: boolean; disabled?: boolean; active?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const openDetail = useOpenDetail();
  const room = useRoomBelow(trigger, open);

  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const entries = [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
    const at = entries.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = e.key === "ArrowDown" ? (at + 1) % entries.length : (at - 1 + entries.length) % entries.length;
      entries[next]?.focus();
    }
  }

  return (
    <div ref={ref} className={cn("relative shrink-0", className)} onKeyDown={onKeyDown}>
      <Button ref={trigger} variant="outline" onClick={() => setOpen((v) => !v)} disabled={disabled} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} className={cn("gap-1.5 pr-2.5", active && "bg-accent ring-brand-violet/40")}>
        {busy ? <Loader2 className="animate-spin" /> : <Plus />}
        {label}
        <ChevronDown className={cn("size-3.5 opacity-70 transition-transform", open && "rotate-180")} aria-hidden="true" />
      </Button>
      {open && (
        <div id={menuId} role="menu" aria-label={label} style={{ maxHeight: room }} className="absolute top-full right-0 z-40 mt-1.5 w-64 overflow-y-auto overscroll-contain scrollbar-thin rounded-xl bg-popover p-1 shadow-[0_18px_40px_-18px_rgb(0_0_0/0.8)] ring-1 ring-border/70">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                if (item.opensDetail) openDetail();
                item.onSelect();
              }}
              className="flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 text-left outline-none hover:bg-accent focus-visible:bg-accent disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-brand-lavender"
            >
              {item.icon}
              <span className="min-w-0">
                <span className="block text-[13px] font-medium text-foreground">{item.label}</span>
                {item.note && <span className="block text-[11.5px] leading-4 text-muted-foreground">{item.note}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
