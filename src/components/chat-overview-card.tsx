import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, CircleDashed, MessageCircleHeart, Network } from "lucide-react";

import { t } from "@/i18n";
import { api, type ApiConnection, type ChatOverview, type ChatSettings, type ServeStatus, type SubscriptionStatus, type ToolServer } from "@/lib/api";
import { cn } from "@/lib/utils";
import { PROVIDER_LABEL, sessionTitle } from "@/lib/use-connections";
import { useServe } from "@/lib/use-serve";
import { serverName } from "@/lib/use-tools";
import { formatInteger, formatRelative } from "@/lib/format";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { SectionLoadError } from "@/components/ui/load-error";
import { useAction } from "@/lib/use-action";

function ApiLine({ status }: { status: ServeStatus }) {
  const L = t.chat.overview;
  const { enabled, openai, mcp, port } = status.config;
  const none = !openai && !mcp;
  const apiOnly = openai && !mcp && status.blocker !== null;
  const tone = !enabled ? "off" : status.error ? "error" : !status.running ? "off" : none || apiOnly ? "blocked" : "ok";
  const services = openai && mcp ? L.apiServices.both : openai ? L.apiServices.openai : L.apiServices.mcp;
  const text = !enabled ? L.apiOff : status.error ? L.apiError : !status.running ? L.apiOff : none ? L.apiNoService : apiOnly ? L.apiBlocked : L.apiRunning(services, `127.0.0.1:${port}`, t.chat.settings.server.requests(status.requests));
  return (
    <div className="flex min-w-0 items-center gap-2 text-[12.5px]">
      <Network className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="shrink-0 text-muted-foreground">{L.api}</span>
      <span className={cn("size-1.5 shrink-0 rounded-full", tone === "ok" ? "bg-success" : tone === "blocked" ? "bg-warning" : tone === "error" ? "bg-destructive" : "bg-muted-foreground/50")} aria-hidden="true" />
      <span className={cn("min-w-0 truncate", tone === "ok" ? "text-foreground/90" : tone === "off" ? "text-muted-foreground" : "text-foreground/85")}>{text}</span>
    </div>
  );
}

