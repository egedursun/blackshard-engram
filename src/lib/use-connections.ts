import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { LANGUAGES, messagesFor, t } from "@/i18n";
import { api, toBackendError, type ApiConnection, type ApiModel, type ApiProviderInfo, type ChatProvider, type GatewayStatus, type SubscriptionStatus } from "@/lib/api";
import { useAction } from "@/lib/use-action";

type SubscriptionKind = "claude" | "codex" | "grok";
type SubscriptionTask = "idle" | "installing" | "login" | "logout";

export interface SubscriptionConnection {
  kind: SubscriptionKind;
  status: SubscriptionStatus | null;
  task: SubscriptionTask;
  loginUrl: string | null;
  error: string | null;
  connected: boolean;
  install: () => void;
  login: () => void;
  cancelLogin: () => void;
  logout: () => void;
}

const CALLS = {
  claude: { status: api.claudeStatus, install: api.claudeInstall, login: api.claudeLogin, cancel: api.claudeLoginCancel, logout: api.claudeLogout },
  codex: { status: api.codexStatus, install: api.codexInstall, login: api.codexLogin, cancel: api.codexLoginCancel, logout: api.codexLogout },
  grok: { status: api.grokStatus, install: api.grokInstall, login: api.grokLogin, cancel: api.grokLoginCancel, logout: api.grokLogout },
} as const;

function useSubscription(kind: SubscriptionKind): SubscriptionConnection {
  const calls = CALLS[kind];
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);
  const [task, setTask] = useState<SubscriptionTask>("idle");
  const [loginUrl, setLoginUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const polling = useRef<number | null>(null);
  const attempt = useRef(0);

  const refresh = useCallback(async () => {
    try {
      const next = await calls.status();
      setStatus(next);
      return next;
    } catch (err) {
      setError(toBackendError(err).message);
      return null;
    }
  }, [calls]);

  const stopPolling = useCallback(() => {
    attempt.current += 1;
    if (polling.current !== null) {
      window.clearInterval(polling.current);
      polling.current = null;
    }
  }, []);

  useEffect(() => {
    void refresh();
    let last = Date.now();
    const onFocus = () => {
      if (Date.now() - last < 30_000) return;
      last = Date.now();
      void refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      stopPolling();
    };
  }, [refresh, stopPolling]);

  const install = useCallback(() => {
    setTask("installing");
    setError(null);
    calls
      .install()
      .then(setStatus)
      .catch((err) => setError(toBackendError(err).message))
      .finally(() => setTask("idle"));
  }, [calls]);

  const login = useCallback(() => {
    stopPolling();
    const id = attempt.current;
    setTask("login");
    setError(null);
    setLoginUrl(null);
    calls
      .login()
      .then((url) => {
        if (attempt.current !== id) return;
        setLoginUrl(url);
        const started = Date.now();
        polling.current = window.setInterval(() => {
          void calls.status().catch(() => null).then((next) => {
            if (!next || attempt.current !== id) return;
            setStatus(next);
            if (next.loggedIn) {
              stopPolling();
              setTask("idle");
              setLoginUrl(null);
            } else if (Date.now() - started > 10 * 60_000) {
              stopPolling();
              setTask("idle");
              setLoginUrl(null);
              setError(t.chat.connections.loginTimeout);
              void calls.cancel().catch(() => undefined);
            }
          });
        }, 2000);
      })
      .catch((err) => {
        if (attempt.current !== id) return;
        setError(toBackendError(err).message);
        setTask("idle");
      });
  }, [calls, stopPolling]);

  const cancelLogin = useCallback(() => {
    stopPolling();
    setTask("idle");
    setLoginUrl(null);
    void calls.cancel().catch(() => undefined);
    void refresh();
  }, [calls, stopPolling, refresh]);

  const logout = useCallback(() => {
    setTask("logout");
    setError(null);
    calls
      .logout()
      .then(setStatus)
      .catch((err) => setError(toBackendError(err).message))
      .finally(() => setTask("idle"));
  }, [calls]);

  const connected = Boolean(status?.installed && status.loggedIn);
  return useMemo(() => ({ kind, status, task, loginUrl, error, connected, install, login, cancelLogin, logout }), [kind, status, task, loginUrl, error, connected, install, login, cancelLogin, logout]);
}

export interface ApiConnections {
  providers: ApiProviderInfo[];
  connections: ApiConnection[] | null;
  models: ApiModel[] | null;
  modelsLoading: boolean;
  modelsError: string | null;
  gateway: GatewayStatus | null;
  connected: boolean;
  loadError: string | null;
  reload: () => void;
  save: (kind: string, key: string | null, baseUrl: string | null) => Promise<void>;
  clearKey: (kind: string) => Promise<void>;
  remove: (kind: string) => Promise<void>;
  loadModels: (refresh?: boolean) => Promise<ApiModel[] | null>;
}

