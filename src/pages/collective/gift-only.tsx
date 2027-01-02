import { useState } from "react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { LoadNotice } from "@/components/ui/load-error";
import { BuyCreditsDialog, OWN_KEY } from "./buy-credits-dialog";

export const GIFT_ONLY = "gift_only";

const LINK = "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md font-medium text-foreground/85 underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring";

function Buy({ open, onClose, onPaid }: { open: boolean; onClose: () => void; onPaid?: () => void }) {
  return (
    <BuyCreditsDialog
      open={open}
      target={OWN_KEY}
      balance={null}
      joining={false}
      onClose={onClose}
      onPaid={() => {
        onClose();
        onPaid?.();
      }}
    />
  );
}

export function BuyCreditsLink({ className, onPaid }: { className?: string; onPaid?: () => void }) {
  const [buying, setBuying] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setBuying(true)} className={cn(LINK, className)}>
        {t.collective.buy.title}
      </button>
      <Buy open={buying} onClose={() => setBuying(false)} onPaid={onPaid} />
    </>
  );
}

export function GiftOnlyNotice({ message, inline, onDismiss, className }: { message: string; inline?: boolean; onDismiss?: () => void; className?: string }) {
  const [buying, setBuying] = useState(false);
  if (inline) {
    return (
      <p role="alert" data-gift-only className={cn("flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[12.5px] leading-5 text-destructive", className)}>
        <span className="min-w-0 [overflow-wrap:anywhere]">{message}</span>
        <BuyCreditsLink onPaid={onDismiss} />
      </p>
    );
  }
  return (
    <>
      <LoadNotice title={message} action={{ label: t.collective.buy.title, onClick: () => setBuying(true) }} onDismiss={onDismiss} className={className} />
      <Buy open={buying} onClose={() => setBuying(false)} onPaid={onDismiss} />
    </>
  );
}
