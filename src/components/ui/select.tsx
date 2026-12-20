import * as React from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

const LAYOUT = /^(?:[a-z0-9-]+:)*(?:w-|max-w-|min-w-|flex-|basis-|shrink|grow|self-|col-span|justify-self-|order-)/;

export function splitLayout(className: string | undefined): [string, string] {
  const outer: string[] = [];
  const inner: string[] = [];
  for (const token of (className ?? "").split(/\s+/).filter(Boolean)) (LAYOUT.test(token) ? outer : inner).push(token);
  return [outer.join(" "), inner.join(" ")];
}

export const Select = React.forwardRef<HTMLSelectElement, React.ComponentProps<"select">>(({ className, children, ...props }, ref) => {
  const [outer, inner] = splitLayout(className);
  return (
    <div className={cn("relative", outer)}>
      <select
        ref={ref}
        data-slot="select"
        className={cn(
          "h-9 w-full cursor-pointer appearance-none rounded-lg bg-input py-0 pr-9 pl-3 text-[13px] text-foreground ring-1 ring-inset ring-border max-md:h-11 max-md:rounded-xl max-md:pl-3.5 max-md:text-[15px] outline-none transition-[box-shadow] hover:ring-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:ring-destructive/60",
          inner,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
    </div>
  );
});
Select.displayName = "Select";
