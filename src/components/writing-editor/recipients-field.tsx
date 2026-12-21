import type { PersonRecord } from "@/lib/api";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { PersonMultiPicker } from "@/components/people/person-combobox";
import { InlineError } from "@/components/ui/inline-error";
import { Bar } from "@/components/ui/skeleton";

export function RecipientsField({ value, loading, error, onRetry, onChange, disabled, className }: { value: PersonRecord[]; loading: boolean; error: string | null; onRetry: () => void; onChange: (people: PersonRecord[]) => void; disabled?: boolean; className?: string }) {
  const R = t.writings.editor.recipients;
  return (
    <section className={cn("space-y-1.5", className)}>
      <span className="block text-[12.5px] font-medium text-muted-foreground">{R.label}</span>
      {error ? (
        <InlineError message={`${R.loadFailed} ${error}`} onRetry={onRetry} />
      ) : loading ? (
        <div role="status" aria-label={R.loading} aria-busy="true" className="max-w-[420px]">
          <Bar className="h-11 w-full rounded-lg" />
        </div>
      ) : (
        <PersonMultiPicker
          value={value}
          onChange={onChange}
          label={R.label}
          listLabel={R.list}
          addLabel={R.add}
          searchPlaceholder={R.search}
          emptyText={R.empty}
          noMatchText={R.noMatch}
          removeLabel={R.remove}
          disabled={disabled}
        />
      )}
      <p className="max-w-[560px] text-[12px] leading-[1.45] text-muted-foreground">{R.hint}</p>
    </section>
  );
}
