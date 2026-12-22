import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { inputToMicro, microToInput } from "./use-specters";

export function PriceInput({
  id,
  micro,
  step,
  placeholder,
  label,
  describedBy,
  disabled,
  onCommit,
  onInvalid,
  className,
}: {
  id: string;
  micro: number | null;
  step: number;
  placeholder?: string;
  label: string;
  describedBy?: string;
  disabled?: boolean;
  onCommit: (micro: number | null) => void;
  onInvalid: (bad: boolean) => void;
  className?: string;
}) {
  const [text, setText] = useState(() => microToInput(micro));
  const [bad, setBad] = useState(false);

  useEffect(() => {
    setText(microToInput(micro));
    setBad(false);
  }, [micro]);

  function commit() {
    const parsed = inputToMicro(text, step);
    if (parsed === "bad") {
      setBad(true);
      onInvalid(true);
      return;
    }
    setBad(false);
    onInvalid(false);
    if (parsed !== micro) onCommit(placeholder === undefined && parsed === null ? 0 : parsed);
    else setText(microToInput(micro));
  }

  return (
    <Input
      id={id}
      inputMode="decimal"
      aria-label={label}
      aria-describedby={describedBy}
      aria-invalid={bad || undefined}
      value={text}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(e) => {
        setText(e.target.value);
        if (bad) setBad(false);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        }
        if (e.key === "Escape") {
          setText(microToInput(micro));
          setBad(false);
          onInvalid(false);
        }
      }}
      className={cn("h-9 w-28 text-right tabular-nums", bad && "ring-destructive/60", className)}
    />
  );
}
