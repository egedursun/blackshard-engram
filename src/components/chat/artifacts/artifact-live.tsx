import { useEffect, useRef } from "react";
import { Loader2, X } from "lucide-react";

import { t } from "@/i18n";
import type { ArtifactDraft } from "@/pages/chat/helpers";
import { IconButton } from "@/pages/chat/controls";
import { cn } from "@/lib/utils";
import { CodeView } from "./artifact-body";
import { Markdown } from "@/components/chat/markdown";
import { KindIcon, kindLabel } from "./artifact-meta";

export function ArtifactLive({ draft, onClose }: { draft: ArtifactDraft; onClose: () => void }) {
  const L = t.chat.artifacts;
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const lines = draft.content ? draft.content.split("\n").length : 0;

  useEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [draft.content]);

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-border/60 pr-3 pl-4">
        <KindIcon kind={draft.kind} className="size-8" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold text-foreground">{draft.title || L.writing}</p>
          <p className="flex items-center gap-1.5 truncate text-[11.5px] text-muted-foreground tabular-nums" role="status">
            <Loader2 className="size-3 shrink-0 animate-spin text-brand-cyan" />
            {[L.writing, kindLabel(draft.kind, draft.language), lines ? L.lines(lines) : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <IconButton label={L.close} onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </header>
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        }}
        className={cn("flex min-h-0 flex-1 flex-col overflow-auto scrollbar-thin")}
        aria-busy="true"
      >
        {draft.kind === "document" ? (
          <div className="mx-auto w-full max-w-[720px] px-8 py-7">
            <Markdown text={draft.content} document className="text-[15px] leading-[1.75]" />
          </div>
        ) : (
          <CodeView text={draft.content} lang={draft.kind === "html" ? "html" : draft.kind === "svg" ? "xml" : draft.language} />
        )}
      </div>
    </>
  );
}
