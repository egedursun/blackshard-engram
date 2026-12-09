import { ChevronDown, Languages } from "lucide-react";

import { cn } from "@/lib/utils";
import { retryUiLanguage, useUiLanguageError } from "@/lib/ui-language-sync";
import { InlineError } from "@/components/ui/inline-error";

import { LANGUAGES, t, useLanguage, type Language } from ".";

export function LanguageSelect({
  onChange,
  disabled,
  className,
  compact,
  floating,
}: {
  onChange: (language: Language) => void;
  disabled?: boolean;
  className?: string;
  compact?: boolean;
  floating?: boolean;
}) {
  const lang = useLanguage();
  const error = useUiLanguageError();
  return (
    <div className={cn("inline-flex flex-col gap-1", className)}>
    <label className="group relative inline-flex w-full items-center">
      <span className="sr-only">{t.common.language}</span>
      <Languages
        className={cn("pointer-events-none absolute left-3 z-10 size-4", floating ? "text-brand-cyan" : "text-muted-foreground")}
        aria-hidden="true"
      />
      <select
        value={lang}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as Language)}
        className={cn(
          "w-full cursor-pointer appearance-none rounded-lg pr-9 pl-9 text-foreground ring-1 ring-inset outline-none transition-[box-shadow,background-color] focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          floating
            ? "bg-card/70 font-medium shadow-[0_10px_30px_-12px_rgb(0_0_0/0.8)] ring-white/12 backdrop-blur-xl hover:bg-accent/80 hover:ring-white/20"
            : "bg-input ring-border hover:ring-muted-foreground/40",
          compact ? "h-9 text-[13px]" : "h-10 text-sm",
        )}
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 z-10 size-4 text-muted-foreground transition-colors group-hover:text-foreground" aria-hidden="true" />
    </label>
    <InlineError message={error} onRetry={retryUiLanguage} className={cn(floating && "rounded-md bg-card/80 px-2 py-1 backdrop-blur-xl")} />
    </div>
  );
}
