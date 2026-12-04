import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const textVariants = cva("text-pretty", {
  variants: {
    variant: {
      display: "text-[32px] leading-[1.12] font-semibold tracking-[-0.02em] text-foreground",
      h1: "text-[24px] leading-[1.2] font-semibold tracking-[-0.015em] text-foreground",
      h2: "text-[17px] leading-[1.3] font-semibold tracking-[-0.01em] text-foreground",
      h3: "text-[15px] leading-[1.35] font-semibold text-foreground",
      question: "text-[22px] leading-[1.45] font-medium tracking-[-0.01em] text-foreground text-balance",
      lead: "text-[16px] leading-[1.65] text-foreground/90",
      body: "text-[15px] leading-[1.7] text-foreground/88",
      small: "text-[13.5px] leading-[1.55] text-muted-foreground",
      caption: "text-[12px] leading-[1.45] text-muted-foreground",
      label: "text-[12px] leading-none font-medium text-muted-foreground",
      overline: "text-[11px] leading-none font-semibold tracking-[0.12em] text-muted-foreground uppercase",
      mono: "font-mono text-[12.5px] leading-[1.4] tracking-wide tabular-nums text-foreground/90",
      numeric: "text-[22px] leading-none font-semibold tracking-[-0.02em] tabular-nums text-foreground",
    },
  },
  defaultVariants: { variant: "body" },
});

type TextTag = "p" | "span" | "div" | "h1" | "h2" | "h3" | "h4" | "label" | "time";

export interface TextProps
  extends React.HTMLAttributes<HTMLElement>,
    VariantProps<typeof textVariants> {
  as?: TextTag;
}

export function Text({ as = "p", variant, className, ...props }: TextProps) {
  const Comp = as as React.ElementType;
  return <Comp data-slot="text" className={cn(textVariants({ variant }), className)} {...props} />;
}

export { textVariants };
