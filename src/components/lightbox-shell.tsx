import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { FloatingLayerContext } from "@/components/ui/floating-layer";

export function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

export function isInFloatingPanel(target: EventTarget | null): boolean {
  return Boolean((target as HTMLElement | null)?.closest?.("[data-floating-panel]"));
}

const FOCUSABLE = 'button:not([disabled]), [href], textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function LightboxShell({
  label,
  onClose,
  onStep,
  holdKeys = false,
  leading,
  actions,
  children,
}: {
  label: string;
  onClose: () => void;
  onStep?: (delta: -1 | 1) => void;
  holdKeys?: boolean;
  leading?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const latest = useRef({ onClose, onStep, holdKeys });
  latest.current = { onClose, onStep, holdKeys };

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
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
      const { onClose, onStep, holdKeys } = latest.current;
      if (holdKeys || isEditable(e.target) || isInFloatingPanel(e.target)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (onStep && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        onStep(e.key === "ArrowLeft" ? -1 : 1);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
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
      className="fixed inset-0 z-50 flex flex-col bg-background/85 backdrop-blur-xl"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <FloatingLayerContext.Provider value={layer}>
        <div className="flex items-center justify-between gap-4 px-6 py-4">
          <div className="min-w-0">{leading}</div>
          <div className="flex items-center gap-2">
            {actions}
            <Button ref={closeRef} variant="ghost" size="icon" onClick={onClose} aria-label={t.common.close}>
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
