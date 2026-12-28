import { lazy, memo, Suspense, useEffect, useMemo, useState } from "react";
import { AlarmClock, AlertCircle, Bot, ChevronDown, Hand, MessageSquareOff, PencilLine, PenLine, RotateCcw, Send } from "lucide-react";

import type { MessageView } from "../protocol";
import { Button } from "../ui/button";
import { CopyButton, IconButton } from "../ui/chat/controls";
import { Markdown } from "../ui/chat/markdown";
import { EngramAvatar } from "../ui/engram-avatar";
import { DetailFold } from "../ui/load-error";
import { agentOf, engramOf } from "./engram";
import { MediaDateProvider, ProactiveProvider } from "../ui/chat/media";
import { Tip } from "../ui/tip";
import { cn } from "../ui/utils";
import { useController, usePanel, useTr } from "./hooks";
import { say, type Key } from "./strings";
import { AgentWork, SentFiles } from "./work";
import { CollectiveTicks } from "./collective";
import { Clock } from "../ui/chat/clock";
import { RewindButton } from "./rewind";
import { ListenButton } from "../ui/chat/listen-button";
import { spokenText, useVoice } from "./voice";
import { RECEIVED } from "../audio/rules";

const ReplyNotice = lazy(() => import("../ui/chat/collective/reply-notice").then((m) => ({ default: m.ReplyNotice })));

const NoticeLine = lazy(() => import("../ui/chat/collective/engram-message").then((m) => ({ default: m.NoticeLine })));

function Countdown({ at }: { at: number }) {
  const c = useController();
  const tr = useTr();
  const left = () => Math.max(0, Math.ceil((at - c.now()) / 1000));
  const [n, setN] = useState(left);
  useEffect(() => {
    const id = setInterval(() => setN(left()), 1000);
    return () => clearInterval(id);
  });
  return (
    <span data-countdown className="tabular-nums">
      {tr("retryIn", { n })}
    </span>
  );
}

function Thinking() {
  const tr = useTr();
  const asked = usePanel((p) => p.state.questions.some((q) => q.conversation_id == null || q.conversation_id === p.state.selected));
  if (asked) return null;
  return (
    <div className="flex items-center gap-2 py-1 text-[12.5px] text-muted-foreground" role="status">
      <span className="flex gap-1" aria-hidden="true">
        {[0, 1, 2].map((d) => (
          <span key={d} className="size-1.5 animate-bounce rounded-full bg-brand-cyan/80" style={{ animationDelay: `${d * 140}ms` }} />
        ))}
      </span>
      {tr("thinking")}
    </div>
  );
}

export function ApprovalWait({ n, className }: { n: number; className?: string }) {
  const tr = useTr();
  const label = n === 1 ? tr("approvalWaitOne") : tr("approvalWaitMany", { n });
  return (
    <div data-approval-wait className={cn("flex items-center gap-2 py-1 text-[12.5px] text-brand-lavender", className)} role="status">
      <Hand className="size-3.5 shrink-0" aria-hidden="true" />
      {label}
    </div>
  );
}

function ErrorNote({ m }: { m: MessageView }) {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const e = m.error!;
  if (e.next_try_at !== null) {
    return (
      <div data-error="waiting" className="flex flex-wrap items-center gap-2 py-1 text-[12.5px] text-warning" role="status">
        <RotateCcw className="size-3.5 shrink-0 animate-spin [animation-direction:reverse] [animation-duration:2s]" aria-hidden="true" />
        <span>{say(lang, e.error)}</span>
        <Countdown at={e.next_try_at} />
        {e.detail && <DetailFold data-detail detail={e.detail} className="basis-full pl-5" />}
      </div>
    );
  }
  if (m.status !== "error") {
    return (
      <div data-error="soft" className="flex items-start gap-2 rounded-xl bg-accent/40 px-3.5 py-2.5 text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/60">
        <MessageSquareOff className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0">
          {say(lang, e.error)}
          {e.detail && <DetailFold data-detail detail={e.detail} className="mt-1" />}
        </span>
      </div>
    );
  }
  return (
    <div data-error="error" className="space-y-2.5 rounded-xl bg-destructive/[0.06] px-3.5 py-3 text-[12.5px] text-destructive ring-1 ring-inset ring-destructive/25" role="alert">
      <p className="flex items-start gap-2 whitespace-pre-line [overflow-wrap:anywhere]">
        <AlertCircle className="mt-0.5 size-4 shrink-0" />
        <span className="min-w-0">
          {say(lang, e.error)}
          {e.detail && <DetailFold data-detail detail={e.detail} className="mt-1 text-destructive/80 [&_summary]:hover:text-destructive" />}
        </span>
      </p>
      {e.retry && (
        <div className="flex flex-wrap gap-2 pl-6">
          <Button size="sm" variant="outline" onClick={() => void c.retry(m.message_id)}>
            <RotateCcw /> {tr("retry")}
          </Button>
        </div>
      )}
    </div>
  );
}

