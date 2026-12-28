import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { useUi } from "./i18n";
import { Button } from "./button";
import { FloatingLayerContext } from "./floating-layer";

export function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

const FOCUSABLE = 'button:not([disabled]), [href], textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function LightboxShell({ label, onClose, onStep, leading, actions, children }: { label: string; onClose: () => void; onStep?: (delta: -1 | 1) => void; leading?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const t = useUi();
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const latest = useRef({ onClose, onStep });
  latest.current = { onClose, onStep };

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => previouslyFocused?.focus();
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented) return;
      const dialog = dialogRef.current;
      if (e.key === "Tab" && dialog) {
        const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const inside = dialog.contains(document.activeElement);
        if (!inside || (e.shiftKey && document.activeElement === first)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      const { onClose, onStep } = latest.current;
      if (isEditable(e.target)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (onStep && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        onStep(e.key === "ArrowLeft" ? -1 : 1);
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return createPortal(
    <div
      ref={(el) => {
        dialogRef.current = el;
        setLayer(el);
      }}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-lightbox
      className="fixed inset-0 z-[160] flex animate-overlay-in flex-col bg-background/85 pb-[var(--safe-bottom)] backdrop-blur-xl motion-reduce:animate-none max-md:bg-background max-md:backdrop-blur-none"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <FloatingLayerContext.Provider value={layer}>
        <div className="flex items-center justify-between gap-4 px-6 py-4 max-md:px-4 max-md:pt-[max(var(--safe-head),0.75rem)] max-md:pb-3">
          <div className="min-w-0">{leading}</div>
          <div className="flex items-center gap-2">
            {actions}
            <Button ref={closeRef} variant="ghost" size="icon" onClick={onClose} aria-label={t.common.close} className="max-md:size-11 max-md:rounded-full max-md:bg-card/85 max-md:text-foreground max-md:ring-1 max-md:ring-inset max-md:ring-white/15 max-md:shadow-lg max-md:[&_svg]:size-5">
              <X />
            </Button>
          </div>
        </div>
        {children}
      </FloatingLayerContext.Provider>
    </div>,
    document.body,
  );
}
