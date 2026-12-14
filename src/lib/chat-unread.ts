import { useEffect, useState } from "react";

import { api } from "@/lib/api";

let count = 0;
let issued = 0;
let applied = 0;
const listeners = new Set<(n: number) => void>();

async function apply(request: () => Promise<number>) {
  const id = ++issued;
  try {
    const next = await request();
    if (id < applied) return;
    applied = id;
    count = next;
    for (const listener of listeners) listener(next);
  } catch {
    return;
  }
}

export function refreshChatUnread() {
  return apply(() => api.chatUnreadCount());
}

export function markChatRead(sessionId: string) {
  return apply(() => api.chatMarkRead(sessionId));
}

export function useChatUnread(profileId: string): number {
  const [unread, setUnread] = useState(count);
  useEffect(() => {
    listeners.add(setUnread);
    void refreshChatUnread();
    const stops: Array<Promise<() => void>> = [
      api.onChatMessage((m) => {
        if (m.role === "assistant" && m.status !== "streaming") void refreshChatUnread();
      }),
      api.onChatSessions(() => void refreshChatUnread()),
    ];
    return () => {
      listeners.delete(setUnread);
      for (const stop of stops) void stop.then((fn) => fn()).catch(() => undefined);
    };
  }, [profileId]);
  return unread;
}
