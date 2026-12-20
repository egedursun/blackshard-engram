import { Info } from "lucide-react";

import type { WritingCategory } from "@/lib/api";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { OWN_WORDS_CATEGORIES, WRITING_CATEGORIES } from "@/lib/writings";
import { Text } from "@/components/ui/typography";

export function CategoryPicker({ value, onChange }: { value: WritingCategory | null; onChange: (category: WritingCategory) => void }) {
  const selected = WRITING_CATEGORIES.find((c) => c.key === value);
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <Text as="h3" variant="h3">
          {t.writings.editor.category}
        </Text>
        <Text variant="caption" className="text-right">
          {t.writings.editor.categoryHint}
        </Text>
      </div>
      <div role="radiogroup" aria-label={t.writings.editor.category} className="flex flex-wrap gap-1.5">
        {WRITING_CATEGORIES.map((c) => {
          const active = value === c.key;
          return (
            <button
              key={c.key}
              type="button"
              role="radio"
              aria-checked={active}
              title={c.hint}
              onClick={() => onChange(c.key)}
              className={cn(
                "h-8 cursor-pointer rounded-full px-3.5 text-[13px] ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                active ? "bg-brand-violet/15 font-medium text-foreground ring-brand-violet/60" : "bg-card/40 text-foreground/85 ring-border/70 hover:bg-accent/60 hover:ring-border",
              )}
            >
              {c.label}
            </button>
          );
        })}
      </div>
      {selected && <Text variant="caption">{selected.hint}</Text>}
      {value && OWN_WORDS_CATEGORIES.includes(value) && (
        <p className="flex items-start gap-2 text-[12.5px] leading-5 text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0 text-brand-cyan" aria-hidden="true" />
          {t.writings.editor.ownWordsOnly}
        </p>
      )}
    </section>
  );
}
