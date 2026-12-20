import type { ReactNode } from "react";
import { Check, Copy, X } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { useCopy } from "@/components/chat/use-copy";
import { Tip } from "@/components/ui/tip";

export function IconButton({ label, onClick, children, active, disabled, tone }: { label: string; onClick: () => void; children: ReactNode; active?: boolean; disabled?: boolean; tone?: "danger" }) {
  return (
    <Tip content={label}>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        disabled={disabled}
        className={cn(
          "hit-44 grid size-7 cursor-pointer place-items-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
          active ? "bg-brand-violet/15 text-brand-lavender" : tone === "danger" ? "text-muted-foreground hover:bg-destructive/10 hover:text-destructive" : "text-muted-foreground hover:bg-accent hover:text-foreground",
        )}
      >
        {children}
      </button>
    </Tip>
  );
}

export function CopyButton({ text }: { text: string }) {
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
