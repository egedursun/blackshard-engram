import type { ReactNode } from "react";

import { t } from "@/i18n";
import type { ChatToolBlock } from "@/lib/api";
import { cn } from "@/lib/utils";
import { HighlightedCode } from "@/components/chat/highlighted-code";
import { parseJson } from "@/components/chat/trace/tool-results";

const WORK = ["shell_run", "file_view", "file_create", "file_str_replace", "file_insert", "computer"];

const str = (v: unknown) => (typeof v === "string" ? v : null);

function Label({ children }: { children: ReactNode }) {
  return <p className="mb-1 text-[11px] font-medium text-muted-foreground">{children}</p>;
}

function Box({ children, tone }: { children: ReactNode; tone?: "add" | "remove" }) {
  return (
    <pre
      className={cn(
        "max-h-64 overflow-auto rounded-lg px-2.5 py-2 font-mono text-[11.5px] leading-[1.55] whitespace-pre-wrap ring-1 ring-inset scrollbar-thin [overflow-wrap:anywhere]",
        tone === "add" ? "bg-success/[0.06] text-foreground/85 ring-success/25" : tone === "remove" ? "bg-destructive/[0.06] text-foreground/75 ring-destructive/25" : "bg-background/60 text-foreground/85 ring-border/60",
      )}
    >
      {children}
    </pre>
  );
}

function Meta({ items }: { items: (string | null | false)[] }) {
  const shown = items.filter(Boolean) as string[];
  if (shown.length === 0) return null;
  return <p className="truncate font-mono text-[11px] text-muted-foreground" title={shown.join(" · ")}>{shown.join(" · ")}</p>;
}

export function hasWork(block: ChatToolBlock): boolean {
  return WORK.includes(block.name) && block.status !== "running";
}

export function WorkDetails({ block }: { block: ChatToolBlock }) {
  const W = t.chat.toolCard.work;
  const input = (block.input ?? {}) as Record<string, unknown>;
  const result = (parseJson(block.result) ?? {}) as Record<string, unknown>;
  switch (block.name) {
    case "shell_run": {
      const output = str(result.output);
      const code = typeof result.exit_code === "number" ? result.exit_code : null;
      return (
        <div className="space-y-2.5">
          <div>
            <Label>{W.command}</Label>
            <Box>
              <HighlightedCode code={str(input.command) ?? ""} lang="bash" />
            </Box>
          </div>
          {block.status !== "error" && (
            <div>
              <Label>{W.output}</Label>
              <Box>{output?.trim() ? output : W.noOutput}</Box>
            </div>
          )}
          <Meta items={[code !== null && t.chat.toolCard.exitCode(code), str(result.cwd) && `${W.folder}: ${str(result.cwd)}`, result.sandboxed === true && W.sandboxed]} />
          {str(result.note) && <p className="text-[11.5px] leading-5 text-muted-foreground">{str(result.note)}</p>}
        </div>
      );
    }
    case "file_view":
    case "file_create":
      return (
        <div className="space-y-2">
          <Meta items={[`${W.path}: ${str(result.path) ?? str(input.path) ?? ""}`, str(result.lines) && W.lines(str(result.lines)!)]} />
          {block.name === "file_create" && str(input.file_text) && (
            <Box tone="add">{str(input.file_text)!.split("\n").slice(0, 60).join("\n")}</Box>
          )}
        </div>
      );
    case "file_str_replace":
    case "file_insert":
      return (
        <div className="space-y-2">
          <Meta items={[`${W.path}: ${str(result.path) ?? str(input.path) ?? ""}`, str(result.changed_lines) && W.lines(str(result.changed_lines)!)]} />
          {block.name === "file_str_replace" && str(input.old_str) !== null && (
            <div>
              <Label>{W.removed}</Label>
              <Box tone="remove">{str(input.old_str)}</Box>
            </div>
          )}
          {str(input.new_str) !== null && (
            <div>
              <Label>{W.added}</Label>
              <Box tone="add">{str(input.new_str) || " "}</Box>
            </div>
          )}
        </div>
      );
    case "computer": {
      const action = str(input.action) ?? "";
      const label = (t.chat.computerLive.actions as Record<string, string>)[action] ?? action;
      const coord = Array.isArray(input.coordinate) ? `${input.coordinate.join(", ")}` : null;
      return <Meta items={[`${W.action}: ${label}`, coord && `${W.target}: ${coord}`, str(input.text) && `${W.text}: ${str(input.text)}`]} />;
    }
    default:
      return null;
  }
}
