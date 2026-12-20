import type { CSSProperties, ReactNode } from "react";

import { Text } from "@/components/ui/typography";
import { cn } from "@/lib/utils";
import { BRAIN_BOX } from "@/brain/brain-widget";

const ROOM = { "--brain-room": `${BRAIN_BOX + 40}px`, "--brain-box": `${BRAIN_BOX}px` } as CSSProperties;

export function PageHeader({ title, description, extra }: { title: string; description?: ReactNode; extra?: ReactNode }) {
  return (
    <header className={cn("md:pr-[var(--brain-room)]", extra ? "pb-3" : "pb-5 md:pb-14")} style={ROOM}>
      <div className="min-w-0 space-y-2 pt-0.5 md:min-h-[var(--brain-box)] md:space-y-3">
        <h1 className="text-[25px] leading-[1.12] font-semibold tracking-[-0.025em] text-foreground md:text-[30px] md:leading-[1.1]">{title}</h1>
        {extra && <div data-kesit-slot>{extra}</div>}
        {description && <Text variant="small" className={cn("text-[13.5px] md:text-[14px]", extra ? "max-w-[880px] md:min-h-[22px]" : "max-w-2xl")}>{description}</Text>}
      </div>
    </header>
  );
}