export type UsageLine = { seconds: string | null; tokens: string | null; tip: string | null };

export function usageLine(m: MessageView, lang: string, tr: (k: Key, v?: Record<string, string | number>) => string): UsageLine | null {
  const locale = lang === "tr" ? "tr-TR" : "en-GB";
  const ms = typeof m.took_ms === "number" && Number.isFinite(m.took_ms) && m.took_ms >= 100 ? m.took_ms : null;
  const seconds = ms !== null ? tr("usageSeconds", { s: (ms / 1000).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }) : null;
  const tokens = m.usage && Number.isFinite(m.usage.total) ? tr("usageTokens", { n: m.usage.total.toLocaleString(locale) }) : null;
  if (seconds === null && tokens === null) return null;
  const tip = m.usage ? tr("usageTip", { in: m.usage.prompt.toLocaleString(locale), out: m.usage.completion.toLocaleString(locale) }) : null;
  return { seconds, tokens, tip };
}

function Usage({ m }: { m: MessageView }) {
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const u = usageLine(m, lang, tr);
  if (!u) return null;
  const line = (
    <span data-usage className="shrink-0 cursor-default whitespace-nowrap">
      {u.seconds}
      {u.seconds !== null && u.tokens !== null && <span className="mx-1.5 text-muted-foreground/40">·</span>}
      {u.tokens}
    </span>
  );
  return (
    <span className="flex min-w-0 items-center gap-x-1.5 text-[11px] text-muted-foreground/80 tabular-nums">
      {u.tip ? (
        <Tip className="shrink-0" content={u.tip}>
          {line}
        </Tip>
      ) : (
        line
      )}
    </span>
  );
}

function timeOf(lang: string, at: number): string {
  return new Date(at).toLocaleTimeString(lang === "tr" ? "tr-TR" : "en-GB", { hour: "2-digit", minute: "2-digit" });
}

function Time({ at, className }: { at: number; className: string }) {
  const lang = usePanel((p) => p.ui.lang);
  return (
    <span data-clock className={className}>
      {timeOf(lang, at)}
    </span>
  );
}

const FOCUS_HEAD = [/^“(.+)” içinden:$/, /^From “(.+)”:$/];

export function focusOf(text: string): { title: string | null; selection: string; rest: string } | null {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let at = 0;
  let title: string | null = null;
  for (const head of FOCUS_HEAD) {
    const hit = head.exec(lines[0]?.trim() ?? "");
    if (hit) {
      title = hit[1];
      at = 1;
      break;
    }
  }
  const quoted: string[] = [];
  while (at < lines.length && /^>( |$)/.test(lines[at])) quoted.push(lines[at++].replace(/^> ?/, ""));
  if (!quoted.length) return null;
  const rest = lines.slice(at).join("\n").trim();
  return { title, selection: quoted.join("\n").trim(), rest };
}

function FocusChip({ title, selection }: { title: string | null; selection: string }) {
  const tr = useTr();
  return (
    <div data-focus className="flex max-w-[80%] flex-col items-start gap-1 rounded-xl bg-background/60 px-3 py-2 text-left ring-1 ring-inset ring-border/70">
      {title && (
        <span className="flex max-w-full items-center gap-1.5 text-[12px] font-medium text-foreground/85">
          <PenLine className="size-3.5 shrink-0 text-brand-lavender" />
          <span data-focus-title className="truncate">{title}</span>
          <span className="shrink-0 text-muted-foreground">· {tr("focusSelection")}</span>
        </span>
      )}
      <span data-focus-quote className="line-clamp-2 border-l-2 border-brand-violet/50 pl-2 text-[12px] leading-5 text-muted-foreground [overflow-wrap:anywhere]">
        {selection}
      </span>
    </div>
  );
}

