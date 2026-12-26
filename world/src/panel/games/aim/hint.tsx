import { useState } from "react";
import { Hand, Mouse, MousePointerClick } from "lucide-react";

import { Button } from "../../../ui/button";
import { Kbd } from "../../../ui/kbd";
import { cn } from "../../../ui/utils";
import type { AimWords } from "./words";

const KEY = "engram-world-aim-hint:";

function seen(kind: string): boolean {
  try {
    return window.localStorage.getItem(KEY + kind) === "1";
  } catch {
    return false;
  }
}

function remember(kind: string): void {
  try {
    window.localStorage.setItem(KEY + kind, "1");
  } catch {
    return;
  }
}

export function useFirstHint(kind: string): { open: boolean; done: () => void } {
  const [open, setOpen] = useState(() => !seen(kind));
  return {
    open,
    done: () => {
      remember(kind);
      setOpen(false);
    },
  };
}

export function FirstHint({ rows, w, onDone }: { rows: { title: string; how: string; key: string; icon: "move" | "hold" | "release" }[]; w: AimWords; onDone: () => void }) {
  const icon = { move: Mouse, hold: Hand, release: MousePointerClick };
  return (
    <div data-first-hint className="pointer-events-none absolute inset-x-3 top-14 z-10 bg-popover/90 px-3 py-2.5 ring-1 ring-brand-violet/40 shadow-lg">
      <p className="text-xs font-semibold text-brand-lavender">{w.hintTitle}</p>
      <ol className="mt-1.5 space-y-1">
        {rows.map((r) => {
          const Icon = icon[r.icon];
          return (
            <li key={r.title} className="flex items-center gap-2.5 text-sm text-foreground">
              <Icon className="size-4 shrink-0 text-brand-cyan" aria-hidden="true" />
              <span className="font-semibold">{r.title}</span>
              <span className="text-muted-foreground">{r.how}</span>
              <Kbd className="ml-auto">{r.key}</Kbd>
            </li>
          );
        })}
      </ol>
      <div className="mt-2.5 flex items-center gap-2">
        <p className="min-w-0 flex-1 text-[11px] leading-snug text-muted-foreground">{w.hintKeys}</p>
        <Button size="sm" className="pointer-events-auto" onClick={onDone} data-action="hint-done">
          {w.gotIt}
        </Button>
      </div>
    </div>
  );
}

export function Meter({ label, sweet, fill, zone, className }: { label: string; sweet: [number, number]; fill: (el: HTMLElement | null) => void; zone: (el: HTMLElement | null) => void; className?: string }) {
  return (
    <div data-meter className={cn("pointer-events-none absolute bottom-14 flex items-center gap-2", className ?? "inset-x-6")}>
      <span className="bg-black/55 px-1.5 py-0.5 text-[11px] font-semibold text-white">{label}</span>
      <span ref={zone} data-zone="low" className="group relative h-3 flex-1 overflow-hidden bg-black/55 ring-1 ring-white/30">
        <span className="absolute inset-y-0 bg-success/45" style={{ left: `${Math.min(sweet[0], 0.96) * 100}%`, width: `${Math.max(sweet[1] - sweet[0], 0.04) * 100}%` }} />
        <span ref={fill} className="absolute inset-y-0 left-0 w-0 bg-white/85 transition-colors duration-100 group-data-[zone=high]:bg-warning group-data-[zone=sweet]:bg-success" />
      </span>
    </div>
  );
}
