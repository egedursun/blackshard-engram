import * as React from "react";
import { Eye, EyeOff } from "lucide-react";

import { cn } from "@/lib/utils";
import { t } from "@/i18n";

type Props = Omit<React.ComponentProps<"input">, "type"> & { invalid?: boolean };

export const PasswordInput = React.forwardRef<HTMLInputElement, Props>(({ className, invalid, disabled, onKeyDown, onKeyUp, onBlur, ...props }, ref) => {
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
          aria-label={visible ? t.ui.password.hide : t.ui.password.show}
          title={visible ? t.ui.password.hide : t.ui.password.show}
          className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {caps && (
        <p id={capsId} className="text-[11.5px] text-warning">
          {t.ui.password.capsLock}
        </p>
      )}
    </div>
  );
});
PasswordInput.displayName = "PasswordInput";

export const MIN_PASSWORD_CHARS = 8;

function passwordScore(value: string): 0 | 1 | 2 | 3 {
  const length = Array.from(value).length;
  if (length < MIN_PASSWORD_CHARS) return 0;
  let variety = 0;
  if (/\p{Ll}/u.test(value)) variety += 1;
  if (/\p{Lu}/u.test(value)) variety += 1;
  if (/\d/.test(value)) variety += 1;
  if (/[^\p{L}\d]/u.test(value)) variety += 1;
  const points = variety + (length >= 12 ? 1 : 0) + (length >= 16 ? 1 : 0);
  return points >= 5 ? 3 : points >= 3 ? 2 : 1;
}

const scoreLabel = (score: 0 | 1 | 2 | 3) => [t.ui.password.minChars(MIN_PASSWORD_CHARS), t.ui.password.weak, t.ui.password.good, t.ui.password.strong][score];
const SCORE_TONE = ["bg-muted-foreground/40", "bg-destructive", "bg-warning", "bg-success"] as const;

function PasswordStrength({ value }: { value: string }) {
  const score = passwordScore(value);
  return (
    <div className="space-y-1.5" aria-live="polite">
      <div className="grid grid-cols-3 gap-1">
        {[1, 2, 3].map((step) => (
          <span key={step} className={cn("h-1 rounded-full transition-colors duration-300", value && score >= step ? SCORE_TONE[score] : "bg-foreground/10")} />
        ))}
      </div>
      <p className={cn("text-[11.5px] tabular-nums", score === 0 ? "text-muted-foreground" : score === 1 ? "text-destructive" : score === 2 ? "text-warning" : "text-success")}>
        {value ? scoreLabel(score) : t.ui.password.minChars(MIN_PASSWORD_CHARS)}
      </p>
    </div>
  );
}

export function NewPasswordFields({
  value,
  confirm,
  onChange,
  onConfirmChange,
  idPrefix,
  label = t.ui.password.label,
  autoFocus,
  disabled,
}: {
  value: string;
  confirm: string;
  onChange: (v: string) => void;
  onConfirmChange: (v: string) => void;
  idPrefix: string;
  label?: string;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const mismatch = confirm.length > 0 && confirm !== value;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-new`} className="block text-[12.5px] font-medium text-muted-foreground">
          {label}
        </label>
        <PasswordInput id={`${idPrefix}-new`} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus} disabled={disabled} autoComplete="new-password" />
        <PasswordStrength value={value} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-confirm`} className="block text-[12.5px] font-medium text-muted-foreground">
          {t.ui.password.confirm(label)}
        </label>
        <PasswordInput id={`${idPrefix}-confirm`} placeholder={t.ui.password.confirm(label)} value={confirm} onChange={(e) => onConfirmChange(e.target.value)} invalid={mismatch} disabled={disabled} autoComplete="new-password" />
        <div className="space-y-1.5">
          <span className="block h-1" aria-hidden="true" />
          <p className={cn("text-[11.5px]", mismatch ? "text-destructive" : "text-muted-foreground")}>{mismatch ? t.ui.password.mismatch : t.ui.password.retype}</p>
        </div>
      </div>
    </div>
  );
}

export function newPasswordValid(value: string, confirm: string) {
  return Array.from(value).length >= MIN_PASSWORD_CHARS && value.trim().length > 0 && value === confirm;
}
