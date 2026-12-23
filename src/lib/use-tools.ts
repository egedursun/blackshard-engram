import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { t } from "@/i18n";
import { api, toBackendError, type ToolServer, type ToolServerInput, type ToolTestResult } from "@/lib/api";

export interface ToolLabel {
  server: string;
  title: string;
  builtin: boolean;
}

export interface ToolsState {
  servers: ToolServer[] | null;
  error: string | null;
  documentsEnabled: boolean;
  activeCount: number;
  setEnabled: (id: string, enabled: boolean) => Promise<void>;
  setTool: (id: string, tool: string, enabled: boolean) => Promise<void>;
  setInSpecters: (id: string, on: boolean) => Promise<void>;
  setHook: (id: string, on: boolean) => Promise<void>;
  save: (input: ToolServerInput) => Promise<ToolServer>;
  test: (input: ToolServerInput) => Promise<ToolTestResult>;
  remove: (id: string) => Promise<void>;
  reconnect: (id: string) => Promise<void>;
  login: (id: string) => Promise<string>;
  cancelLogin: (id: string) => Promise<void>;
  logout: (id: string) => Promise<void>;
  labelFor: (name: string) => ToolLabel | null;
}

function builtinToolTitle(name: string): string | undefined {
  return (t.chat.toolTitles as Record<string, string>)[name];
}

export function serverName(server: Pick<ToolServer, "id" | "name" | "builtin">): string {
  if (server.builtin && server.id === "memory") return t.chat.tools.builtin.memory.name;
  if (server.builtin && server.id === "documents") return t.chat.tools.builtin.documents.name;
  if (server.builtin && server.id === "artifacts") return t.chat.tools.builtin.artifacts.name;
  if (server.builtin && server.id in t.chat.tools.builtin) return (t.chat.tools.builtin as Record<string, { name: string }>)[server.id].name;
  if (server.builtin && server.id === "web") return t.chat.tools.builtin.web.name;
  return server.name;
}

export function useTools(): ToolsState {
  const [servers, setServers] = useState<ToolServer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);

  const refresh = useCallback(() => {
    if (inFlight.current) return inFlight.current;
    const run = api
      .toolsList()
      .then((list) => {
        setServers(list);
        setError(null);
      })
      .catch((err) => setError(toBackendError(err).message))
      .finally(() => {
        inFlight.current = null;
      });
    inFlight.current = run;
    return run;
  }, []);

  useEffect(() => {
    void refresh();
    let timer: number | null = null;
    const later = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => void refresh(), 150);
    };
    const unlisten = api.onToolsChanged(later);
    const unlistenSettings = api.onChatSettings(later);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      void unlisten.then((fn) => fn()).catch(() => undefined);
      void unlistenSettings.then((fn) => fn()).catch(() => undefined);
    };
  }, [refresh]);

  const busy = servers?.some((s) => s.enabled && (s.state === "connecting" || s.state === "authorizing")) ?? false;
  useEffect(() => {
    if (!busy) return;
    const id = window.setInterval(() => void refresh(), 1500);
    return () => window.clearInterval(id);
  }, [busy, refresh]);

  const apply = useCallback(async (run: () => Promise<ToolServer[]>) => {
    try {
      setServers(await run());
      setError(null);
    } catch (err) {
      const message = toBackendError(err).message;
      await refresh();
      setError(message);
      throw err;
    }
  }, [refresh]);

  const setEnabled = useCallback(
    async (id: string, on: boolean) => {
      setServers((list) => list?.map((s) => (s.id === id ? { ...s, enabled: on, state: on ? (s.builtin ? "ready" : "connecting") : "idle" } : s)) ?? list);
      await apply(() => api.toolsSetEnabled(id, on));
    },
    [apply],
  );

  const setTool = useCallback(
    async (id: string, tool: string, on: boolean) => {
      setServers((list) => list?.map((s) => (s.id === id ? { ...s, tools: s.tools.map((x) => (x.name === tool ? { ...x, enabled: on } : x)) } : s)) ?? list);
      await apply(() => api.toolsSetTool(id, tool, on));
    },
    [apply],
  );

  const setInSpecters = useCallback(
    async (id: string, on: boolean) => {
      setServers((list) => list?.map((s) => (s.id === id ? { ...s, inSpecters: on } : s)) ?? list);
      await apply(() => api.toolsSetInSpecters(id, on));
    },
    [apply],
  );
  const setHook = useCallback(
    async (id: string, on: boolean) => {
      setServers((list) => list?.map((s) => (s.id === id ? { ...s, hook: on } : s)) ?? list);
      await apply(() => api.toolsSetHook(id, on));
    },
    [apply],
  );
  const save = useCallback(
    async (input: ToolServerInput) => {
      const saved = await api.toolsSave(input);
      setServers((list) => (list ? (list.some((s) => s.id === saved.id) ? list.map((s) => (s.id === saved.id ? saved : s)) : [...list, saved]) : [saved]));
      return saved;
    },
    [],
  );

  const remove = useCallback((id: string) => apply(() => api.toolsDelete(id)), [apply]);
  const reconnect = useCallback((id: string) => apply(() => api.toolsReconnect(id)), [apply]);
  const cancelLogin = useCallback((id: string) => apply(() => api.toolsLoginCancel(id)), [apply]);
  const logout = useCallback((id: string) => apply(() => api.toolsLogout(id)), [apply]);
  const login = useCallback(
    async (id: string) => {
      setServers((list) => list?.map((s) => (s.id === id ? { ...s, state: "authorizing", error: null } : s)) ?? list);
      try {
        return await api.toolsLogin(id);
      } catch (err) {
        await refresh();
        throw err;
      }
    },
    [refresh],
  );

  const labels = useMemo(() => {
    const map = new Map<string, ToolLabel>();
    for (const server of servers ?? []) {
      for (const tool of server.tools) {
        const key = tool.exposed || tool.name;
        map.set(key, { server: serverName(server), title: server.builtin ? (builtinToolTitle(tool.name) ?? tool.title ?? tool.name) : (tool.title ?? tool.name), builtin: server.builtin });
      }
    }
    return map;
  }, [servers]);

  const labelFor = useCallback((name: string) => labels.get(name) ?? null, [labels]);
  const documentsEnabled = useMemo(() => {
    const docs = servers?.find((s) => s.id === "documents");
    return docs ? docs.enabled && docs.tools.some((x) => x.name === "doc_read" && x.enabled) : true;
  }, [servers]);
  const activeCount = useMemo(() => (servers ?? []).filter((s) => s.enabled && (s.builtin || s.state === "ready")).reduce((n, s) => n + s.tools.filter((x) => x.enabled).length, 0), [servers]);

  return useMemo(
    () => ({ servers, error, documentsEnabled, activeCount, setEnabled, setTool, setInSpecters, setHook, save, test: api.toolsTest, remove, reconnect, login, cancelLogin, logout, labelFor }),
    [servers, error, documentsEnabled, activeCount, setEnabled, setTool, setInSpecters, setHook, save, remove, reconnect, login, cancelLogin, logout, labelFor],
  );
}
