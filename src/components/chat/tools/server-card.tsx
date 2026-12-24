import { useEffect, useRef, useState } from "react";
import { AlarmClock, AlertTriangle, AudioLines, BookHeart, Brush, CheckCircle2, Clapperboard, ChevronDown, Contact, Dna, ExternalLink, FileText, Ghost, Globe, Images, ListChecks, Loader2, LogIn, LogOut, MessagesSquare, MonitorSmartphone, Music, Pencil, PenLine, Plug, Radar, RefreshCw, ShieldAlert, SquareTerminal, Trash2, Users, X } from "lucide-react";

import { t } from "@/i18n";
import { toBackendError, type SpecterReason, type ToolInfo, type ToolServer } from "@/lib/api";
import { serverName, type ToolsState } from "@/lib/use-tools";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { WEB_ONLY } from "@/components/chat/links";
import { LinkFailed, useOpenLink } from "@/components/chat/use-open-link";
import { ErrorNote, Monogram } from "@/components/chat/shared";
import { Toggle } from "@/components/chat/toggle";
import { ScreenAccess, SystemSettings } from "@/components/chat/tools/computer-settings";
import { AppRules, CommandRules, PayLimitRule } from "@/components/chat/tools/permission-rules";
import { ConfirmDeleteDialog } from "@/components/clone/confirm-delete-dialog";

type BuiltinMeta = { icon: typeof FileText; description: string; notReady: string | null; tools: Record<string, { title: string; note: string }> };

function builtinMeta(id: string): BuiltinMeta | null {
  const B = t.chat.tools.builtin;
  if (id === "memory") return { icon: BookHeart, description: B.memory.description, notReady: null, tools: B.memory.tools };
  if (id === "photos") return { icon: Images, description: B.photos.description, notReady: null, tools: B.photos.tools };
  if (id === "people") return { icon: Contact, description: B.people.description, notReady: null, tools: B.people.tools };
  if (id === "documents") return { icon: FileText, description: B.documents.description, notReady: null, tools: B.documents.tools };
  if (id === "audio") return { icon: AudioLines, description: B.audio.description, notReady: null, tools: B.audio.tools };
  if (id === "perception") return { icon: Clapperboard, description: B.perception.description, notReady: B.perception.notReady, tools: B.perception.tools };
  if (id === "dna") return { icon: Dna, description: B.dna.description, notReady: B.dna.notReady, tools: B.dna.tools };
  if (id === "drawings") return { icon: Brush, description: B.drawings.description, notReady: null, tools: B.drawings.tools };
  if (id === "songs") return { icon: Music, description: B.songs.description, notReady: null, tools: B.songs.tools };
  if (id === "artifacts") return { icon: PenLine, description: B.artifacts.description, notReady: null, tools: B.artifacts.tools };
  if (id === "conversation") return { icon: MessagesSquare, description: B.conversation.description, notReady: null, tools: B.conversation.tools };
  if (id === "system") return { icon: SquareTerminal, description: B.system.description, notReady: null, tools: B.system.tools };
  if (id === "screen") return { icon: MonitorSmartphone, description: B.screen.description, notReady: null, tools: B.screen.tools };
  if (id === "tasks") return { icon: ListChecks, description: B.tasks.description, notReady: null, tools: B.tasks.tools };
  if (id === "triggers") return { icon: AlarmClock, description: B.triggers.description, notReady: null, tools: B.triggers.tools };
  if (id === "agents") return { icon: Users, description: B.agents.description, notReady: null, tools: B.agents.tools };
  if (id === "web") return { icon: Globe, description: B.web.description, notReady: B.web.notReady, tools: B.web.tools };
  if (id === "collective") return { icon: Radar, description: B.collective.description, notReady: B.collective.notReady, tools: B.collective.tools };
  return null;
}

const CHIP = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset whitespace-nowrap";

function StatusChip({ server }: { server: ToolServer }) {
  const S = t.chat.tools.status;
  const enabledTools = server.tools.filter((x) => x.enabled).length;
  if (!server.enabled) return <span className={cn(CHIP, "bg-muted text-muted-foreground ring-border")}>{S.off}</span>;
  switch (server.state) {
    case "ready":
      return (
        <span className={cn(CHIP, "bg-success/10 text-success ring-success/25")}>
          <CheckCircle2 className="size-3" /> {S.tools(enabledTools, server.tools.length)}
        </span>
      );
    case "connecting":
    case "authorizing":
      return (
        <span className={cn(CHIP, "bg-brand-cyan/10 text-brand-cyan ring-brand-cyan/25")}>
          <Loader2 className="size-3 animate-spin" /> {server.state === "connecting" ? S.connecting : S.authorizing}
        </span>
      );
    case "auth":
      return <span className={cn(CHIP, "bg-warning/10 text-warning ring-warning/25")}>{S.auth}</span>;
    case "error":
      return server.builtin ? (
        <span className={cn(CHIP, "bg-warning/10 text-warning ring-warning/25")}>{S.partial}</span>
      ) : (
        <span className={cn(CHIP, "bg-destructive/10 text-destructive ring-destructive/25")}>
          <AlertTriangle className="size-3" /> {S.failed}
        </span>
      );
    default:
      return <span className={cn(CHIP, "bg-muted text-muted-foreground ring-border")}>{S.waiting}</span>;
  }
}

