import { useEffect, useState } from "react";
import { ArrowRight, ExternalLink, FilePen, FileSearch, Globe, Infinity as Always, Loader2, Lock, MonitorSmartphone, ShieldCheck, SquareTerminal, Trash2, Users, Wrench, type LucideIcon } from "lucide-react";

import type { ApprovalView } from "../protocol";
import { Button } from "../ui/button";
import { HighlightedCode } from "../ui/chat/highlighted-code";
import { InlineError } from "../ui/inline-error";
import { cn } from "../ui/utils";
import { humanTool } from "../presence/human";
import { useController, usePanel, useTr } from "./hooks";
import { agentOf } from "./engram";
import type { Key } from "./strings";
import { controls, type ApprovalChoice } from "./controls-api";
import { problemOf, sayProblem } from "./library-api";

export type Scope = "shell" | "read" | "write" | "delete" | "move" | "screen" | "open" | "web" | "other";

export type Asked = { scope: Scope; detail: string | null; cwd: string | null };

const ICONS: Record<Scope, LucideIcon> = { shell: SquareTerminal, read: FileSearch, write: FilePen, delete: Trash2, move: FilePen, screen: MonitorSmartphone, open: ExternalLink, web: Globe, other: Wrench };

const TITLES: Record<Scope, Key> = {
  shell: "approvalShell",
  read: "approvalRead",
  write: "approvalWrite",
  delete: "approvalDelete",
  move: "approvalMove",
  screen: "approvalScreen",
  open: "approvalOpen",
  web: "approvalWeb",
  other: "approvalOther",
};

function parse(input: string | null): Record<string, unknown> {
  if (!input) return {};
  try {
    const v = JSON.parse(input) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

export function askedOf(a: Pick<ApprovalView, "tool" | "input">): Asked {
  const i = parse(a.input);
  const cwd = text(i.cwd) ?? text(i.workdir) ?? text(i.directory);
  const path = text(i.path) ?? text(i.file) ?? text(i.file_path);
  const tool = a.tool.replace(/^mcp__[^_]+__/, "");
  if (tool.startsWith("shell_")) return { scope: "shell", detail: text(i.command) ?? text(i.cmd), cwd };
  if (tool === "computer") return { scope: "screen", detail: null, cwd: null };
  if (tool === "file_view") return { scope: "read", detail: path, cwd };
  if (tool === "file_delete") return { scope: "delete", detail: path, cwd };
  if (tool === "file_move") {
    const to = text(i.new_path) ?? text(i.to) ?? text(i.destination);
    return { scope: "move", detail: path && to ? `${path} → ${to}` : (path ?? to), cwd };
  }
  if (tool === "file_open") return { scope: "open", detail: path ?? text(i.url), cwd };
  if (tool.startsWith("file_")) return { scope: "write", detail: path, cwd };
  if (tool.startsWith("web_")) return { scope: "web", detail: text(i.url) ?? text(i.query), cwd: null };
  const first = Object.values(i).find((v) => typeof v === "string" && v.trim()) as string | undefined;
  return { scope: "other", detail: first ?? null, cwd };
}

function Card({ a, name }: { a: ApprovalView; name: string }) {
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const asked = askedOf(a);
  const Icon = ICONS[asked.scope];
  const who = a.robot != null ? (a.robot ? tr("approvalRobot", { title: a.robot }) : tr("approvalRobotPlain")) : null;
  return (
    <li data-approval-item data-approval-scope={asked.scope} className="space-y-2">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
          <Icon className="size-3.5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p data-approval-title className="text-[13px] leading-5 font-medium [overflow-wrap:anywhere] text-foreground">
            {tr(TITLES[asked.scope], { name, tool: humanTool(a.tool, lang) })}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-muted-foreground">
            <span data-approval-tool className="inline-flex items-center rounded-md bg-background/60 px-1.5 py-px text-foreground/85 ring-1 ring-inset ring-border/60">
              {humanTool(a.tool, lang)}
            </span>
            {who && (
              <span data-approval-robot className="inline-flex min-w-0 items-center gap-1">
                <Users className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="[overflow-wrap:anywhere]">{who}</span>
              </span>
            )}
          </p>
        </div>
      </div>
      {asked.scope === "screen" ? (
        <p className="text-[12.5px] leading-5 text-foreground/80">{tr("approvalScreenNote")}</p>
      ) : (
        asked.detail && (
          <pre data-approval-detail className="max-h-48 overflow-auto rounded-lg bg-background/70 px-3 py-2 font-mono text-[12.5px] leading-5 whitespace-pre-wrap text-foreground/90 ring-1 ring-inset ring-border/60 scrollbar-thin [overflow-wrap:anywhere]">
            <code>{asked.scope === "shell" ? <HighlightedCode code={asked.detail} lang="bash" /> : asked.detail}</code>
          </pre>
        )
      )}
      {asked.cwd && (
        <p data-approval-cwd className="text-[11.5px] [overflow-wrap:anywhere] text-muted-foreground">
          {tr("approvalFolder")}: <span className="font-mono text-foreground/80">{asked.cwd}</span>
        </p>
      )}
      <Decide id={a.approval_id ?? null} suggestion={a.suggestion ?? null} />
    </li>
  );
}

function Decide({ id, suggestion }: { id: string | null; suggestion: string | null }) {
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const [busy, setBusy] = useState<ApprovalChoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setBusy(null);
    setError(null);
  }, [id]);
  const choose = (choice: ApprovalChoice) => {
    setBusy(choice);
    setError(null);
    controls.decideApproval(id, choice).catch((err) => {
      setBusy(null);
      setError(sayProblem(problemOf(err), lang));
    });
  };
  return (
    <div data-approval-decide className="space-y-2">
      <InlineError message={error} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        {suggestion && (
          <Button size="sm" variant="ghost" data-approval-choice="always" className="mr-auto max-w-full min-w-0 text-muted-foreground" onClick={() => choose("always")} disabled={busy !== null} title={tr("approvalAlwaysHint", { pattern: suggestion })}>
            {busy === "always" ? <Loader2 className="animate-spin" /> : <Always />}
            <span className="truncate">
              {tr("approvalAlways")}: <span className="font-mono text-foreground/85">{suggestion}</span>
            </span>
          </Button>
        )}
        <Button size="sm" variant="ghost" data-approval-choice="deny" onClick={() => choose("deny")} disabled={busy !== null}>
          {tr("approvalDeny")}
        </Button>
        <Button size="sm" variant="outline" data-approval-choice="session" onClick={() => choose("session")} disabled={busy !== null}>
          {busy === "session" ? <Loader2 className="animate-spin" /> : <ShieldCheck />} {tr("approvalSession")}
        </Button>
        <Button size="sm" data-approval-choice="once" onClick={() => choose("once")} disabled={busy !== null}>
          {busy === "once" && <Loader2 className="animate-spin" />} {tr("approvalAllow")}
        </Button>
      </div>
    </div>
  );
}

