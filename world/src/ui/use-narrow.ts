import { useEffect, useState } from "react";

export const HEADER_NARROW_PX = 480;

export function useNarrow(limit: number = HEADER_NARROW_PX): [(el: HTMLElement | null) => void, boolean] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = (width: number) => setNarrow(width > 0 && width < limit);
    measure(el.getBoundingClientRect().width);
    const seen = new ResizeObserver((entries) => {
      for (const e of entries) measure(e.borderBoxSize?.[0]?.inlineSize ?? e.contentRect.width);
    });
    seen.observe(el, { box: "border-box" });
    return () => seen.disconnect();
  }, [el, limit]);
  return [setEl, narrow];
}