function PersonMessage({ m }: { m: MessageView }) {
  const c = useController();
  const tr = useTr();
  const focus = useMemo(() => focusOf(m.text), [m.text]);
  const body = focus ? focus.rest : m.text;
  return (
    <div className="group flex flex-col items-end gap-1.5">
      {focus && <FocusChip title={focus.title} selection={focus.selection} />}
      <SentFiles attachments={m.attachments} />
      {body && (
        <div data-body className="max-w-[80%] rounded-2xl rounded-br-md bg-gradient-to-br from-brand-violet/[0.2] to-brand-violet/[0.1] px-4 py-2.5 text-foreground ring-1 ring-inset ring-brand-violet/25 [overflow-wrap:anywhere]">
          <Markdown text={body} breaks className="text-[14.5px] leading-[1.65] text-foreground" />
        </div>
      )}
      {m.status === "queued" && (
        <span data-badge className="rounded-md bg-brand-cyan/10 px-1.5 py-px text-[10.5px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">
          {tr("queued")}
        </span>
      )}
      <div className="flex items-center gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <Time at={m.created_at} className="text-[11px] text-muted-foreground tabular-nums" />
        {m.text && <CopyButton text={m.text} />}
        <RewindButton m={m} />
        {m.text && (
          <IconButton label={tr("reuse")} onClick={() => c.reuse(m.text)}>
            <PencilLine className="size-3.5" />
          </IconButton>
        )}
      </div>
    </div>
  );
}

const ROBOT_STATUS: Record<string, Key> = { done: "robotDone", stopped: "robotStopped", error: "robotFailed" };

