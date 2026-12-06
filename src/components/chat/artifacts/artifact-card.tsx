import { ChevronRight, Loader2 } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { MessageArtifact } from "@/pages/chat/helpers";
import { KindIcon, kindLabel } from "./artifact-meta";

export function ArtifactCard({ item, active, onOpen }: { item: MessageArtifact; active: boolean; onOpen: (id: string) => void }) {
  const L = t.chat.artifacts;
  const meta = item.running ? [L.writing, item.streamedLines ? L.lines(item.streamedLines) : null].filter(Boolean).join(" · ") : [kindLabel(item.kind), item.lines !== null ? L.lines(item.lines) : null, item.version && item.version > 1 ? L.versionOnly(item.version) : null].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      disabled={!item.id}
      onClick={() => item.id && onOpen(item.id)}
      aria-current={active ? "true" : undefined}
      className={cn(
        "group flex w-full max-w-md cursor-pointer items-center gap-3 rounded-xl bg-background/40 px-3 py-2.5 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
        active ? "ring-brand-violet/50 bg-brand-violet/[0.06]" : "ring-border/70 hover:bg-accent/40 hover:ring-brand-violet/35",
      )}
    >
      <KindIcon kind={item.kind} className="size-9" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium text-foreground/90">{item.title || L.writing}</span>
        <span className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
          {item.running && <Loader2 className="size-3 animate-spin text-brand-cyan" />}
          <span className="truncate">{meta}</span>
        </span>
      </span>
      {item.id && <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />}
    </button>
  );
}
