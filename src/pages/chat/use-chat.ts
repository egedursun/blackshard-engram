import { useCallback, useEffect, useRef, useState } from "react";

import { api, toBackendError, type ArtifactFocus, type ChatMessage, type ChatSession, type RewindMode, type Rewound } from "@/lib/api";
import { usePersistentState } from "@/lib/use-persistent-state";
import { mergeMessages, upsertMessage } from "./helpers";
import { forgetDraft } from "@/components/chat/composer-drafts";

export function useChat({ profileId, onTurnDone, onReveal }: { profileId: string; onTurnDone: (message: ChatMessage) => void; onReveal: () => void }) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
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

  const refreshSessions = useCallback(async () => {
    try {
      setSessions(await api.chatSessions());
    } catch (err) {
      fail(err);
    }
  }, [fail]);

  useEffect(() => {
    void refreshSessions();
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
    if (activeId && sessions.length > 0 && !sessions.some((s) => s.id === activeId)) setActiveId(null);
  }, [sessions, activeId, setActiveId]);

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
          void refreshSessions();
          if (incoming.role === "assistant" && incoming.sessionId === activeRef.current) hooks.current.onTurnDone(incoming);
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
  }, [refreshSessions]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    api
      .onChatSession((updated) => setSessions((list) => list.map((s) => (s.id === updated.id ? { ...s, ...updated } : s))))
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
    const empty = sessions.find((s) => s.messageCount === 0 && !s.speaker);
    if (empty) setActiveId(empty.id);
    else void createSession();
  }, [sessions, setActiveId, createSession]);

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
