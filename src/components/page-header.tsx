import type { ReactNode } from "react";

import { Text } from "@/components/ui/typography";
import { BRAIN_BOX } from "@/brain/brain-widget";

export function PageHeader({ title, description }: { title: string; description?: ReactNode }) {
  return (
    <header className="pb-14" style={{ paddingRight: BRAIN_BOX + 40 }}>
      <div className="min-w-0 space-y-3 pt-0.5" style={{ minHeight: BRAIN_BOX }}>
        <h1 className="text-[30px] leading-[1.1] font-semibold tracking-[-0.025em] text-foreground">{title}</h1>
        {description && <Text variant="small" className="max-w-2xl text-[14px]">{description}</Text>}
      </div>
    </header>
  );
}
