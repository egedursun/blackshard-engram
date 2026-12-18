import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

const GAP = 8;
const EDGE = 12;
const MAX = 300;
const DELAY = 350;

type Shown = { text: string; top: number; left: number; above: boolean };

function holderOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest<HTMLElement>("[title], [data-tip-title]");
  if (!el || el.closest("[role=tooltip]")) return null;
  const title = el.getAttribute("title");
  if (title !== null) {
    el.dataset.tipTitle = title;
    el.removeAttribute("title");
  }
  return el.dataset.tipTitle ? el : null;
}

function place(el: HTMLElement): Shown | null {
  const text = el.dataset.tipTitle?.trim();
  if (!text) return null;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return null;
  const width = Math.min(MAX, window.innerWidth - EDGE * 2);
  const left = Math.max(EDGE, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - EDGE - width));
  const above = r.bottom + GAP + 48 > window.innerHeight;
  return { text, top: above ? r.top - GAP : r.bottom + GAP, left, above };
}

export function TitleTips() {
  const [shown, setShown] = useState<Shown | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    let current: HTMLElement | null = null;
    const clear = () => {
      if (timer) window.clearTimeout(timer);
      timer = undefined;
      current = null;
      setShown(null);
    };
    const open = (el: HTMLElement, delay: number) => {
      if (current === el) return;
      clear();
      current = el;
      timer = window.setTimeout(() => current === el && el.isConnected && setShown(place(el)), delay);
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
      const el = holderOf(e.target);
      if (el) open(el, DELAY);
      else if (current && !(e.target instanceof Node && current.contains(e.target))) clear();
    };
    const focus = (e: FocusEvent) => {
      const el = holderOf(e.target);
      if (el && el.matches(":focus-visible")) open(el, 0);
    };
    document.addEventListener("pointerover", over, true);
    document.addEventListener("focusin", focus, true);
    document.addEventListener("focusout", clear, true);
    document.addEventListener("pointerdown", clear, true);
    document.addEventListener("keydown", clear, true);
    window.addEventListener("scroll", clear, true);
    window.addEventListener("blur", clear);
    return () => {
      clear();
      document.removeEventListener("pointerover", over, true);
      document.removeEventListener("focusin", focus, true);
      document.removeEventListener("focusout", clear, true);
      document.removeEventListener("pointerdown", clear, true);
      document.removeEventListener("keydown", clear, true);
      window.removeEventListener("scroll", clear, true);
      window.removeEventListener("blur", clear);
    };
  }, []);

  if (!shown) return null;
  return createPortal(
    <span role="tooltip" style={{ top: shown.top, left: shown.left, width: Math.min(MAX, window.innerWidth - EDGE * 2) }} className={`pointer-events-none fixed z-[300] flex justify-center ${shown.above ? "-translate-y-full" : ""}`}>
      <span className="w-max max-w-full rounded-lg bg-popover/95 px-2.5 py-1.5 text-left text-[12px] leading-snug whitespace-normal text-popover-foreground shadow-lg ring-1 ring-border backdrop-blur-sm">{shown.text}</span>
    </span>,
    document.body,
  );
}