function offLabel(reason: SpecterReason | null | undefined, name: string) {
  const O = t.chat.settings.specter.off;
  switch (reason) {
    case "workspace":
      return O.workspace(name);
    case "screen":
      return O.screen;
    case "legacy":
      return O.legacy;
    case "speaker":
      return O.speaker;
    case "trial":
      return O.trial;
    case "owner":
      return O.owner;
    default:
      return t.chat.settings.specter.toolOff(name);
  }
}

function ToolRow({ tool, title, note, disabled, specterName, onToggle }: { tool: ToolInfo; title: string; note: string; disabled: boolean; specterName: string | null; onToggle: (on: boolean) => void }) {
  const L = t.chat.tools;
  const off = specterName !== null && tool.specterOff;
  return (
    <li className={cn("flex items-start gap-3 px-3.5 py-2.5", tool.destructive && tool.enabled && !off && "bg-warning/[0.03]", off && "[&>*]:opacity-50")}>
      <div className="min-w-0 flex-1">
        {off && <p className="mb-0.5 flex items-center gap-1 text-[10.5px] font-medium text-brand-lavender"><Ghost className="size-3" /> {offLabel(tool.specterReason, specterName)}</p>}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="min-w-0 text-[13px] font-medium text-foreground/90 [overflow-wrap:anywhere]">{title}</span>
          {tool.destructive && (
            <span title={L.destructiveTitle} className="inline-flex items-center gap-1 rounded-md bg-warning/10 px-1.5 py-px text-[10.5px] font-medium whitespace-nowrap text-warning ring-1 ring-inset ring-warning/20">
              <ShieldAlert className="size-3" /> {L.destructive}
            </span>
          )}
        </div>
        {note && <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-4 text-muted-foreground">{note}</p>}
      </div>
      <Toggle checked={tool.enabled} onChange={onToggle} label={L.toggleTool(title)} hideLabel disabled={disabled || off} className="mt-0.5" />
    </li>
  );
}

function transportSummary(server: ToolServer) {
  if (server.transport.type === "stdio") return [server.transport.command, ...server.transport.args].join(" ");
  if (server.transport.type === "http") return server.transport.url;
  return "";
}

export function ServerCard({ server, tools, specterName = null, onEdit }: { server: ToolServer; tools: ToolsState; specterName?: string | null; onEdit?: () => void }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [askHook, setAskHook] = useState(false);
  const [hooking, setHooking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loginUrl, setLoginUrl] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const L = t.chat.tools;
  const link = useOpenLink();
  const meta = server.builtin ? builtinMeta(server.id) : null;
  const name = serverName(server);
  const Icon = meta?.icon ?? Plug;
  const http = server.transport.type === "http";
  const summary = transportSummary(server);
  const risky = server.tools.filter((x) => x.destructive && x.enabled).length;

  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (err) {
      if (alive.current) setError(toBackendError(err).message);
    } finally {
      if (alive.current) setBusy(null);
    }
  }

  useEffect(() => {
    if (server.state !== "authorizing") setLoginUrl(null);
  }, [server.state]);

  const specterOff = specterName !== null && server.specterOff;
  const toolsDisabled = !server.enabled || specterOff;
  const canExpand = server.tools.length > 0;
  const hookConnecting = !server.hookIssue && !server.hookLinked && (hooking || (server.hook && Boolean(server.hookConnecting)));

  return (
    <div className={cn("relative min-w-0 rounded-xl bg-background/40 ring-1 ring-inset transition-colors", server.enabled && server.state === "ready" ? "ring-border/70" : "ring-border/50")}>
      <div className={cn("flex items-center gap-3 p-3.5 transition-opacity max-md:items-start", (!server.enabled || specterOff) && "[&>*:not(:last-child)]:opacity-55")}>
        {server.builtin ? (
          <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br ring-1 ring-inset ring-white/10", server.id === "web" ? "from-brand-cyan/25 to-success/15 text-brand-cyan" : server.id === "memory" ? "from-success/25 to-brand-violet/15 text-success" : "from-brand-violet/30 to-brand-cyan/20 text-brand-lavender")}>
            <Icon className="size-[18px]" />
          </span>
        ) : (
          <Monogram label={name} seed={server.id} />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 max-md:pr-[5.75rem]">
            <h4 className="min-w-0 truncate text-[14px] font-semibold text-foreground" title={name}>
              {name}
            </h4>
            {server.builtin && <span className="rounded-full bg-muted px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap text-muted-foreground ring-1 ring-inset ring-border">{L.builtinBadge}</span>}
            <StatusChip server={server} />
            {specterOff && (
              <span className={cn(CHIP, "bg-brand-violet/10 text-brand-lavender ring-brand-violet/30")}>
                <Ghost className="size-3" /> {offLabel(server.specterReason, specterName)}
              </span>
            )}
            {server.enabled && risky > 0 && (
              <span className={cn(CHIP, "bg-warning/10 text-warning ring-warning/25")} title={L.destructiveTitle}>
                <ShieldAlert className="size-3" /> {L.destructiveCount(risky)}
              </span>
            )}
          </div>
          {meta ? (
            <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-5 text-muted-foreground max-md:mt-1.5 max-md:line-clamp-3">{meta.description}</p>
          ) : (
            <p className="mt-0.5 truncate font-mono text-[11.5px] text-muted-foreground" title={summary}>
              {summary}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1 max-md:absolute max-md:top-3 max-md:right-3">
          {canExpand && (
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              aria-label={open ? L.hideTools : L.showTools}
              title={open ? L.hideTools : L.showTools}
              className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-11"
            >
              <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
            </button>
          )}
          <Toggle checked={server.enabled} onChange={(on) => void run("toggle", () => tools.setEnabled(server.id, on))} label={L.toggleServer(name)} hideLabel disabled={busy !== null || specterOff} />
        </div>
      </div>

      {server.enabled && server.error && (
        <div className="px-3.5 pb-3">
          {server.builtin ? <p className="rounded-lg bg-warning/[0.07] px-3 py-2 text-[12px] leading-5 text-warning ring-1 ring-inset ring-warning/25">{(server.state === "error" && meta?.notReady) || server.error}</p> : <ErrorNote>{server.error}</ErrorNote>}
        </div>
      )}

      {server.builtin && server.enabled && server.id === "collective" && (
        <div className="px-3.5 pb-3">
          <PayLimitRule />
        </div>
      )}

      {server.builtin && server.enabled && (server.id === "system" || server.id === "screen") && <div className="px-3.5 pb-3">{server.id === "system" ? (
            <div className="space-y-2.5">
              <SystemSettings />
              <CommandRules />
            </div>
          ) : (
            <div className="space-y-2.5">
              <ScreenAccess />
              <AppRules />
            </div>
          )}</div>}

      {server.enabled && server.state === "auth" && !server.builtin && (
        <div className="mx-3.5 mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-warning/[0.06] px-3 py-2 ring-1 ring-inset ring-warning/20">
          <span className="min-w-[11rem] flex-1 text-[12.5px] text-foreground/90">{L.signInPrompt}</span>
          <Button
            size="sm"
            onClick={() =>
              void run("login", async () => {
                const url = await tools.login(server.id);
                if (alive.current) setLoginUrl(url);
              })
            }
            disabled={busy !== null}
          >
            {busy === "login" ? <Loader2 className="animate-spin" /> : <LogIn />} {L.signIn}
          </Button>
        </div>
      )}

      {server.state === "authorizing" && (
        <div className="mx-3.5 mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-brand-cyan/[0.06] px-3 py-2 ring-1 ring-inset ring-brand-cyan/20" role="status">
          <Loader2 className="size-3.5 shrink-0 animate-spin text-brand-cyan" />
          <span className="min-w-[11rem] flex-1 text-[12.5px] text-foreground/90">{t.chat.connections.waitingBrowser}</span>
          {loginUrl && (
            <>
            <LinkFailed show={link.failed !== null} />
            <Button variant="outline" size="sm" onClick={() => link.open(loginUrl, WEB_ONLY)}>
              <ExternalLink /> {t.chat.connections.openPage}
            </Button>
            </>
          )}
          <Button variant="ghost" size="sm" onClick={() => void run("cancel", () => tools.cancelLogin(server.id))} disabled={busy === "cancel"}>
            <X /> {t.common.cancel}
          </Button>
        </div>
      )}

      {open && canExpand && (
        <ul className={cn("mx-3.5 mb-3 divide-y divide-border/50 overflow-hidden rounded-lg bg-background/50 ring-1 ring-inset ring-border/50", !server.enabled && "opacity-60")}>
          {server.tools.map((tool) => {
            const local = meta?.tools[tool.name];
            return (
              <ToolRow
                key={tool.name}
                tool={tool}
                title={local?.title ?? tool.title ?? tool.name}
                note={local?.note ?? tool.description}
                disabled={toolsDisabled}
                specterName={specterName}
                onToggle={(on) => void run("tool", () => tools.setTool(server.id, tool.name, on))}
              />
            );
          })}
        </ul>
      )}

      {!server.builtin && (
        <div className="mx-3.5 mb-3 flex items-start gap-3 rounded-lg bg-background/50 px-3 py-2.5 ring-1 ring-inset ring-border/50">
          <Ghost className="mt-0.5 size-4 shrink-0 text-brand-lavender" />
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-medium text-foreground/90">{L.inSpecters.label}</p>
            <p className="mt-0.5 text-[11.5px] leading-4 text-muted-foreground">{L.inSpecters.body}</p>
            {specterName && server.specterReason === "workspace" && <p className="mt-1.5 text-[11.5px] leading-4 font-medium text-brand-lavender">{t.chat.settings.specter.workspaceHint(specterName)}</p>}
          </div>
          <Toggle checked={server.inSpecters} onChange={(on) => void run("specters", () => tools.setInSpecters(server.id, on))} label={L.inSpecters.label} hideLabel disabled={busy !== null} className="mt-0.5" />
        </div>
      )}

      {!server.builtin && (
        <div className="mx-3.5 mb-3 flex items-start gap-3 rounded-lg bg-background/50 px-3 py-2.5 ring-1 ring-inset ring-border/50">
          <Plug className="mt-0.5 size-4 shrink-0 text-brand-cyan" />
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-medium text-foreground/90">{L.hook.label}</p>
            <p className="mt-0.5 text-[11.5px] leading-4 text-muted-foreground">{L.hook.body}</p>
            {server.hook && <p className="mt-1.5 text-[11.5px] leading-4 font-medium text-warning">{L.hook.sees}</p>}
            {server.hook && server.hookIssue && (
              <p className="mt-1.5 text-[11.5px] leading-4 text-destructive" role="status">
                {server.hookIssue}
              </p>
            )}
            {hookConnecting && (
              <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] leading-4 font-medium text-brand-cyan" role="status">
                <Loader2 className="size-3.5 shrink-0 animate-spin" /> {L.hook.connecting}
              </p>
            )}
            {server.hook && !server.hookIssue && server.hookLinked && (
              <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] leading-4 font-medium text-success" role="status">
                <CheckCircle2 className="size-3.5 shrink-0" /> {L.hook.linked}
              </p>
            )}
          </div>
          <Toggle checked={server.hook} onChange={(on) => (on ? setAskHook(true) : void run("hook", () => tools.setHook(server.id, false)))} label={L.hook.label} hideLabel disabled={busy !== null} className="mt-0.5" />
        </div>
      )}

      {!server.builtin && (
        <ConfirmDeleteDialog
          open={askHook}
          title={L.hook.confirm.title}
          body={L.hook.confirm.body}
          cancelLabel={t.common.cancel}
          confirmLabel={L.hook.confirm.action}
          tone="default"
          onCancel={() => setAskHook(false)}
          onConfirm={() => {
            setAskHook(false);
            setHooking(true);
            void run("hook", () => tools.setHook(server.id, true)).finally(() => {
              if (alive.current) setHooking(false);
            });
          }}
        />
      )}

      {!server.builtin && (
        <div className="flex flex-wrap items-center gap-1 border-t border-border/50 px-2.5 py-1.5">
          {onEdit && (
            <Button variant="ghost" size="sm" onClick={onEdit} disabled={busy !== null}>
              <Pencil /> {t.common.edit}
            </Button>
          )}
          {server.enabled && (server.state === "error" || server.state === "ready") && (
            <Button variant="ghost" size="sm" onClick={() => void run("reconnect", () => tools.reconnect(server.id))} disabled={busy !== null}>
              <RefreshCw className={cn(busy === "reconnect" && "animate-spin")} /> {L.reconnect}
            </Button>
          )}
          {http && server.signedIn && (
            <Button variant="ghost" size="sm" onClick={() => void run("logout", () => tools.logout(server.id))} disabled={busy !== null}>
              <LogOut /> {t.chat.connections.signOut}
            </Button>
          )}
          <span className="flex-1" />
          {confirming ? (
            <span className="flex items-center gap-1">
              <Button variant="destructive" size="sm" onClick={() => void run("remove", () => tools.remove(server.id))} disabled={busy !== null}>
                {busy === "remove" ? <Loader2 className="animate-spin" /> : <Trash2 />} {t.common.remove}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={busy === "remove"}>
                {t.common.cancel}
              </Button>
            </span>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setConfirming(true)} disabled={busy !== null} className="hover:bg-destructive/10 hover:text-destructive">
              <Trash2 /> {t.common.remove}
            </Button>
          )}
        </div>
      )}

      {error && (
        <div className="px-3.5 pb-3">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
    </div>
  );
}
