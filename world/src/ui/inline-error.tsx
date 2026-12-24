import { RotateCcw } from "lucide-react";

import { useUi } from "./i18n";
import { cn } from "./utils";

type DataProps = { [key: `data-${string}`]: string | boolean | undefined };

export function InlineError({ message, onRetry, className, ...data }: { message: string | null | undefined; onRetry?: () => void; className?: string } & DataProps) {
  const t = useUi();
  if (!message) return null;
  return (
    <p {...data} role="alert" className={cn("flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[12.5px] leading-5 text-destructive", className)}>
      <span className="min-w-0 [overflow-wrap:anywhere]">{message}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md font-medium text-foreground/85 underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RotateCcw className="size-3" aria-hidden="true" />
          {t.common.retry}
        </button>
      )}
    </p>
  );
}
