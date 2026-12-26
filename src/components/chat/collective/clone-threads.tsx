import { useEffect, useState } from "react";
import { MessagesSquare, Users } from "lucide-react";

import { t } from "@/i18n";
import { api, type CloneThreads } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { PaneDialog, type NoticeTarget } from "./reply-notice";

type Item = { key: string; at: number; target: NoticeTarget };

export function CloneThreadsLine({ peer }: { peer: string }) {
  const T = t.chat.talk.cloneThreads;
  const [threads, setThreads] = useState<CloneThreads | null>(null);
  const [target, setTarget] = useState<NoticeTarget | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    setThreads(null);
    const load = () => api.collectiveCloneThreads(peer).then((v) => live && setThreads(v), () => undefined);
    void load();
    const off = api.onCollectiveThreads(() => void load());
    return () => {
      live = false;
      void off.then((f) => f());
    };
  }, [peer]);
  const items: Item[] = [
    ...(threads?.contacts ?? []).map((c): Item => ({ key: `c${c.thread.conversation}`, at: c.thread.createdAt, target: { kind: "contact", sessionId: c.thread.sessionId, peer: c.thread.peer, conversation: c.thread.conversation } })),
    ...(threads?.rooms ?? []).map((r): Item => ({ key: `r${r.room}`, at: r.createdAt, target: { kind: "room", sessionId: r.sessionId, room: r.room } })),
  ].sort((a, b) => b.at - a.at);
  if (items.length === 0) return null;
  return (
    <div data-clone-threads className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-border/60 bg-background/30 px-5 py-1.5 scrollbar-none max-md:px-4">
      <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground">
        <MessagesSquare className="size-3.5 text-brand-lavender" aria-hidden="true" />
        {T.title}
      </span>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={() => {
            setTarget(item.target);
            setOpen(true);
          }}
          className="hit-44 flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-brand-violet/10 px-2.5 py-0.5 text-[11.5px] font-medium whitespace-nowrap text-brand-lavender ring-1 ring-inset ring-brand-violet/25 outline-none transition-colors hover:bg-brand-violet/15 focus-visible:ring-2 focus-visible:ring-ring"
        >
          {item.target.kind === "room" && <Users className="size-3" aria-hidden="true" />}
          {item.target.kind === "room" ? T.room : T.contact} · {formatDateTime(item.at)}
        </button>
      ))}
      {target && <PaneDialog key={target.kind === "room" ? target.room : target.conversation} target={target} open={open} onClose={() => setOpen(false)} />}
    </div>
  );
}