function useApiConnections(): ApiConnections {
  const [providers, setProviders] = useState<ApiProviderInfo[]>([]);
  const [connections, setConnections] = useState<ApiConnection[] | null>(null);
  const [models, setModels] = useState<ApiModel[] | null>(null);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [gateway, setGateway] = useState<GatewayStatus | null>(null);
  const inflight = useRef<Promise<ApiModel[] | null> | null>(null);
  const loading = useAction();
  const { run: runLoad } = loading;

  const reload = useCallback(() => {
    void runLoad(() => Promise.all([api.apiProviders().then(setProviders), api.apiConnections().then(setConnections)]));
  }, [runLoad]);

  useEffect(() => reload(), [reload]);

  useEffect(() => {
    if (!modelsLoading) return;
    const tick = () => void api.apiGatewayStatus().then(setGateway).catch(() => undefined);
    tick();
    const id = window.setInterval(tick, 700);
    return () => window.clearInterval(id);
  }, [modelsLoading]);

  const loadModels = useCallback((refresh = false) => {
    if (inflight.current) return inflight.current;
    setModelsLoading(true);
    setModelsError(null);
    const run = (async () => {
      try {
        const list = await api.apiModels(refresh);
        setModels(list);
        return list;
      } catch (err) {
        setModelsError(toBackendError(err).message);
        setModels(null);
        return null;
      } finally {
        inflight.current = null;
        setModelsLoading(false);
        void api.apiGatewayStatus().then(setGateway).catch(() => undefined);
      }
    })();
    inflight.current = run;
    return run;
  }, []);

  const save = useCallback(
    async (kind: string, key: string | null, baseUrl: string | null) => {
      const list = await api.apiConnectionSave(kind, key, baseUrl);
      setConnections(list);
      setModels(null);
    },
    [],
  );

  const clearKey = useCallback(async (kind: string) => {
    setConnections(await api.apiConnectionClearKey(kind));
    setModels(null);
  }, []);

  const remove = useCallback(async (kind: string) => {
    setConnections(await api.apiConnectionDelete(kind));
    setModels(null);
  }, []);

  const connected = (connections?.length ?? 0) > 0;
  const loadError = loading.error;
  return useMemo(() => ({ providers, connections, models, modelsLoading, modelsError, gateway, connected, loadError, reload, save, clearKey, remove, loadModels }), [providers, connections, models, modelsLoading, modelsError, gateway, connected, loadError, reload, save, clearKey, remove, loadModels]);
}

export interface ChatConnections {
  claude: SubscriptionConnection;
  codex: SubscriptionConnection;
  grok: SubscriptionConnection;
  apis: ApiConnections;
  ready: boolean;
  isConnected: (provider: ChatProvider) => boolean;
  anyConnected: boolean;
  firstConnected: ChatProvider | null;
}

export function useChatConnections(): ChatConnections {
  const claude = useSubscription("claude");
  const codex = useSubscription("codex");
  const grok = useSubscription("grok");
  const apis = useApiConnections();
  const ready = claude.status !== null && codex.status !== null && grok.status !== null && (apis.connections !== null || apis.loadError !== null);
  return useMemo(() => {
    const isConnected = (p: ChatProvider) => (p === "claude" ? claude.connected : p === "codex" ? codex.connected : p === "grok" ? grok.connected : apis.connected);
    const order: ChatProvider[] = ["claude", "codex", "grok", "api"];
    const firstConnected = order.find(isConnected) ?? null;
    return { claude, codex, grok, apis, ready, isConnected, anyConnected: firstConnected !== null, firstConnected };
  }, [claude, codex, grok, apis, ready]);
}

export const PROVIDER_LABEL: Record<ChatProvider, string> = { claude: "Claude Code", codex: "Codex", grok: "Grok Build", api: "API" };

export function sessionTitle(title: string): string {
  return LANGUAGES.some((l) => messagesFor(l.code).chat.page.newChat === title) ? t.chat.page.newChat : title;
}

export function providerLabel(kind: string, label: string): string {
  return kind === "compatible" ? t.chat.connections.compatibleProvider : label;
}

export function shortModelName(provider: ChatProvider, settings: { model: string; codexModel: string; grokModel?: string; apiModel: string }, apiModels?: ApiModel[] | null, codexName?: string | null, grokDefault?: string | null): string {
  if (provider === "claude") {
    const m = /^claude-([a-z]+)-(\d+)(?:-(\d+))?$/.exec(settings.model);
    if (!m) return settings.model;
    return `${m[1].charAt(0).toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ""}`;
  }
  if (provider === "codex") return codexName ?? (settings.codexModel || "Codex");
  if (provider === "grok") return settings.grokModel || grokDefault || "Grok";
  const found = apiModels?.find((x) => x.id === settings.apiModel);
  if (found) return found.name;
  return settings.apiModel ? (settings.apiModel.split("/").pop() ?? settings.apiModel) : t.chat.connections.noModel;
}
