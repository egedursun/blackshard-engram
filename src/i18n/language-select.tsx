import * as Menu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, Languages } from "lucide-react";

import { cn } from "@/lib/utils";
import { retryUiLanguage, useUiLanguageError } from "@/lib/ui-language-sync";
import { InlineError } from "@/components/ui/inline-error";
import { useFloatingContainer } from "@/components/ui/floating-layer";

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
  const container = useFloatingContainer();
  const current = LANGUAGES.find((l) => l.code === lang) ?? LANGUAGES[0];
  return (
    <div className={cn("inline-flex flex-col gap-1", className)}>
      <Menu.Root modal={false}>
        <Menu.Trigger asChild disabled={disabled}>
          <button
            type="button"
            aria-label={`${t.common.language}: ${current.label}`}
            className={cn(
              "group relative flex w-full cursor-pointer items-center gap-2.5 rounded-lg pr-9 pl-3 text-left text-foreground ring-1 ring-inset outline-none transition-[box-shadow,background-color] focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 max-md:h-11",
              floating
                ? "bg-card/70 font-medium shadow-[0_10px_30px_-12px_rgb(0_0_0/0.8)] ring-white/12 backdrop-blur-xl hover:bg-accent/80 hover:ring-white/20 data-[state=open]:ring-white/20"
                : "bg-input ring-border hover:ring-muted-foreground/40 data-[state=open]:ring-muted-foreground/40",
              compact ? "h-9 text-[13px]" : "h-10 text-sm",
            )}
          >
            <Languages className={cn("size-4 shrink-0", floating ? "text-brand-cyan" : "text-muted-foreground")} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{current.label}</span>
            <ChevronDown className="pointer-events-none absolute right-3 size-4 text-muted-foreground transition-transform group-hover:text-foreground group-data-[state=open]:rotate-180" aria-hidden="true" />
          </button>
        </Menu.Trigger>
        <Menu.Portal container={container}>
          <Menu.Content align="start" sideOffset={6} collisionPadding={12} className="z-[150] min-w-[var(--radix-dropdown-menu-trigger-width)] rounded-xl bg-popover p-1 shadow-lg ring-1 ring-border/70 outline-none">
            <Menu.RadioGroup value={lang} onValueChange={(next) => next !== lang && onChange(next as Language)}>
              {LANGUAGES.map((l) => (
                <Menu.RadioItem
                  key={l.code}
                  value={l.code}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-foreground/90 outline-none select-none transition-colors data-[highlighted]:bg-accent data-[highlighted]:text-foreground max-md:min-h-11"
                >
                  <span className="grid size-4 shrink-0 place-items-center">
                    <Menu.ItemIndicator>
                      <Check className="size-4 text-brand-lavender" aria-hidden="true" />
                    </Menu.ItemIndicator>
                  </span>
                  {l.label}
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      <InlineError message={error} onRetry={retryUiLanguage} className={cn(floating && "rounded-md bg-card/80 px-2 py-1 backdrop-blur-xl")} />
    </div>
  );
}
