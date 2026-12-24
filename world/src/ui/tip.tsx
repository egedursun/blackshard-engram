import { useCallback, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { cn } from "./utils";
import { useFloatingContainer } from "./floating-layer";

const GAP = 8;
const MAX = 300;
const EDGE = 12;

type Place = { top: number; left: number; above: boolean };

function keyboardFocus(el: HTMLElement): boolean {
  try {
    return el.matches(":focus-visible");
  } catch {
    return true;
  }
}

export function Tip({
  content,
  children,
  className,
  align = "end",
}: {
  content: ReactNode;
  children: ReactNode;
  className?: string;
  align?: "start" | "end" | "center";
}) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const container = useFloatingContainer();

  const show = useCallback(() => {
    if (!window.matchMedia("(hover: hover)").matches) return;
    const r = anchor.current?.getBoundingClientRect();
    if (!r) return;
    const above = r.bottom + GAP + 64 > window.innerHeight;
    const width = Math.min(MAX, window.innerWidth - EDGE * 2);
    const wanted =
      align === "start"
        ? r.left
        : align === "center"
          ? r.left + r.width / 2 - width / 2
          : r.right - width;
    const left = Math.max(
      EDGE,
      Math.min(wanted, window.innerWidth - EDGE - width),
    );
    setPlace({ top: above ? r.top - GAP : r.bottom + GAP, left, above });
  }, [align]);
  const hide = useCallback(() => setPlace(null), []);

  if (content === null || content === undefined || content === "")
    return <>{children}</>;

  return (
    <span
      ref={anchor}
      className={cn("relative inline-flex", className)}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={(e) => {
        if (keyboardFocus(e.target as HTMLElement)) show();
      }}
      onBlur={hide}
      onPointerDown={hide}
    >
      {children}
      {place &&
        createPortal(
          <span
            role="tooltip"
            style={{
              top: place.top,
              left: place.left,
              width: Math.min(MAX, window.innerWidth - EDGE * 2),
            }}
            className={cn(
              "pointer-events-none fixed z-[200] flex",
              align === "start"
                ? "justify-start"
                : align === "center"
                  ? "justify-center"
                  : "justify-end",
              place.above && "-translate-y-full",
            )}
          >
            <span className="w-max max-w-full rounded-lg bg-popover/95 px-2.5 py-1.5 text-left text-[12px] leading-snug whitespace-normal text-popover-foreground shadow-lg ring-1 ring-border backdrop-blur-sm">
              {content}
            </span>
          </span>,
          container,
        )}
    </span>
  );
}
