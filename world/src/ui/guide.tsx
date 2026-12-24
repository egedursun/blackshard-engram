import { useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { ArrowRight, ChevronDown, type LucideIcon } from "lucide-react";

import { cn } from "./utils";

export type SubTab<T extends string> = { value: T; label: string; icon?: LucideIcon };

export function SubTabs<T extends string>({ value, tabs, onChange, label, idPrefix, controls, className, listRef }: { value: T; tabs: SubTab<T>[]; onChange: (value: T) => void; label: string; idPrefix: string; controls: string; className?: string; listRef?: Ref<HTMLDivElement> }) {
  const own = useRef<HTMLDivElement | null>(null);
  const active = tabs.findIndex((t) => t.value === value);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = tabs.length;
    const next = e.key === "ArrowRight" ? (active + 1) % n : e.key === "ArrowLeft" ? (active - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    onChange(tabs[next].value);
    own.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  };
  return (
    <div
      ref={(el) => {
        own.current = el;
        if (typeof listRef === "function") listRef(el);
        else if (listRef) (listRef as { current: HTMLDivElement | null }).current = el;
      }}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn("flex min-w-0 items-end gap-7 overflow-x-auto [scrollbar-width:none]", className)}
    >
      {tabs.map((tab, i) => {
        const on = i === active;
        const Icon = tab.icon;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            id={`${idPrefix}-${tab.value}`}
            aria-controls={controls}
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            data-sub-tab={tab.value}
            onClick={() => onChange(tab.value)}
            className={cn(
              "relative -mb-px flex h-11 shrink-0 cursor-pointer items-center gap-2 border-b-2 px-0.5 text-[14.5px] whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              on ? "border-brand-violet font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {Icon && <Icon className={cn("size-4", on ? "text-brand-lavender" : "text-muted-foreground")} aria-hidden="true" />}
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export function CategoryButton({ active, count, onClick, children, ...rest }: { active: boolean; count: number; onClick: () => void; children: ReactNode; "data-category"?: string }) {
  return (
    <button
      type="button"
      data-category={rest["data-category"]}
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "relative flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13.5px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        active ? "bg-brand-violet/15 font-medium text-foreground" : "text-foreground/70 hover:bg-foreground/[0.05] hover:text-foreground",
      )}
    >
      {active && <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-gradient-to-b from-brand-violet to-brand-cyan" />}
      {children}
      <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] tabular-nums", active ? "bg-brand-violet/30 text-white" : "bg-foreground/[0.07] text-foreground/70")}>{count}</span>
    </button>
  );
}

export function AccordionItem({ expanded, onToggle, kicker, title, children }: { expanded: boolean; onToggle: () => void; kicker: ReactNode; title: ReactNode; children: ReactNode }) {
  return (
    <li data-accordion-item className={cn("overflow-hidden rounded-2xl ring-1 ring-inset transition-colors", expanded ? "bg-card/80 ring-brand-violet/35" : "bg-card/40 ring-border/70 hover:bg-card/60")}>
      <button type="button" onClick={onToggle} aria-expanded={expanded} className="flex w-full cursor-pointer items-center gap-4 px-5 py-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">{kicker}</span>
          <span className="mt-0.5 block text-[14.5px] font-medium text-foreground">{title}</span>
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none", expanded && "rotate-180")} aria-hidden="true" />
      </button>
      {expanded && <div className="border-t border-border/60 px-5 pt-3 pb-4">{children}</div>}
    </li>
  );
}

export function ArrowLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-brand-cyan outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
      {children} <ArrowRight className="size-3.5" aria-hidden="true" />
    </button>
  );
}

export function TextReveal({ id, title, meta, text, show, hide }: { id: string; title: string; meta?: string; text: string; show: string; hide: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-reveal={id} className="px-4 py-3">
      <div className="flex items-center justify-between gap-4">
        <p className="min-w-0 text-[13.5px] font-medium text-foreground">
          {title} {meta && <code className="ml-1.5 font-mono text-[11.5px] font-normal text-muted-foreground">{meta}</code>}
        </p>
        <button type="button" aria-expanded={open} aria-controls={`reveal-${id}`} onClick={() => setOpen((v) => !v)} className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md py-0.5 text-[12.5px] font-medium text-brand-lavender outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {open ? hide : show}
          <ChevronDown className={cn("size-3.5 transition-transform duration-200 motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
        </button>
      </div>
      <div id={`reveal-${id}`} hidden={!open}>
        {open && (
          <pre data-selectable tabIndex={0} aria-label={title} className="mt-3 max-h-[320px] overflow-auto rounded-lg bg-background/60 px-4 py-3 font-mono text-[11.5px] leading-[1.65] whitespace-pre-wrap text-foreground/85 ring-1 ring-inset ring-border/60 outline-none scrollbar-thin focus-visible:ring-2 focus-visible:ring-ring">
            {text.trim()}
          </pre>
        )}
      </div>
    </div>
  );
}