export function ChatOverviewCard({ onOpen }: { onOpen: () => void }) {
  const [overview, setOverview] = useState<ChatOverview | null>(null);
  const serve = useServe();
  const [tools, setTools] = useState<ToolServer[] | null>(null);
  const [state, setState] = useState<{ claude: SubscriptionStatus | null; codex: SubscriptionStatus | null; grok: SubscriptionStatus | null; apis: ApiConnection[]; settings: ChatSettings | null } | null>(null);

  const load = useAction();
  const { run } = load;
  const alive = useRef(true);

  const reload = useCallback(() => {
    void run(() =>
      Promise.all([
        api.chatOverview().then((o) => alive.current && setOverview(o)),
        api.toolsList().then((list) => alive.current && setTools(list)),
        Promise.all([api.claudeStatus(), api.codexStatus(), api.grokStatus(), api.apiConnections(), api.chatSettings()]).then(([claude, codex, grok, apis, settings]) => alive.current && setState({ claude, codex, grok, apis, settings })),
      ]),
    );
  }, [run]);

  useEffect(() => {
    alive.current = true;
    reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);

  const linked = state
    ? [
        state.claude?.installed && state.claude.loggedIn ? "claude" : null,
        state.codex?.installed && state.codex.loggedIn ? "codex" : null,
        state.grok?.installed && state.grok.loggedIn ? "grok" : null,
        state.apis.length > 0 ? "api" : null,
      ].filter((x): x is "claude" | "codex" | "grok" | "api" => x !== null)
    : [];
  const selected = state?.settings?.provider ?? "claude";
  const L = t.chat.overview;
  const activeServers = (tools ?? []).filter((s) => s.enabled);
  const toolCount = activeServers.filter((s) => s.builtin || s.state === "ready").reduce((n, s) => n + s.tools.filter((x) => x.enabled).length, 0);
  const connected = linked.includes(selected);
  const description = !state
    ? load.error
      ? null
      : L.checking
    : connected
      ? L.connected
      : linked.length > 0
        ? L.selectedNotConnected(PROVIDER_LABEL[selected])
        : L.connectPrompt;

  return (
    <Section
      title={L.title}
      description={description}
      actions={
        <button type="button" onClick={onOpen} className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] text-muted-foreground outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {t.common.open} <ArrowRight className="size-3.5" />
        </button>
      }
    >
      <div className="space-y-4">
        <SectionLoadError error={load.error} stale={state !== null} onRetry={reload} className="mb-0" />
        {state && (
        <div className="flex items-center gap-2 text-[13px]">
          {connected ? <CheckCircle2 className="size-4 text-success" /> : <CircleDashed className="size-4 text-muted-foreground" />}
          <span className="text-foreground/90">
            {connected ? L.talkingVia(PROVIDER_LABEL[selected]) : linked.length > 0 ? L.linked(linked.map((l) => PROVIDER_LABEL[l]).join(", ")) : L.noModel}
            {connected && linked.length > 1 && <span className="text-muted-foreground"> · {L.alsoLinked(linked.filter((l) => l !== selected).map((l) => PROVIDER_LABEL[l]).join(", "))}</span>}
          </span>
        </div>
        )}
        <dl className="grid grid-cols-3 gap-2">
          <div className="rounded-lg bg-background/40 px-2.5 py-2 ring-1 ring-inset ring-border/60">
            <dt className="text-[11.5px] text-muted-foreground">{L.chats}</dt>
            <dd className="text-[17px] leading-6 font-semibold tabular-nums text-foreground">{overview ? formatInteger(overview.sessions) : "—"}</dd>
          </div>
          <div className="rounded-lg bg-background/40 px-2.5 py-2 ring-1 ring-inset ring-border/60">
            <dt className="text-[11.5px] text-muted-foreground">{L.messages}</dt>
            <dd className="text-[17px] leading-6 font-semibold tabular-nums text-foreground">{overview ? formatInteger(overview.messages) : "—"}</dd>
          </div>
          <div className="rounded-lg bg-background/40 px-2.5 py-2 ring-1 ring-inset ring-border/60">
            <dt className="text-[11.5px] text-muted-foreground">{L.tools}</dt>
            <dd className="text-[17px] leading-6 font-semibold tabular-nums text-foreground">{tools ? formatInteger(toolCount) : "—"}</dd>
          </div>
        </dl>
        {tools && (
          <div className="flex flex-wrap gap-1.5" aria-label={L.activeTools}>
            {activeServers.length === 0 ? (
              <Text variant="caption">{L.allToolsOff}</Text>
            ) : (
              activeServers.map((s) => {
                const ok = s.builtin ? s.state !== "error" || s.tools.some((x) => x.enabled && x.name === "web_fetch") : s.state === "ready";
                return (
                  <span key={s.id} className="inline-flex items-center gap-1.5 rounded-md bg-background/40 px-2 py-0.5 text-[11.5px] text-foreground/80 ring-1 ring-inset ring-border/60">
                    <span className={cn("size-1.5 rounded-full", ok ? "bg-success" : s.state === "connecting" ? "bg-brand-cyan" : "bg-warning")} />
                    {serverName(s)}
                  </span>
                );
              })
            )}
          </div>
        )}
        {serve.status && <ApiLine status={serve.status} />}
        {overview?.latest ? (
          <button type="button" onClick={onOpen} className="flex w-full cursor-pointer items-start gap-3 rounded-xl bg-background/30 p-3 text-left ring-1 ring-inset ring-border/60 outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring">
            <MessageCircleHeart className="mt-0.5 size-4 shrink-0 text-brand-lavender" />
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-medium text-foreground/90">{sessionTitle(overview.latest.title)}</span>
              <span className="block truncate text-[12px] text-muted-foreground">{overview.latest.preview ?? t.chat.page.noMessagesYet}</span>
              <span className="block text-[11px] text-muted-foreground/80">{formatRelative(overview.latest.updatedAt)}</span>
            </span>
          </button>
        ) : (
          overview && <Text variant="caption">{L.emptyLatest}</Text>
        )}
      </div>
    </Section>
  );
}
