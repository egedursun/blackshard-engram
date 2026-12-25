import { memo, useEffect, useMemo, useState, type ReactNode } from "react";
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
import { EngramBadge, EngramExtra, EngramFooter, EngramLead, hasFooter, NoticeLine, useEngramReply } from "../ui/chat/collective/engram-message";
import { Clock, fullTime } from "../ui/chat/clock";
import { RewindButton } from "./rewind";
import { ListenButton } from "../ui/chat/listen-button";
import { spokenText, useVoice } from "./voice";
import { RECEIVED } from "../audio/rules";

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
    <div className="flex items-center gap-2 py-1 text-[12.5px] text-muted-foreground" role="status" aria-label={tr("answering")}>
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

function ErrorNote({ m, last }: { m: MessageView; last: boolean }) {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const e = m.error!;
  if (e.next_try_at !== null) {
    return (
      <div data-error="waiting" className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1 text-[12.5px] text-warning" role="status">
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
          <Button size="sm" variant="outline" onClick={() => void c.retry(m.message_id)} className={cn(!last && "opacity-90")}>
            <RotateCcw /> {tr("retry")}
          </Button>
        </div>
      )}
    </div>
  );
}

export function usageLine(m: MessageView, lang: string, tr: (k: Key, v?: Record<string, string | number>) => string): { line: string; tip: string | null } | null {
  const locale = lang === "tr" ? "tr-TR" : "en-GB";
  const ms = typeof m.took_ms === "number" && Number.isFinite(m.took_ms) && m.took_ms >= 100 ? m.took_ms : null;
  const seconds = ms !== null ? (ms / 1000).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : null;
  const tokens = m.usage && Number.isFinite(m.usage.total) ? m.usage.total.toLocaleString(locale) : null;
  if (seconds === null && tokens === null) return null;
  const line = seconds !== null && tokens !== null ? tr("usage", { s: seconds, n: tokens }) : seconds !== null ? tr("usageSeconds", { s: seconds }) : tr("usageTokens", { n: tokens! });
  const tip = m.usage ? tr("usageTip", { in: m.usage.prompt.toLocaleString(locale), out: m.usage.completion.toLocaleString(locale) }) : null;
  return { line, tip };
}

function Usage({ m }: { m: MessageView }) {
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const u = usageLine(m, lang, tr);
  if (!u) return null;
  const body = (
    <span data-usage tabIndex={u.tip ? 0 : undefined} aria-label={u.tip ? `${u.line} · ${u.tip}` : undefined} className="ml-1.5 rounded px-1 text-[11px] text-muted-foreground tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {u.line}
    </span>
  );
  return u.tip ? <Tip content={u.tip}>{body}</Tip> : body;
}

