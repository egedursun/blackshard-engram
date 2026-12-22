import { useCallback, useEffect, useRef, useState } from "react";

import { api, toBackendError, type ChatSettings } from "@/lib/api";

export function useChatSettings({ codexConnected, grokConnected, onError }: { codexConnected: boolean; grokConnected: boolean; onError: (err: unknown) => void }) {
  const [settings, setSettings] = useState<ChatSettings | null>(null);
  const [codexNames, setCodexNames] = useState<Record<string, string>>({});
  const [grokDefault, setGrokDefault] = useState<string | null>(null);
  const grokLoaded = useRef(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const codexLoaded = useRef(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const errorRef = useRef(onError);
  errorRef.current = onError;

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .chatSettings()
        .then((s) => {
          if (cancelled) return;
          setSettings(s);
          setLoadError(null);
        })
        .catch((err) => !cancelled && setLoadError(toBackendError(err).message));
    void load();
    const off = api.onChatSettings(() => void load());
    return () => {
      cancelled = true;
      void off.then((un) => un());
    };
  }, [attempt]);

  const provider = settings?.provider ?? "claude";
  useEffect(() => {
    if (provider !== "codex" || !codexConnected || codexLoaded.current) return;
    codexLoaded.current = true;
    api
      .codexModels()
      .then((list) => setCodexNames(Object.fromEntries(list.map((m) => [m.id, m.name]))))
      .catch(() => {
        codexLoaded.current = false;
      });
  }, [provider, codexConnected]);

  useEffect(() => {
    if (provider !== "grok" || !grokConnected || grokLoaded.current) return;
    grokLoaded.current = true;
    api
      .grokModels()
      .then((list) => setGrokDefault((list.find((m) => m.default) ?? list[0])?.id ?? null))
      .catch(() => {
        grokLoaded.current = false;
      });
  }, [provider, grokConnected]);

  const update = useCallback(async (patch: Partial<ChatSettings>) => {
    const current = settingsRef.current;
    if (!current) return;
    try {
      setSettings(await api.saveChatSettings({ ...current, ...patch }));
    } catch (err) {
      errorRef.current(err);
    }
  }, []);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  return { settings, setSettings, settingsRef, codexNames, grokDefault, update, loadError, reload };
}
