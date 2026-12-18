import { useState } from "react";
import { CheckCircle2, Download, ExternalLink, KeyRound, Loader2, LogIn, LogOut, Pencil, Plus, Trash2, X } from "lucide-react";

import { t } from "@/i18n";
import { toBackendError, type ApiProviderInfo } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import { providerLabel, type ApiConnections, type SubscriptionConnection } from "@/lib/use-connections";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConnectionForm, ProviderPicker } from "@/components/chat/connections/api-connection-form";
import { WEB_ONLY } from "@/components/chat/links";
import { LinkFailed, useOpenLink } from "@/components/chat/use-open-link";
import { InlineError } from "@/components/ui/inline-error";
import { EmptyHint, ErrorNote, Monogram, SuccessNote, WarningNote } from "@/components/chat/shared";

export function SubscriptionCard({
  conn,
  title,
  vendor,
  plan,
  description,
  loginLabel,
  selected,
}: {
  conn: SubscriptionConnection;
  title: string;
  vendor: string;
  plan: string;
  description: string;
  loginLabel: string;
  selected?: boolean;
}) {
  const L = t.chat.connections;
  const link = useOpenLink();
  const { status, task } = conn;
  const busy = task !== "idle";
  const account = status?.account ?? null;
  const action = !status ? (
    <span className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
      <Loader2 className="size-3.5 animate-spin" /> {L.checking}
    </span>
  ) : !status.installed ? (
    <Button size="sm" onClick={conn.install} disabled={busy}>
      {task === "installing" ? <Loader2 className="animate-spin" /> : <Download />}
      {task === "installing" ? L.installing : L.install}
    </Button>
  ) : !status.loggedIn ? (
    task === "login" ? null : (
      <Button size="sm" onClick={conn.login} disabled={busy}>
        <LogIn /> {loginLabel}
      </Button>
    )
  ) : (
    <Button variant="ghost" size="sm" onClick={conn.logout} disabled={busy}>
      {task === "logout" ? <Loader2 className="animate-spin" /> : <LogOut />} {L.signOut}
    </Button>
  );
  const summary = conn.connected ? [account, plan, status?.version ? `${vendor} ${status.version}` : null].filter(Boolean).join(" · ") : status && !status.installed ? L.installHint(description) : description;
  return (
    <div className={cn("min-w-0 rounded-xl bg-background/40 p-4 ring-1 ring-inset transition-colors", conn.connected && selected ? "ring-success/40" : "ring-border/60")}>
      <div className="flex items-center gap-3 max-md:flex-wrap max-md:items-start">
        <Monogram label={title} seed={conn.kind} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h4 className="text-[14px] font-semibold text-foreground">{title}</h4>
            {conn.connected ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-success ring-1 ring-inset ring-success/25">
                <CheckCircle2 className="size-3" /> {L.connected}
              </span>
            ) : status && !status.installed ? (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-muted-foreground ring-1 ring-inset ring-border">{L.notInstalled}</span>
            ) : status ? (
              <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-warning ring-1 ring-inset ring-warning/25">{L.signInRequired}</span>
            ) : null}
          </div>
          <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-5 text-muted-foreground [overflow-wrap:anywhere] max-md:line-clamp-none" title={summary}>
            {summary}
          </p>
        </div>
        <div className="shrink-0 max-md:basis-full max-md:pl-[3.25rem]">{action}</div>
      </div>
      {task === "installing" && (
        <p className="mt-3 flex items-center gap-2 rounded-lg bg-brand-cyan/[0.06] px-3 py-2 text-[12.5px] text-foreground/90 ring-1 ring-inset ring-brand-cyan/20" role="status">
          <Loader2 className="size-3.5 shrink-0 animate-spin text-brand-cyan" /> {L.installingNote(vendor)}
        </p>
      )}
      {task === "login" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-brand-cyan/[0.06] px-3 py-2 ring-1 ring-inset ring-brand-cyan/20" role="status">
          <Loader2 className="size-3.5 shrink-0 animate-spin text-brand-cyan" />
          <span className="min-w-[11rem] flex-1 text-[12.5px] text-foreground/90">{L.waitingBrowser}</span>
          {conn.loginUrl && (
            <>
            <LinkFailed show={link.failed !== null} />
            <Button variant="outline" size="sm" onClick={() => link.open(conn.loginUrl, WEB_ONLY)}>
              <ExternalLink /> {L.openPage}
            </Button>
            </>
          )}
          <Button variant="ghost" size="sm" onClick={conn.cancelLogin}>
            <X /> {t.common.cancel}
          </Button>
        </div>
      )}
      {conn.error && <ErrorNote className="mt-3">{conn.error}</ErrorNote>}
    </div>
  );
}

type Mode = { type: "list" } | { type: "pick" } | { type: "form"; provider: ApiProviderInfo };

