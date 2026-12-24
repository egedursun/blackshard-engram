import { useEffect, useId, useRef, useState } from "react";
import { Check, Loader2, UserRound } from "lucide-react";

import { useUi } from "../i18n";
import { Bar } from "../skeleton";
import { cn } from "../utils";

export const SPEAKER_MAX = 80;

export function cleanSpeaker(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").slice(0, SPEAKER_MAX);
}

export function KeyPersonNote({ className, name = "" }: { className?: string; name?: string }) {
  const S = useUi().speaker;
  return (
    <div data-key-person className={cn("w-full max-w-sm rounded-xl bg-background/40 px-3.5 py-2.5 text-left ring-1 ring-inset ring-border/70", className)}>
      <p className="flex items-center gap-2 text-[12.5px] font-medium text-foreground/85">
        <UserRound className="size-4 shrink-0 text-brand-lavender" aria-hidden="true" />
        {S.keyPerson}
      </p>
      <p data-key-person-hint className="mt-1 text-[11.5px] leading-4 text-muted-foreground">{name ? S.keyPersonHintNamed(name) : S.keyPersonHint}</p>
    </div>
  );
}

export function SpeakerPending({ className }: { className?: string }) {
  const t = useUi();
  return (
    <div data-speaker-pending role="status" aria-label={t.common.loading} aria-busy="true" className={cn("w-full max-w-sm", className)}>
      <span className="flex h-10 items-center gap-2.5 rounded-xl bg-background/40 px-3 ring-1 ring-inset ring-border/70">
        <Bar className="size-4 shrink-0 rounded-full" />
        <Bar className="h-3 w-24" />
      </span>
      <Bar className="mx-auto mt-2 h-3 w-3/5" />
    </div>
  );
}

export function SpeakerField({
  speaker,
  onSave,
  onDone,
  compact = false,
  autoFocus = false,
  className,
  name = "",
}: {
  speaker: string | null;
  name?: string;
  onSave: (name: string | null) => Promise<boolean>;
  onDone?: () => void;
  compact?: boolean;
  autoFocus?: boolean;
  className?: string;
}) {
  const S = useUi().speaker;
  const hintId = useId();
  const [value, setValue] = useState(speaker ?? "");
  const [saving, setSaving] = useState(false);
  const last = useRef(speaker ?? "");
  const input = useRef<HTMLInputElement>(null);
  const skip = useRef(false);

  useEffect(() => {
    last.current = speaker ?? "";
    setValue(speaker ?? "");
  }, [speaker]);

  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);

  const commit = async () => {
    const name = cleanSpeaker(value);
    if (name === last.current) {
      onDone?.();
      return;
    }
    last.current = name;
    setSaving(true);
    const ok = await onSave(name || null);
    setSaving(false);
    if (!ok) last.current = speaker ?? "";
    onDone?.();
  };

  return (
    <form
      data-speaker-field
      className={cn("w-full", !compact && "max-w-sm", className)}
      onSubmit={(e) => {
        e.preventDefault();
        skip.current = true;
        void commit();
        input.current?.blur();
      }}
    >
      <label
        className={cn(
          "flex items-center gap-2.5 rounded-xl bg-background/40 px-3 ring-1 ring-inset ring-border/70 transition-shadow focus-within:ring-brand-violet/50 focus-within:shadow-[0_0_0_4px_color-mix(in_oklab,var(--brand-violet)_10%,transparent)]",
          compact ? "h-9" : "h-10",
        )}
      >
        <UserRound className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="shrink-0 text-[12.5px] font-medium text-foreground/80" aria-hidden="true">
          {S.ask}
        </span>
        <input
          ref={input}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onFocus={() => {
            skip.current = false;
          }}
          onBlur={() => {
            if (skip.current) {
              skip.current = false;
              return;
            }
            void commit();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              skip.current = true;
              setValue(last.current);
              onDone?.();
              e.currentTarget.blur();
            }
          }}
          maxLength={SPEAKER_MAX}
          placeholder={S.placeholder}
          aria-label={S.inputLabel}
          aria-describedby={compact ? undefined : hintId}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground/70"
        />
        {saving ? <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" /> : speaker && value.trim() === speaker ? <Check className="size-3.5 shrink-0 text-success" aria-hidden="true" /> : null}
      </label>
      {!compact && (
        <p id={hintId} data-speaker-hint className="mt-1.5 px-1 text-center text-[11.5px] leading-4 text-muted-foreground" aria-live="polite">
          {speaker ? S.remembered(speaker) : name ? S.hintNamed(name) : S.hint}
        </p>
      )}
    </form>
  );
}