function RobotsLine({ m }: { m: MessageView }) {
  const tr = useTr();
  const [open, setOpen] = useState(false);
  const items = (m.robots?.items ?? []).filter((i) => i.text || i.status);
  const reports = items.filter((i) => i.status !== null).length;
  const label = m.origin === "robot_message" ? tr("robotsWrote") : reports > 1 ? tr("robotsReported", { n: reports }) : tr("robotsReportedOne");
  return (
    <div data-robots className="py-1">
      <p className="flex items-center justify-center gap-2 text-[12px] text-muted-foreground">
        <Bot className="size-3.5 shrink-0" aria-hidden="true" />
        <span data-robots-label>{label}</span>
        <Clock at={m.created_at} />
        {items.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            data-robots-toggle
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="h-7 gap-1 px-1.5 text-[11.5px] text-brand-lavender hover:text-brand-lavender"
          >
            {open ? tr("robotsHide") : tr("robotsShow")}
            <ChevronDown className={cn("size-3.5 transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
          </Button>
        )}
      </p>
      {open && items.length > 0 && (
        <div data-robots-report className="mx-auto mt-2 max-w-[640px] space-y-3 rounded-xl bg-background/30 px-4 py-3 ring-1 ring-inset ring-border/60">
          {items.map((item, i) => (
            <section key={i} data-robot-report={item.status ?? "note"} className="space-y-1">
              <h3 className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] font-medium text-foreground/90">
                <span className="[overflow-wrap:anywhere]">{item.title}</span>
                <span className={cn("text-[11px] font-normal", item.status === "done" ? "text-success" : item.status === null ? "text-brand-lavender" : "text-muted-foreground")}>
                  {item.status === null ? tr("robotNote") : tr(ROBOT_STATUS[item.status] ?? "robotFailed")}
                </span>
              </h3>
              {item.text && <Markdown text={item.text} files={m.files} className="text-[13.5px]" />}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function Origin({ m }: { m: MessageView }) {
  const tr = useTr();
  if (m.origin !== "trigger" && m.origin !== "wake" && m.origin !== "reach_out") return null;
  const trigger = m.origin === "trigger";
  const label = trigger ? (m.origin_title ? tr("originTrigger", { title: m.origin_title }) : tr("originTriggerPlain")) : m.origin === "wake" ? tr("originWake") : tr("originReached");
  const Icon = trigger ? AlarmClock : Send;
  return (
    <span data-origin={m.origin} className="flex shrink-0 items-center gap-1 rounded-full bg-brand-pink/10 px-2 py-px text-[10.5px] font-medium text-brand-pink ring-1 ring-inset ring-brand-pink/25">
      <Icon className="size-3" /> {label}
    </span>
  );
}

function useLast(id: number): boolean {
  return usePanel((p) => {
    const list = p.state.messages;
    for (let k = list.length - 1; k >= 0; k--) if (list[k].role === "agent") return list[k].message_id === id;
    return false;
  });
}

function AgentMessage({ m, streaming, name, photo }: { m: MessageView; streaming: boolean; name: string; photo: string | null }) {
  const tr = useTr();
  const silent = m.status === "silent";
  const live = m.status === "streaming";
  const last = useLast(m.message_id);
  const busy = usePanel((p) => p.state.chat.answering !== null || p.state.chat.queued.length > 0);
  const waiting = usePanel((p) => (live ? p.waitingIn(m.conversation_id) : 0));
  const body = silent ? (
    <p className="flex items-center gap-2 text-[13px] text-muted-foreground italic">
      <MessageSquareOff className="size-4 shrink-0" /> {tr("silentNamed", { name })}
    </p>
  ) : m.text ? (
    <Markdown text={m.text} files={m.files} className={cn(streaming && "stream-caret")} />
  ) : live && !waiting ? (
    <Thinking />
  ) : null;
  const c = useController();
  const { voice, ready, speech } = useVoice(c);
  const speaking = speech?.messageId === m.message_id ? speech.phase : null;
  const listen = ready && spokenText(m);
  return (
    <div className="group outline-none" data-caret={streaming || undefined}>
      <div className="mb-2 flex items-center gap-2">
        <EngramAvatar name={name} photo={photo} className="size-6" />
        <span className="min-w-0 truncate text-[13px] font-semibold text-foreground/90">{name}</span>
        <Time at={m.created_at} className="shrink-0 text-[11px] text-muted-foreground tabular-nums" />
        {m.status === "partial" && (
          <span data-badge className="shrink-0 rounded-md bg-accent px-1.5 py-px text-[10.5px] text-muted-foreground">
            {tr("partial")}
          </span>
        )}
        <Origin m={m} />
      </div>
      <div className="space-y-3 pl-8" aria-busy={live || undefined}>
        {m.job_id ? (
          <AgentWork job={m.job_id} live={live} silent={silent} text={m.text}>
            {body}
          </AgentWork>
        ) : (
          body
        )}
        {waiting > 0 && <ApprovalWait n={waiting} />}
        {m.error && <ErrorNote m={m} />}
        {!live && (
          <div className={cn("flex w-full flex-wrap items-center gap-x-2 gap-y-2 transition-opacity -ml-1", speaking !== null || last ? "opacity-100" : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100")}>
            <span className="flex shrink-0 items-center gap-0.5">
              {m.text && <CopyButton text={m.text} />}
              {last && m.status !== "error" && !m.origin && (
                <IconButton label={tr("regenerate")} onClick={() => void c.retry(m.message_id)} disabled={busy}>
                  <RotateCcw className="size-3.5" />
                </IconButton>
              )}
              {listen && <ListenButton speech={speaking} onClick={() => void voice.speak(m)} />}
            </span>
            <Usage m={m} />
          </div>
        )}
      </div>
    </div>
  );
}

function EngramNotice({ m }: { m: MessageView }) {
  const c = useController();
  const { autoSpeak } = useVoice(c);
  const messages = usePanel((p) => p.state.messages);
  const chat = m.collective?.chat_id ?? null;
  const newest = usePanel((p) => [...p.state.messages].reverse().find((x) => x.role === "engram" && x.collective?.chat_id === chat) ?? null);
  const autoPlay = autoSpeak && newest && c.now() - newest.created_at < RECEIVED.freshMs ? newest.message_id : null;
  return (
    <Suspense fallback={null}>
      <ReplyNotice m={m} messages={messages} autoPlay={autoPlay} />
    </Suspense>
  );
}

export const MessageRow = memo(function MessageRow({ id, head = true }: { id: number; head?: boolean; tail?: boolean }) {
  const m = usePanel((c) => c.message(id));
  const streaming = usePanel((c) => c.state.chat.answering?.message_id === id && c.message(id)?.status === "streaming");
  const name = usePanel(agentOf);
  const photo = usePanel((c) => engramOf(c)?.photo ?? null);
  if (!m) return null;
  return (
    <li data-id={id} data-status={m.status} data-role={m.role} data-head={head || undefined} className="pt-7 [contain-intrinsic-size:auto_96px] [content-visibility:auto] first:pt-0 [[data-day]+&]:pt-3">
      <MediaDateProvider value={m.created_at}>
      {m.role === "engram" ? (
        <CollectiveTicks>
          <EngramNotice m={m} />
        </CollectiveTicks>
      ) : m.role === "notice" ? (
        <CollectiveTicks>
          <Suspense fallback={null}>
            <NoticeLine m={m} />
          </Suspense>
        </CollectiveTicks>
      ) : m.role === "person" ? (
        <PersonMessage m={m} />
      ) : m.role === "robots" ? (
        <RobotsLine m={m} />
      ) : (
        <ProactiveProvider value={m.origin === "wake" || m.origin === "reach_out"}>
          <AgentMessage m={m} streaming={streaming || m.status === "streaming"} name={name} photo={photo} />
        </ProactiveProvider>
      )}
      </MediaDateProvider>
    </li>
  );
});
