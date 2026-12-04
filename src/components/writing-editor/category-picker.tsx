import { Info } from "lucide-react";

import type { WritingCategory } from "@/lib/api";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { OWN_WORDS_CATEGORIES, WRITING_CATEGORIES } from "@/lib/writings";
import { Text } from "@/components/ui/typography";

export function CategoryPicker({ value, onChange }: { value: WritingCategory | null; onChange: (category: WritingCategory) => void }) {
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
      <div role="radiogroup" aria-label={t.writings.editor.category} className="grid grid-cols-2 gap-2 xl:grid-cols-4">
        {WRITING_CATEGORIES.map((c) => {
          const active = value === c.key;
          return (
            <button
              key={c.key}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(c.key)}
              className={cn(
                "flex min-h-[72px] cursor-pointer flex-col items-start gap-1 rounded-xl px-3.5 py-3 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                active ? "bg-brand-violet/12 ring-brand-violet/60" : "bg-card/40 ring-border/70 hover:bg-accent/60 hover:ring-border",
              )}
            >
              <span className={cn("text-[14px] font-medium", active ? "text-foreground" : "text-foreground/90")}>{c.label}</span>
              <span className="line-clamp-2 text-[12px] leading-4 text-muted-foreground">{c.hint}</span>
            </button>
          );
        })}
      </div>
      {value && OWN_WORDS_CATEGORIES.includes(value) && (
        <p className="flex items-start gap-2 text-[12.5px] leading-5 text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0 text-brand-cyan" aria-hidden="true" />
          {t.writings.editor.ownWordsOnly}
        </p>
      )}
    </section>
  );
}
