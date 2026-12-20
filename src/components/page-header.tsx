import { useState, type CSSProperties, type ReactNode } from "react";
import { Info } from "lucide-react";

import { t } from "@/i18n";
import { Text } from "@/components/ui/typography";
import { Tip } from "@/components/ui/tip";
import { cn } from "@/lib/utils";
import { BRAIN_BOX } from "@/brain/brain-widget";

const ROOM = { "--brain-room": `${BRAIN_BOX + 40}px`, "--brain-box": `${BRAIN_BOX}px` } as CSSProperties;

export function PageHeader({ title, description, extra }: { title: string; description?: ReactNode; extra?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <header className="pb-3 md:pr-[var(--brain-room)] short:pr-20" style={ROOM}>
      <div className="flex min-w-0 flex-col gap-2 pt-0.5 max-md:flex-row max-md:flex-wrap max-md:items-center max-md:gap-x-1.5 md:min-h-[117px] md:gap-3 short:min-h-14 short:flex-row short:flex-wrap short:items-center short:gap-x-5 short:gap-y-2">
        <h1 className="text-[25px] leading-[1.12] font-semibold tracking-[-0.025em] text-foreground md:text-[30px] md:leading-[1.1] max-md:order-1 short:order-1 short:truncate short:text-[24px]">{title}</h1>
        {extra && <div data-kesit-slot className="max-md:order-4 max-md:basis-full short:order-3">{extra}</div>}
        {description && <Text variant="small" className={cn("max-w-[880px] text-[13.5px] max-md:order-3 max-md:basis-full md:min-h-[22px] md:text-[14px] short:sr-only", !open && "max-md:sr-only")}>{description}</Text>}
        {description && (
          <Tip content={description} align="start" className="hidden max-md:order-2 max-md:inline-flex short:order-2 short:-ml-3 short:inline-flex">
            <button type="button" aria-label={t.ui.pageInfo(title)} aria-expanded={open} onClick={() => setOpen((v) => !v)} className="hit-44 grid size-7 shrink-0 cursor-help place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <Info className="size-4" aria-hidden="true" />
            </button>
          </Tip>
        )}
      </div>
    </header>
  );
}
