import { Fragment } from "react";

import { cn } from "./utils";

export function Kbd({ children, className }: { children: string; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-grid h-[18px] min-w-[18px] place-items-center rounded-[5px] bg-foreground/[0.06] px-1 font-sans text-[10.5px] leading-none font-medium text-muted-foreground shadow-[inset_0_-1px_0_color-mix(in_oklab,var(--foreground)_10%,transparent)] ring-1 ring-inset ring-border",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

export function Keys({ keys, className }: { keys: string[]; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5 align-middle", className)}>
      {keys.map((k, i) => (
        <Fragment key={`${k}-${i}`}>
          <Kbd>{k}</Kbd>
        </Fragment>
      ))}
    </span>
  );
}

export function TipLabel({ label, keys }: { label: string; keys?: string[] }) {
  if (!keys?.length) return <>{label}</>;
  return (
    <span className="inline-flex items-center gap-2">
      <span>{label}</span>
      <Keys keys={keys} />
    </span>
  );
}
