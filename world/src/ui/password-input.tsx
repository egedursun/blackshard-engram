import * as React from "react";
import { Eye, EyeOff } from "lucide-react";

import { cn } from "./utils";
import { useUi } from "./i18n";

type Props = Omit<React.ComponentProps<"input">, "type"> & { invalid?: boolean };

export const PasswordInput = React.forwardRef<HTMLInputElement, Props>(({ className, invalid, disabled, onKeyDown, onKeyUp, onBlur, ...props }, ref) => {
  const t = useUi();
  const [visible, setVisible] = React.useState(false);
  const [caps, setCaps] = React.useState(false);
  const capsId = React.useId();
  const track = (e: React.KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.("CapsLock") ?? false);
  return (
    <div className="space-y-1">
      <div className="relative">
        <input
          ref={ref}
          type={visible ? "text" : "password"}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={invalid || undefined}
          aria-describedby={caps ? capsId : undefined}
          disabled={disabled}
          onKeyDown={(e) => {
            track(e);
            onKeyDown?.(e);
          }}
          onKeyUp={(e) => {
            track(e);
            onKeyUp?.(e);
          }}
          onBlur={(e) => {
            setCaps(false);
            onBlur?.(e);
          }}
          className={cn(
            "flex h-10 w-full min-w-0 rounded-lg bg-input py-2 pr-11 pl-3.5 text-sm text-foreground ring-1 ring-inset transition-[box-shadow,background-color] outline-none placeholder:text-muted-foreground/70 focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50",
            invalid ? "ring-destructive/60 focus-visible:ring-destructive/70" : "ring-border hover:ring-muted-foreground/40 focus-visible:ring-ring",
            className,
          )}
          {...props}
        />
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setVisible((v) => !v)}
          disabled={disabled}
          aria-pressed={visible}
          aria-label={visible ? t.password.hide : t.password.show}
          title={visible ? t.password.hide : t.password.show}
          className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {caps && (
        <p id={capsId} className="text-[11.5px] text-warning">
          {t.password.capsLock}
        </p>
      )}
    </div>
  );
});
PasswordInput.displayName = "PasswordInput";
