import { useEffect, useState } from "react";

import { ConfirmAction } from "../ui/confirm-action";
import { WarningNote } from "../ui/warning-note";
import { shortId } from "../ui/chat/collective/shared";
import { ApiError } from "./client";
import { useController, usePanel, useTr } from "./hooks";
import { say } from "./strings";

function useWorking(id: number | null): string[] {
  const c = useController();
  const [working, setWorking] = useState<string[]>([]);
  useEffect(() => {
    setWorking([]);
    if (id === null) return;
    let live = true;
    c.api.working(id).then(
      (list) => live && setWorking([...new Set(list.map((w) => w.name || shortId(w.peer)))]),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [c, id]);
  return working;
}

export function DeleteChat() {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const id = usePanel((p) => p.ui.removing);
  const conv = usePanel((p) => (id === null ? null : (p.state.conversations.find((x) => x.conversation_id === id) ?? null)));
  const working = useWorking(conv ? id : null);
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
