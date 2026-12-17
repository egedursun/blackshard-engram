import { useCallback, useEffect, useMemo, useState } from "react";

import { api, toBackendError, type ChatSession, type InspectedSpecter, type Prestige, type TalkMessage, type TalkThreadView } from "@/lib/api";

export type ThreadState = {
  view: TalkThreadView | null;
  specters: InspectedSpecter[] | null;
  chosen: string[];
  price: number;
  online: boolean;
  error: string | null;
  byChat: Map<string, TalkMessage>;
  standing: Prestige | null | undefined;
  choose: (ids: string[]) => void;
  reload: () => void;
};

export function useThread(session: ChatSession | null): ThreadState | null {
  const sessionId = session?.thread ? session.id : null;
  const kind = session?.thread ?? null;
  const peer = session?.peer ?? null;
  const [view, setView] = useState<TalkThreadView | null>(null);
  const [specters, setSpecters] = useState<InspectedSpecter[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [standing, setStanding] = useState<Prestige | null | undefined>(undefined);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    setView(null);
    setSpecters(null);
    setError(null);
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    api.collectiveThread(sessionId).then(
      (v) => live && setView(v),
      (err) => live && setError(toBackendError(err).message),
    );
    return () => {
      live = false;
    };
  }, [sessionId, tick]);

  useEffect(() => {
    if (!sessionId || kind !== "h2a" || !peer) return;
    let live = true;
    api.collectiveInspect([peer]).then(
      (r) => live && setSpecters(r.people[0]?.found ? r.people[0].specters : []),
      (err) => {
        if (!live) return;
        setSpecters([]);
        setError(toBackendError(err).message);
      },
    );
    return () => {
      live = false;
    };
  }, [sessionId, kind, peer, tick]);

  useEffect(() => {
    setStanding(undefined);
    if (!sessionId || kind !== "in" || !peer) return;
    let live = true;
    api.collectiveCallersStanding([peer]).then(
      (list) => live && setStanding(list.find((c) => c.peer === peer)?.standing ?? null),
      () => live && setStanding(undefined),
    );
    return () => {
      live = false;
    };
  }, [sessionId, kind, peer]);

  useEffect(() => {
    if (!sessionId) return;
    const off = api.onCollectiveThreads(reload);
    return () => void off.then((f) => f());
  }, [sessionId, reload]);

  const chosen = useMemo(() => {
    const wanted = view?.thread.specters ?? [];
    return specters ? wanted.filter((id) => specters.some((s) => s.id === id)) : wanted;
  }, [view, specters]);

  const choose = useCallback(
    (ids: string[]) => {
      if (!sessionId) return;
      setView((v) => (v ? { ...v, thread: { ...v.thread, specters: ids } } : v));
      api.collectiveThreadSpecters(sessionId, ids).catch((err) => setError(toBackendError(err).message));
    },
    [sessionId],
  );

  const byChat = useMemo(() => new Map((view?.messages ?? []).filter((m) => m.chatMessage).map((m) => [m.chatMessage as string, m])), [view]);
  const price = useMemo(() => Math.max(0, ...(specters ?? []).filter((s) => chosen.includes(s.id)).map((s) => s.price_micro)), [specters, chosen]);
  const online = (specters ?? []).some((s) => s.online);

  if (!sessionId) return null;
  return { view, specters, chosen, price, online, error, byChat, standing, choose, reload };
}
