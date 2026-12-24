import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-[color,background-color,box-shadow,opacity,filter,scale] duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-gradient-to-br from-primary-from to-primary-to text-primary-foreground shadow-[0_8px_24px_-10px_var(--brand-violet)] hover:from-primary-hover-from hover:to-primary-hover-to active:scale-[0.98] active:from-primary-hover-from active:to-primary-hover-to disabled:bg-none disabled:bg-accent disabled:text-muted-foreground disabled:shadow-none disabled:opacity-100",
        secondary:
          "bg-secondary text-secondary-foreground ring-1 ring-inset ring-border hover:bg-accent active:scale-[0.98]",
        outline:
          "bg-transparent text-foreground ring-1 ring-inset ring-border hover:bg-accent/60",
        tinted:
          "bg-brand-violet/[0.12] text-[color-mix(in_oklab,var(--brand-violet),white_40%)] ring-1 ring-inset ring-brand-violet/35 hover:bg-brand-violet/[0.2] active:scale-[0.98]",
        ghost: "text-muted-foreground hover:bg-accent/70 hover:text-accent-foreground",
        destructive:
          "bg-destructive/12 text-destructive ring-1 ring-inset ring-destructive/30 hover:bg-destructive/20",
        "destructive-solid":
          "bg-destructive-deep text-white shadow-none hover:bg-destructive-deep/90 active:scale-[0.98]",
        link: "h-auto px-0 text-brand-cyan underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2 max-md:h-11",
        sm: "h-8 rounded-md px-3 text-xs max-md:h-11 max-md:px-4 max-md:text-[13px]",
        lg: "h-11 px-6 text-base",
        icon: "size-9 max-md:size-11",
        "icon-sm": "size-8 rounded-md max-md:size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        data-slot="button"
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
