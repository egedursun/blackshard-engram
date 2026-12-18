import * as React from "react";

import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      data-slot="input"
      className={cn(
        "flex h-10 w-full min-w-0 rounded-lg bg-input px-3.5 py-2 text-sm max-md:h-11 max-md:rounded-xl max-md:text-[15px] text-foreground ring-1 ring-inset ring-border transition-[box-shadow,background-color] outline-none placeholder:text-muted-foreground/70 hover:ring-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:ring-destructive/60 aria-invalid:focus-visible:ring-destructive/70",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export { Input };
