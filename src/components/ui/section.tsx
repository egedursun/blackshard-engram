import * as React from "react";

import { cn } from "@/lib/utils";
import { Text } from "@/components/ui/typography";

export interface SectionProps extends Omit<React.HTMLAttributes<HTMLElement>, "title"> {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  footer?: React.ReactNode;

  flush?: boolean;
}

export function Section({ title, description, actions, footer, flush, className, children, ...props }: SectionProps) {
  return (
    <section
      data-slot="section"
      className={cn(
        "min-w-0 overflow-hidden border-t border-border bg-transparent",
        className,
      )}
      {...props}
    >
      <header className="flex items-start justify-between gap-6 px-0 pt-5 pb-4 max-md:flex-col max-md:gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-h-8 items-center">
            <Text as="h2" variant="h2" className="min-w-0">
              {title}
            </Text>
          </div>
          {description && <Text variant="small">{description}</Text>}
        </div>
        {actions && <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <div className={cn(!flush && "pb-6")}>{children}</div>
      {footer && <footer className="border-t border-border/60 px-0 py-4">{footer}</footer>}
    </section>
  );
}
