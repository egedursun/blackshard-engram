import { useEffect, useMemo, useState } from "react";
import { MessagesSquare } from "lucide-react";

import { t } from "@/i18n";
import { api, type AgentConversation, type ChatToolBlock } from "@/lib/api";
import { formatCredits } from "@/lib/format";
import { initialOf } from "@/lib/people";
import { cn } from "@/lib/utils";
import { parseJson } from "@/components/chat/trace/tool-results";
import { ShardAvatar } from "@/components/icons";
import { DeliveryNote } from "@/pages/chat/talk/talk-parts";
import { shortId, specterTitle } from "./shared";

const PRESETS = new Set(["legacy", "bond", "expert", "probe"]);

type Input = { to?: unknown; specters?: unknown; message?: unknown; price?: unknown };
type Result = { message_id?: string; conversation?: string };

export function ContactFrame({ block, sessionId }: { block: ChatToolBlock; sessionId: string }) {
  const C = t.chat.talk.contact;
  const input = (block.input ?? {}) as Input;
  const to = typeof input.to === "string" ? input.to : "";
  const text = typeof input.message === "string" ? input.message : "";
  const specters = Array.isArray(input.specters) ? input.specters.filter((s): s is string => typeof s === "string") : [];
  const result = useMemo(() => (parseJson(block.result) ?? {}) as Result, [block.result]);
  const [conversations, setConversations] = useState<AgentConversation[]>([]);
  useEffect(() => {
    let live = true;
    const load = () =>
      api.collectiveAgentConversations(sessionId).then(
        (list) => live && setConversations(list),
        () => undefined,
      );
    void load();
    const off = api.onCollectiveThreads(() => void load());
    return () => {
      live = false;
      void off.then((f) => f());
    };
  }, [sessionId]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const custom = specters.some((s) => !PRESETS.has(s));
  useEffect(() => {
    if (!custom || !to) return;
    let live = true;
    api.collectiveInspect([to]).then(
      (r) => live && setNames(new Map((r.people[0]?.specters ?? []).map((s) => [s.id, specterTitle(s.kind, s.name)]))),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [custom, to]);
  const conversation = conversations.find((c) => c.thread.conversation === result.conversation && c.thread.peer === to);
  const tracked = conversation?.messages.find((m) => m.id === result.message_id) ?? null;
  const person = conversation?.person ?? null;
  const name = person?.name || shortId(to);
  const spent = (conversation?.messages ?? []).reduce((sum, m) => sum + (m.chargedMicro ?? 0), 0);
  if (block.status === "error") return null;
  return (
    <section aria-label={C.title} className="max-w-2xl rounded-2xl bg-background/30 p-3 ring-1 ring-inset ring-border/60">
      <div className="flex items-center gap-2.5">
        {person?.photo ? <img src={`data:image/jpeg;base64,${person.photo}`} alt="" className="size-8 shrink-0 rounded-lg object-cover" /> : <ShardAvatar seed={to || "?"} initial={initialOf(name)} className="size-8 rounded-lg text-[11.5px]" />}
        <div className="min-w-0 flex-1 leading-tight">
          <p className="flex items-center gap-1.5 truncate text-[13px] font-semibold text-foreground">
            <MessagesSquare className="size-3.5 shrink-0 text-brand-lavender" />
            {C.with(name)}
          </p>
          <p className="truncate text-[11px] text-muted-foreground">{specters.map((s) => names.get(s) ?? (PRESETS.has(s) ? specterTitle(s) : "…")).join(", ")}</p>
        </div>
        {spent > 0 && <span className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums">{C.spent(t.collective.credits(formatCredits(spent)))}</span>}
      </div>
      {text && <p className={cn("mt-2 line-clamp-4 rounded-xl bg-brand-violet/[0.08] px-3 py-2 text-[13px] leading-[1.55] whitespace-pre-wrap text-foreground/90 ring-1 ring-inset ring-brand-violet/20 [overflow-wrap:anywhere]")}>{text}</p>}
      <div className="mt-1.5">{tracked ? <DeliveryNote message={tracked} onCancel={(id) => void api.collectiveCancel(id)} /> : block.status === "running" ? <p className="text-right text-[11px] text-muted-foreground">{t.chat.talk.status.sending}</p> : null}</div>
    </section>
  );
}
