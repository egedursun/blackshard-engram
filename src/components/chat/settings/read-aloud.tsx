import { Volume2 } from "lucide-react";

import { t } from "@/i18n";
import { Toggle } from "@/components/chat/toggle";

export function ReadAloud({ checked, onChange }: { checked: boolean; onChange: (next: boolean) => void }) {
  const V = t.chat.settings.voice;
  return (
    <section data-read-aloud className="flex items-start justify-between gap-4 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/60">
      <div className="flex min-w-0 gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <Volume2 className="size-4" />
        </span>
        <div className="min-w-0 space-y-1">
          <h3 className="text-[13.5px] font-medium text-foreground">{V.autoSpeak}</h3>
          <p className="text-[12.5px] leading-5 text-muted-foreground">{V.autoSpeakHint}</p>
        </div>
      </div>
      <div className="shrink-0 pt-0.5">
        <Toggle hideLabel checked={checked} onChange={onChange} label={V.autoSpeak} />
      </div>
    </section>
  );
}
