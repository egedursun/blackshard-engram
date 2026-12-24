import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MessageSquareQuote } from "lucide-react";

export function quoteOf(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").trim().split("\n");
  return lines.map((l) => (l.trim() ? `> ${l}` : ">")).join("\n");
}

type Spot = { text: string; x: number; y: number };

export type Ask = (text: string, from?: string) => void;

const AskContext = createContext<Ask | null>(null);

export const AskProvider = AskContext.Provider;

export function useAsk(): Ask | null {
  return useContext(AskContext);
}

export function SelectionAsk({ root, label, onAsk }: { root: HTMLElement | null; label: string; onAsk: (text: string) => void }) {
  const [spot, setSpot] = useState<Spot | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!root) return;
    const doc = root.ownerDocument;
    const check = () => {
      const sel = doc.getSelection();
      const text = sel?.toString().trim() ?? "";
      if (!sel || sel.rangeCount === 0 || !text || text.length < 2) return setSpot(null);
      const range = sel.getRangeAt(0);
      const host = (range.commonAncestorContainer instanceof Element ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement)?.closest("[data-selectable]");
      if (!host || !root.contains(host)) return setSpot(null);
      const box = typeof range.getBoundingClientRect === "function" ? range.getBoundingClientRect() : host.getBoundingClientRect();
      setSpot({ text: text.slice(0, 4000), x: box.left + box.width / 2, y: box.top });
    };
    const up = () => setTimeout(check, 0);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSpot(null);
      else if (e.shiftKey) up();
    };
    const change = () => {
      if (!doc.getSelection()?.toString().trim()) setSpot(null);
    };
    root.addEventListener("mouseup", up);
    root.addEventListener("keyup", key);
    doc.addEventListener("selectionchange", change);
    return () => {
      root.removeEventListener("mouseup", up);
      root.removeEventListener("keyup", key);
      doc.removeEventListener("selectionchange", change);
    };
  }, [root]);
  if (!spot || !root) return null;
  const host = root.closest<HTMLElement>('[role="dialog"]') ?? root.ownerDocument.body;
  const frame = host === root.ownerDocument.body ? { left: 0, top: 0 } : host.getBoundingClientRect();
  return createPortal(
    <button
      ref={ref}
      type="button"
      data-selection-ask
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        onAsk(spot.text);
        setSpot(null);
        root?.ownerDocument.getSelection()?.removeAllRanges();
      }}
      style={{ left: Math.max(8, spot.x - frame.left), top: Math.max(8, spot.y - frame.top - 8) }}
      className="fixed z-[180] flex min-h-9 -translate-x-1/2 -translate-y-full animate-result-in cursor-pointer items-center gap-1.5 rounded-full bg-popover/95 px-3 py-1.5 text-[12.5px] font-medium text-foreground shadow-[0_12px_28px_-12px_rgb(0_0_0/0.9)] ring-1 ring-inset ring-border backdrop-blur-xl outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring motion-reduce:animate-none"
    >
      <MessageSquareQuote className="size-3.5 text-brand-lavender" aria-hidden="true" /> {label}
    </button>,
    host,
  );
}
