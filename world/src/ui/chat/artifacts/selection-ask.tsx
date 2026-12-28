import { useEffect, useRef, useState, type RefObject } from "react";
import { ArrowUp, Sparkles, X } from "lucide-react";

import { t } from "../blackshard/i18n";
import { cn } from "../../utils";

interface Picked {
  text: string;
  top: number;
  left: number;
}

const WIDTH = 300;

function pick(root: HTMLElement): Picked | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const holder = range.commonAncestorContainer instanceof Element ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
  if (!holder || !root.contains(holder) || !holder.closest("[data-selectable]")) return null;
  const text = selection.toString().trim();
  if (!text) return null;
  const rect = range.getBoundingClientRect();
  const box = root.getBoundingClientRect();
  const left = Math.min(Math.max(rect.left - box.left, 8), Math.max(8, box.width - WIDTH - 8));
  return { text, top: rect.bottom - box.top + 8, left };
}

export function SelectionAsk({ rootRef, name, disabledReason, onAsk }: { rootRef: RefObject<HTMLDivElement | null>; name: string; disabledReason: string | null; onAsk: (text: string, selection: string) => Promise<boolean> }) {
  const L = t.chat.artifacts;
  const [picked, setPicked] = useState<Picked | null>(null);
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onUp = () => {
      if (asking) return;
      window.setTimeout(() => setPicked(pick(root)), 0);
    };
    const onSelect = () => {
      if (!asking && window.getSelection()?.isCollapsed) setPicked(null);
    };
    root.addEventListener("mouseup", onUp);
    root.addEventListener("keyup", onUp);
    document.addEventListener("selectionchange", onSelect);
    return () => {
      root.removeEventListener("mouseup", onUp);
      root.removeEventListener("keyup", onUp);
      document.removeEventListener("selectionchange", onSelect);
    };
  }, [rootRef, asking]);

  useEffect(() => {
    if (!asking) return;
    input.current?.focus();
    const dismiss = () => {
      setAsking(false);
      setPicked(null);
      setText("");
    };
    document.addEventListener("mousedown", dismiss);
    return () => document.removeEventListener("mousedown", dismiss);
  }, [asking]);

  if (!picked) return null;

  const close = () => {
    setAsking(false);
    setPicked(null);
    setText("");
  };

  const submit = async () => {
    const body = text.trim();
    if (!body || sending || disabledReason) return;
    setSending(true);
    const ok = await onAsk(body, picked.text);
    setSending(false);
    if (ok) {
      window.getSelection()?.removeAllRanges();
      close();
    }
  };

  return (
    <div className="absolute z-20" style={{ top: picked.top, left: picked.left, width: asking ? WIDTH : undefined }} onMouseDown={(e) => e.stopPropagation()} onMouseUp={(e) => e.stopPropagation()}>
      {asking ? (
        <form
          className="flex items-center gap-1.5 rounded-xl bg-popover p-1.5 shadow-xl ring-1 ring-inset ring-border"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <input
            ref={input}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && close()}
            placeholder={L.askPlaceholder}
            aria-label={L.askLabel}
            className="h-8 min-w-0 flex-1 bg-transparent px-2 text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
          />
          <button type="button" onClick={close} aria-label={L.cancel} title={L.cancel} className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <X className="size-3.5" />
          </button>
          <button
            type="submit"
            disabled={!text.trim() || sending || Boolean(disabledReason)}
            aria-label={L.ask}
            title={disabledReason ?? L.ask}
            className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg bg-primary-from text-primary-foreground outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowUp className="size-3.5" />
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setAsking(true)}
          disabled={Boolean(disabledReason)}
          title={disabledReason ?? undefined}
          className={cn(
            "flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-popover px-3 text-[12.5px] font-medium whitespace-nowrap text-foreground shadow-xl ring-1 ring-inset ring-border outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          )}
        >
          <Sparkles className="size-3.5 text-brand-lavender" /> {L.editWith(name)}
        </button>
      )}
    </div>
  );
}
