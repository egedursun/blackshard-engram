import { useCallback, useEffect, useRef, useState } from "react";

import { api, toBackendError, type ServeConfig, type ServeCreatedKey, type ServeKeyLimits, type ServeStatus } from "@/lib/api";

export interface ServeState {
  status: ServeStatus | null;
  error: string | null;
  refresh: () => Promise<void>;
  configure: (config: ServeConfig) => Promise<ServeStatus>;
  createKey: (name: string, limits: ServeKeyLimits) => Promise<ServeCreatedKey>;
  updateKey: (id: string, limits: ServeKeyLimits) => Promise<void>;
  revokeKey: (id: string) => Promise<void>;
  forgetSpeaker: (id: string) => Promise<void>;
  setPerson: (id: string, personId: string | null) => Promise<void>;
  setKeep: (id: string, keep: boolean) => Promise<void>;
}

export function useServe(): ServeState {
  const [status, setStatus] = useState<ServeStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);

  const refresh = useCallback(() => {
    if (inFlight.current) return inFlight.current;
    const run = api
      .serveStatus()
      .then((next) => {
        setStatus(next);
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
    const unlisten = api.onServeStatus(() => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => void refresh(), 150);
    });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      void unlisten.then((fn) => fn()).catch(() => undefined);
    };
  }, [refresh]);

  const configure = useCallback(async (config: ServeConfig) => {
    const next = await api.serveConfigure(config);
    setStatus(next);
    return next;
  }, []);

  const createKey = useCallback(
    async (name: string, limits: ServeKeyLimits) => {
      const created = await api.serveKeyCreate(name, limits);
      await refresh();
      return created;
    },
    [refresh],
  );

  const updateKey = useCallback(async (id: string, limits: ServeKeyLimits) => {
    const updated = await api.serveKeyUpdate(id, limits);
    setStatus((current) => (current ? { ...current, keys: current.keys.map((k) => (k.id === id ? updated : k)) } : current));
  }, []);

  const revokeKey = useCallback(async (id: string) => {
    const keys = await api.serveKeyRevoke(id);
    setStatus((current) => (current ? { ...current, keys } : current));
  }, []);

  const forgetSpeaker = useCallback(async (id: string) => {
    const keys = await api.serveKeyForgetSpeaker(id);
    setStatus((current) => (current ? { ...current, keys } : current));
  }, []);

  const setPerson = useCallback(async (id: string, personId: string | null) => {
    const updated = await api.serveKeySetPerson(id, personId);
    setStatus((current) => (current ? { ...current, keys: current.keys.map((k) => (k.id === id ? updated : k)) } : current));
  }, []);

  const setKeep = useCallback(async (id: string, keep: boolean) => {
    const updated = await api.serveKeySetKeep(id, keep);
    setStatus((current) => (current ? { ...current, keys: current.keys.map((k) => (k.id === id ? updated : k)) } : current));
  }, []);

  return { status, error, refresh, configure, createKey, updateKey, revokeKey, forgetSpeaker, setPerson, setKeep };
}
