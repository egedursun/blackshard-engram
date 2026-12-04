import { Loader2 } from "lucide-react";

import { t } from "@/i18n";
import { ShardAvatar } from "@/components/icons";
import { Text } from "@/components/ui/typography";

export function EmptyState({ profileId, name, initial, memoryReady, disabled, onPick }: { profileId: string; name: string; initial: string; memoryReady: boolean; disabled: boolean; onPick: (text: string) => void }) {
  const P = t.chat.page;
  return (
    <div className="flex flex-col items-center pt-12 text-center">
      <ShardAvatar seed={profileId} initial={initial} className="size-14" />
      <h2 className="mt-4 text-[20px] font-semibold text-foreground [overflow-wrap:anywhere]">{P.greeting(name)}</h2>
      <Text variant="small" className="mt-1.5 max-w-md">
        {P.greetingHint}
      </Text>
      {!memoryReady && (
        <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-brand-cyan/[0.08] px-3 py-1.5 text-[12px] text-brand-cyan ring-1 ring-inset ring-brand-cyan/25" role="status">
          <Loader2 className="size-3.5 animate-spin" /> {P.memoryPreparing}
        </p>
      )}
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
