import { useCallback, useEffect, useRef, useState } from "react";

const THRESHOLD = 96;

export function useStickToBottom(following: boolean) {
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const [contentEl, setContentEl] = useState<HTMLDivElement | null>(null);
  const scrollNode = useRef<HTMLDivElement | null>(null);
  scrollNode.current = scrollEl;
  const stick = useRef(true);
  const pinnedUntil = useRef(0);
  const follow = useRef(following);
  if (follow.current && !following) pinnedUntil.current = Math.max(pinnedUntil.current, performance.now() + 800);
  follow.current = following;
  const [atBottom, setAtBottom] = useState(true);

  useEffect(() => {
    const el = scrollEl;
    const content = contentEl;
    if (!el || !content) return;
    if (stick.current) el.scrollTop = el.scrollHeight;
    let last = el.scrollTop;
    const onScroll = () => {
      const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
      const movedUp = el.scrollTop < last - 1;
      last = el.scrollTop;
      const bottom = distance < THRESHOLD;
      if (movedUp && !bottom) stick.current = false;
      else if (bottom) stick.current = true;
      setAtBottom(bottom);
    };
    const observer = new ResizeObserver(() => {
      if (stick.current && (follow.current || performance.now() < pinnedUntil.current)) {
        el.scrollTop = el.scrollHeight;
        last = el.scrollTop;
      }
      setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < THRESHOLD);
    });
    observer.observe(content);
    observer.observe(el);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", onScroll);
    };
  }, [scrollEl, contentEl]);

  const pin = useCallback(() => {
    stick.current = true;
    pinnedUntil.current = performance.now() + 1500;
    setAtBottom(true);
    const el = scrollNode.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  const scrollToBottom = useCallback(() => {
    stick.current = true;
    pinnedUntil.current = performance.now() + 800;
    const el = scrollNode.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, []);

  return { scrollRef: setScrollEl, contentRef: setContentEl, atBottom, pin, scrollToBottom };
}
