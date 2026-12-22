import { useState } from "react";
import { ChevronDown, Loader2, Sparkles } from "lucide-react";

import { t } from "@/i18n";
import type { ChatNoteBlock, ChatToolBlock, Photo } from "@/lib/api";
import type { ToolLabel } from "@/lib/use-tools";
import { cn } from "@/lib/utils";
import { ToolCard } from "@/components/chat/trace/tool-card";
import { isAgentTool, isArtifactTool, isCollectiveTool, isDocumentTool, isWorkTool } from "@/components/chat/trace/tool-describe";
import { withoutMisnamed } from "@/components/chat/trace/tool-results";

export function ResearchTrace({ blocks: given, photos, live, labelFor }: { blocks: (ChatToolBlock | ChatNoteBlock)[]; photos: Map<string, Photo>; live: boolean; labelFor?: (name: string) => ToolLabel | null }) {
  const [open, setOpen] = useState(false);
  const all = withoutMisnamed(given);
  const L = t.chat.trace;
  const liveTitle = L.live as Record<string, string>;
  const blocks = all.filter((b): b is ChatToolBlock => b.type === "tool");
  const running = blocks.find((b) => b.status === "running");
  const failed = blocks.filter((b) => b.status === "error").length;
  const searches = blocks.filter((b) => b.name === "SearchIndexTool" || b.name === "MsearchTool").length;
  const looked = blocks.filter((b) => b.name === "view_photos" || b.name === "search_photos" || b.name === "list_photos" || b.name === "see_own_face" || b.name === "see_own_body").length;
  const webSteps = blocks.filter((b) => b.name === "web_search" || b.name === "web_fetch").length;
  const docSteps = blocks.filter((b) => isDocumentTool(b.name)).length;
  const agentSteps = blocks.filter((b) => isAgentTool(b.name)).length;
  const artifactSteps = blocks.filter((b) => isArtifactTool(b.name)).length;
  const workSteps = blocks.filter((b) => isWorkTool(b.name)).length;
  const serviceSteps = blocks.filter((b) => b.name.includes("__")).length;
  const collectiveSteps = blocks.filter((b) => isCollectiveTool(b.name)).length;
  const memorySteps = blocks.length - webSteps - docSteps - serviceSteps - agentSteps - artifactSteps - workSteps - collectiveSteps;
  const summary = [searches > 0 ? L.searches(searches) : null, looked > 0 ? L.photoSteps(looked) : null, agentSteps > 0 ? L.agentSteps(agentSteps) : null, artifactSteps > 0 ? L.artifactSteps(artifactSteps) : null, workSteps > 0 ? L.workSteps(workSteps) : null, docSteps > 0 ? L.docSteps(docSteps) : null, webSteps > 0 ? L.webSteps(webSteps) : null, collectiveSteps > 0 ? L.collectiveSteps(collectiveSteps) : null, serviceSteps > 0 ? L.serviceSteps(serviceSteps) : null].filter(Boolean).join(" · ");
  const runningService = running && running.name.includes("__") ? labelFor?.(running.name) : null;
  const only = (count: number) => count > 0 && count === blocks.length;
  const doneTitle = only(webSteps) ? L.doneWeb : only(docSteps) ? L.doneDoc : only(memorySteps) ? L.doneMemory : only(agentSteps) ? L.doneAgent : only(artifactSteps) ? L.doneArtifact : only(workSteps) ? L.doneWork : only(collectiveSteps) ? L.doneCollective : L.done;
  const title = running ? (liveTitle[running.name] ?? (runningService ? L.usingService(runningService.server) : L.researching)) : live ? t.chat.page.recalling : doneTitle;
  const detail = [L.steps(blocks.length), summary, failed > 0 ? L.errors(failed) : ""].filter(Boolean).join(" · ");

  return (
    <div className="rounded-xl bg-background/25 ring-1 ring-inset ring-border/60">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left outline-none transition-colors hover:bg-accent/25 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-gradient-to-br from-brand-violet/25 to-brand-cyan/20 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
          {running || live ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
        </span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/85" title={`${title} · ${detail}`}>
          {title}
          <span className="text-muted-foreground"> · {detail}</span>
        </span>
        <ChevronDown className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ol className="relative space-y-2 border-t border-border/50 px-3 py-3 before:absolute before:top-4 before:bottom-4 before:left-[23px] before:w-px before:bg-border/70">
          {all.map((b, i) =>
            b.type === "tool" ? (
              <li key={b.id} className="relative">
                <ToolCard block={b} photos={photos} label={labelFor?.(b.name)} />
              </li>
            ) : (
              <li key={`note-${i}`} className="relative flex items-start gap-2.5 py-0.5 pl-[7px]">
                <span className="mt-[7px] size-[7px] shrink-0 rounded-full bg-border ring-4 ring-card" aria-hidden="true" />
                <p className="min-w-0 text-[12px] leading-5 text-muted-foreground italic [overflow-wrap:anywhere]">{b.text}</p>
              </li>
            ),
          )}
        </ol>
      )}
    </div>
  );
}