function Elsewhere({ a }: { a: ApprovalView }) {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const title = usePanel((p) => p.state.conversations.find((x) => x.conversation_id === a.conversation_id)?.title ?? null);
  const where = title ? tr("approvalElsewhere", { title }) : tr("approvalElsewhereFresh");
  return (
    <li data-approval-elsewhere className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
      <span className="inline-flex items-center rounded-md bg-background/60 px-1.5 py-px text-[12px] text-foreground/85 ring-1 ring-inset ring-border/60">{humanTool(a.tool, lang)}</span>
      <span className="min-w-0 flex-1 text-[12px] [overflow-wrap:anywhere] text-muted-foreground">{where}</span>
      {a.conversation_id != null && (
        <Button variant="ghost" size="sm" className="h-8 gap-1 px-2 text-[12px] text-brand-lavender" onClick={() => void c.select(a.conversation_id)}>
          {tr("approvalGo")} <ArrowRight className="size-3.5" aria-hidden="true" />
        </Button>
      )}
    </li>
  );
}

export function Approvals() {
  const tr = useTr();
  const approvals = usePanel((p) => p.state.approvals);
  const selected = usePanel((p) => p.state.selected);
  const name = usePanel(agentOf);
  if (!approvals.length) return null;
  const here = approvals.filter((a) => a.conversation_id == null || a.conversation_id === selected);
  const other = approvals.filter((a) => a.conversation_id != null && a.conversation_id !== selected);
  return (
    <div role="alert" aria-labelledby="approval-heading" data-approval className="animate-result-in overflow-hidden rounded-xl bg-brand-violet/[0.07] ring-1 ring-inset ring-brand-violet/35 motion-reduce:animate-none">
      <div className="flex items-start gap-3 px-3.5 py-3">
        <span className="relative grid size-8 shrink-0 place-items-center rounded-lg bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <Lock className="size-4" aria-hidden="true" />
          <span className="absolute -top-0.5 -right-0.5 size-2 animate-pulse rounded-full bg-brand-violet motion-reduce:animate-none" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 space-y-2.5">
          <p className="flex flex-wrap items-baseline gap-x-2 text-[13px] leading-5">
            <span id="approval-heading" className="font-semibold text-foreground">
              {tr("approval")}
            </span>
            {approvals.length > 1 && (
              <span data-approval-count className="text-[11.5px] text-muted-foreground tabular-nums">
                {tr("approvalCount", { n: approvals.length })}
              </span>
            )}
          </p>
          {here.length > 0 && (
            <ul className={cn("space-y-3", other.length > 0 && "border-b border-brand-violet/20 pb-3")}>
              {here.map((a) => (
                <Card key={`${a.job_id}/${a.call_id ?? a.tool}`} a={a} name={name} />
              ))}
            </ul>
          )}
          {other.length > 0 && (
            <ul className="space-y-1.5">
              {other.map((a) => (
                <Elsewhere key={`${a.job_id}/${a.call_id ?? a.tool}`} a={a} />
              ))}
            </ul>
          )}
          <p className="text-[12px] leading-5 text-muted-foreground">{tr(here.length > 0 ? "approvalHintHere" : "approvalHint")}</p>
        </div>
      </div>
    </div>
  );
}
