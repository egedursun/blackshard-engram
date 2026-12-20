import type { CSSProperties, ReactNode } from "react";

import { Text } from "@/components/ui/typography";
import { BRAIN_BOX } from "@/brain/brain-widget";

const ROOM = { "--brain-room": `${BRAIN_BOX + 40}px`, "--brain-box": `${BRAIN_BOX}px` } as CSSProperties;

export function PageHeader({ title, description, extra }: { title: string; description?: ReactNode; extra?: ReactNode }) {
  return (
    <header className="pb-5 md:pr-[var(--brain-room)] md:pb-14" style={ROOM}>
      <div className="min-w-0 space-y-2 pt-0.5 md:min-h-[var(--brain-box)] md:space-y-3">
        <h1 className="text-[25px] leading-[1.12] font-semibold tracking-[-0.025em] text-foreground md:text-[30px] md:leading-[1.1]">{title}</h1>
        {description && <Text variant="small" className="max-w-2xl text-[13.5px] md:text-[14px]">{description}</Text>}
        {extra && <div className="pt-1.5 md:pt-2">{extra}</div>}
      </div>
    </header>
  );
}
