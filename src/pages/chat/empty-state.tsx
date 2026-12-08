import { useEffect, useId, useRef, useState } from "react";
import { Cable, Check, Loader2, UserRound } from "lucide-react";

import { t } from "@/i18n";
import { ProfileAvatar } from "@/components/profile-avatar";
import { Text } from "@/components/ui/typography";

function SpeakerField({ speaker, onSave }: { speaker: string | null; onSave: (name: string | null) => Promise<boolean> }) {
  const S = t.chat.page.speaker;
  const hintId = useId();
  const [value, setValue] = useState(speaker ?? "");
  const [saving, setSaving] = useState(false);
  const last = useRef(speaker ?? "");

  useEffect(() => {
    last.current = speaker ?? "";
    setValue(speaker ?? "");
  }, [speaker]);

  const commit = async () => {
    const name = value.trim().replace(/\s+/g, " ");
    if (name === last.current) return;
    last.current = name;
    setSaving(true);
    const ok = await onSave(name || null);
    setSaving(false);
    if (!ok) last.current = speaker ?? "";
  };

  return (
    <form
      className="mt-6 w-full max-w-sm"
      onSubmit={(e) => {
        e.preventDefault();
        void commit();
        (document.activeElement as HTMLElement | null)?.blur();
      }}
    >
      <label className="flex h-10 items-center gap-2.5 rounded-xl bg-background/40 px-3 ring-1 ring-inset ring-border/70 transition-shadow focus-within:ring-brand-violet/50 focus-within:shadow-[0_0_0_4px_color-mix(in_oklab,var(--brand-violet)_10%,transparent)]">
        <UserRound className="size-4 shrink-0 text-muted-foreground" />
        <span className="shrink-0 text-[12.5px] font-medium text-foreground/80">{S.ask}</span>
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setValue(last.current);
              e.currentTarget.blur();
            }
          }}
          maxLength={80}
          placeholder={S.placeholder}
          aria-label={S.inputLabel}
          aria-describedby={hintId}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground/70"
        />
        {saving ? <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" /> : speaker && value.trim() === speaker ? <Check className="size-3.5 shrink-0 text-success" /> : null}
      </label>
      <p id={hintId} className="mt-1.5 px-1 text-center text-[11.5px] leading-4 text-muted-foreground" aria-live="polite">
        {speaker ? S.remembered(speaker) : S.hint}
      </p>
    </form>
  );
}

export function ConnectionState() {
  const P = t.chat.page;
  return (
    <div className="flex flex-col items-center pt-12 text-center">
      <span className="grid size-14 place-items-center rounded-2xl bg-brand-cyan/10 text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">
        <Cable className="size-6" />
      </span>
      <h2 className="mt-4 text-[20px] font-semibold text-foreground">{P.connectionTitle}</h2>
      <Text variant="small" className="mt-1.5 max-w-md leading-5">
        {P.connectionHint}
      </Text>
    </div>
  );
}

export function EmptyState({
  profileId,
  name,
  initial,
  memoryReady,
  disabled,
  speaker,
  onSpeaker,
  onPick,
}: {
  profileId: string;
  name: string;
  initial: string;
  memoryReady: boolean;
  disabled: boolean;
  speaker: string | null;
  onSpeaker: (name: string | null) => Promise<boolean>;
  onPick: (text: string) => void;
}) {
  const P = t.chat.page;
  return (
    <div className="flex flex-col items-center pt-12 text-center">
      <ProfileAvatar seed={profileId} initial={initial} className="size-14" />
      <h2 className="mt-4 text-[20px] font-semibold text-foreground [overflow-wrap:anywhere]">{P.greeting(name)}</h2>
      <Text variant="small" className="mt-1.5 max-w-md">
        {P.greetingHint}
      </Text>
      {!memoryReady && (
        <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-brand-cyan/[0.08] px-3 py-1.5 text-[12px] text-brand-cyan ring-1 ring-inset ring-brand-cyan/25" role="status">
          <Loader2 className="size-3.5 animate-spin" /> {P.memoryPreparing}
        </p>
      )}
      <SpeakerField speaker={speaker} onSave={onSpeaker} />
      <div className="mt-8 grid w-full gap-2.5 sm:grid-cols-2">
        {P.suggestions.map((s) => (
          <button
            key={s}
            type="button"
            disabled={disabled}
            onClick={() => onPick(s)}
            className="cursor-pointer rounded-xl bg-background/40 px-4 py-3 text-left text-[13px] leading-5 text-foreground/85 ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-accent/50 hover:ring-brand-violet/40 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-background/40 disabled:hover:ring-border/70"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}
