import type { ReactNode } from "react";
import { cn } from "../../../ui/utils";

export type HudSlots = {
  topLeft?: ReactNode;
  topRight?: ReactNode;
  sub?: ReactNode;
  center?: ReactNode;
  side?: ReactNode;
  bottomLeft?: ReactNode;
  bottomRight?: ReactNode;
};

export function HudFrame({ topLeft, topRight, sub, center, side, bottomLeft, bottomRight, className }: HudSlots & { className?: string }) {
  return (
    <div
      data-hud
      className={cn("pointer-events-none absolute inset-0 z-10 grid grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-x-2 gap-y-1.5 p-2.5 @container", className)}
    >
      <div data-hud-row="top" className="col-span-2 row-start-1 flex min-w-0 flex-wrap items-start justify-between gap-1.5">
        <div data-hud-slot="top-left" className="flex max-w-full min-w-0 flex-[1_1_auto] flex-wrap items-start gap-1.5">
          {topLeft}
        </div>
        <div data-hud-slot="top-right" className="ml-auto flex max-w-full min-w-0 flex-wrap items-start justify-end gap-1">
          {topRight}
        </div>
      </div>
      <div data-hud-slot="sub" className="col-span-2 row-start-2 flex min-w-0 flex-wrap items-start justify-between gap-1.5 empty:hidden">
        {sub}
      </div>
      <div data-hud-slot="center" className="col-start-1 row-start-3 flex min-h-0 min-w-0 flex-col items-center justify-center gap-1.5 overflow-hidden">
        {center}
      </div>
      <div data-hud-slot="side" className="col-start-2 row-start-3 flex min-h-0 items-center overflow-hidden">
        {side}
      </div>
      <div data-hud-row="bottom" className="col-span-2 row-start-4 flex min-w-0 flex-wrap items-end justify-between gap-1.5">
        <div data-hud-slot="bottom-left" className="flex max-w-full min-w-0 flex-[1_1_auto] flex-wrap items-end gap-1.5">
          {bottomLeft}
        </div>
        <div data-hud-slot="bottom-right" className="ml-auto flex max-w-full min-w-0 flex-wrap items-end justify-end gap-1.5">
          {bottomRight}
        </div>
      </div>
    </div>
  );
}
