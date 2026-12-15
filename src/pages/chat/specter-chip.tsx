import { t } from "@/i18n";
import type { ChatSpecterOption } from "@/lib/use-chat-specters";
import { Tip } from "@/components/ui/tip";
import { SpecterArt } from "@/pages/collective/specter-art";

export function SpecterChip({ option, onOpen }: { option: ChatSpecterOption | null; onOpen: () => void }) {
  const L = t.chat.settings.specter;
  if (!option) return null;
  return (
    <Tip content={L.chipHint}>
      <button
        type="button"
        onClick={onOpen}
        className="flex h-8 max-w-[11rem] shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-brand-violet/[0.12] pr-2.5 pl-1 text-[12px] font-medium text-[color-mix(in_oklab,var(--brand-violet),white_40%)] ring-1 ring-inset ring-brand-violet/35 outline-none transition-colors hover:bg-brand-violet/[0.2] focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="relative h-6 w-9 shrink-0 overflow-hidden rounded-md ring-1 ring-inset ring-white/10">
          <SpecterArt kind={option.kind} seed={option.id} className="absolute inset-0 size-full" />
        </span>
        <span className="truncate">{L.chip(option.name)}</span>
      </button>
    </Tip>
  );
}
