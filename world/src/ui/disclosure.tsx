import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "./utils";

export function Disclosure({ label, openLabel, children, className, defaultOpen = false, tone = "brand" }: { label: ReactNode; openLabel?: ReactNode; children: ReactNode; className?: string; defaultOpen?: boolean; tone?: "brand" | "muted" }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div data-disclosure={open ? "open" : "closed"} className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex cursor-pointer items-center gap-1 rounded-md py-0.5 text-[12px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
          tone === "brand" ? "text-brand-lavender hover:text-foreground" : "text-muted-foreground hover:text-foreground",
        )}
      >
        {open ? (openLabel ?? label) : label}
        <ChevronDown className={cn("size-3.5 transition-transform duration-200 motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
      </button>
      <div id={id} hidden={!open} className="pt-1.5">
        {open && children}
      </div>
    </div>
  );
}
