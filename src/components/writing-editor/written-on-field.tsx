import { useMemo } from "react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { DateField } from "@/components/ui/date-field";
import { Select } from "@/components/ui/select";
import { localToday, type DateMode, type Form } from "@/components/writing-editor/form";

type DateFields = Pick<Form, "dateMode" | "year" | "date">;

export function WrittenOnField({ value, birthDate, onChange }: { value: DateFields; birthDate: string | null; onChange: (patch: Partial<DateFields>) => void }) {
  const thisYear = new Date().getFullYear();
  const minYear = Math.max(1900, birthDate ? Number(birthDate.slice(0, 4)) : 1900);
  const years = useMemo(() => {
    const out: string[] = [];
    for (let y = thisYear; y >= minYear; y--) out.push(String(y));
    return out;
  }, [thisYear, minYear]);
  const modes: [DateMode, string][] = [
    ["none", t.writings.editor.dateModes.none],
    ["year", t.writings.editor.dateModes.year],
    ["date", t.writings.editor.dateModes.date],
  ];

  function pickMode(mode: DateMode) {
    if (mode === "year" && !value.year) onChange({ dateMode: mode, year: value.date ? value.date.slice(0, 4) : String(thisYear) });
    else onChange({ dateMode: mode });
  }

  return (
    <section className="space-y-1.5">
      <span className="block text-[12.5px] font-medium text-muted-foreground">{t.writings.editor.writtenOn}</span>
      <div className="flex flex-wrap items-center gap-3">
        <div role="radiogroup" aria-label={t.writings.editor.dateInfo} className="inline-flex rounded-lg bg-input p-1 ring-1 ring-inset ring-border">
          {modes.map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={value.dateMode === mode}
              onClick={() => pickMode(mode)}
              className={cn(
                "h-8 cursor-pointer rounded-md px-3 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                value.dateMode === mode ? "bg-accent font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {value.dateMode === "year" && (
          <Select aria-label={t.writings.editor.year} value={value.year} onChange={(e) => onChange({ year: e.target.value })} className="h-10 w-32 tabular-nums">
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </Select>
        )}
        {value.dateMode === "date" && (
          <DateField
            label={t.writings.editor.writtenOn}
            value={value.date}
            onChange={(v) => onChange({ date: v })}
            min={birthDate ?? "1900-01-01"}
            max={localToday()}
            className="w-48"
          />
        )}
      </div>
    </section>
  );
}
