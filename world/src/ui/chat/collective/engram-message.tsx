import type { MessageView } from "../../../protocol";
import { shortId } from "../engram/shared";
import { photoOf, type TalkMessage } from "./api";
import { specterNameOf, useCollective, useWords, type Loaded } from "./shared";
import { CollectiveNote } from "./talk-parts";

export function isCollective(m: MessageView): boolean {
  return m.role === "engram" || m.role === "notice";
}

export type EngramReply = { m: MessageView; chat: string | null; loaded: Loaded; name: string; photo: string | null; seed: string; specters: string[]; tracked: TalkMessage | null };

export function useEngramReply(m: MessageView): EngramReply {
  const w = useWords();
  const c = m.collective;
  const chat = c?.chat_id ?? null;
  const loaded = useCollective(chat);
  const peer = c?.peer ?? "";
  const talk = loaded.state?.conversations.find((t) => t.thread.peer === peer) ?? (c?.room ? null : (loaded.state?.conversations[0] ?? null));
  const person = talk?.person ?? null;
  const name = person?.name || c?.name || (peer ? shortId(peer) : w.world.reply);
  const tracked = talk?.messages.find((t) => t.id === c?.message) ?? null;
  const specters = (c?.specters ?? []).map((s) => specterNameOf(w, s, loaded.state?.specters));
  return { m, chat, loaded, name, photo: photoOf(person?.photo, peer), seed: peer || name, specters, tracked };
}

export function NoticeLine({ m }: { m: MessageView }) {
  const c = m.collective;
  const name = c?.name || (c?.peer ? shortId(c.peer) : "");
  return <CollectiveNote kind={c?.kind ?? "notice"} state={c?.state ?? ""} cause={c?.cause ?? null} text={m.text} name={name} />;
}
