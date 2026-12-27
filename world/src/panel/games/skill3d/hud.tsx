import { type ReactNode } from "react";
import { cn } from "../../../ui/utils";

export type Tone = "mine" | "theirs" | "warn" | "plain";

const ring: Record<Tone, string> = {
  mine: "ring-dart-flight/60",
  theirs: "ring-dart-flight-them/60",
  warn: "ring-warning/60",
  plain: "ring-white/15",
};

const ink: Record<Tone, string> = {
  mine: "text-dart-flight",
  theirs: "text-dart-flight-them",
  warn: "text-warning",
  plain: "text-foreground",
};

export function Chip({ children, tone, data, pulse }: { children: ReactNode; tone?: Tone; data?: string; pulse?: boolean }) {
  return (
    <span data-chip={data} className={cn("inline-flex items-center gap-1.5 rounded-lg bg-black/60 px-2 py-1 text-[11px] font-medium text-foreground ring-1 ring-white/10", tone === "warn" && "text-warning ring-warning/40")}>
      {tone && tone !== "warn" && tone !== "plain" && <span className={cn("size-2 rounded-full", tone === "mine" ? "bg-dart-flight" : "bg-dart-flight-them", pulse && "animate-think")} />}
      {children}
    </span>
  );
}

export function Callout({ text, sub, tone, big, at = "top-12" }: { text: string; sub?: string; tone: Tone; big?: boolean; at?: string }) {
  return (
    <div data-callout className={cn("pointer-events-none absolute inset-x-0 flex justify-center px-4", at)}>
      <div className={cn("animate-land-in rounded-2xl bg-black/70 px-5 py-2.5 text-center ring-2 motion-reduce:animate-none", ring[tone])}>
        <div className={cn("font-bold tracking-wide", big ? "text-2xl uppercase" : "text-base", ink[tone])}>{text}</div>
        {sub && <div className="mt-0.5 text-[11px] text-foreground/85">{sub}</div>}
      </div>
    </div>
  );
}
