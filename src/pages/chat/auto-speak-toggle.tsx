import * as Menu from "@radix-ui/react-dropdown-menu";
import { Volume2, VolumeOff } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tip";

export function AutoSpeakToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const P = t.chat.page;
  return (
    <Tip content={<><span className="block font-medium">{P.autoSpeakShort}</span><span className="mt-0.5 block text-muted-foreground">{P.autoSpeakState(on)}</span></>}>
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={on}
        aria-label={P.autoSpeak}
        className={cn(
          "grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring max-md:hidden",
          on ? "bg-brand-violet/[0.14] text-[color-mix(in_oklab,var(--brand-violet),white_35%)] ring-brand-violet/40 hover:bg-brand-violet/[0.22]" : "text-muted-foreground ring-border/80 hover:bg-accent/60 hover:text-foreground",
        )}
      >
        {on ? <Volume2 className="size-4" /> : <VolumeOff className="size-4" />}
      </button>
    </Tip>
  );
}

export function AutoSpeakMenuItem({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const P = t.chat.page;
  return (
    <Menu.CheckboxItem checked={on} onSelect={onToggle} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-[14px] text-foreground outline-none data-[highlighted]:bg-accent/70">
      {on ? <Volume2 className="size-4 text-brand-lavender" /> : <VolumeOff className="size-4 text-muted-foreground" />}
      <span className="min-w-0 flex-1">
        <span className="block">{P.autoSpeakShort}</span>
        <span className="block text-[12px] text-muted-foreground">{P.autoSpeakState(on)}</span>
      </span>
    </Menu.CheckboxItem>
  );
}
