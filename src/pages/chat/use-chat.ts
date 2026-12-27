import { useCallback, useEffect, useRef, useState } from "react";

import { api, toBackendError, type ArtifactFocus, type ChatMessage, type ChatSession, type ChatTab, type RewindMode, type Rewound } from "@/lib/api";
import { usePersistentState } from "@/lib/use-persistent-state";
import { isFreshOwnChat, mergeMessages, upsertMessage } from "./helpers";
import { forgetDraft } from "@/components/chat/composer-drafts";
import { markChatRead } from "@/lib/chat-unread";

const SESSION_PAGE = 40;

export function useChat({ profileId, query, tab, onTurnDone, onReveal }: { profileId: string; query: string; tab: ChatTab; onTurnDone: (message: ChatMessage) => void; onReveal: () => void }) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [nextSessions, setNextSessions] = useState<number | null>(null);
  const [sessionTotal, setSessionTotal] = useState<number | null>(null);
  const [listedFor, setListedFor] = useState<{ tab: ChatTab; query: string } | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<ChatSession | null>(null);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  const loadedSessions = useRef(0);
  const queryRef = useRef(query);
  queryRef.current = query;
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const loadingMore = useRef(false);
  const [activeId, setActiveId] = usePersistentState<string | null>(`blackshard.chat.${profileId}`, null, (v): v is string | null => v === null || typeof v === "string");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState<Set<string>>(() => new Set());
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeRef = useRef<string | null>(activeId);
  activeRef.current = activeId;
  const busy = useRef(false);
  const hooks = useRef({ onTurnDone, onReveal });
  hooks.current = { onTurnDone, onReveal };

  const fail = useCallback((err: unknown) => setError(toBackendError(err).message), []);

  const read = useCallback(async (id: string) => {
    if (document.visibilityState !== "visible") return;
    await markChatRead(id);
    setSessions((list) => list.map((s) => (s.id === id && s.unread ? { ...s, unread: false } : s)));
  }, []);

  useEffect(() => {
    if (activeId) void read(activeId);
    const visible = () => {
      if (activeRef.current) void read(activeRef.current);
    };
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, [activeId, read]);

  const refreshSessions = useCallback(async () => {
    const asked = queryRef.current;
    try {
      const shown = tabRef.current;
      const page = await api.chatSessionsPage(asked.trim() || null, 0, Math.max(SESSION_PAGE, loadedSessions.current), shown);
      if (queryRef.current !== asked || tabRef.current !== shown) return;
      loadedSessions.current = page.items.length;
      setSessions(page.items);
      setNextSessions(page.nextOffset);
      if (!asked.trim()) setSessionTotal(page.total);
      setSessionsLoaded(true);
      setListedFor({ tab: shown, query: asked });
      setListError(null);
    } catch (err) {
      setListError(toBackendError(err).message);
    }
  }, []);

  const moreSessions = useCallback(async () => {
    if (loadingMore.current || nextSessions === null) return;
    loadingMore.current = true;
    const asked = queryRef.current;
    try {
      const shown = tabRef.current;
      const page = await api.chatSessionsPage(asked.trim() || null, nextSessions, SESSION_PAGE, shown);
      if (queryRef.current !== asked || tabRef.current !== shown) return;
      setSessions((list) => {
        const merged = [...list, ...page.items.filter((s) => !list.some((o) => o.id === s.id))];
        loadedSessions.current = merged.length;
        return merged;
      });
      setNextSessions(page.nextOffset);
    } catch (err) {
      fail(err);
    } finally {
      loadingMore.current = false;
    }
  }, [fail, nextSessions]);

  useEffect(() => {
    loadedSessions.current = 0;
    const timer = window.setTimeout(() => void refreshSessions(), query ? 180 : 0);
    return () => window.clearTimeout(timer);
  }, [refreshSessions, query, tab]);

  useEffect(() => {
    const off = api.onCollectiveThreads(() => void refreshSessions());
    return () => void off.then((f) => f());
  }, [refreshSessions]);

  useEffect(() => {
    let cancelled = false;
    api
      .chatRunning()
      .then((ids) => {
        if (cancelled || ids.length === 0) return;
        setStreaming((set) => new Set([...set, ...ids]));
      })
      .catch((err) => !cancelled && fail(err));
    return () => {
      cancelled = true;
    };
  }, [fail]);

  useEffect(() => {
    if (!activeId) {
      setActiveSession(null);
      return;
    }
    const loaded = sessions.find((s) => s.id === activeId);
    if (loaded) {
      setActiveSession(loaded);
      return;
    }
    if (!sessionsLoaded) return;
    let cancelled = false;
    api.chatGetSession(activeId).then(
      (found) => {
        if (cancelled) return;
        if (found) setActiveSession(found);
        else setActiveId(null);
      },
      (err) => !cancelled && fail(err),
    );
    return () => {
      cancelled = true;
    };
  }, [sessions, sessionsLoaded, activeId, setActiveId, fail]);

  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setMessages((list) => list.filter((m) => m.sessionId === activeId));
    setLoading(true);
    api
      .chatMessages(activeId)
      .then((list) => {
        if (cancelled) return;
        setMessages((local) => mergeMessages(local, list, activeId));
        if (list.length > 0) hooks.current.onReveal();
      })
      .catch((err) => !cancelled && fail(err))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [activeId, fail]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    api
      .onChatMessage((incoming) => {
        if (incoming.sessionId === activeRef.current) setMessages((list) => upsertMessage(list, incoming));
        const live = incoming.status === "streaming";
        setStreaming((set) => {
          if (set.has(incoming.sessionId) === live) return set;
          const next = new Set(set);
          if (live) next.add(incoming.sessionId);
          else next.delete(incoming.sessionId);
          return next;
        });
        if (!live) {
          const open = incoming.role === "assistant" && incoming.sessionId === activeRef.current;
          void (open ? read(incoming.sessionId) : Promise.resolve()).then(() => refreshSessions());
          if (open) hooks.current.onTurnDone(incoming);
        }
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [refreshSessions, read]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    api
      .onChatSession((updated) => {
        setSessions((list) => list.map((s) => (s.id === updated.id ? { ...s, ...updated } : s)));
        setActiveSession((current) => (current && current.id === updated.id ? { ...current, ...updated } : current));
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    api
      .onChatSessions(() => void refreshSessions())
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [refreshSessions]);

  const createSession = useCallback(async (): Promise<string | null> => {
    try {
      const created = await api.createChatSession();
      setSessions((list) => [created, ...list.filter((s) => s.id !== created.id)]);
      setSessionTotal((n) => (n === null ? n : n + 1));
      activeRef.current = created.id;
      setActiveId(created.id);
      return created.id;
    } catch (err) {
      fail(err);
      return null;
    }
  }, [fail, setActiveId]);

  const ensureSession = useCallback(async () => activeRef.current ?? createSession(), [createSession]);

  const newChat = useCallback(() => {
    api.chatEmptySession().then(
      (empty) => {
        if (empty && isFreshOwnChat(empty)) {
          setSessions((list) => (list.some((s) => s.id === empty.id) ? list : [empty, ...list]));
          setActiveId(empty.id);
        } else void createSession();
      },
      (err) => fail(err),
    );
  }, [setActiveId, createSession, fail]);

  const running = messages.some((m) => m.status === "streaming");
  const runningRef = useRef(running);
  runningRef.current = running;

  const send = useCallback(
    async (text: string, attachments: string[], artifact?: ArtifactFocus): Promise<boolean> => {
      if (busy.current || runningRef.current) return false;
      busy.current = true;
      setSending(true);
      try {
        const sid = await ensureSession();
        if (!sid) return false;
        setError(null);
        hooks.current.onReveal();
        const result = await api.chatSend(sid, text, attachments, artifact);
        if (activeRef.current === sid) {
          setMessages((list) => {
            const own = list.filter((m) => m.sessionId === sid);
            const local = own.find((m) => m.id === result.assistant.id);
            return [...own.filter((m) => m.id !== result.user.id && m.id !== result.assistant.id), result.user, local ?? result.assistant].sort((a, b) => a.seq - b.seq);
          });
        }
        setSessions((list) => [result.session, ...list.filter((s) => s.id !== sid)]);
        return true;
      } catch (err) {
        fail(err);
        return false;
      } finally {
        busy.current = false;
        setSending(false);
      }
    },
    [ensureSession, fail],
  );

  const retry = useCallback(
    async (message: ChatMessage, restoreFiles = true) => {
      if (busy.current || runningRef.current) return;
      busy.current = true;
      setError(null);
      hooks.current.onReveal();
      try {
        const fresh = await api.chatRetry(message.id, restoreFiles);
        if (activeRef.current !== message.sessionId) return;
        setMessages((list) => {
          const local = list.find((m) => m.id === fresh.id);
          return [...list.filter((m) => m.sessionId === message.sessionId && m.seq < message.seq && m.id !== fresh.id), local ?? fresh];
        });
      } catch (err) {
        fail(err);
      } finally {
        busy.current = false;
      }
    },
    [fail],
  );

  const rewind = useCallback(
    async (message: ChatMessage, mode: RewindMode): Promise<Rewound | null> => {
      if (busy.current || runningRef.current) return null;
      busy.current = true;
      setError(null);
      try {
        const done = await api.chatRewind(message.id, mode);
        if (mode !== "files" && activeRef.current === message.sessionId) {
          setMessages((list) => list.filter((m) => m.sessionId !== message.sessionId || m.seq < message.seq));
        }
        return done;
      } catch (err) {
        fail(err);
        return null;
      } finally {
        busy.current = false;
      }
    },
    [fail],
  );

  const stop = useCallback(() => {
    const sid = activeRef.current;
    if (sid) api.chatStop(sid).catch(fail);
  }, [fail]);

  const rename = useCallback(
    (id: string, title: string) => {
      setSessions((list) => list.map((s) => (s.id === id ? { ...s, title } : s)));
      api.renameChatSession(id, title).catch((err) => {
        fail(err);
        void refreshSessions();
      });
    },
    [fail, refreshSessions],
  );

  const setSpeaker = useCallback(
    async (id: string | null, speaker: string | null): Promise<boolean> => {
      const sid = id ?? (await createSession());
      if (!sid) return false;
      const name = speaker?.trim().replace(/\s+/g, " ") || null;
      setSessions((list) => list.map((s) => (s.id === sid ? { ...s, speaker: name, speakerSource: name ? "user" : null } : s)));
      try {
        const updated = await api.setChatSpeaker(sid, name);
        setSessions((list) => list.map((s) => (s.id === sid ? { ...s, ...updated } : s)));
        return true;
      } catch (err) {
        fail(err);
        void refreshSessions();
        return false;
      }
    },
    [createSession, fail, refreshSessions],
  );

  const remove = useCallback(
    async (target: ChatSession) => {
      try {
        await api.deleteChatSession(target.id);
        forgetDraft(target.id);
        setSessions((list) => list.filter((s) => s.id !== target.id));
        setSessionTotal((n) => (n === null ? n : Math.max(0, n - 1)));
        if (activeRef.current === target.id) setActiveId(null);
      } catch (err) {
        fail(err);
      }
    },
    [fail, setActiveId],
  );

  const setAudioFile = useCallback((messageId: string, path: string) => {
    setMessages((list) => list.map((m) => (m.id === messageId ? { ...m, audioFile: path } : m)));
  }, []);

  return {
    sessions,
    moreSessions,
    hasMoreSessions: nextSessions !== null,
    sessionTotal,
    sessionsReady: listedFor !== null && listedFor.tab === tab,
    searching: listedFor !== null && listedFor.tab === tab && listedFor.query !== query,
    listError,
    reloadSessions: refreshSessions,
    activeSession,
    activeId,
    setActiveId,
    messages,
    loading,
    streaming,
    running,
    sending,
    error,
    setError,
    fail,
    ensureSession,
    newChat,
    send,
    retry,
    rewind,
    stop,
    rename,
    setSpeaker,
    remove,
    setAudioFile,
  };
}