function Actions({ children, shown, className }: { children: ReactNode; shown: boolean; className?: string }) {
  const tr = useTr();
  return (
    <div role="group" aria-label={tr("messageActions")} className={cn("flex items-center gap-0.5 transition-opacity duration-150", shown ? "opacity-100" : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100", className)}>
      {children}
    </div>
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
    <div data-focus className="flex max-w-[85%] min-w-0 flex-col items-start gap-1 rounded-xl bg-background/60 px-3 py-2 text-left ring-1 ring-inset ring-border/70">
      {title && (
        <span className="flex max-w-full min-w-0 items-center gap-1.5 text-[12px] font-medium text-foreground/85">
          <PenLine className="size-3.5 shrink-0 text-brand-lavender" aria-hidden="true" />
          <span data-focus-title className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
          <span className="shrink-0 text-muted-foreground">· {tr("focusSelection")}</span>
        </span>
      )}
      <span data-focus-quote className="line-clamp-3 border-l-2 border-brand-violet/50 pl-2 text-[12px] leading-5 whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
        {selection}
      </span>
    </div>
  );
}

function PersonMessage({ m, head, tail }: { m: MessageView; head: boolean; tail: boolean }) {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const focus = useMemo(() => focusOf(m.text), [m.text]);
  const body = focus ? focus.rest : m.text;
  return (
    <div className="group flex flex-col items-end gap-1.5">
      {focus && <FocusChip title={focus.title} selection={focus.selection} />}
      <SentFiles attachments={m.attachments} />
      {body && (
        <div className="flex max-w-[85%] items-end justify-end gap-1">
          <Actions shown={false} className="mb-0.5 shrink-0">
            <IconButton label={tr("reuse")} onClick={() => c.reuse(m.text)}>
              <PencilLine className="size-3.5" />
            </IconButton>
            <CopyButton text={m.text} />
            <RewindButton m={m} />
          </Actions>
          <div
            data-body
            title={fullTime(lang, m.created_at)}
            className={cn(
              "min-w-0 rounded-2xl rounded-br-md bg-gradient-to-br from-brand-violet/[0.22] to-brand-violet/[0.1] px-4 py-2.5 text-[14.5px] leading-[1.65] whitespace-pre-wrap text-foreground shadow-[0_8px_24px_-18px_var(--brand-violet)] ring-1 ring-inset ring-brand-violet/25 [overflow-wrap:anywhere]",
              !head && "rounded-tr-md",
            )}
            data-selectable
          >
            {body}
          </div>
        </div>
      )}
      {(tail || m.status === "queued") && (
        <div className="flex items-center gap-1.5 pr-1">
          {m.status === "queued" && (
            <span data-badge className="rounded-md bg-brand-cyan/10 px-1.5 py-px text-[10.5px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">
              {tr("queued")}
            </span>
          )}
          {tail && <Clock at={m.created_at} />}
        </div>
      )}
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
    <span data-origin={m.origin} className={cn("inline-flex min-w-0 items-center gap-1 rounded-md px-1.5 py-px text-[10.5px] font-medium ring-1 ring-inset", trigger ? "bg-brand-pink/10 text-brand-pink ring-brand-pink/25" : "bg-brand-violet/10 text-brand-lavender ring-brand-violet/25")}>
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      <span className="[overflow-wrap:anywhere]">{label}</span>
    </span>
  );
}

type Author = { name: string; photo: string | null; seed: string };

function AgentMessage({ m, streaming, name: own, photo: ownPhoto, head, tail, author, badge, lead, extra, footer }: { m: MessageView; streaming: boolean; name: string; photo: string | null; head: boolean; tail: boolean; author?: Author; badge?: ReactNode; lead?: ReactNode; extra?: ReactNode; footer?: ReactNode }) {
  const tr = useTr();
  const silent = m.status === "silent";
  const live = m.status === "streaming";
  const waiting = usePanel((p) => (live ? p.waitingIn(m.conversation_id) : 0));
  const name = author?.name ?? own;
  const photo = author ? author.photo : ownPhoto;
  const body = silent ? (
    <p className="flex items-center gap-2 text-[13px] text-muted-foreground italic">
      <MessageSquareOff className="size-4 shrink-0" /> {tr("silentNamed", { name })}
    </p>
  ) : m.text ? (
    <div data-caret={streaming || undefined}>
      <Markdown text={m.text} files={m.files} className={cn(streaming && "stream-caret")} />
    </div>
  ) : live && !waiting ? (
    <Thinking />
  ) : null;
  const c = useController();
  const { voice, ready, speech } = useVoice(c);
  const speaking = speech?.messageId === m.message_id ? speech.phase : null;
  const listen = ready && !author && spokenText(m);
  const actions =
    !live && m.text ? (
      <Actions shown={(tail && !silent) || Boolean(footer) || speaking !== null} className={footer ? undefined : tail ? "-mt-1 -ml-1.5" : "absolute -top-3 right-0 z-10 rounded-lg bg-popover/95 p-0.5 shadow-[0_8px_20px_-10px_color-mix(in_oklab,var(--background)_95%,transparent)] ring-1 ring-inset ring-border/80 backdrop-blur-xl"}>
        <CopyButton text={m.text} />
        {listen && <ListenButton speech={speaking} onClick={() => void voice.speak(m)} />}
        <Usage m={m} />
      </Actions>
    ) : null;
  return (
    <div className="group relative" data-author={author ? "collective" : undefined}>
      {head && (
        <div className={cn("mb-1.5 flex min-w-0 items-center gap-2", author && "flex-wrap gap-y-0.5")}>
          <EngramAvatar name={name} photo={photo} seed={author?.seed} className="size-6 rounded-full text-[10.5px]" />
          <span className={cn("min-w-0 text-[13px] font-semibold text-foreground/90", author ? "[overflow-wrap:anywhere]" : "truncate")}>{name}</span>
          <Clock at={m.created_at} />
          {m.status === "partial" && (
            <span data-badge className="shrink-0 rounded-md bg-accent px-1.5 py-px text-[10.5px] text-muted-foreground">
              {tr("partial")}
            </span>
          )}
          <Origin m={m} />
          {badge}
        </div>
      )}
      {!head && (m.origin === "trigger" || m.origin === "wake" || m.origin === "reach_out") && (
        <div className="mb-1 pl-8">
          <Origin m={m} />
        </div>
      )}
      <div className="space-y-3 pl-8" aria-busy={live || undefined}>
        {!head && m.status === "partial" && (
          <span data-badge className="inline-block rounded-md bg-accent px-1.5 py-px text-[10.5px] text-muted-foreground">
            {tr("partial")}
          </span>
        )}
        {lead}
        {m.job_id ? (
          <AgentWork job={m.job_id} live={live} silent={silent} text={m.text}>
            {body}
          </AgentWork>
        ) : (
          body
        )}
        {extra}
        {waiting > 0 && <ApprovalWait n={waiting} />}
        {m.error && <ErrorNote m={m} last />}
        {footer && !live ? (
          <div className="-mt-1 -ml-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
            {actions}
            {footer}
          </div>
        ) : (
          actions
        )}
      </div>
    </div>
  );
}

function EngramReply({ m, name, photo, head, tail }: { m: MessageView; name: string; photo: string | null; head: boolean; tail: boolean }) {
  const reply = useEngramReply(m);
  const c = useController();
  const { autoSpeak } = useVoice(c);
  const last = usePanel((p) => p.state.messages[p.state.messages.length - 1]?.message_id === m.message_id);
  const autoPlay = autoSpeak && last && c.now() - m.created_at < RECEIVED.freshMs;
  return (
    <AgentMessage
      m={m}
      streaming={m.status === "streaming"}
      name={name}
      photo={photo}
      head={head}
      tail={tail}
      author={{ name: reply.name, photo: reply.photo, seed: reply.seed }}
      badge={<EngramBadge reply={reply} />}
      lead={<EngramLead reply={reply} />}
      extra={<EngramExtra reply={reply} autoPlay={autoPlay} />}
      footer={hasFooter(reply) ? <EngramFooter reply={reply} /> : undefined}
    />
  );
}

export const MessageRow = memo(function MessageRow({ id, head = true, tail = true }: { id: number; head?: boolean; tail?: boolean }) {
  const m = usePanel((c) => c.message(id));
  const streaming = usePanel((c) => c.state.chat.answering?.message_id === id && c.message(id)?.status === "streaming");
  const name = usePanel(agentOf);
  const photo = usePanel((c) => engramOf(c)?.photo ?? null);
  if (!m) return null;
  return (
    <li data-id={id} data-status={m.status} data-role={m.role} data-head={head || undefined} className={cn("[contain-intrinsic-size:auto_96px] [content-visibility:auto]", head ? "pt-6 first:pt-0 [[data-day]+&]:pt-3" : "pt-1.5")}>
      <MediaDateProvider value={m.created_at}>
      {m.role === "engram" ? (
        <CollectiveTicks>
          <EngramReply m={m} name={name} photo={photo} head={head} tail={tail} />
        </CollectiveTicks>
      ) : m.role === "notice" ? (
        <CollectiveTicks>
          <NoticeLine m={m} />
        </CollectiveTicks>
      ) : m.role === "person" ? (
        <PersonMessage m={m} head={head} tail={tail} />
      ) : m.role === "robots" ? (
        <RobotsLine m={m} />
      ) : (
        <ProactiveProvider value={m.origin === "wake" || m.origin === "reach_out"}>
          <AgentMessage m={m} streaming={streaming || m.status === "streaming"} name={name} photo={photo} head={head} tail={tail} />
        </ProactiveProvider>
      )}
      </MediaDateProvider>
    </li>
  );
});
