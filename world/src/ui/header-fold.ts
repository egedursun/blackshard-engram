import { useLayoutEffect, useState } from "react";

import { HEADER_NARROW_PX } from "./use-narrow";

export const FOLD_BUTTON_PX = 32;
export const FOLD_GAP_PX = 6;
export const FOLD_LANG_PX = 66;
export const FOLD_FRAME_PX = 32 + 40 + 12 + 12;

export type FoldLevel = 0 | 1 | 2;

export function buttonsWidth(level: FoldLevel, open: boolean, settings: boolean, extra = 0): number {
  const kept = (open ? 1 + extra : 0) + (settings ? 1 : 0);
  const icons = level === 0 ? kept + (open ? 1 : 0) + 1 : level === 1 ? kept + 1 : 1;
  const parts = icons + (level === 0 ? 1 : 0);
  return icons * FOLD_BUTTON_PX + (level === 0 ? FOLD_LANG_PX : 0) + Math.max(0, parts - 1) * FOLD_GAP_PX;
}

export function foldFor(width: number, text: number, open: boolean, settings: boolean, extra = 0): FoldLevel {
  if (width <= 0) return 0;
  for (const level of (width < HEADER_NARROW_PX ? [1, 2] : [0, 1, 2]) as FoldLevel[]) {
    if (width - FOLD_FRAME_PX - buttonsWidth(level, open, settings, extra) >= text) return level;
  }
  return 2;
}

export function naturalWidth(el: HTMLElement | null): number {
  if (!el) return 0;
  const view = el.ownerDocument.defaultView;
  const style = view?.getComputedStyle(el);
  if (!style || !style.display.includes("flex")) {
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    const content = range.getBoundingClientRect().width;
    return content > 0 ? Math.ceil(content) : el.scrollWidth;
  }
  const kids = Array.from(el.children).filter((k): k is HTMLElement => view!.getComputedStyle(k).position !== "absolute");
  const gap = Number.parseFloat(style.columnGap) || 0;
  return kids.reduce((sum, k) => sum + Math.max(k.scrollWidth, k.getBoundingClientRect().width), 0) + gap * Math.max(0, kids.length - 1);
}

export function useHeaderFold(header: HTMLElement | null, texts: (HTMLElement | null)[], open: boolean, settings: boolean, key: string, extra = 0): FoldLevel {
  const [level, setLevel] = useState<FoldLevel>(0);
  useLayoutEffect(() => {
    if (!header) return;
    const measure = (width: number) => {
      const text = Math.max(0, ...texts.map(naturalWidth));
      setLevel(foldFor(width, text, open, settings, extra));
    };
    measure(header.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver((entries) => {
      for (const e of entries) measure(e.borderBoxSize?.[0]?.inlineSize ?? e.contentRect.width);
    });
    seen.observe(header, { box: "border-box" });
    return () => seen.disconnect();
  }, [header, open, settings, key, extra, ...texts]);
  return level;
}