export function ApiConnectionsSection({ apis }: { apis: ApiConnections }) {
  const L = t.chat.connections;
  const [mode, setMode] = useState<Mode>({ type: "list" });
  const [notice, setNotice] = useState<{ text: string; warning: boolean } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = apis.connections ?? [];
  const gateway = apis.gateway;
  const downloading = apis.modelsLoading && gateway?.downloading;

  async function remove(kind: string) {
    setConfirming(null);
    setRemoving(kind);
    setError(null);
    try {
      await apis.remove(kind);
      setNotice(null);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setRemoving(null);
    }
  }

  if (mode.type === "pick") {
    return <ProviderPicker providers={apis.providers} taken={new Set(list.map((c) => c.kind))} onCancel={() => setMode({ type: "list" })} onPick={(provider) => setMode({ type: "form", provider })} />;
  }
  if (mode.type === "form") {
    return (
      <div className="space-y-3">
        <ConnectionForm
          provider={mode.provider}
          existing={list.find((c) => c.kind === mode.provider.kind) ?? null}
          apis={apis}
          onBack={() => setMode({ type: "list" })}
          onDone={(message, warning = false) => {
            setNotice({ text: message, warning });
            setMode({ type: "list" });
          }}
        />
        {downloading && gateway && <GatewayProgress downloaded={gateway.downloaded} total={gateway.total} />}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {apis.connections === null && apis.loadError ? (
        <InlineError message={apis.loadError} onRetry={apis.reload} />
      ) : apis.connections === null ? (
        <div className="flex items-center gap-2 text-[12.5px] text-muted-foreground" role="status">
          <Loader2 className="size-3.5 animate-spin" /> {L.loading}
        </div>
      ) : list.length === 0 ? (
        <EmptyHint icon={KeyRound} title={L.emptyTitle} body={L.emptyBody} />
      ) : (
        <ul className="divide-y divide-border/60 overflow-hidden rounded-xl ring-1 ring-inset ring-border/60">
          {list.map((c) => {
            const provider = apis.providers.find((p) => p.kind === c.kind);
            const name = providerLabel(c.kind, c.label);
            const detail = [c.baseUrl, c.hasKey ? c.keyHint : c.local ? L.keyless : null].filter(Boolean).join(" · ");
            return (
              <li key={c.kind} className="flex items-center gap-3 bg-background/40 px-3.5 py-3">
                <Monogram label={name} seed={c.kind} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium text-foreground">{name}</p>
                  {detail && (
                    <p className="truncate font-mono text-[11.5px] text-muted-foreground" title={detail}>
                      {detail}
                    </p>
                  )}
                </div>
                {confirming === c.kind ? (
                  <span className="flex shrink-0 items-center gap-1">
                    <Button variant="destructive" size="sm" onClick={() => void remove(c.kind)}>
                      <Trash2 /> {t.common.remove}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirming(null)}>
                      {t.common.cancel}
                    </Button>
                  </span>
                ) : (
                  <span className="flex shrink-0 items-center gap-1">
                    {provider && (
                      <Button variant="ghost" size="sm" onClick={() => setMode({ type: "form", provider })} disabled={removing !== null} aria-label={L.editTitle(name)}>
                        <Pencil /> {t.common.edit}
                      </Button>
                    )}
                    <button
                      type="button"
                      onClick={() => setConfirming(c.kind)}
                      disabled={removing !== null}
                      aria-label={L.removeConnection(name)}
                      title={L.removeConnection(name)}
                      className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {removing === c.kind ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {notice && (notice.warning ? <WarningNote>{notice.text}</WarningNote> : <SuccessNote>{notice.text}</SuccessNote>)}
      {error && <ErrorNote>{error}</ErrorNote>}
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setNotice(null);
          setError(null);
          setMode({ type: "pick" });
        }}
      >
        <Plus /> {L.addConnection}
      </Button>
    </div>
  );
}

export function GatewayProgress({ downloaded, total }: { downloaded: number; total: number }) {
  const pct = total > 0 ? Math.min(100, Math.floor((downloaded / total) * 100)) : 0;
  const mb = (bytes: number) => formatInteger(Math.round(bytes / 1_048_576));
  return (
    <div className="space-y-2 rounded-xl bg-brand-cyan/[0.05] px-3.5 py-3 ring-1 ring-inset ring-brand-cyan/20" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t.chat.connections.gateway}>
      <div className="flex items-center justify-between gap-3 text-[12.5px]">
        <span className="flex min-w-0 items-center gap-2 text-foreground/90">
          <Loader2 className="size-3.5 shrink-0 animate-spin text-brand-cyan" /> <span className="truncate">{t.chat.connections.gateway}</span>
        </span>
        <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
          {t.chat.percent(pct)}
          {total > 0 ? ` · ${mb(downloaded)}/${mb(total)} MB` : ""}
        </span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-gradient-to-r from-brand-violet via-brand-cyan to-brand-pink transition-[width] duration-300" style={{ width: `${Math.max(3, pct)}%` }} />
      </div>
    </div>
  );
}
