import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";
import { useFloatingContainer } from "@/components/ui/floating-layer";

export interface MenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  checked?: boolean;
  onSelect: () => void;
}

const GAP = 4;
const WIDTH = 224;
const MAX_HEIGHT = 288;

export function MenuButton({ label, title, items, children, align = "end", disabled, className }: { label: string; title?: string; items: MenuItem[]; children: ReactNode; align?: "start" | "end"; disabled?: boolean; className?: string }) {
  const floating = useFloatingContainer();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number; maxHeight: number } | null>(null);

  const place = useCallback(() => {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    const height = Math.min(menu.current?.scrollHeight ?? 200, MAX_HEIGHT);
    const below = window.innerHeight - rect.bottom - GAP * 2;
    const above = rect.top - GAP * 2;
    const down = below >= height || below >= above;
    const maxHeight = Math.max(0, Math.min(MAX_HEIGHT, down ? below : above));
    const top = down ? rect.bottom + GAP : rect.top - GAP - Math.min(height, maxHeight);
    const preferred = align === "end" ? rect.right - WIDTH : rect.left;
    setPosition({ top: Math.max(GAP, top), left: Math.min(Math.max(GAP, preferred), window.innerWidth - WIDTH - GAP), maxHeight });
  }, [align]);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    (menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? menu.current?.querySelector<HTMLButtonElement>('[role^="menuitem"]'))?.focus();
    const onPointer = (e: MouseEvent) => {
      const target = e.target as Node;
      if (trigger.current?.contains(target) || menu.current?.contains(target)) return;
      close(false);
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("mousedown", onPointer);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("mousedown", onPointer);
    };
  }, [open, place, close]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const entries = [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [])];
    const at = entries.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      entries[e.key === "ArrowDown" ? (at + 1) % entries.length : (at - 1 + entries.length) % entries.length]?.focus();
    } else if (e.key === "Tab") {
      close(false);
    }
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        title={title ?? label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={cn("grid cursor-pointer place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50", open && "bg-accent text-foreground", className)}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            id={menuId}
            role="menu"
            aria-label={label}
            onKeyDown={onKeyDown}
            style={position ? { top: position.top, left: position.left, width: WIDTH, maxHeight: position.maxHeight } : { visibility: "hidden", width: WIDTH }}
            className="fixed z-[160] max-h-72 overflow-y-auto overscroll-contain rounded-xl bg-popover p-1 shadow-[0_18px_40px_-18px_rgb(0_0_0/0.8)] ring-1 ring-border/70 scrollbar-thin"
          >
            {items.map((item) => (
              <button
                key={item.key}
                type="button"
                role={item.checked === undefined ? "menuitem" : "menuitemradio"}
                aria-checked={item.checked}
                onClick={() => {
                  close(true);
                  item.onSelect();
                }}
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-foreground outline-none hover:bg-accent focus-visible:bg-accent"
              >
                <span className="grid size-4 shrink-0 place-items-center">{item.icon}</span>
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.checked && <Check className="size-3.5 shrink-0 text-brand-cyan" aria-hidden="true" />}
              </button>
            ))}
          </div>,
          floating,
        )}
    </>
  );
}
