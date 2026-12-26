import { Segmented } from "../../../ui/segmented";
import { useAimWords } from "./words";

export const DART_STARTS = [301, 501] as const;

export function DartStartChoice({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const { w } = useAimWords();
  return (
    <div className="flex flex-wrap items-center gap-3" data-dart-start>
      <span className="text-xs text-muted-foreground">{w.start}</span>
      <Segmented value={String(value)} onChange={(v) => onChange(Number(v))} label={w.start} options={DART_STARTS.map((s) => ({ value: String(s), label: String(s) }))} />
    </div>
  );
}
