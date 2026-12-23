import type { ReactNode } from "react";
import { Check, Copy, X } from "lucide-react";

import { useUi } from "../i18n";
import { cn } from "../utils";
import { Tip } from "../tip";
import { useCopy } from "./use-copy";

export function IconButton({ label, onClick, children, active, disabled, tone, className }: { label: string; onClick: () => void; children: ReactNode; active?: boolean; disabled?: boolean; tone?: "danger"; className?: string }) {
  return (
    <Tip content={label}>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        disabled={disabled}
        className={cn(
          "grid size-7 cursor-pointer place-items-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
          active ? "bg-brand-violet/15 text-brand-lavender" : tone === "danger" ? "text-muted-foreground hover:bg-destructive/10 hover:text-destructive" : "text-muted-foreground hover:bg-accent hover:text-foreground",
          className,
        )}
      >
        {children}
      </button>
    </Tip>
  );
}

export function CopyButton({ text }: { text: string }) {
  const t = useUi();
  const [copied, copy, failed] = useCopy();
  return (
    <>
      <IconButton label={failed ? t.common.copyFailed : copied ? t.common.copied : t.common.copy} onClick={() => copy(text)}>
        {failed ? <X className="size-3.5 text-destructive" /> : copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      </IconButton>
      {failed && (
        <span role="alert" className="text-[11.5px] text-destructive">
          {t.common.copyFailed}
        </span>
      )}
    </>
  );
}
