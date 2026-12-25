import { useEffect, useId, useState } from "react";
import { AppWindow, ArrowRight, Coins, ExternalLink, FilePen, FileSearch, Globe, Infinity as Always, Loader2, Lock, MonitorSmartphone, ShieldCheck, SquareTerminal, Users, Wrench, type LucideIcon } from "lucide-react";

import type { ApprovalScope, ApprovalView } from "../protocol";
import { Button } from "../ui/button";
import { HighlightedCode } from "../ui/chat/highlighted-code";
import { InlineError } from "../ui/inline-error";
import { locale } from "../ui/chat/tool-words";
import { humanTool } from "../presence/human";
import { useController, usePanel, useTr } from "./hooks";
import { agentOf } from "./engram";
import { t, type Key, type Lang } from "./strings";
import { controls, type ApprovalChoice } from "./controls-api";
import { problemOf, sayProblem } from "./library-api";

export type Scope = "shell" | "read" | "write" | "delete" | "move" | "screen" | "app" | "pay" | "open" | "web" | "other";

export type Asked = { scope: Scope; detail: string | null; cwd: string | null };

export type Grant = { label: string; hint: string };

const ICONS: Record<Scope, LucideIcon> = { shell: SquareTerminal, read: FileSearch, write: FilePen, delete: FilePen, move: FilePen, screen: MonitorSmartphone, app: AppWindow, pay: Coins, open: ExternalLink, web: Globe, other: Wrench };

const TITLES: Record<Scope, Key> = {
  shell: "approvalShell",
  read: "approvalRead",
  write: "approvalWrite",
  delete: "approvalDelete",
  move: "approvalMove",
  screen: "approvalScreen",
  app: "approvalApp",
  pay: "approvalPay",
  open: "approvalOpen",
  web: "approvalWeb",
  other: "approvalOther",
};

const PAY_TOOLS = new Set(["engram_contact", "engram_offer_accept", "engram_room_ask"]);

const OFFER_TOOL = "engram_offer_accept";

const MICRO_PER_CREDIT = 1_000_000;

