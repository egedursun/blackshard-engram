import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-colors",
  {
    variants: {
      variant: {
        default: "bg-accent text-accent-foreground ring-1 ring-inset ring-border",
        violet: "bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/30",
        cyan: "bg-brand-cyan/10 text-brand-cyan ring-1 ring-inset ring-brand-cyan/30",
        success: "bg-success/10 text-success ring-1 ring-inset ring-success/30",
        warning: "bg-warning/10 text-warning ring-1 ring-inset ring-warning/30",
        destructive: "bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/30",
        outline: "text-muted-foreground ring-1 ring-inset ring-border",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge };
