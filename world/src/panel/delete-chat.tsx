import { useEffect, useState } from "react";

import type { MessageView } from "../protocol";
import { ConfirmAction } from "../ui/confirm-action";
import { WarningNote } from "../ui/warning-note";
import { useCollectiveApi } from "../ui/chat/collective/api";
import { shortId } from "../ui/chat/collective/shared";
import { ApiError } from "./client";
import { useController, usePanel, useTr } from "./hooks";
import { say } from "./strings";

export function chatsOf(messages: MessageView[], conversation: number): string[] {
  const found = new Set<string>();
  for (const m of messages) if (m.conversation_id === conversation && m.collective?.chat_id) found.add(m.collective.chat_id);
  return [...found];
}

function useWorking(chats: string[]): string[] {
  const api = useCollectiveApi();
  const [working, setWorking] = useState<string[]>([]);
  const key = chats.join("\n");
  useEffect(() => {
    setWorking([]);
    if (!key) return;
    let live = true;
    void Promise.all(key.split("\n").map((chat) => api.state(chat).then((s) => s.offers, () => []))).then((lists) => {
      if (live) setWorking([...new Set(lists.flat().filter((o) => o.state === "accepted").map((o) => o.peerName || shortId(o.peer)))]);
    });
    return () => {
      live = false;
    };
  }, [api, key]);
  return working;
}

export function DeleteChat() {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const id = usePanel((p) => p.ui.removing);
  const conv = usePanel((p) => (id === null ? null : (p.state.conversations.find((x) => x.conversation_id === id) ?? null)));
  const chats = usePanel((p) => (id === null ? "" : chatsOf(p.state.messages, id).join("\n")));
  const working = useWorking(chats ? chats.split("\n") : []);
  const title = conv ? conv.title || tr("fresh") : "";
  return (
    <ConfirmAction
      open={id !== null && conv !== null}
      copy={
        conv
          ? {
              title: tr("deleteTitle"),
              body: conv.engram ? `${tr("deleteBody", { title })} ${tr("deleteEngram")}` : tr("deleteBody", { title }),
              note: working.length > 0 ? <WarningNote data-delete-working>{tr("deleteWorking", { names: working.join(", ") })}</WarningNote> : null,
              action: tr("remove"),
              cancel: tr("cancel"),
              content: { "data-delete-chat": true },
              confirm: { "data-delete-chat-confirm": true },
            }
          : null
      }
      run={() => (id === null ? undefined : c.remove(id))}
      failure={(e) => (e instanceof ApiError ? say(lang, e.text) : "") || tr("deleteFailed")}
      onClose={() => c.cancelRemove()}
    />
  );
}
