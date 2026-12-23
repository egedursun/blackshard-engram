import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { AlertTriangle, CheckCircle2, Info, XCircle, X } from "lucide-react";

import { cn } from "./utils";
import { useUi } from "./i18n";

const alertVariants = cva(
  "relative flex w-full items-start gap-3 rounded-xl border px-4 py-3.5 text-left",
  {
    variants: {
      tone: {
        info: "border-brand-cyan/25 bg-[var(--info-soft)] text-foreground [&_[data-slot=alert-icon]]:text-brand-cyan",
        success: "border-success/25 bg-[var(--success-soft)] text-foreground [&_[data-slot=alert-icon]]:text-success",
        warning: "border-warning/25 bg-[var(--warning-soft)] text-foreground [&_[data-slot=alert-icon]]:text-warning",
        destructive:
          "border-destructive/30 bg-[var(--destructive-soft)] text-foreground [&_[data-slot=alert-icon]]:text-destructive",
      },
    },
    defaultVariants: { tone: "info" },
  },
);

const icons = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  destructive: XCircle,
} as const;

export interface AlertProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "title">,
    VariantProps<typeof alertVariants> {
  title?: React.ReactNode;
  onDismiss?: () => void;
  icon?: boolean;
}

export function Alert({ tone = "info", title, children, onDismiss, icon = true, className, ...props }: AlertProps) {
  const t = useUi();
  const Icon = icons[tone ?? "info"];
  return (
    <div
      role={tone === "destructive" ? "alert" : "status"}
      data-slot="alert"
      className={cn(alertVariants({ tone }), className)}
      {...props}
    >
      {icon && <Icon data-slot="alert-icon" className="mt-[2px] size-[18px] shrink-0" aria-hidden="true" />}
      <div className="min-w-0 flex-1 space-y-1">
        {title && <p className="text-[14px] leading-snug font-semibold">{title}</p>}
        {children && <div className="text-[13.5px] leading-[1.6] text-foreground/85">{children}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t.common.close}
          className="-my-0.5 -mr-1 grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}
