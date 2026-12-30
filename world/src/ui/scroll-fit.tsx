import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from "react";

import { cn } from "./utils";

// The gap kept between a floating surface's bottom edge and the bottom of the window.
export const ROOM_MARGIN = 16;
// The smallest height a capped list gets, so a surface opened near the bottom edge still shows a few rows.
export const ROOM_MIN = 96;

export type Fade = "none" | "top" | "bottom" | "both";

// How much height is left between `el`'s top edge and the bottom of its window, less `margin`.
export function roomBelow(el: HTMLElement, margin = ROOM_MARGIN, min = ROOM_MIN): number {
  const win = el.ownerDocument.defaultView ?? window;
  return Math.max(min, Math.floor(win.innerHeight - el.getBoundingClientRect().top - margin));
}

export function fadeOf(el: Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight">): Fade {
  const top = el.scrollTop > 1;
  const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
  return top && bottom ? "both" : top ? "top" : bottom ? "bottom" : "none";
}

// Keeps `room` equal to the height left below the element while `active`, re-measured on every render, on window
// resize, on any scroll that can move the element (the side panel, a dialog body, the page itself) and when an
// entrance animation or transition ends, since a surface that slides in is measured mid-slide on its first frame.
export function useRoomBelow(ref: { current: HTMLElement | null }, active: boolean, margin = ROOM_MARGIN): number | undefined {
  const [room, setRoom] = useState<number | undefined>(undefined);
  const measure = useCallback(() => {
    const el = ref.current;
    if (el) setRoom(roomBelow(el, margin));
  }, [ref, margin]);
  useLayoutEffect(() => {
    if (active) measure();
  });
  useEffect(() => {
    if (!active) return;
    const win = ref.current?.ownerDocument.defaultView ?? window;
    win.addEventListener("resize", measure);
    win.addEventListener("scroll", measure, true);
    win.addEventListener("animationend", measure, true);
    win.addEventListener("transitionend", measure, true);
    win.visualViewport?.addEventListener("resize", measure);
    return () => {
      win.removeEventListener("resize", measure);
      win.removeEventListener("scroll", measure, true);
      win.removeEventListener("animationend", measure, true);
      win.removeEventListener("transitionend", measure, true);
      win.visualViewport?.removeEventListener("resize", measure);
    };
  }, [active, measure, ref]);
  return active ? room : undefined;
}

type ScrollFitProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  children: ReactNode;
  // Cap the height to the room left below this element inside the window. Off, the caller's own max-height applies.
  fit?: boolean;
  // Extra space to keep free under the list, on top of the window margin: the padding of the surface around it.
  margin?: number;
  contentClassName?: string;
};

// The one scrolling list for World's floating surfaces: a thin themed scrollbar, edge fades that show only while there
// is more to scroll, room for sticky section headers (mark them `data-scroll-sticky`), keyboard scrolling once it
// overflows, and wheel events that stay inside it instead of reaching the world camera underneath.
export const ScrollFit = forwardRef<HTMLDivElement, ScrollFitProps>(function ScrollFit({ children, fit = true, margin = 0, className, contentClassName, style, ...rest }, forwarded) {
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useImperativeHandle(forwarded, () => box.current!, []);
  const room = useRoomBelow(box, fit, ROOM_MARGIN + margin);
  const [fade, setFade] = useState<Fade>("none");
  const [inset, setInset] = useState(0);
  const check = useCallback(() => {
    const el = box.current;
    if (!el) return;
    setFade(fadeOf(el));
    setInset(el.querySelector<HTMLElement>("[data-scroll-sticky]")?.offsetHeight ?? 0);
  }, []);
  useLayoutEffect(check);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const keep = (e: WheelEvent) => e.stopPropagation();
    el.addEventListener("wheel", keep, { passive: true });
    const Observer = el.ownerDocument.defaultView?.ResizeObserver;
    const seen = Observer ? new Observer(check) : null;
    seen?.observe(el);
    if (content.current) seen?.observe(content.current);
    const win = el.ownerDocument.defaultView ?? window;
    win.addEventListener("resize", check);
    return () => {
      el.removeEventListener("wheel", keep);
      seen?.disconnect();
      win.removeEventListener("resize", check);
    };
  }, [check]);
  const scrolls = fade !== "none";
  return (
    <div
      ref={box}
      data-scroll-fit=""
      data-fade={fade}
      tabIndex={scrolls ? 0 : undefined}
      onScroll={check}
      style={{ ...style, ...(room === undefined ? null : { maxHeight: room }), ...(inset ? ({ "--fade-inset": `${inset}px` } as CSSProperties) : null) }}
      className={cn("scroll-fade min-h-0 overflow-y-auto overscroll-contain scrollbar-thin outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", className)}
      {...rest}
    >
      <div ref={content} data-scroll-content="" className={contentClassName}>
        {children}
      </div>
    </div>
  );
});