const RAW = /^(?:[-+]?\d[\d.,_]*|[0-9a-f]{12,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|true|false|null|[[{][\s\S]*)$/i;

type Input = { fields: Record<string, unknown>; said: string | null };

function read(input: string | null): Input {
  if (!input) return { fields: {}, said: null };
  try {
    const v = JSON.parse(input) as unknown;
    if (typeof v === "string") return { fields: {}, said: text(v) };
    return { fields: v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {}, said: null };
  } catch {
    return { fields: {}, said: null };
  }
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

export const meaningful = (v: unknown): string | null => {
  const s = text(v);
  return s && !RAW.test(s.trim()) ? s : null;
};

function kindOf(scope: ApprovalScope | null, tool: string): Scope {
  const file = tool.startsWith("file_") && tool !== "file_view" && tool !== "file_open";
  if (scope === "write" || (!scope && file)) return tool === "file_delete" ? "delete" : tool === "file_move" ? "move" : "write";
  if (scope) return scope;
  if (tool.startsWith("shell_")) return "shell";
  if (tool === "computer") return "screen";
  if (tool === "file_view") return "read";
  if (tool === "file_open") return "open";
  if (PAY_TOOLS.has(tool)) return "pay";
  if (tool.startsWith("web_")) return "web";
  return "other";
}

export function askedOf(a: Pick<ApprovalView, "tool" | "input"> & { scope?: ApprovalScope | null; cwd?: string | null }): Asked {
  const { fields: i, said } = read(a.input);
  const cwd = text(a.cwd) ?? text(i.cwd) ?? text(i.workdir) ?? text(i.directory);
  const path = text(i.path) ?? text(i.file) ?? text(i.file_path);
  const tool = a.tool.replace(/^mcp__[^_]+__/, "");
  const scope = kindOf(a.scope ?? null, tool);
  switch (scope) {
    case "shell":
      return { scope, detail: said ?? text(i.command) ?? text(i.cmd), cwd };
    case "screen":
      return { scope, detail: null, cwd: null };
    case "app":
      return { scope, detail: said ?? text(i.app) ?? text(i.name), cwd: null };
    case "pay":
      return { scope, detail: said, cwd: null };
    case "move": {
      const to = text(i.new_path) ?? text(i.to) ?? text(i.destination);
      return { scope, detail: said ?? (path && to ? `${path} → ${to}` : (path ?? to)), cwd };
    }
    case "open":
      return { scope, detail: said ?? path ?? text(i.url), cwd };
    case "web":
      return { scope, detail: said ?? text(i.url) ?? text(i.query), cwd: null };
    case "other":
      return { scope, detail: said ?? (Object.values(i).map(meaningful).find((v) => v !== null) ?? null), cwd };
    default:
      return { scope, detail: said ?? path, cwd };
  }
}

export function creditsOf(suggestion: string | null | undefined, lang: Lang): string | null {
  if (!suggestion || !/^\d+$/.test(suggestion)) return null;
  return new Intl.NumberFormat(locale(lang), { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(suggestion) / MICRO_PER_CREDIT);
}

function commandOf(pattern: string): string | null {
  const m = /^(.+?) \*$/.exec(pattern.trim());
  const command = m?.[1].trim();
  return command && !/[*?[\]]/.test(command) ? meaningful(command) : null;
}

function folderOf(pattern: string): { path: string; folder: string } | null {
  const m = /^(.+?)[\\/]\*\*$/.exec(pattern.trim());
  if (!m || /[*?]/.test(m[1])) return null;
  const folder = meaningful(m[1].split(/[\\/]/).filter(Boolean).pop());
  return folder ? { path: m[1], folder } : null;
}

export function grantOf(scope: Scope, suggestion: string | null | undefined, lang: Lang): Grant | null {
  if (!suggestion) return null;
  if (scope === "pay") {
    const credits = creditsOf(suggestion, lang);
    return credits ? { label: t(lang, "approvalPayAlways", { credits }), hint: t(lang, "approvalPayAlwaysHint", { credits }) } : null;
  }
  if (scope === "shell") {
    const command = commandOf(suggestion);
    return command ? { label: t(lang, "approvalAlwaysShell", { command }), hint: t(lang, "approvalAlwaysShellHint", { command }) } : null;
  }
  if (scope === "app") {
    const app = meaningful(suggestion.trim());
    return app ? { label: t(lang, "approvalAlwaysApp", { app }), hint: t(lang, "approvalAlwaysAppHint", { app }) } : null;
  }
  if (scope === "read" || scope === "write" || scope === "delete" || scope === "move") {
    const at = folderOf(suggestion);
    if (!at) return null;
    return scope === "read"
      ? { label: t(lang, "approvalAlwaysRead", { folder: at.folder }), hint: t(lang, "approvalAlwaysReadHint", { path: at.path }) }
      : { label: t(lang, "approvalAlwaysWrite", { folder: at.folder }), hint: t(lang, "approvalAlwaysWriteHint", { path: at.path }) };
  }
  return null;
}

function Bar({ a, name, waiting }: { a: ApprovalView; name: string; waiting: number }) {
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const titleId = useId();
  const asked = askedOf(a);
  const Icon = ICONS[asked.scope];
  const tool = a.tool.replace(/^mcp__[^_]+__/, "");
  const offer = asked.scope === "pay" && tool === OFFER_TOOL;
  const grant = grantOf(asked.scope, a.suggestion, lang);
  const credits = asked.scope === "pay" ? creditsOf(a.suggestion, lang) : null;
  const who = a.robot != null ? (a.robot ? tr("approvalRobot", { title: a.robot }) : tr("approvalRobotPlain")) : null;
  const title = offer ? tr("approvalPayOffer", { name }) : asked.scope === "app" && !asked.detail ? tr("approvalOther", { name, tool: humanTool(a.tool, lang) }) : tr(TITLES[asked.scope], { name, tool: humanTool(a.tool, lang), app: asked.detail ?? "" });
  const fine = offer ? tr("approvalPayOfferNote") : tr("approvalPayNote");
  const said = asked.detail && a.lang === lang ? asked.detail : null;
  const note = asked.scope === "screen" ? tr("approvalScreenNote") : asked.scope === "app" && asked.detail ? tr("approvalAppNote", { app: asked.detail }) : asked.scope === "pay" ? (said ? `${said}. ${fine}` : fine) : null;
  const detail = asked.scope === "screen" || asked.scope === "app" || asked.scope === "pay" ? null : asked.detail;
  return (
    <div role="alertdialog" aria-labelledby={titleId} data-approval-scope={asked.scope} data-approval-item>
      <div className="flex items-start gap-3 px-3.5 pt-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p id={titleId} data-approval-title className="text-[13.5px] font-semibold text-foreground">
            {title}
          </p>
          {(who || waiting > 1) && (
            <p className="flex flex-wrap items-center gap-x-2 text-[11.5px] text-muted-foreground">
              {who && (
                <span data-approval-robot className="flex min-w-0 items-center gap-1">
                  <Users className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{who}</span>
                </span>
              )}
              {waiting > 1 && <span data-approval-count={waiting}>{tr("approvalWaitMany", { n: waiting })}</span>}
            </p>
          )}
        </div>
      </div>
      {(note || detail || asked.cwd || (asked.scope === "pay" && grant)) && (
        <div className="px-3.5 pt-2.5">
          {note && (
            <p data-approval-note className="text-[12.5px] leading-5 text-foreground/80">
              {note}
            </p>
          )}
          {asked.scope === "pay" && grant && credits !== null && <p className="mt-1.5 text-[11.5px] leading-4 text-muted-foreground">{tr("approvalPayAlwaysHint", { credits })}</p>}
          {detail && (
            <pre data-approval-detail className="max-h-48 overflow-auto rounded-lg bg-background/70 px-3 py-2 font-mono text-[12.5px] leading-5 whitespace-pre-wrap text-foreground/90 ring-1 ring-inset ring-border/60 scrollbar-thin [overflow-wrap:anywhere]">
              <code>{asked.scope === "shell" ? <HighlightedCode code={detail} lang="bash" /> : detail}</code>
            </pre>
          )}
          {asked.cwd && (
            <p data-approval-cwd className="mt-1.5 truncate text-[11.5px] text-muted-foreground" title={asked.cwd}>
              {tr("approvalFolder")}: <span className="font-mono">{asked.cwd}</span>
            </p>
          )}
        </div>
      )}
      <Decide id={a.approval_id ?? null} scope={asked.scope} grant={grant} />
    </div>
  );
}

function Decide({ id, scope, grant }: { id: string | null; scope: Scope; grant: Grant | null }) {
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
    <div data-approval-decide>
      <InlineError message={error} className="px-3.5 pt-2.5" />
      <div className="flex flex-wrap items-center justify-end gap-2 px-3.5 py-3">
        {grant && (
          <Button size="sm" variant="ghost" data-approval-choice="always" className="mr-auto h-auto min-h-8 max-w-full min-w-0 justify-start py-1.5 text-left whitespace-normal text-muted-foreground max-md:h-auto max-md:min-h-11 max-md:basis-full" onClick={() => choose("always")} disabled={busy !== null} title={grant.hint}>
            {busy === "always" ? <Loader2 className="animate-spin" /> : <Always />}
            <span>{grant.label}</span>
          </Button>
        )}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <Button size="sm" variant="ghost" data-approval-choice="deny" onClick={() => choose("deny")} disabled={busy !== null}>
            {tr("approvalDeny")}
          </Button>
          {scope !== "pay" && (
            <Button size="sm" variant="outline" data-approval-choice="session" onClick={() => choose("session")} disabled={busy !== null}>
              {busy === "session" ? <Loader2 className="animate-spin" /> : <ShieldCheck />} {tr("approvalSession")}
            </Button>
          )}
          <Button size="sm" data-approval-choice="once" onClick={() => choose("once")} disabled={busy !== null}>
            {busy === "once" && <Loader2 className="animate-spin" />} {tr("approvalAllow")}
          </Button>
        </div>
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

const CARD = "animate-panel-in overflow-hidden rounded-xl bg-brand-violet/[0.07] ring-1 ring-inset ring-brand-violet/35 motion-reduce:animate-none";

export function Approvals() {
  const tr = useTr();
  const approvals = usePanel((p) => p.state.approvals);
  const selected = usePanel((p) => p.state.selected);
  const name = usePanel(agentOf);
  if (!approvals.length) return null;
  const here = approvals.filter((a) => a.conversation_id == null || a.conversation_id === selected);
  const other = approvals.filter((a) => a.conversation_id != null && a.conversation_id !== selected);
  const elsewhere = other.length > 0 && (
    <ul className="space-y-1.5">
      {other.map((a) => (
        <Elsewhere key={`${a.job_id}/${a.call_id ?? a.tool}`} a={a} />
      ))}
    </ul>
  );
  if (here.length > 0) {
    const first = here[0];
    return (
      <div data-approval className={CARD}>
        <Bar key={`${first.job_id}/${first.call_id ?? first.tool}`} a={first} name={name} waiting={approvals.length} />
        {elsewhere && <div className="border-t border-brand-violet/20 px-3.5 py-2.5">{elsewhere}</div>}
      </div>
    );
  }
  return (
    <div role="alert" aria-labelledby="approval-heading" data-approval className={CARD}>
      <div className="flex items-start gap-3 px-3.5 py-3">
        <span className="relative grid size-8 shrink-0 place-items-center rounded-lg bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <Lock className="size-4" aria-hidden="true" />
          <span className="absolute -top-0.5 -right-0.5 size-2 animate-pulse rounded-full bg-brand-violet motion-reduce:animate-none" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 space-y-2.5">
          <p id="approval-heading" data-approval-count={approvals.length} className="text-[13.5px] font-semibold text-foreground">
            {approvals.length === 1 ? tr("approvalWaitOne") : tr("approvalWaitMany", { n: approvals.length })}
          </p>
          {elsewhere}
          <p className="text-[12px] leading-5 text-muted-foreground">{tr("approvalHint")}</p>
        </div>
      </div>
    </div>
  );
}
