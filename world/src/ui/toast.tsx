import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

import { useUi } from "./i18n";
import { cn } from "./utils";

export type ToastTone = "default" | "success" | "error" | "info";

export type ToastItem = {
  id: number;
  tone: ToastTone;
  title: string;
  body?: string;
  action?: { label: string; run: () => void };
  ttl: number;
};

const ICON = { default: Info, info: Info, success: CheckCircle2, error: AlertTriangle };
const TONE = {
  default: "text-muted-foreground",
  info: "text-brand-cyan",
  success: "text-success",
  error: "text-destructive",
};

function Toast({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  const t = useUi();
  const [paused, setPaused] = useState(false);
  const left = useRef(item.ttl);
  const started = useRef(0);
  useEffect(() => {
    if (paused || item.ttl <= 0) return;
    started.current = Date.now();
    const id = window.setTimeout(() => onDismiss(item.id), left.current);
    return () => {
      window.clearTimeout(id);
      left.current = Math.max(400, left.current - (Date.now() - started.current));
    };
  }, [paused, item.id, item.ttl, onDismiss]);
  const Icon = ICON[item.tone];
  return (
    <li
      data-toast={item.tone}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-2xl bg-popover/95 py-3 pr-2.5 pl-3.5 shadow-[0_18px_44px_-18px_rgb(0_0_0/0.95)] ring-1 ring-inset ring-border/80 backdrop-blur-xl animate-result-in motion-reduce:animate-none"
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", TONE[item.tone])} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] leading-5 font-medium text-foreground">{item.title}</p>
        {item.body && <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground [overflow-wrap:anywhere]">{item.body}</p>}
      </div>
      {item.action && (
        <button
          type="button"
          data-toast-action
          onClick={() => {
            item.action!.run();
            onDismiss(item.id);
          }}
          className="-my-0.5 h-7 shrink-0 cursor-pointer rounded-lg bg-brand-violet/[0.14] px-2.5 text-[12.5px] font-semibold text-brand-lavender ring-1 ring-inset ring-brand-violet/35 outline-none transition-colors hover:bg-brand-violet/[0.24] focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98]"
        >
          {item.action.label}
        </button>
      )}
      <button
        type="button"
        onClick={() => onDismiss(item.id)}
        aria-label={t.common.close}
        title={t.common.close}
        className="-my-0.5 grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
      {item.ttl > 0 && item.action && (
        <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-gradient-to-r from-brand-violet to-brand-cyan opacity-70 motion-reduce:hidden" style={{ animation: `toast-life ${item.ttl}ms linear forwards`, animationPlayState: paused ? "paused" : "running" }} />
      )}
    </li>
  );
}

export function Toaster({ items, onDismiss, label, className }: { items: ToastItem[]; onDismiss: (id: number) => void; label: string; className?: string }) {
  return (
    <section aria-label={label} className={cn("pointer-events-none", className)}>
      <ol role="status" aria-live="polite" className="flex flex-col gap-2">
        {items.map((item) => (
          <Toast key={item.id} item={item} onDismiss={onDismiss} />
        ))}
      </ol>
    </section>
  );
}
