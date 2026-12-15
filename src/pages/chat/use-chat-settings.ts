import { useCallback, useEffect, useRef, useState } from "react";

import { api, type ChatSettings } from "@/lib/api";

export function useChatSettings({ codexConnected, onError }: { codexConnected: boolean; onError: (err: unknown) => void }) {
  const [settings, setSettings] = useState<ChatSettings | null>(null);
  const [codexNames, setCodexNames] = useState<Record<string, string>>({});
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
        .then((s) => !cancelled && setSettings(s))
        .catch((err) => !cancelled && errorRef.current(err));
    void load();
    const off = api.onChatSettings(() => void load());
    return () => {
      cancelled = true;
      void off.then((un) => un());
    };
  }, []);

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

  const update = useCallback(async (patch: Partial<ChatSettings>) => {
    const current = settingsRef.current;
    if (!current) return;
    try {
      setSettings(await api.saveChatSettings({ ...current, ...patch }));
    } catch (err) {
      errorRef.current(err);
    }
  }, []);

  return { settings, setSettings, settingsRef, codexNames, update };
}
